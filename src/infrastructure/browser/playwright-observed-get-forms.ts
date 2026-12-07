import { capturePageSource, type PlaywrightPageSample } from "./observe-page-images.js";
import { createHash, randomUUID } from "node:crypto";
import {normalizedTextKey} from "../../core/text-key.js";
import type {BrowserPageControl} from "./browser-runtime.js";
import { channel } from "node:diagnostics_channel";
import type { CDPSession, ElementHandle, Page } from "playwright-core";

import type { BrowserPublicInputSource } from "./browser-runtime.js";

/** Optional diagnostics contain timings only, never form keys or values. */
const formEvidence = channel("praxis.browser.form-evidence");
let traceSequence = 0;
export async function traceFormEvidence<T>(stage: string, operation: () => Promise<T>): Promise<T> {
  const id = ++traceSequence, started = performance.now();
  const emit = (phase: string) => { try { formEvidence.publish({ id, stage, phase, monotonicMs: performance.now(), elapsedMs: performance.now() - started }); } catch { /* A diagnostic consumer cannot change admission. */ } };
  emit("START");
  try { const result = await operation(); emit("END"); return result; }
  catch (error) { emit("ERROR"); throw error; }
}

export interface ObservedGetFormSubmission {
  documentOrigin: string;
  actionOrigin: string;
  actionPathname: string;
  fields: Array<{ key: string; valueSha256: string; source: "PAGE" | BrowserPublicInputSource }>;
}

const inputSources: readonly BrowserPublicInputSource[] = ["AREA", "CUISINE", "DATE", "TIME", "PARTY_SIZE", "SPECIFIC_OUTLET", "G4_SOURCE_TERM"];

/** This is a format rejection, not a general person-name classifier. */
export function assertPublicReadInput(value: string, source?: BrowserPublicInputSource): void {
  if (!source || !inputSources.includes(source)) throw new Error("Public read input has no authoritative nonpersonal source");
  // Dates and clock values have their own exact authority. Do not mistake a
  // native ISO date for a telephone number. Other inserted text has the same
  // phone/mail/credential format rejection used by the read recorder.
  if (/[@\r\n]|Bearer\s|\bsk-|\b(?:cookie|token|password|authorization)\s*[:=]/iu.test(value)
    || !/^\d{4}-\d{2}-\d{2}$/.test(value) && /\+?\d[\d()\s-]{8,}\d/u.test(value)) {
    throw new Error("Public read input contains a sensitive format");
  }
}

const bindingPrefix = "__keenwayFormEvidence_";
const maxPendingFormRecords = 64;

type Entry = [string, string];
type RecordScope = { documentId: string; target: string; nativeSubmit: boolean };
type FormRecord = RecordScope & (
  | { admitted: true; formId: number; action: string; entries: Entry[]; inserted: Array<{ key: string; value: string; source: BrowserPublicInputSource }> }
  | { admitted: false; actionOrigin: string; actionPathname: string }
);
type FormWorld = {
  contextId: number;
  documentId: string;
  binding: string;
  controller: string;
  observed: boolean;
  records: FormRecord[];
  overflow: boolean;
  changed: Set<() => void>;
};

/** Runs in a Chromium isolated world. Native events stay tied to the original DOM nodes. */
function createFormEvidenceController(binding: string, documentId: string) {
  const owner = document;
  const publish = (globalThis as unknown as Record<string, (value: string) => void>)[binding]!;
  const inputs: Array<{ node: HTMLInputElement | HTMLTextAreaElement; value: string; approved?: boolean }> = [];
  const insertions: Array<{ node: Element; value: string; source: BrowserPublicInputSource }> = [];
  let observedForms = new Map<HTMLFormElement, number>();
  let submitter: HTMLInputElement | HTMLButtonElement | undefined;
  let pendingSubmit: SubmitEvent | undefined;
  const button = (node: EventTarget | null) =>
    node instanceof HTMLInputElement || node instanceof HTMLButtonElement ? node : undefined;

  window.addEventListener("input", event => {
    const node = event.target;
    if (event.isTrusted && (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement
      && !["checkbox", "radio", "range", "button", "submit", "reset"].includes(node.type))) inputs.push({ node, value: node.value });
  }, true);
  window.addEventListener("click", event => {
    if (!event.isTrusted) return;
    submitter = button(event.target instanceof Element ? event.target.closest("button,input") : null);
    // A previous click's programmatic serialization cannot be consumed under this one.
    publish(JSON.stringify({ documentId, reset: true }));
  }, true);
  window.addEventListener("submit", event => {
    if (!event.isTrusted || !(event.target instanceof HTMLFormElement)) return;
    pendingSubmit = event;
    setTimeout(() => { if (pendingSubmit === event) pendingSubmit = undefined; }, 0);
  }, true);
  window.addEventListener("formdata", event => {
    const form = event.target;
    if (!event.isTrusted || !(form instanceof HTMLFormElement)) return;
    const pending = pendingSubmit;
    const matchesPendingSubmit = pending !== undefined && pending.target === form && pending.isTrusted && pending.eventPhase === Event.NONE;
    const nativeSubmit = matchesPendingSubmit && !pending.defaultPrevented;
    if (matchesPendingSubmit) pendingSubmit = undefined;
    const candidate = (matchesPendingSubmit ? button(pending.submitter) : undefined) ?? submitter;
    const actual = candidate?.form === form ? candidate : undefined;
    const method = actual?.hasAttribute("formmethod") ? actual.formMethod : Reflect.get(HTMLFormElement.prototype, "method", form) as string;
    if (method.toLowerCase() !== "get") return;
    const action = new URL(actual?.hasAttribute("formaction") ? actual.formAction : Reflect.get(HTMLFormElement.prototype, "action", form) as string);
    const target = actual?.hasAttribute("formtarget") ? actual.formTarget : Reflect.get(HTMLFormElement.prototype, "target", form) as string;
    const scope = { documentId, target, nativeSubmit };
    const formId = observedForms.get(form);
    if (document !== owner || formId === undefined || !form.isConnected || form.ownerDocument !== owner
      || inputs.some(input => input.node.form === form && !input.approved)) {
      publish(JSON.stringify({ ...scope, admitted: false, actionOrigin: action.origin, actionPathname: action.pathname }));
      return;
    }
    const entries: Entry[] = [];
    for (const [key, value] of event.formData) {
      if (typeof value !== "string") {
        publish(JSON.stringify({ ...scope, admitted: false, actionOrigin: action.origin, actionPathname: action.pathname }));
        return;
      }
      entries.push([key, value]);
    }
    const inserted = insertions.flatMap(entry => {
      const node = entry.node;
      return (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) && node.isConnected
        && node.form === form && node.value === entry.value ? [{ key: node.name, value: node.value, source: entry.source }] : [];
    });
    publish(JSON.stringify({ ...scope, admitted: true, formId, action: action.href, entries, inserted }));
  }, false);

  return {
    observe() {
      if (document !== owner) return false;
      observedForms = new Map(Array.from(owner.forms, (form, id) => [form, id]));
      submitter = undefined;
      return true;
    },
    prepareClick(element: Element) { submitter = button(element); },
    approve(element: Element, value: string, source: BrowserPublicInputSource) {
      if (document !== owner || element.ownerDocument !== owner) throw new Error("Form input document changed");
      const input = inputs.at(-1);
      if (input?.node === element && input.value === value) input.approved = true;
      insertions.push({ node: element, value, source });
    },
  };
}

function normalizedEntries(entries: Iterable<Entry>): string {
  return JSON.stringify([...entries].map(([key, value]) => [key.replace(/\r?\n/g, "\r\n"), value.replace(/\r?\n/g, "\r\n")])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

/** The observed form can only authorize what Chromium actually serialized for the same document. */
export class PlaywrightObservedGetForms {
  private readonly sessions = new WeakMap<Page, { session: CDPSession; frameId: string }>();
  private readonly documents = new WeakMap<Page, FormWorld>();
  private readonly observedPageValues=new WeakMap<Page,{text:Set<string>;controls:Set<string>}>();
  private readonly insertedValueHashes=new WeakMap<Page,Set<string>>();
  private valueHash(value:string):string {return createHash("sha256").update(normalizedTextKey(value)).digest("hex");}
  private observedHashes(page:Page,values:readonly string[]):Set<string> {
    const hashes=new Set<string>();
    for(const value of values){try{assertPublicReadInput(value,"G4_SOURCE_TERM");}catch{continue;}const key=this.valueHash(value);if(!this.insertedValueHashes.get(page)?.has(key))hashes.add(key);}
    return hashes;
  }
  clearObservedPageValues(page:Page):void {this.observedPageValues.delete(page);}
  observePageText(page:Page,text:string):void {this.observedPageValues.set(page,{text:this.observedHashes(page,[text,...text.split(/\r?\n/)]),controls:new Set()});}
  observePageControls(page:Page,controls:readonly BrowserPageControl[]):void {
    const previous=this.observedPageValues.get(page)??{text:new Set<string>(),controls:new Set<string>()};
    const values=controls.flatMap(control=>[control.label,...(typeof control.value==="string"?[control.value]:[]),...(control.options??[]).flatMap(option=>[option.label,option.value])]);
    previous.controls=this.observedHashes(page,values);this.observedPageValues.set(page,previous);
  }
  observedPageValueHashes(page:Page):ReadonlySet<string> {const values=this.observedPageValues.get(page);return new Set([...(values?.text??[]),...(values?.controls??[])].filter(key=>!this.insertedValueHashes.get(page)?.has(key)));}
  private readonly readGenerations=new WeakMap<Page,number>();
  private readonly readInputs = new WeakMap<Page, string[]>();
  private readonly pendingInsertions = new WeakMap<Page, Promise<void>>();
  beginReadScope(page:Page):void { this.readInputs.delete(page);this.clearObservedPageValues(page);this.readGenerations.set(page,(this.readGenerations.get(page)??0)+1); }
  async authoritativeInputs(page:Page):Promise<readonly string[]> {
    await this.pendingInsertions.get(page);
    // Never evaluate page JS while a document request is paused. Authority
    // is owned by this read, and is retired by beginReadScope, not by a route.
    return this.readInputs.get(page)??[];
  }

  attach(page: Page, session: CDPSession, frameId: string): void {
    this.sessions.set(page, { session, frameId });
    session.on("Runtime.bindingCalled", event => {
      const world = this.documents.get(page);
      if (!world?.observed || event.name !== world.binding || event.executionContextId !== world.contextId) return;
      let record: FormRecord | { documentId: string; reset: true };
      try { record = JSON.parse(event.payload) as typeof record; } catch { return; }
      if (!record || record.documentId !== world.documentId) return;
      if ("reset" in record) this.clearRecords(world);
      else if (world.records.length < maxPendingFormRecords) world.records.push(record);
      else world.overflow = true;
      for (const wake of world.changed) wake();
    });
  }

  documentChanged(page: Page): void {
    this.clearObservedPageValues(page);
    const world = this.documents.get(page);
    if (!world) return;
    this.documents.delete(page);
    for (const wake of world.changed) wake();
    // Context-scoped bindings cannot be called in future documents.
    const session = this.sessions.get(page)?.session;
    void session?.send("Runtime.removeBinding", { name: world.binding }).catch(() => {});
  }

  documentId(page: Page): string | undefined { return this.documents.get(page)?.documentId; }

  private async createWorld(page: Page): Promise<FormWorld> {
    const attached = this.sessions.get(page);
    if (!attached) throw new Error("Form evidence requires the guarded Chromium page");
    const { session, frameId } = attached;
    const documentId = randomUUID();
    const binding = bindingPrefix + documentId.replaceAll("-", "");
    const { executionContextId: contextId } = await session.send("Page.createIsolatedWorld", { frameId, worldName: binding });
    await session.send("Runtime.addBinding", { name: binding, executionContextId: contextId });
    const installed = await session.send("Runtime.evaluate", {
      contextId, expression: "(() => { const __name = value => value; return (" + createFormEvidenceController.toString()
        + ")(" + JSON.stringify(binding) + "," + JSON.stringify(documentId) + "); })()",
    });
    if (!installed.result.objectId || installed.exceptionDetails) throw new Error("Could not install form evidence");
    const world: FormWorld = { contextId, documentId, binding, controller: installed.result.objectId, observed: false, records: [], overflow: false, changed: new Set() };
    this.documents.set(page, world);
    return world;
  }

  async observe(page: Page): Promise<void> {
    await this.observeDocument(page, "function(){return this.observe()}");
  }

  /** Capture the DOM and refresh form credentials in the same trusted world. */
  async observeWithSnapshot(page: Page): Promise<PlaywrightPageSample> {
    return await this.observeDocument(page, "function(){return this.observe() ? (" + capturePageSource + ")(document.body) : false}") as PlaywrightPageSample;
  }

  private async observeDocument(page: Page, operation: string): Promise<unknown> {
    const world = this.documents.get(page) ?? await this.createWorld(page);
    const observed = await this.call(page, world, operation);
    if (observed === false) {
      this.documentChanged(page);
      return this.observeDocument(page, operation);
    }
    this.clearRecords(world);
    world.observed = true;
    return observed;
  }

  private async call(page: Page, world: FormWorld, functionDeclaration: string,
    args: Array<{ objectId: string } | { value: string }> = []): Promise<unknown> {
    const result = await this.sessions.get(page)!.session.send("Runtime.callFunctionOn", {
      objectId: world.controller, functionDeclaration, arguments: args, returnByValue: true,
    });
    if (result.exceptionDetails || this.documents.get(page) !== world) throw new Error("Form evidence document is no longer active");
    return result.result.value;
  }

  private async withNode(page: Page, world: FormWorld, element: ElementHandle,
    use: (node: { objectId: string }) => Promise<unknown>): Promise<void> {
    // Playwright runs its dispatcher in-process for launch and connectOverCDP.
    // Ask the handle's owning CDP session for the native node identity, then
    // resolve that same node in our isolated world. No page-visible marker.
    type ChromiumHandle = { _objectId?: string; _context: { delegate: { _client: CDPSession } } };
    const client = element as unknown as { _connection: { toImpl(value: ElementHandle): ChromiumHandle } };
    const backend = client._connection.toImpl(element);
    if (!backend._objectId) throw new Error("Could not identify the observed form control");
    const { node } = await backend._context.delegate._client.send("DOM.describeNode", { objectId: backend._objectId });
    const session = this.sessions.get(page)!.session;
    const { object } = await session.send("DOM.resolveNode", { backendNodeId: node.backendNodeId, executionContextId: world.contextId });
    if (!object.objectId) throw new Error("Could not bind the observed form control");
    try { await use({ objectId: object.objectId }); }
    finally { void session.send("Runtime.releaseObject", { objectId: object.objectId }).catch(() => {}); }
  }

  async fill(page: Page, element: ElementHandle, value: string, source: BrowserPublicInputSource, perform: () => Promise<void>): Promise<void> {
    assertPublicReadInput(value, source);
    const world = this.documents.get(page);
    if (!world?.observed) throw new Error("Public read input document was not observed");
    const generation = this.readGenerations.get(page) ?? 0;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    this.pendingInsertions.set(page, pending);
    try {
      await this.withNode(page, world, element, async node => {
        await perform();
        await this.call(page, world, "function(node,value,source){return this.approve(node,value,source)}", [node, { value }, { value: source }]);
      });
      const hashes = this.insertedValueHashes.get(page) ?? new Set<string>();
      hashes.add(this.valueHash(value));
      this.insertedValueHashes.set(page, hashes);
      if (generation === (this.readGenerations.get(page) ?? 0)) this.readInputs.set(page, [...this.readInputs.get(page) ?? [], value]);
    } finally {
      release();
      if (this.pendingInsertions.get(page) === pending) this.pendingInsertions.delete(page);
    }
  }

  async beforeClick(page: Page, element: ElementHandle): Promise<void> {
    const world = this.documents.get(page);
    if (!world?.observed) return;
    this.clearRecords(world);
    await this.withNode(page, world, element, node => this.call(page, world, "function(node){return this.prepareClick(node)}", [node]));
  }

  private clearRecords(world: FormWorld): void {
    world.records.length = 0;
    world.overflow = false;
  }

  private recordsFor(world: FormWorld, requested: URL, targetMatches: (record: FormRecord) => boolean):
    { evidence?: ObservedGetFormSubmission } | undefined {
    if (world.overflow) return {};
    const candidates = world.records.filter(record => {
      if (!targetMatches(record)) return false;
      if (!record.admitted) return record.actionOrigin === requested.origin && record.actionPathname === requested.pathname;
      const action = new URL(record.action);
      return action.origin === requested.origin && action.pathname === requested.pathname && !action.username && !action.password;
    });
    if (!candidates.length) return undefined;
    world.records = world.records.filter(record => !candidates.includes(record));
    const expected = normalizedEntries(requested.searchParams);
    const matches = candidates.filter(record => record.admitted && normalizedEntries(record.entries) === expected);
    const match = matches[0];
    if (candidates.some(record => !record.admitted) || matches.length !== 1 || !match?.admitted) return {};
    const evidence: ObservedGetFormSubmission = { documentOrigin: requested.origin, actionOrigin: requested.origin, actionPathname: requested.pathname,
      fields: match.entries.map(([key, value]) => ({ key, valueSha256: createHash("sha256").update(value).digest("hex"),
        source: match.inserted.find(entry => entry.key === key && entry.value === value)?.source ?? "PAGE" })) };
    return { evidence };
  }

  popupSubmission(page: Page, documentId: string | undefined, requested: URL, windowName: string): { evidence?: ObservedGetFormSubmission } | undefined {
    const world = this.documents.get(page);
    if (!world?.observed || world.documentId !== documentId || new URL(page.url()).origin !== requested.origin) return undefined;
    return this.recordsFor(world, requested, record => record.nativeSubmit
      && (record.target === "_blank" && !windowName || record.target === windowName && !["", "_self", "_top", "_parent"].includes(windowName)));
  }

  async submission(page: Page, requested: URL, signal: AbortSignal): Promise<ObservedGetFormSubmission | undefined> {
    const world = this.documents.get(page);
    if (!world?.observed || new URL(page.url()).origin !== requested.origin) return undefined;
    const result = await new Promise<{ evidence?: ObservedGetFormSubmission } | undefined>(resolve => {
      const check = () => {
        const result = this.recordsFor(world, requested, record => !record.nativeSubmit || ["", "_self", "_top", "_parent"].includes(record.target));
        if (!result && !signal.aborted && this.documents.get(page) === world) return;
        world.changed.delete(check);
        signal.removeEventListener("abort", check);
        resolve(signal.aborted || this.documents.get(page) !== world ? undefined : result);
      };
      world.changed.add(check);
      signal.addEventListener("abort", check, { once: true });
      check();
    });
    try { formEvidence.publish({ stage: "SUBMISSION_RECEIPT", receipt: result?.evidence ?? null, monotonicMs: performance.now() }); }
    catch { /* Diagnostics are not admission authority. */ }
    return result?.evidence;
  }
}
