import { isSensitiveGenericReadUrl, isSensitiveWorkflowUrl } from "./browser-read-policy.js";
import {observeNodeRead} from './playwright-node-read-progress.js';
import {PlaywrightEntryNavigation} from "./playwright-entry-navigation.js";
import {createHash} from "node:crypto";
import {normalizedTextKey} from "../../core/text-key.js";
import {observeQueryValues,type BrowserQueryValueObservation} from "./browser-query-values.js";
import { BrowserRuntimeError, browserTransportError, type BrowserSubmitStage, type BrowserTransportError } from "./browser-runtime-errors.js";
import {isBrowserReadPathProhibited, requiresReviewedBrowserRead} from "./browser-read-policy.js";
import { traceFormEvidence, PlaywrightObservedGetForms, type ObservedGetFormSubmission } from "./playwright-observed-get-forms.js";
import type { BrowserContext, CDPSession, Page, Request, Route } from "playwright-core";

import type { BrowserReadBoundary, BrowserDynamicReadReceipt, BrowserReadTransportProfile, BrowserReadCorsPreflightObservation, BrowserReadNetworkObservation, BrowserReadResourceTypeObservation, BrowserReadNetworkPolicy, BrowserReadNetworkRequestRule } from "./browser-runtime.js";

type NetworkDiagnosticCode = "BLOCKED_ENDPOINT" | "BLOCKED_FIELDS" | "BLOCKED_METHOD" | "BLOCKED_REDIRECT" | "READ_REQUEST_FAILED" | "READ_TIMEOUT" | "RESOURCE_POLICY_BLOCKED";
type NetworkDiagnostic = { code: NetworkDiagnosticCode; origin: string; pathname: string; method: string; resourceType: string; queryKeys: string[]; error?: BrowserTransportError };

type SubmitOutcome = { stage?: BrowserSubmitStage; retired?: boolean };
type FormChain = {
  page: Page;
  startedAt: number;
  budgetMs: number;
  deadlineAt: number;
  clickId?: number;
  stage: BrowserSubmitStage;
  settlement: Promise<SubmitOutcome>;
  resolve: (outcome: SubmitOutcome) => void;
  outcome?: SubmitOutcome;
  expireRedirect?: () => void;
};
type FormLoad = { chain: FormChain; terminal: boolean };
type FormAdmission = { evidence: ObservedGetFormSubmission; chain: FormChain; load?: FormLoad };
type RedirectChain = { hops: number; started: number; form?: FormChain };
type SubmitClick = { id: number; active: boolean; form?: FormChain };

function submitTimeout(stage: BrowserSubmitStage): BrowserRuntimeError {
  const detail: BrowserTransportError = {
    name: "TimeoutError", message: "The guarded form document did not settle in time",
    timeout: true, clickPhase: "AFTER_DISPATCH", submitStage: stage,
  };
  return new BrowserRuntimeError("BROWSER_TIMEOUT", "Guarded form navigation timed out", detail);
}

function requestKey(value: string): string {
  const url = new URL(value);
  url.hash = "";
  return url.toString();
}

function matchesPath(rule: BrowserReadNetworkRequestRule, url: URL): boolean {
  if (rule.pathname !== undefined) return url.pathname === rule.pathname;
  if (rule.pathnamePattern !== undefined) {
    if (!rule.pathnamePattern.startsWith("^") || !rule.pathnamePattern.endsWith("$")) return false;
    return new RegExp(rule.pathnamePattern).test(url.pathname);
  }
  return Boolean(rule.pathnamePrefix && url.pathname.startsWith(rule.pathnamePrefix));
}

// fetch and XHR are the same page-script class; static/document/Other remain distinct.
function resourceTypeMatches(rule: BrowserReadNetworkRequestRule, type: string): boolean {
  return rule.resourceTypes.includes(type as never)
    || ["fetch", "xhr"].includes(type) && rule.resourceTypes.some(value => ["fetch", "xhr"].includes(value));
}

/** The observable endpoint/method/query projection, before a future POST body exists. */
function matchesReadProjection(rule: BrowserReadNetworkRequestRule, url: URL, method: string, resourceType: string): boolean {
  if (url.origin !== rule.origin || !matchesPath(rule, url)) return false;
  if (!resourceTypeMatches(rule, resourceType)) return false;
  if (!(rule.methods ?? ["GET", "HEAD"]).includes(method as "GET" | "HEAD" | "POST")) return false;
  const actual = [...url.searchParams.keys()];
  if (rule.queryKeyRules) {
    const required = new Set(rule.queryKeyRules.required);
    const allowed = new Set(rule.queryKeyRules.allowed ?? []);
    const repeatable = new Set(rule.queryKeyRules.repeatable ?? []);
    const patterns = (rule.queryKeyRules.allowedPatterns ?? []).map(value => new RegExp(value));
    const counts = new Map<string, number>();
    for (const key of actual) counts.set(key, (counts.get(key) ?? 0) + 1);
    if ([...required].some(key => !counts.has(key))) return false;
    if (actual.some(key => !required.has(key) && !allowed.has(key) && !repeatable.has(key) && !patterns.some(pattern => pattern.test(key)))) return false;
    if ([...counts].some(([key, count]) => count > 1 && !repeatable.has(key))) return false;
  } else {
    const expected = [...(rule.queryKeys ?? [])].sort();
    const sorted = [...actual].sort();
    if (sorted.length !== expected.length || !sorted.every((key, index) => key === expected[index])) return false;
  }
  return true;
}

function matchesQueryValues(rule:BrowserReadNetworkRequestRule,url:URL,fields:readonly BrowserQueryValueObservation[]):boolean {
  if(!rule.queryValueClasses&&!rule.queryValuePatterns)return true;
  if(fields.length!==[...url.searchParams].length || fields.some(field=>field.valueClass==="SENSITIVE_FORMAT"))return false;
  return fields.every(field=>{
    const classes=rule.queryValueClasses?.[field.queryKey];
    if(classes&&!classes.includes(field.valueClass==="PAGE_OBSERVED_VALUE"?"OTHER":field.valueClass))return false;
    const pattern=rule.queryValuePatterns?.[field.queryKey];
    return pattern===undefined || pattern.startsWith("^")&&pattern.endsWith("$")&&url.searchParams.getAll(field.queryKey).every(value=>new RegExp(pattern).test(value));
  });
}
async function allows(rule: BrowserReadNetworkRequestRule, request: Pick<Request, "headerValue" | "postData">, url: URL, method: string, resourceType: string, fields:readonly BrowserQueryValueObservation[]): Promise<boolean> {
  if (!matchesReadProjection(rule, url, method, resourceType) || !matchesQueryValues(rule,url,fields)) return false;
  if (method !== "POST") return true;
  if (!rule.bodyFields || !/application\/json/i.test(await request.headerValue("content-type") ?? "")) return false;
  try {
    const body = JSON.parse(request.postData() ?? "") as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) return false;
    const fields = body as Record<string, unknown>;
    const keys = Object.keys(fields).sort();
    const expected = Object.keys(rule.bodyFields).sort();
    return keys.length === expected.length && keys.every((key, index) => key === expected[index]
      && typeof fields[key] === rule.bodyFields![key] && fields[key] !== null && !Array.isArray(fields[key]));
  } catch { return false; }
}

function matchesEndpoint(rule: BrowserReadNetworkRequestRule, url: URL, resourceType: string): boolean {
  return url.origin === rule.origin
    && matchesPath(rule, url)
    && resourceTypeMatches(rule, resourceType);
}

/**
 * Ordinary routes guard the initial request. A second CDP Fetch interceptor
 * pauses native redirect requests before dispatch; Chromium retains URL,
 * relative-resource, method and cookie semantics instead of flattening a chain.
 */
export class PlaywrightReadNetworkGuard {
  readonly forms = new PlaywrightObservedGetForms();
  private readonly entries=new WeakMap<Page,PlaywrightEntryNavigation>();
  private readonly documentAttemptTimeouts=new WeakMap<Page,number>();
  private readonly abortedForEntry=new WeakSet<Request>();
  private readonly nodeTransports=new Map<Request,AbortController>();
  entryNavigationEvents(page:Page) {return this.entries.get(page)?.events??[];}
  entryInteraction(page:Page):void {this.entries.get(page)?.interaction();}
  async navigateEntry(page:Page,url:string,options:{waitUntil?:"domcontentloaded"|"load";timeoutMs?:number},initialAction?:(timeoutMs:number)=>Promise<void>):Promise<void> {
    const entry=this.entries.get(page);
    if(entry)try{await entry.navigate(url,options,initialAction);}finally{this.documentAttemptTimeouts.delete(page);}
    else if(initialAction)await initialAction(options.timeoutMs??5_000);
    else await page.goto(url,{waitUntil:options.waitUntil??"domcontentloaded",...(options.timeoutMs===undefined?{}:{timeout:options.timeoutMs})});
  }
  private abortEntryTransports(page:Page):void {
    for(const request of this.pending.keys()){
      try{if(request.frame().page()!==page)continue;}catch{continue;}
      this.abortedForEntry.add(request);this.nodeTransports.get(request)?.abort();
    }
  }

  private readonly queryObservations=new WeakMap<URL,BrowserQueryValueObservation[]>();
  private readonly requestQueryObservations=new WeakMap<Request,BrowserQueryValueObservation[]>();
  private recordNativeFailure(request:Request,error:unknown):void {
    const url=new URL(request.url()),observed=this.requestQueryObservations.get(request);
    if(observed)this.queryObservations.set(url,observed);
    this.blocked("READ_REQUEST_FAILED",url,request.method(),request.resourceType(),error);
  }
  private async inspectQuery(url:URL,page:Page|undefined):Promise<void> {
    const inputs=url.search&&page?await this.forms.authoritativeInputs(page):[];
    this.queryObservations.set(url,observeQueryValues(url,inputs,page?this.forms.observedPageValueHashes(page):new Set()));
  }
  private queryMetadata(url:URL) {return {queryValues:this.queryObservations.get(url)??observeQueryValues(url,[])};}

  private readonly formAdmissions = new WeakMap<Page, Map<string, FormAdmission>>();
  private readonly popupForms = new Map<string, { chain: FormChain; documentId?: string; windowName: string;
    click?: SubmitClick; match?: { evidence?: ObservedGetFormSubmission } }>();
  private readonly preparedPopups = new WeakSet<Page>();
  private readonly blockedPopupForms = new WeakMap<Page, string>();
  private readonly submitClicks = new WeakMap<Page, SubmitClick>();
  private nextSubmitClick = 0;
  private closingForDocumentTimeout = false;

  beginClickSubmitObservation(page: Page): number {
    const id = ++this.nextSubmitClick;
    this.submitClicks.set(page, { id, active: true });
    return id;
  }

  endClickSubmitObservation(page: Page, clickId: number): void {
    const click = this.submitClicks.get(page);
    if (click?.id === clickId) click.active = false;
  }

  lastSubmitFailureStage(page: Page): BrowserSubmitStage | undefined {
    return this.submitClicks.get(page)?.form?.outcome?.stage;
  }

  lastSubmitStage(page: Page, clickId: number): BrowserSubmitStage | undefined {
    const click = this.submitClicks.get(page);
    if (click?.id !== clickId) return undefined;
    return click.form?.outcome?.stage ?? click.form?.stage ?? "PRE_FORM_EVENT";
  }

  submitContextRetired(): boolean { return this.closingForDocumentTimeout; }

  clickSubmitTimeoutError(page: Page, clickId: number): BrowserRuntimeError | undefined {
    const click = this.submitClicks.get(page);
    return click?.id === clickId && click.form?.outcome?.retired ? submitTimeout("REDIRECT_WAIT") : undefined;
  }

  async awaitClickSubmitSettlement(page: Page, clickId: number, remainingMs: number): Promise<void> {
    const click = this.submitClicks.get(page);
    const chain = click?.id === clickId ? click.form : undefined;
    if (chain?.clickId !== clickId) return;
    const formRemainingMs = chain.deadlineAt - Date.now();
    const formExpiresFirst = formRemainingMs <= remainingMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const outcome = chain.outcome ?? await Promise.race([chain.settlement, new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), Math.max(0, Math.min(remainingMs, formRemainingMs)));
      })]);
      if (!outcome) {
        if (formExpiresFirst) chain.expireRedirect?.();
        this.settleForm(chain, { stage: chain.stage });
        throw submitTimeout(chain.outcome?.stage ?? chain.stage);
      }
      if (outcome.retired) throw submitTimeout("REDIRECT_WAIT");
    } finally { clearTimeout(timer); }
  }

  private formChain(page: Page, attachClick: boolean): FormChain {
    const startedAt = Date.now();
    const budgetMs = Math.min(10_000, this.requestTimeoutMs);
    let resolve!: FormChain["resolve"];
    const settlement = new Promise<SubmitOutcome>(done => { resolve = done; });
    const chain: FormChain = { page, startedAt, budgetMs, deadlineAt: startedAt + budgetMs, stage: "FORM_EVIDENCE_WAIT", settlement, resolve };
    if (attachClick) this.attachFormToClick(chain, this.submitClicks.get(page));
    return chain;
  }

  private attachFormToClick(chain: FormChain, click: SubmitClick | undefined): void {
    if (!click?.active || click.form || this.submitClicks.get(chain.page) !== click) return;
    chain.clickId = click.id;
    click.form = chain;
  }

  private settleForm(chain: FormChain | undefined, outcome: SubmitOutcome = {}): void {
    if (!chain || chain.outcome) return;
    chain.outcome = outcome;
    delete chain.expireRedirect;
    chain.resolve(outcome);
  }

  /** The evidence cap is independent of the timeout inherited by prepared documents. */
  private async readFormEvidence<T>(chain: FormChain, read: (signal: AbortSignal) => Promise<T>, fallback: T): Promise<T> {
    const waiter = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([read(waiter.signal).catch(() => fallback), new Promise<T>(resolve => {
        timer = setTimeout(() => {
          this.settleForm(chain, { stage: "FORM_EVIDENCE_TIMEOUT" });
          resolve(fallback);
        }, Math.max(0, Math.min(this.defaultRequestTimeoutMs, chain.deadlineAt - Date.now())));
      })]);
    } finally { clearTimeout(timer); waiter.abort(); }
  }

  private observedSubmission(page: Page, url: URL, chain: FormChain): Promise<ObservedGetFormSubmission | undefined> {
    return this.readFormEvidence(chain, signal => this.forms.submission(page, url, signal), undefined);
  }

  private context?: BrowserContext;
  private readonly nativeRequests = new WeakSet<Request>();
  private readonly nativeTimers = new WeakMap<Request, ReturnType<typeof setTimeout>>();
  private readonly recordingTasks = new Set<Promise<void>>();
  /** Records are observational and never confer network permission. */
  async flushRecordedResponses(): Promise<void> { await Promise.allSettled([...this.recordingTasks]); }
  private nativeRequest(request: Request): boolean {
    // The strict static profile records its ordinary native leg here; native
    // redirect legs retain the existing CDP body-capture path below.
    if(this.admittedGetTransport==="REVIEWED_STATIC_BROWSER")return this.nativeRequests.has(request);
    for (let current: Request | null = request, hops = 0; current && hops < 11; current = current.redirectedFrom(), hops++) {
      if (this.nativeRequests.has(current)) return true;
    }
    return false;
  }
  private captureNativeResponse(response: import("playwright-core").Response): void {
    if (!this.recordResponse || !this.nativeRequest(response.request())) return;
    const task = (async () => {
      const request = response.request(), url = new URL(response.url()), method = request.method(), type = request.resourceType();
      const headers = response.headers(), status = response.status();
      const location = headers.location ? new URL(headers.location, url) : undefined;
      const allowedLocation = location && await this.admitsRedirectRequest(location, request, method, type);
      let body:Uint8Array;
      try{body=method === "HEAD" || status === 204 || status === 304 || status >= 300 && status < 400 ? new Uint8Array() : await response.body();}
      catch(error){if(this.abortedForEntry.has(request))return;throw error;}
      await this.recordResponse!({ url: url.toString(), method, resourceType: type, status, contentType: headers["content-type"] ?? "", body,
        ...(allowedLocation ? { redirectLocation: location!.toString() } : {}) });
    })();
    this.recordingTasks.add(task);
    void task.catch(error => {
      if (!this.context?.pages().some(page => !page.isClosed())) return;
      const request = response.request();
      this.recordNativeFailure(request,error);
      void this.context?.close().catch(() => {});
    }).finally(() => this.recordingTasks.delete(task));
  }
  private pageSequence=0;
  private readSequence=0;
  private requestSequence=0;
  private readonly pageIds=new WeakMap<Page,string>();
  private readonly readScopes=new WeakMap<Page,string>();
  private readonly dynamicReads=new WeakMap<Request,{observation:BrowserReadNetworkObservation;receipt:Omit<BrowserDynamicReadReceipt,"completedAt"|"status">;status?:number}>();
  pageId(page:Page):string { let id=this.pageIds.get(page);if(!id){id=`page:${++this.pageSequence}`;this.pageIds.set(page,id);}return id; }
  beginReadScope(page:Page):void {this.forms.beginReadScope(page);this.readScopes.set(page,`read:${++this.readSequence}`);}
  readBoundary(page:Page):BrowserReadBoundary|undefined {const readScopeId=this.readScopes.get(page);return readScopeId?{readScopeId,pageId:this.pageId(page),requestSequence:this.requestSequence}:undefined;}
  private readonly pending = new Map<Request, number>();
  private readonly admittedReads = new WeakMap<Request, BrowserReadNetworkObservation>();
  private activityRevision = 0;
  settlementActivity(): { pending: number; revision: number; pendingByType: Record<string, number>; oldestPendingMs: number } {
    let pending = 0, oldestPendingMs = 0;
    const pendingByType: Record<string, number> = {};
    for (const [request, started] of this.pending) {
      const age = Date.now() - started, type = request.resourceType();
      pendingByType[type] = (pendingByType[type] ?? 0) + 1;
      oldestPendingMs = Math.max(oldestPendingMs, age);
      if (["document", "xhr", "fetch"].includes(type) && age < 3_000) pending++;
    }
    return { pending, revision: this.activityRevision, pendingByType, oldestPendingMs };
  }
  private readonly documents = new Set<string>();
  private readonly genericOrigins = new Set<string>();
  private readonly diagnostics: NetworkDiagnostic[] = [];
  private readonly requests: BrowserReadNetworkObservation[] = [];
  // CDP and Playwright facts are separate observations, never paired by URL/order.
  private readonly resourceTypes: BrowserReadResourceTypeObservation[] = [];
  private requestTimeoutMs: number;
  private readonly redirectSessions = new WeakMap<Page, Promise<void>>();
  private readonly redirectReady = new WeakSet<Page>();
  private readonly expectedRedirectTargets = new Map<string, RedirectChain>();
  private readonly expectedFormRedirectTargets = new WeakMap<Page, Map<string, RedirectChain>>();

  private expectRedirect(key: string, chain: RedirectChain, formPage?: Page): void {
    if (!chain.form || !formPage) {
      this.expectedRedirectTargets.set(key, chain);
      return;
    }
    const targets = this.expectedFormRedirectTargets.get(formPage) ?? new Map<string, RedirectChain>();
    targets.set(key, chain);
    this.expectedFormRedirectTargets.set(formPage, targets);
  }
  private readonly popupBootstraps = new Set<string>();
  private readonly redirectTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(private readonly policy: BrowserReadNetworkPolicy, private readonly defaultRequestTimeoutMs = 5_000, private readonly recordResponse?: (response: { url: string; method: string; resourceType: string; status: number; contentType: string; body: Uint8Array; redirectLocation?: string }) => Promise<void> | void, private readonly admittedGetTransport: BrowserReadTransportProfile = "NODE_FETCH", private readonly onResponseHeaders?: Parameters<import("./browser-runtime.js").BrowserRuntime["openSession"]>[0]["onResponseHeaders"]) { this.requestTimeoutMs = defaultRequestTimeoutMs; }

  async install(context: BrowserContext, options: { replay?: boolean } = {}): Promise<void> {
    this.context = context;
    context.on?.("response", response => {
      if (!this.onResponseHeaders) return;
      const request = response.request();
      const resourceType = request.resourceType();
      const status = response.status();
      let mainDocument = false;
      try {
        mainDocument = resourceType === "document" && request.frame() === request.frame().page().mainFrame();
      } catch { /* Detached frames cannot supply document progress. */ }
      this.onResponseHeaders({
        url: response.url(), resourceType, status, mainDocument, method: request.method(),
        ...(status === 429 ? { retryAfter: response.headers()["retry-after"]?.slice(0, 128) } : {}),
      });
    });
    context.on?.("response",response=>{const current=this.dynamicReads.get(response.request());if(current)current.status=response.status();try{this.entries.get(response.request().frame().page())?.responseStatus(response.status());}catch{/* worker without an owning frame */}});
    context.on?.("requestfinished",request=>{const current=this.dynamicReads.get(request);if(current?.status===200)current.observation.dynamicRead={...current.receipt,status:current.status,completedAt:Date.now()};this.dynamicReads.delete(request);});
    context.on?.("requestfailed",request=>{this.dynamicReads.delete(request);});
    if (this.admittedGetTransport !== "NODE_FETCH" && !options.replay) {
      context.on("response", response => this.captureNativeResponse(response));
      context.on("requestfinished", request => {
        const timer = this.nativeTimers.get(request); if (timer) { clearTimeout(timer); this.redirectTimers.delete(timer); }
      });
      context.on("requestfailed", request => {
        const timer = this.nativeTimers.get(request); if (timer) { clearTimeout(timer); this.redirectTimers.delete(timer); }
        if (this.nativeRequest(request) && request.failure()) this.recordNativeFailure(request,new Error(request.failure()!.errorText));
      });
    }
    context.on?.("close", () => { for (const timer of this.redirectTimers) clearTimeout(timer); this.redirectTimers.clear(); });
    context.on?.("page", page => {
      const bootstrap = this.popupBootstraps.delete(requestKey(page.url()));
      const url = page.url();
      void this.preparePopupForm(page, url).then(() => this.preparePage(context, page, options.replay === true))
        .then(async () => { if (bootstrap) await page.goto(url, { timeout: this.requestTimeoutMs }).catch(() => {}); })
        .catch(() => context.close().catch(() => {}));
    });
    context.on?.("request", request => { this.pending.set(request, Date.now()); if (["document", "xhr", "fetch"].includes(request.resourceType())) this.activityRevision++; });
    const finished = (request: Request) => { if (this.pending.delete(request) && ["document", "xhr", "fetch"].includes(request.resourceType())) this.activityRevision++; };
    context.on?.("requestfinished", finished);
    context.on?.("requestfailed", finished);
    await context.routeWebSocket("**/*", socket => socket.close());
    await context.route("**/*", async route => {
      const request = route.request();
      let page: Page;
      try { page = request.frame().page(); } catch {
        // Chromium may pause a popup before Playwright exposes its Frame/Page.
        // Commit an empty local bootstrap, never a source response, so its page
        // can be protected before the original GET is issued exactly once.
        if (request.isNavigationRequest() && request.method() === "GET") {
          if (!await this.preparePopupForm(undefined, request.url())) {
            this.blocked("BLOCKED_FIELDS", new URL(request.url()), request.method(), request.resourceType());
            await route.abort("blockedbyclient"); return;
          }
          this.popupBootstraps.add(requestKey(request.url()));
          await route.fulfill({ status: 200, contentType: "text/html", body: '<body aria-busy="true"></body>' });
        } else await route.abort("blockedbyclient");
        return;
      }
      const ready = this.redirectReady.has(page);
      if (!await this.preparePopupForm(page, request.url())) {
        this.blocked("BLOCKED_FIELDS", new URL(request.url()), request.method(), request.resourceType());
        await route.abort("blockedbyclient"); return;
      }
      await this.installRedirectProtection(context, page, options.replay === true);
      if (!ready) {
        // A popup's first loader can exist before a page CDP session. Abort it
        // before dispatch, then start a fresh guarded loader. Explicit runtime
        // pages are prepared before navigation and never take this branch.
        await route.abort("blockedbyclient");
        if (request.isNavigationRequest() && request.method() === "GET") {
          void request.frame().goto(request.url(), { timeout: this.requestTimeoutMs }).catch(() => {});
        }
        return;
      }
      await this.handle(route, options.replay === true);
    });
    for (const page of context.pages()) await this.preparePage(context, page, options.replay === true);
  }

  async preparePage(context: BrowserContext, page: Page, replay = false): Promise<void> {
    return this.installRedirectProtection(context, page, replay);
  }

  private async preparePopupForm(page: Page | undefined, value: string): Promise<boolean> {
    if (page && this.preparedPopups.has(page)) return this.blockedPopupForms.get(page) !== requestKey(value);
    const pending = this.popupForms.get(requestKey(value));
    if (!pending) return true;
    const { chain, documentId, windowName } = pending;
    if (page && await page.opener() !== chain.page) return true;
    const sameDocument = this.forms.documentId(chain.page) === documentId;
    // Chromium emits the binding on the opener before it opens the target. A
    // request without an exposed Page can only bootstrap locally. Check again
    // when the child is available, without an evaluation or wait for links.
    const match = sameDocument ? pending.match ?? this.forms.popupSubmission(chain.page, documentId, new URL(value), windowName) : pending.match ? {} : undefined;
    if (match) {
      pending.match = match;
      this.attachFormToClick(chain, pending.click);
    }
    if (page) {
      this.preparedPopups.add(page);
      this.popupForms.delete(requestKey(value));
    }
    if (!match) return true; // Ordinary link/window navigation keeps its old policy.
    if (!match.evidence) {
      this.settleForm(chain, { stage: "FORM_EVIDENCE_BLOCKED" });
      if (page) this.blockedPopupForms.set(page, requestKey(value));
      return false;
    }
    if (page) {
      const receipts = this.formAdmissions.get(page) ?? new Map();
      receipts.set(requestKey(value), { evidence: match.evidence, chain });
      this.formAdmissions.set(page, receipts);
    }
    return true;
  }

  private async installRedirectProtection(context: BrowserContext, page: Page, replay: boolean): Promise<void> {
    const existing = this.redirectSessions.get(page);
    if (existing) return existing;
    const installing = this.attachRedirectProtection(context, page, replay).then(() => { this.redirectReady.add(page); });
    this.redirectSessions.set(page, installing);
    return installing;
  }

  private async attachRedirectProtection(context: BrowserContext, page: Page, replay: boolean): Promise<void> {
    const session = await context.newCDPSession(page);
    await session.send("Page.enable");
    const rootFrameId = (await session.send("Page.getFrameTree")).frameTree.frame.id;
    this.forms.attach(page, session, rootFrameId);
    await session.send("Runtime.enable");
    const entry=!replay
      ?new PlaywrightEntryNavigation(page,session,()=>this.abortEntryTransports(page),(url,remaining)=>this.prepareNavigation(url,remaining),timeout=>{this.documentAttemptTimeouts.set(page,timeout);}):undefined;
    if(entry)this.entries.set(page,entry);
    session.on("Page.frameNavigated", event => {
      if (event.frame.id !== rootFrameId) return;
      this.forms.documentChanged(page);
      const form = this.submitClicks.get(page)?.form;
      if (form?.stage === "ROUTE_FULFILL") form.stage = "COMMIT_WAIT";
    });
    session.on("Page.windowOpen", event => {
      const chain = this.formChain(page, false);
      const click = this.submitClicks.get(page);
      const documentId = this.forms.documentId(page);
      this.popupForms.set(requestKey(event.url), { chain, windowName: event.windowName,
        ...(documentId ? { documentId } : {}), ...(click ? { click } : {}) });
    });
    // Child targets (OOPIFs and dedicated workers) have their own CDP sessions.
    // Keep them paused until the same interception is installed. This private
    // wire adapter only transports CDP; it never makes an admission decision.
    type Send = CDPSession["send"];
    type On = (method: string, handler: (params: any) => void) => void;
    let sequence = 0;
    const configure = async (send: Send, on: On, root = false): Promise<void> => {
      const formNavigations = new Map<string, { evidence: Promise<ObservedGetFormSubmission | undefined>; chain?: FormChain }>();
      const formLoads = new Map<string, FormLoad>();
      on("Page.frameRequestedNavigation", event => {
        if (event.reason !== "formSubmissionGet" && event.reason !== "formSubmissionPost") return;
        const key = `${event.frameId}|${requestKey(event.url)}`;
        // Only the observed active document can own a form receipt. An iframe,
        // popup or unobserved native form cannot borrow a top-page observation.
        const chain = root && event.reason === "formSubmissionGet" && event.frameId === rootFrameId ? this.formChain(page, true) : undefined;
        formNavigations.set(key, chain
          ? { chain, evidence: this.observedSubmission(page, new URL(event.url), chain) }
          : { evidence: Promise.resolve(undefined) });
      });
      // Fetch can label a worker script "Other". Use the same Network type
      // that Playwright's ordinary request boundary uses, keyed by networkId.
      const networkTypes = new Map<string, string>();
      const nativeNetworkTimers = new Map<string, ReturnType<typeof setTimeout>>();
      const finishNative = (id: string) => {
        const timer = nativeNetworkTimers.get(id);
        if (timer) { clearTimeout(timer); this.redirectTimers.delete(timer); nativeNetworkTimers.delete(id); }
      };
      const finishLoad = (id: string, failed: boolean) => {
        networkTypes.delete(id);
        finishNative(id);
        const load = formLoads.get(id);
        if (!load) return;
        formLoads.delete(id);
        if (failed) this.settleForm(load.chain, { stage: load.chain.stage });
        else if (load.terminal) this.settleForm(load.chain);
      };
      on("Network.requestWillBeSent", event => { if (event.type) networkTypes.set(event.requestId, event.type); });
      on("Network.loadingFinished", event => finishLoad(event.requestId, false));
      on("Network.loadingFailed", event => finishLoad(event.requestId, true));
      const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
      const childEvents = new Map<string, Map<string, (params: any) => void>>();
      on("Target.receivedMessageFromTarget", event => {
        const value = JSON.parse(event.message);
        if (value.id !== undefined) {
          const promise = pending.get(value.id); pending.delete(value.id);
          if (value.error) promise?.reject(new Error(value.error.message)); else promise?.resolve(value.result);
        } else childEvents.get(event.sessionId)?.get(value.method)?.(value.params);
      });
      on("Target.attachedToTarget", event => {
        // Page.stopLoading cannot prove termination of a separate target's loaders.
        // Leave such an entry to its original deadline rather than replay it.
        entry?.disallow();
        const handlers = new Map<string, (params: any) => void>(); childEvents.set(event.sessionId, handlers);
        const childSend: Send = (method, params) => new Promise((resolve, reject) => {
          const id = ++sequence; pending.set(id, { resolve, reject });
          void send("Target.sendMessageToTarget", { sessionId: event.sessionId, message: JSON.stringify({ id, method, params: params ?? {} }) }).catch(reject);
        });
        // Dedicated-worker URL loaders use the owner frame's Fetch domain;
        // worker CDP targets themselves do not expose Fetch.enable.
        const setup = event.targetInfo.type === "worker"
          ? Promise.resolve() : configure(childSend, (method, handler) => { handlers.set(method, handler); });
        void setup
          .then(() => childSend("Runtime.runIfWaitingForDebugger"))
          .catch(() => context.close().catch(() => {}));
      });
      const chains = new Map<string, RedirectChain>();
      const redirected = new Map<string, { url: URL; method: string; type: string; timer: ReturnType<typeof setTimeout> }>();
      on("Fetch.requestPaused", event => {
        const process = async () => {
          const url = new URL(event.request.url), method = event.request.method;
          if(!["GET","HEAD","OPTIONS"].includes(method))entry?.disallow();
          await this.inspectQuery(url,page);
          const network = networkTypes.get(event.networkId);
          const type = String(network ?? event.resourceType).toLowerCase();
          const resourceTypeDetails = { selectedFrom: network ? "NETWORK" as const : "FETCH" as const,
            ...(network ? { network } : {}), fetch: String(event.resourceType) };
          this.resourceTypes.push({ origin: url.origin, pathname: url.pathname, method, resourceType: type, resourceTypeDetails });
          const request = { headerValue: async (name: string) => Object.entries(event.request.headers as Record<string, string>).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? null, postData: () => event.request.postData ?? (event.request.hasPostData ? "BODY_UNAVAILABLE" : null) };
          if (event.responseStatusCode !== undefined) {
            const entry = redirected.get(event.requestId);
            if (!entry) { await send("Fetch.continueResponse", { requestId: event.requestId }); return; }
            const chain = chains.get(event.requestId)!;
            const headers: Record<string, string> = Object.fromEntries((event.responseHeaders ?? []).map((h: { name: string; value: string }) => [h.name.toLowerCase(), h.value]));
            const status = event.responseStatusCode as number;
            const location = headers.location ? new URL(headers.location, url) : undefined;
            const intermediate = Boolean(location && [301, 302, 303, 307, 308].includes(status));
            const load = formLoads.get(event.networkId);
            if (load) load.terminal = !intermediate;
            try {
              const nextMethod = status === 303 && method !== "HEAD" || [301, 302].includes(status) && method === "POST" ? "GET" : method;
              const targetAdmitted = method !== "OPTIONS" && location && await this.admitsRedirectRequest(location, request, nextMethod, type);
              const body = this.admittedGetTransport === "BROWSER_GET_HEAD" && ["GET", "HEAD"].includes(method) || !this.recordResponse || status >= 300 && status < 400 || method === "HEAD" || status === 204
                ? new Uint8Array() : await send("Fetch.getResponseBody", { requestId: event.requestId }).then(value => Buffer.from(value.body, value.base64Encoded ? "base64" : "utf8"));
              if (!(this.admittedGetTransport === "BROWSER_GET_HEAD" && ["GET", "HEAD"].includes(method))) await this.recordResponse?.({ url: url.toString(), method, resourceType: type, status, contentType: headers["content-type"] ?? "", body,
                ...(location && targetAdmitted ? { redirectLocation: location.toString() } : {}) });
              if (location && [301, 302, 303, 307, 308].includes(status)) {
                if (!targetAdmitted) {
                  this.blocked("BLOCKED_REDIRECT", location, nextMethod, type);
                  this.settleForm(chain.form, { stage: "REDIRECT_WAIT" });
                  await send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" }); return;
                }
                this.expectRedirect(requestKey(location.toString()), { ...chain, hops: chain.hops + 1 }, page);
              }
              if (intermediate) {
                // Stop this hop before releasing the next one, which may
                // have the same Chromium network id.
                clearTimeout(entry.timer);
                this.redirectTimers.delete(entry.timer);
                if (nativeNetworkTimers.get(event.networkId) === entry.timer) nativeNetworkTimers.delete(event.networkId);
                if (formLoads.get(event.networkId) === load) formLoads.delete(event.networkId);
              }
              await send("Fetch.continueResponse", { requestId: event.requestId });
            } finally { redirected.delete(event.requestId); }
            return;
          }
          const key = requestKey(url.toString());
          const rootDocument = root && type === "document" && event.frameId === rootFrameId;
          const formTargets = rootDocument ? this.expectedFormRedirectTargets.get(page) : undefined;
          const expectedForm = formTargets?.get(key);
          if (expectedForm) formTargets?.delete(key);
          const expected = expectedForm ?? this.expectedRedirectTargets.get(key);
          if (expected && !expectedForm) this.expectedRedirectTargets.delete(key);
          const previous = event.redirectedRequestId ? chains.get(event.redirectedRequestId) : undefined;
          const redirectForm = expectedForm?.form ?? (rootDocument ? previous?.form : undefined);
          const isRedirect = Boolean(event.redirectedRequestId) || Boolean(expected);
          // Redirect metadata is only for chain accounting, never authority.
          // Chromium-native redirects may bypass Playwright's ordinary route;
          // a missing marker or normalized target must not bypass this policy.
          // Origin, Sec-Fetch-* and Access-Control-Request-* are browser-reserved
          // headers: page JS cannot forge them. Read the actual paused request,
          // not a timing-dependent Network initiator event or a model assertion.
          const corsPreflight = method === "OPTIONS"
            ? { initiator: "BROWSER_PREFLIGHT" as const, secFetchMode: await request.headerValue("sec-fetch-mode") ?? "", requestOrigin: await request.headerValue("origin") ?? "",
                requestedMethod: await request.headerValue("access-control-request-method") ?? "",
                requestedHeaderNames: (await request.headerValue("access-control-request-headers") ?? "").split(",").map(name => name.trim().toLowerCase()).filter(Boolean),
                bodyBytes: Buffer.byteLength(request.postData() ?? "") } : undefined;
          const formKey = `${event.frameId}|${requestKey(url.toString())}`;
          const formNavigation = !isRedirect ? formNavigations.get(formKey) : undefined;
          formNavigations.delete(formKey);
          const inherited = !isRedirect && event.frameId === rootFrameId ? this.formAdmissions.get(page)?.get(requestKey(url.toString())) : undefined;
          const formSubmission = formNavigation ? await traceFormEvidence("GUARD_EVIDENCE", () => formNavigation.evidence) : inherited?.evidence;
          const initialForm = formNavigation?.chain ?? inherited?.chain;
          const formAdmitted = Boolean(formSubmission && !initialForm?.outcome && method === "GET" && type === "document"
            && !this.prohibitedRead(url) && !this.sensitiveWorkflow(url) && !url.username && !url.password
            && (this.policy.documentOrigins.includes(url.origin) || this.policy.genericPublicRead && this.genericOrigins.has(url.origin)));
          const admitted = formNavigation || inherited ? formAdmitted : method === "OPTIONS"
            ? !isRedirect && !replay && await this.admitsPreflight(url, type, corsPreflight)
            : await this.admitsRedirectRequest(url, request, method, type);
          if (!admitted) {
            this.blocked(isRedirect ? "BLOCKED_REDIRECT" : ["GET", "HEAD"].includes(method) ? "BLOCKED_ENDPOINT" : "BLOCKED_METHOD", url, method, type);
            this.settleForm(initialForm ?? redirectForm, { stage: isRedirect ? "REDIRECT_WAIT" : "FORM_EVIDENCE_BLOCKED" });
            await send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" }); return;
          }
          if (this.suppressResource(url, method, type)) {
            this.resourcePolicyBlocked(url, method, type, "FETCH");
            this.settleForm(initialForm ?? redirectForm, { stage: isRedirect ? "REDIRECT_WAIT" : "FORM_EVIDENCE_BLOCKED" });
            await send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" }); return;
          }
          const form = initialForm ?? redirectForm;
          const load = form && event.networkId ? { chain: form, terminal: false } : undefined;
          if (load) formLoads.set(event.networkId, load);
          if (formAdmitted && formSubmission && initialForm) {
            const receipts = this.formAdmissions.get(page) ?? new Map<string, FormAdmission>();
            receipts.set(key, { evidence: formSubmission, chain: initialForm, ...(load ? { load } : {}) });
            this.formAdmissions.set(page, receipts);
          }
          chains.set(event.requestId, expected ?? { hops: previous ? previous.hops + 1 : isRedirect ? 1 : 0,
            started: form?.startedAt ?? previous?.started ?? Date.now(), ...(form ? { form } : {}) });
          // An admitted unrecognized/initial request also traverses the normal route.
          if (!isRedirect && method !== "OPTIONS") {
            if(root&&entry&&event.networkId&&method==='GET'&&['script','stylesheet','font','image'].includes(type)
              &&!this.queryMetadata(url).queryValues.some(f=>['EQUALS_AUTHORITATIVE_INPUT','PREFIX_OF_AUTHORITATIVE_INPUT'].includes(f.valueClass))
              &&(await Promise.all(this.policy.staticResources.map(rule=>allows(rule,request,url,method,type,this.queryMetadata(url).queryValues)))).some(Boolean))entry.eligible(event.networkId);

            await send("Fetch.continueRequest", { requestId: event.requestId }); return;
          }
          const chain = chains.get(event.requestId)!;
          // HAR never gets a live-network fallback for a redirect it did not
          // fulfill itself. Every request that reaches this branch is native.
          const remaining = chain.form ? chain.form.deadlineAt - Date.now() : this.requestTimeoutMs - (Date.now() - chain.started);
          if (replay || chain.hops >= 10 || remaining <= 0 || chain.form?.outcome) {
            this.blocked("BLOCKED_REDIRECT", url, method, type);
            this.settleForm(chain.form, { stage: "REDIRECT_WAIT" });
            await send("Fetch.failRequest", { requestId: event.requestId, errorReason: "BlockedByClient" }); return;
          }
          this.requests.push({ outcome: "ADMITTED", origin: url.origin, pathname: url.pathname, method, resourceType: type, queryKeys: [...new Set(url.searchParams.keys())].sort(), ...this.queryMetadata(url), ...(corsPreflight ? { corsPreflight } : {}) });
          const expire = () => {
            if (!this.redirectTimers.delete(timer)) return;
            clearTimeout(timer);
            finishNative(event.networkId);
            this.blocked("READ_TIMEOUT", url, method, type, Object.assign(new Error("Guard redirect read timed out"), { name: "TimeoutError" }));
            void send("Fetch.failRequest", { requestId: event.requestId, errorReason: "TimedOut" }).catch(() => {});
            // Chromium can refuse cancellation after continueRequest. Retire
            // the isolated context only while its main document is still live.
            if (rootDocument) {
              this.closingForDocumentTimeout = true;
              this.settleForm(chain.form, { stage: "REDIRECT_WAIT", retired: true });
              void context.close().catch(() => {});
            }
          };
          const timer = setTimeout(expire, Math.max(1, remaining));
          timer.unref(); this.redirectTimers.add(timer); redirected.set(event.requestId, { url, method, type, timer });
          if (event.networkId) nativeNetworkTimers.set(event.networkId, timer);
          if (chain.form) chain.form.expireRedirect = expire;
          await send("Fetch.continueRequest", { requestId: event.requestId, interceptResponse: true });
        };
        void process().catch(async error => {
          const form = formLoads.get(event.networkId)?.chain ?? chains.get(event.requestId)?.form;
          this.settleForm(form, { stage: form?.stage ?? "REDIRECT_WAIT" });
          this.blocked("READ_REQUEST_FAILED", new URL(event.request.url), event.request.method, String(event.resourceType).toLowerCase(), error);
          await send("Fetch.failRequest", { requestId: event.requestId, errorReason: "Failed" }).catch(() => {});
        });
      });
      await send("Network.enable");
      await send("Page.enable").catch(() => {});
      await send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
      await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: false });
    };
    await configure(session.send.bind(session), (method, handler) => { session.on(method as any, handler); }, true);
  }

  private async admitsPreflight(url: URL, type: string, facts?: BrowserReadCorsPreflightObservation): Promise<boolean> {
    if (this.prohibitedRead(url) || url.username || url.password || !/^https?:$/.test(url.protocol)
      || !facts || facts.secFetchMode !== "cors" || !["GET", "HEAD", "POST"].includes(facts.requestedMethod) || facts.bodyBytes !== 0) return false;
    for (const rule of [...this.policy.staticResources, ...this.policy.dynamicReads]) {
      const cors = rule.corsPreflight;
      if (!cors || facts.requestedMethod === "POST" && !rule.bodyFields || facts.requestOrigin !== cors?.requestOrigin
        || facts.requestedHeaderNames.some(name => !name || !cors.requestedHeaderNames.includes(name))) continue;
      // Only the approved actual read's projection is available now. Its full
      // body is checked separately when the actual POST reaches this boundary.
      if (matchesReadProjection(rule, url, facts.requestedMethod, "fetch") && matchesQueryValues(rule,url,this.queryMetadata(url).queryValues)) return true;
    }
    return false;
  }

  private async admitsRedirectRequest(url: URL, request: Pick<Request, "headerValue" | "postData">, method: string, type: string): Promise<boolean> {
    if (this.prohibitedRead(url) || url.username || url.password || !/^https?:$/.test(url.protocol)) return false;
    const sourceRule = (await Promise.all([...this.policy.staticResources, ...this.policy.dynamicReads].map(rule => allows(rule, request, url, method, type,this.queryMetadata(url).queryValues)))).some(Boolean);
    if (type === "document" && ["GET", "HEAD"].includes(method) && (!this.sensitiveGenericRead(url) || sourceRule)
      && (this.policy.documentOrigins.includes(url.origin) || this.policy.genericPublicRead && this.genericOrigins.has(url.origin))) return true;
    if (sourceRule) return true;
    return this.policy.genericPublicRead === true && this.genericOrigins.has(url.origin) && ["GET", "HEAD"].includes(method)
      && ["document", "script", "stylesheet", "font", "image", "media", "xhr", "fetch"].includes(type) && !this.sensitiveGenericRead(url);
  }

  prepareNavigation(value: string, timeoutMs?: number): void {
    const url = new URL(value);
    this.assertSafePreparedDocument(url);
    if (!this.policy.documentOrigins.includes(url.origin) && !this.policy.genericPublicRead) throw new Error("Browser read document origin is not source-admitted");
    if (timeoutMs !== undefined) this.requestTimeoutMs = Math.max(1, timeoutMs);
    this.documents.add(requestKey(url.toString()));
    if (this.policy.genericPublicRead) this.genericOrigins.add(url.origin);
  }

  /** Executor has already bound this URL to a fresh observed link and source-owned origin allowlist. */
  prepareObservedNavigation(value: string, timeoutMs?: number): void {
    const url = new URL(value);
    this.assertSafePreparedDocument(url);
    if (!/^https?:$/i.test(url.protocol)) throw new Error("Browser read document protocol is not admitted");
    if (timeoutMs !== undefined) this.requestTimeoutMs = Math.max(1, timeoutMs);
    this.documents.add(requestKey(url.toString()));
    if (this.policy.genericPublicRead) this.genericOrigins.add(url.origin);
  }

  private assertSafePreparedDocument(url: URL): void {
    if (this.prohibitedRead(url)) throw new Error("Browser read prohibited source workflow");
    if (!/^https?:$/i.test(url.protocol) || url.username || url.password) throw new Error("Browser read document credentials or protocol are not admitted");
    if (this.sensitiveGenericRead(url) && !this.matchesReviewedDocument(url)) throw new Error("Browser read sensitive document is not admitted");
  }

  /** A source rule may explicitly admit an otherwise sensitive-looking public query document. */
  private matchesReviewedDocument(url: URL): boolean {
    return [...this.policy.staticResources, ...this.policy.dynamicReads].some(rule => {
      if (url.origin !== rule.origin || !matchesPath(rule, url)) return false;
      if (!((rule.methods ?? ["GET", "HEAD"]).includes("GET"))) return false;
      const counts = new Map<string, number>(); for (const key of url.searchParams.keys()) counts.set(key, (counts.get(key) ?? 0) + 1);
      if (rule.queryKeyRules) {
        const required = new Set(rule.queryKeyRules.required), allowed = new Set(rule.queryKeyRules.allowed ?? []), repeatable = new Set(rule.queryKeyRules.repeatable ?? []), patterns = (rule.queryKeyRules.allowedPatterns ?? []).map(value => new RegExp(value));
        return ![...required].some(key => !counts.has(key)) && ![...counts].some(([key, count]) => (!required.has(key) && !allowed.has(key) && !repeatable.has(key) && !patterns.some(pattern => pattern.test(key))) || (count > 1 && !repeatable.has(key)));
      }
      const expected = [...(rule.queryKeys ?? [])].sort(), actual = [...counts.keys()].sort();
      return expected.length === actual.length && expected.every((key, index) => key === actual[index]) && [...counts.values()].every(count => count === 1);
    });
  }

  snapshotDiagnostics(): NetworkDiagnostic[] { return [...this.diagnostics]; }
  async observeUrlQueryValues(page:Page,value:string) { return observeQueryValues(new URL(value),await this.forms.authoritativeInputs(page)); }
  snapshotRequests(): BrowserReadNetworkObservation[] {
    const pending = new Set([...this.pending.keys()].map(request => this.admittedReads.get(request)));
    return this.requests.map(request => pending.has(request) ? { ...request, inFlight: true } : request);
  }
  snapshotResourceTypes(): BrowserReadResourceTypeObservation[] { return [...this.resourceTypes]; }

  private blocked(code: NetworkDiagnosticCode, url: URL, method: string, resourceType: string, error?: unknown): void {
    const request = { origin: url.origin, pathname: url.pathname, method, resourceType, queryKeys: [...new Set(url.searchParams.keys())].sort(), ...this.queryMetadata(url), ...(error === undefined ? {} : { error: browserTransportError(error) }) };
    this.diagnostics.push({ code, ...request });
    this.requests.push({ outcome: code === "BLOCKED_REDIRECT" ? "REDIRECT_BLOCKED" : code === "READ_REQUEST_FAILED" ? "FAILED" : code === "READ_TIMEOUT" ? "TIMED_OUT" : "BLOCKED", ...request });
  }

  /** Suppression is evaluated only after admission; an exception cannot grant permission. */
  private suppressResource(url: URL, method: string, type: string): boolean {
    return ["image", "media", "font"].includes(type)
      && !(this.policy.retainedResources ?? []).some(rule => matchesReadProjection(rule, url, method, type));
  }

  private resourcePolicyBlocked(url: URL, method: string, type: string, selectedFrom: "PLAYWRIGHT" | "FETCH"): void {
    this.blocked("RESOURCE_POLICY_BLOCKED", url, method, type);
    // Recorder preserves protocol details and excludes BLOCKED requests from missing dependencies.
    this.requests[this.requests.length - 1]!.resourceTypeDetails = {
      selectedFrom, ...(selectedFrom === "PLAYWRIGHT" ? { playwright: type } : { fetch: type }), policyBlock: "NONESSENTIAL_RESOURCE",
    };
  }

  private async handle(route: Route, replay: boolean): Promise<void> {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    let requestPage:Page|undefined;try{requestPage=request.frame().page();}catch{ /* Unowned requests have no fill authority. */ }
    const requestSequence=++this.requestSequence,startedAt=Date.now();
    const boundary=requestPage?this.readBoundary(requestPage):undefined;
    await this.inspectQuery(url,requestPage);
    this.requestQueryObservations.set(request,this.queryMetadata(url).queryValues);
    const type = request.resourceType();
    if (this.prohibitedRead(url)) {
      this.blocked("BLOCKED_ENDPOINT", url, method, type);
      await route.abort("blockedbyclient");
      return;
    }
    const key = requestKey(url.toString());
    let formAdmission: FormAdmission | undefined;
    if (type === "document" && method === "GET") {
      try {
        if (!request.isNavigationRequest()) throw new Error("Not a navigation");
        const page = request.frame().page();
        if (request.frame() === page.mainFrame()) {
          formAdmission = this.formAdmissions.get(page)?.get(key);
          this.formAdmissions.get(page)?.delete(key);
        }
      } catch { /* Unobserved frames do not receive form permission. */ }
    }
    const formSubmission = formAdmission?.evidence;
    const form = formAdmission?.chain;
    if (form?.outcome) {
      await route.abort("blockedbyclient");
      return;
    }
    const observedForm = Boolean(formSubmission && !this.sensitiveWorkflow(url));
    const documentAttemptMs=type==='document'&&method==='GET'&&requestPage?this.documentAttemptTimeouts.get(requestPage):undefined;
    const requestTimeoutMs=this.requestTimeoutMs;
    const remainingRequestMs = () => form ? form.deadlineAt - Date.now() : requestTimeoutMs;
    if (remainingRequestMs() <= 0) {
      this.settleForm(form, { stage: form?.stage ?? "ROUTE_FETCH_HEADERS" });
      this.blocked("READ_TIMEOUT", url, method, type);
      await route.abort("timedout"); return;
    }
    const preparedDocument = type === "document" && (method === "GET" || method === "HEAD") && this.documents.delete(key);
    const rules = [...this.policy.staticResources, ...this.policy.dynamicReads];
    const ruleMatches=await Promise.all(rules.map(rule=>allows(rule,request,url,method,type,this.queryMetadata(url).queryValues)));
    const sourceRule=ruleMatches.some(Boolean);
    const staticRuleIndex=ruleMatches.slice(0,this.policy.staticResources.length).findIndex(Boolean);
    const staticAdmission=staticRuleIndex<0?{}:{admissionRule:{collection:"staticResources" as const,index:staticRuleIndex}};
    const document = preparedDocument && (!this.sensitiveGenericRead(url) || sourceRule);
    const genericRead = this.policy.genericPublicRead === true
      && this.genericOrigins.has(url.origin)
      && (method === "GET" || method === "HEAD")
      && ["document", "script", "stylesheet", "font", "image", "media", "xhr", "fetch"].includes(type)
      && !this.sensitiveGenericRead(url);
    if (!observedForm && !document && !sourceRule && !genericRead) {
      const endpointKnown = rules.some(rule => matchesEndpoint(rule, url, type));
      this.blocked(endpointKnown
        ? ((method !== "GET" && method !== "HEAD" && !rules.some(rule => matchesEndpoint(rule, url, type) && (rule.methods ?? ["GET", "HEAD"]).includes(method as "GET" | "HEAD" | "POST"))) ? "BLOCKED_METHOD" : "BLOCKED_FIELDS")
        : "BLOCKED_ENDPOINT", url, method, type);
      this.settleForm(form, { stage: "FORM_EVIDENCE_BLOCKED" });
      await route.abort("blockedbyclient");
      return;
    }
    if (this.suppressResource(url, method, type)) {
      this.resourcePolicyBlocked(url, method, type, "PLAYWRIGHT");
      this.settleForm(form, { stage: "FORM_EVIDENCE_BLOCKED" });
      await route.abort("blockedbyclient");
      return;
    }
    const trackRead = () => {
      if (method !== "GET" || !["fetch","xhr"].includes(type)) return;
      const observation = this.requests[this.requests.length-1]!;
      // Generic reads expose pending state only. A receipt still needs
      // both a source rule and the current observed read boundary.
      this.admittedReads.set(request, observation);
      const ruleIndex = ruleMatches.slice(this.policy.staticResources.length).findIndex(Boolean);
      if (boundary && ruleIndex >= 0) this.dynamicReads.set(request, { observation, receipt: {
        ...boundary, requestSequence, startedAt, ruleIndex,
        fields: [...url.searchParams].map(([key,value]) => ({ key, normalizedValueSha256:createHash("sha256").update(normalizedTextKey(value)).digest("hex") })),
      } });
    };
    // HAR routing is installed before this boundary. Falling through only after
    // admission preserves the same policy in replay and lets routeFromHAR abort
    // every missing entry without a route.fetch network escape.
    if (replay) {
      this.requests.push({ outcome: "ADMITTED", origin: url.origin, pathname: url.pathname, method, resourceType: type, resourceTypeDetails: { selectedFrom: "PLAYWRIGHT", playwright: type }, queryKeys: [...new Set(url.searchParams.keys())].sort(), ...this.queryMetadata(url), ...(formSubmission ? { formSubmission } : {}) });
      trackRead();
      if (formAdmission?.load) formAdmission.load.terminal = true;
      if (form) form.stage = "COMMIT_WAIT";
      await route.fallback();
      return;
    }
    const reviewedStaticNative=this.admittedGetTransport==="REVIEWED_STATIC_BROWSER"&&["GET","HEAD"].includes(method)&&["script","stylesheet","font","image"].includes(type)&&staticRuleIndex>=0
      &&!this.queryMetadata(url).queryValues.some(field=>["EQUALS_AUTHORITATIVE_INPUT","PREFIX_OF_AUTHORITATIVE_INPUT"].includes(field.valueClass));
    const native=reviewedStaticNative||this.admittedGetTransport==="BROWSER_GET_HEAD"&&["GET","HEAD"].includes(method);
    try {
      this.requests.push({ outcome: "ADMITTED", origin: url.origin, pathname: url.pathname, method, resourceType: type, transport:native?"BROWSER_GET_HEAD":"NODE_FETCH",...staticAdmission,resourceTypeDetails: { selectedFrom: "PLAYWRIGHT", playwright: type }, queryKeys: [...new Set(url.searchParams.keys())].sort(), ...this.queryMetadata(url), ...(formSubmission ? { formSubmission } : {}) });
      trackRead();
      if (native) {
        this.nativeRequests.add(request);
        // A native request has no Route.abort capability after continue(). Keep
        // the same transport deadline and fail closed by retiring this context.
        if (formAdmission?.load) formAdmission.load.terminal = true;
        if (form) form.stage = "COMMIT_WAIT";
        const timer = setTimeout(() => {
          this.redirectTimers.delete(timer);
          this.blocked("READ_TIMEOUT", url, method, type, Object.assign(new Error("Native browser read timed out"), { name: "TimeoutError" }));
          void this.context?.close().catch(() => {});
        }, Math.max(1, remainingRequestMs()));
        timer.unref(); this.nativeTimers.set(request, timer); this.redirectTimers.add(timer);
        await route.continue();
        return;
      }
      const controller=new AbortController();this.nodeTransports.set(request,controller);
      let response: Awaited<ReturnType<Route["fetch"]>>;
      try{
        const fetchBudget = remainingRequestMs();
        if (form) form.stage = "ROUTE_FETCH_HEADERS";
        if (fetchBudget <= 0) throw Object.assign(new Error("Guarded form request timed out"), { name: "TimeoutError" });
        let mainDocument=false;try{mainDocument=type==="document"&&method==="GET"&&requestPage!==undefined&&request.frame()===requestPage.mainFrame();}catch{/* Detached/unowned frames cannot supply document progress. */}
        if(mainDocument)response=await observeNodeRead(url,controller.signal,progress=>{
          if (form && progress.status !== undefined) form.stage = "ROUTE_FETCH_BODY";
          const {retryAfter, ...documentProgress} = progress;
          this.entries.get(requestPage!)?.documentProgress(url.toString(),documentProgress);
          if (progress.status !== undefined && progress.receivedBodyBytes === 0 && !progress.finished) {
            this.onResponseHeaders?.({url:url.toString(),resourceType:type,status:progress.status,mainDocument:true,
              ...(progress.status === 429 ? {method,retryAfter} : {})});
          }
        },()=>route.fetch({maxRedirects:0,timeout:fetchBudget,signal:controller.signal}),documentAttemptMs);
        else response=await route.fetch({maxRedirects:0,timeout:fetchBudget,signal:controller.signal});
      }catch(error){if(type==="document"&&requestPage)await this.entries.get(requestPage)?.documentFailure(url.toString(),error);throw error;}
      finally{this.nodeTransports.delete(request);}
      try{this.entries.get(request.frame().page())?.responseStatus(response.status());}catch{/* detached frame */}
      if (response.status() >= 300 && response.status() < 400) {
        let target: URL | undefined;
        try { if (response.headers()["location"]) target = new URL(response.headers()["location"]!, url); } catch { /* rejected below */ }
        const nextMethod = response.status() === 303 && method !== "HEAD" || [301, 302].includes(response.status()) && method === "POST" ? "GET" : method;
        if (!target || !await this.admitsRedirectRequest(target, request, nextMethod, type)) {
          this.blocked("BLOCKED_REDIRECT", target ?? url, nextMethod, type);
          this.settleForm(form, { stage: "REDIRECT_WAIT" });
          await route.abort("blockedbyclient"); return;
        }
        // Persist only the already-admitted, credential-free redirect target.
        // Replay then begins at the original prepared document instead of
        // silently replacing it with the final canonical page.
        if (this.recordResponse) {
          const contentType = response.headers()["content-type"] ?? "";
          await this.recordResponse({ url: url.toString(), method, resourceType: type, status: response.status(), contentType, body: await response.body(), redirectLocation: target.toString() });
        }
        if (type === "document") this.documents.add(requestKey(target.toString()));
        this.expectRedirect(requestKey(target.toString()), {
          hops: 1, started: form?.startedAt ?? Date.now(), ...(form ? { form } : {}),
        }, requestPage);
        if (type === "document" && this.policy.genericPublicRead) this.genericOrigins.add(target.origin);
        await this.fulfillFormRoute(route, response, form, "REDIRECT_WAIT");
        return;
      }
      if (this.recordResponse) {
        const contentType = response.headers()["content-type"] ?? "";
        await this.recordResponse({ url: url.toString(), method, resourceType: type, status: response.status(), contentType, body: await response.body() });
      }
      if (formAdmission?.load) formAdmission.load.terminal = true;
      await this.fulfillFormRoute(route, response, form, "COMMIT_WAIT");
    } catch (error) {
      this.settleForm(form, { stage: form?.stage ?? "ROUTE_FETCH_HEADERS" });
      const code = error instanceof Error && error.name === "TimeoutError" ? "READ_TIMEOUT" : "READ_REQUEST_FAILED";
      this.blocked(code, url, method, type, error);
      this.requests[this.requests.length - 1] = { outcome: code === "READ_TIMEOUT" ? "TIMED_OUT" : "FAILED", error: browserTransportError(error), origin: url.origin, pathname: url.pathname, method, resourceType: type, transport:native?"BROWSER_GET_HEAD":"NODE_FETCH",...staticAdmission,resourceTypeDetails: { selectedFrom: "PLAYWRIGHT", playwright: type }, queryKeys: [...new Set(url.searchParams.keys())].sort(), ...this.queryMetadata(url) };
      try{await route.abort("failed");}catch(abortError){if(!this.abortedForEntry.has(request))throw abortError;}
    }
  }

  private async fulfillFormRoute(route: Route, response: Awaited<ReturnType<Route["fetch"]>>, chain: FormChain | undefined,
    nextStage: "COMMIT_WAIT" | "REDIRECT_WAIT"): Promise<void> {
    if (!chain) { await route.fulfill({ response }); return; }
    chain.stage = "ROUTE_FULFILL";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const remaining = chain.deadlineAt - Date.now();
      const timeout = () => Object.assign(new Error("Guarded form response delivery timed out"), { name: "TimeoutError" });
      if (remaining <= 0) throw timeout();
      await Promise.race([route.fulfill({ response }), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(timeout()), remaining);
      })]);
      chain.stage = nextStage;
    } finally { clearTimeout(timer); }
  }

  /** An explicit source revocation cannot be reopened by a reviewed read rule. */
  private prohibitedRead(url: URL): boolean {
    return isBrowserReadPathProhibited(this.policy, url);
  }

  /** ADR-0036 permits public GET/HEAD exploration, not sensitive endpoint or PII query shapes. */
  private sensitiveGenericRead(url: URL): boolean {
    if(this.policy.dynamicReads.some(rule=>url.origin===rule.origin&&matchesPath(rule,url)
      &&rule.strictQueryKeys?.some(key=>url.searchParams.has(key))))return true;
    return requiresReviewedBrowserRead(this.policy, url) || isSensitiveGenericReadUrl(url);
  }

  private sensitiveWorkflow(url: URL): boolean {
    return requiresReviewedBrowserRead(this.policy, url) || isSensitiveWorkflowUrl(url);
  }
}
