import { observePlaywrightPage, type PlaywrightPageSample } from "./observe-page-images.js";
import { chromium, type Browser, type BrowserContext, type Page, type ConnectOverCDPOptions, type CDPSession } from "playwright-core";

import type {
  BrowserEngine,
  BrowserEngineMode,
  BrowserActionOptions,
  BrowserReadNetworkPolicy,
  BrowserResponseRule, BrowserControlHint, BrowserPageControl,
  BrowserRuntime,
  BrowserSession,
  BrowserSessionMetadata,
  BrowserSnapshot,
} from "./browser-runtime.js";
import { BrowserRuntimeError, BrowserSessionOpenError, classifyBrowserOpenFailure } from "./browser-runtime-errors.js";
import { PlaywrightReadNetworkGuard } from "./playwright-read-network-guard.js";
import { PlaywrightResponseObserver } from "./playwright-response-observer.js";
import { REMOTE_INTERACTIVE_ACTION_TIMEOUT_MS as INTERACTIVE_ACTION_TIMEOUT_MS } from "./browser-runtime.js";
import { PlaywrightControlRegistry, waitForPageSettled, activateObservedControl, observedLinkCovered, watchClickNavigation } from "./playwright-browser-controls.js";



function actionTimeout(options: BrowserActionOptions): number {
  return options.timeoutMs ?? INTERACTIVE_ACTION_TIMEOUT_MS;
}

async function closeQuietly(value: { close(): Promise<void> } | undefined): Promise<void> {
  try { await value?.close(); } catch { /* remote browser may already be closed */ }
}

export async function closeRemoteBrowser(browser: Browser, preparedSession?: Promise<CDPSession | undefined>): Promise<void> {
  if (browser.isConnected() && typeof browser.newBrowserCDPSession === "function") {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        (async () => {
          const cdp = preparedSession ? await preparedSession : await browser.newBrowserCDPSession();
          await cdp?.send("Browser.close");
        })().catch(() => undefined),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, 1_000);
          timer.unref();
        }),
      ]);
    } finally { clearTimeout(timer); }
  }
  await closeQuietly(browser);
}

/** Shared connector retains Playwright's receiver; the production worker owns it. */
export const connectRemoteBrowser = (endpoint:string,options?:ConnectOverCDPOptions) => chromium.connectOverCDP(endpoint,options);

export class CloudflareBrowserSession implements BrowserSession {
  private closed = false;
  private readonly controls = new PlaywrightControlRegistry();
  private readonly responses = new PlaywrightResponseObserver();
  private readonly pageIds = new Map<Page, string>();
  private pageSequence = 0;
  private readonly closingCdp: Promise<CDPSession | undefined> | undefined;
  private pageClosedListener?: () => void;
  private readonly notifyPageClosed = () => {
    // The Guard's timeout reply owns its retirement and carries form evidence.
    if (!this.networkGuard?.submitContextRetired()) this.pageClosedListener?.();
  };
  readonly metadata: BrowserSessionMetadata;

  private constructor(private readonly browser: Browser, engine: BrowserEngine, private page: Page, private readonly networkGuard?: PlaywrightReadNetworkGuard) {
    // Attach while the browser is healthy so cleanup can send Browser.close
    // immediately, even when a later page operation is stuck.
    this.closingCdp = typeof browser.newBrowserCDPSession === "function"
      ? browser.newBrowserCDPSession().catch(() => undefined) : undefined;
    this.metadata = {
      runtimeProvider: "CLOUDFLARE_BROWSER_RUN",
      engine,
      startedAt: new Date().toISOString(),
      ...(networkGuard ? { readNetworkBoundary: "INSTALLED" } : {}),
    };
  }

  onCurrentPageClosed(listener: () => void): void {
    if (!this.pageClosedListener) this.page.on("close", this.notifyPageClosed);
    this.pageClosedListener = listener;
  }

  private pageId(page: Page): string {
    const existing = this.pageIds.get(page);
    if (existing) return existing;
    const created = `page:${++this.pageSequence}`;
    this.pageIds.set(page, created);
    return created;
  }

  static async create(browser: Browser, engine: BrowserEngine, networkPolicy?: BrowserReadNetworkPolicy, recordResponse?: (response: { url: string; method: string; resourceType: string; status: number; contentType: string; body: Uint8Array; redirectLocation?: string }) => Promise<void> | void, onResponseHeaders?: (response: import("./browser-runtime.js").BrowserResponseHeaders) => void): Promise<CloudflareBrowserSession> {
    let context: BrowserContext | undefined;
    let phase: "CONTEXT_INIT" | "PAGE_INIT" = "CONTEXT_INIT";
    try {
      context = networkPolicy ? await browser.newContext({ serviceWorkers: "block" }) : browser.contexts()[0];
      if (!context) throw new BrowserRuntimeError("BROWSER_RUNTIME_FAILED", "Browser Run did not create a browser context");
      const networkGuard = networkPolicy ? new PlaywrightReadNetworkGuard(networkPolicy, 5_000, recordResponse,"REVIEWED_STATIC_BROWSER",onResponseHeaders) : undefined;
      if (networkGuard) await networkGuard.install(context);
      phase = "PAGE_INIT";
      const page = networkPolicy ? await context.newPage() : context.pages()[0] ?? await context.newPage();
      if (networkGuard) await networkGuard.preparePage(context, page);
      return new CloudflareBrowserSession(browser, engine, page, networkGuard);
    } catch (error) {
      await closeQuietly(context);
      await closeRemoteBrowser(browser);
      throw new BrowserSessionOpenError({ engine, reason: classifyBrowserOpenFailure(error, phase) });
    }
  }

  entryNavigationEvents() {return this.networkGuard?.entryNavigationEvents(this.page)??[];}

  async navigate(url: string, options: { waitUntil?: "domcontentloaded" | "load"; timeoutMs?: number } = {}): Promise<void> {
    await this.run(() => {
      this.responses.reset();
      if(this.networkGuard)return this.networkGuard.navigateEntry(this.page,url,options);
      return this.page.goto(url, {
      waitUntil: options.waitUntil ?? "domcontentloaded",
      ...(options.timeoutMs !== undefined ? { timeout: options.timeoutMs } : {}),
      }).then(()=>undefined);
    });
  }

  beginReadScope():void { this.networkGuard?.forms.beginReadScope(this.page); }

  async prepareNavigation(url: string, options: BrowserActionOptions = {}): Promise<void> { this.networkGuard?.prepareNavigation(url, options.timeoutMs); }
  async prepareObservedNavigation(url: string, options: BrowserActionOptions = {}): Promise<void> { this.networkGuard?.prepareObservedNavigation(url, options.timeoutMs); }

  async captureResponses(rules: readonly BrowserResponseRule[]): Promise<void> { this.responses.configure(this.page, rules); }

  private lastSettlement = true;
  private lastSettlementDiagnostic?: import("./browser-runtime.js").BrowserSettlementDiagnostics;
  settlementDiagnostics() { return this.lastSettlementDiagnostic; }

  async snapshot(): Promise<BrowserSnapshot> {
    return this.run(async () => this.snapshotFrom(await observePlaywrightPage(this.page)));
  }

  async snapshotAndControls(): Promise<{snapshot: BrowserSnapshot; controls: BrowserPageControl[]}> {
    return this.run(async () => {
      const page = this.page;
      let documentChanged = false;
      const navigation = (frame: ReturnType<Page["mainFrame"]>) => { documentChanged ||= frame === page.mainFrame(); };
      page.on("framenavigated", navigation);
      try {
        const controls = await this.controls.observe(page);
        // Form credentials stay isolated from the page world and retain their
        // observation boundary. Their sampling call also captures the DOM.
        const sample = this.networkGuard
          ? await this.networkGuard.forms.observeWithSnapshot(page)
          : await observePlaywrightPage(page);
        const snapshot = await this.snapshotFrom(sample);
        if (documentChanged) return {snapshot: {...snapshot, settlement: "PENDING"}, controls: []};
        this.networkGuard?.forms.observePageControls(page, controls);
        return {snapshot, controls};
      } finally {
        page.off("framenavigated", navigation);
      }
    });
  }

  private async snapshotFrom(sample: PlaywrightPageSample): Promise<BrowserSnapshot> {
    const {busy, ...dom} = sample;
    const snapshot:BrowserSnapshot = {
      settlement: this.lastSettlement ? "SETTLED" : "PENDING",
      ...(this.lastSettlementDiagnostic || this.networkGuard ? { settlementDiagnostics: { pendingByType: {}, oldestPendingMs: 0, blockingDataRequests: 0, ...this.lastSettlementDiagnostic, url: dom.url, ...busy, visibleTextChanging: false } } : {}),
      ...dom,
      pageId: this.pageId(this.page),
      responses: await this.responses.snapshot(this.page),
      ...(this.networkGuard?.snapshotDiagnostics().length ? { networkDiagnostics: this.networkGuard.snapshotDiagnostics() } : {}),
      ...(this.networkGuard?.snapshotRequests().length ? { networkRequests: this.networkGuard.snapshotRequests() } : {}),
      ...(this.networkGuard?.snapshotResourceTypes().length ? { networkResourceTypes: this.networkGuard.snapshotResourceTypes() } : {}),
    };
    const activity = this.networkGuard?.settlementActivity();
    if (activity && snapshot.settlementDiagnostics) Object.assign(snapshot.settlementDiagnostics, {
      pendingByType: activity.pendingByType, oldestPendingMs: activity.oldestPendingMs, blockingDataRequests: activity.pending,
    });
    this.networkGuard?.forms.observePageText(this.page,snapshot.text);
    return snapshot;
  }

  async observeControls(hints?: readonly BrowserControlHint[]): Promise<BrowserPageControl[]> { return this.run(async()=>{const controls=await this.controls.observe(this.page,hints);await this.networkGuard?.forms.observe(this.page);this.networkGuard?.forms.observePageControls(this.page,controls);return controls;}); }
  async click(target: string, options: BrowserActionOptions = {}): Promise<void> {
    this.networkGuard?.entryInteraction(this.page);
    await this.run(async () => {
      const page = this.page;
      await watchClickNavigation(page, actionTimeout(options), this.networkGuard, async remaining => {
        const control = await this.controls.actionTarget(target);
        if (control) await this.networkGuard?.forms.beforeClick(page, control.element);
        // The Executor passes observed refs; deterministic callers can still
        // use their code-owned selectors.
        if (control) await activateObservedControl(control, remaining());
        else await page.locator(target).click({ timeout: remaining() });
      });
    });
  }

  lastSubmitFailureStage() { return this.networkGuard?.lastSubmitFailureStage(this.page); }

  async openLink(target: string, observedHref?: string, options: BrowserActionOptions = {}): Promise<void> {
    this.networkGuard?.entryInteraction(this.page);
    await this.run(async () => {
      const timeout = actionTimeout(options);
      const locator = await this.controls.target(target);
      if (!locator) throw new Error("Observed link reference is no longer available");
      if (observedHref && await observedLinkCovered(locator, observedHref, timeout)) {
        this.responses.reset();
        await this.page.goto(observedHref, { waitUntil: "domcontentloaded", timeout });
        return;
      }
      const opener = this.page;
      const popup = opener.waitForEvent("popup", { timeout: Math.min(1_000, timeout) }).catch(() => undefined);
      await locator.click({ timeout });
      const next = await popup;
      if (!next) return;
      if (this.pageClosedListener) opener.off("close", this.notifyPageClosed);
      this.page = next;
      if (this.pageClosedListener) {
        next.on("close", this.notifyPageClosed);
        if (next.isClosed()) this.notifyPageClosed();
      }
      this.pageId(next);
      await next.waitForLoadState("domcontentloaded", { timeout: Math.min(2_500, timeout) }).catch(() => undefined);
    });
  }
  async fill(target: string, value: string, options: BrowserActionOptions = {}): Promise<void> {
    const page = this.page;
    const deadline = performance.now() + actionTimeout(options);
    const remaining = () => {
      const timeout = Math.floor(deadline - performance.now());
      if (timeout <= 0) throw new BrowserRuntimeError("BROWSER_TIMEOUT", "Browser fill budget expired");
      return timeout;
    };
    this.networkGuard?.entryInteraction(page);
    await this.run(async () => {
      const observed = await this.controls.target(target);
      const element = observed ?? await page.locator(target).elementHandle({timeout:remaining()});
      const perform = async () => {
        await element.fill(value, {timeout:remaining()});
        remaining(); // Do not approve a value inserted outside the action deadline.
      };
      remaining();
      if (this.networkGuard) await this.networkGuard.forms.fill(page, element, value, options.inputSource!, perform);
      else await perform();
    });
  }
  async select(target: string, value: string, options: BrowserActionOptions = {}): Promise<string[]> {
    this.networkGuard?.entryInteraction(this.page); return this.run(async () => (await this.controls.target(target) ?? this.page.locator(target)).selectOption(value, { timeout: actionTimeout(options) })); }
  async setChecked(target: string, checked: boolean, options: BrowserActionOptions = {}): Promise<void> {
    this.networkGuard?.entryInteraction(this.page); await this.run(async () => { if (await this.controls.setChecked(target, checked, actionTimeout(options))) return; await this.page.locator(target).setChecked(checked, { timeout: actionTimeout(options) }); }); }
  async press(target: string, key: "ArrowLeft" | "ArrowRight", options: BrowserActionOptions = {}): Promise<void> {
    this.networkGuard?.entryInteraction(this.page); await this.run(async () => (await this.controls.target(target) ?? this.page.locator(target)).press(key, { timeout: actionTimeout(options) })); }
  async pressEscape(_options: BrowserActionOptions = {}): Promise<void> {
    this.networkGuard?.entryInteraction(this.page); await this.run(() => this.page.keyboard.press("Escape")); }
  async scroll(target: string, deltaY: number, options: BrowserActionOptions = {}): Promise<void> {
    this.networkGuard?.entryInteraction(this.page);
    await this.run(async () => {
      const observed = await this.controls.target(target);
      if (observed) await observed.evaluate((element, delta) => (element as HTMLElement).scrollBy(0, delta), deltaY);
      else await this.page.locator(target).evaluate((element, delta) => (element as HTMLElement).scrollBy(0, delta), deltaY);
    });
  }
  async dismissTransientObstruction(target: string, options: BrowserActionOptions = {}): Promise<{ occluder: string }> {
    this.networkGuard?.entryInteraction(this.page);
    return this.run(async () => {
      void actionTimeout(options);
      const observed = await this.controls.target(target);
      if (!observed) throw new BrowserRuntimeError("BROWSER_STALE_TARGET", "Observed target changed before obstruction recovery");
      const occluder = await observed.evaluate(node => {
        const rect = node.getBoundingClientRect();
        const hit = rect.width && rect.height ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
        if (!hit || node.contains(hit)) return "UNKNOWN";
        const role = hit.getAttribute("role");
        return `${hit.tagName.toLowerCase()}${role ? `[role=${role.slice(0, 32)}]` : ""}`;
      });
      await this.page.keyboard.press("Escape");
      await this.page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body) active.blur();
      });
      return { occluder };
    });
  }
  async waitFor(target: string, timeoutMs?: number): Promise<void> {
    await this.run(() => this.page.locator(target).waitFor(timeoutMs === undefined ? {} : { timeout: timeoutMs }));
  }
  async waitForSettled(previous: Pick<BrowserSnapshot, "url" | "title" | "text" | "interactiveState">, timeoutMs = 4_000): Promise<boolean> {
    this.lastSettlement = await this.run(() => waitForPageSettled(this.page, previous, timeoutMs, () => this.networkGuard?.settlementActivity() ?? { pending: 0, revision: 0 }, value => { this.lastSettlementDiagnostic = value; }));
    return this.lastSettlement;
  }
  async screenshot(): Promise<Uint8Array> { return this.run(() => this.page.screenshot()); }
  async screenshotLayoutOnly(): Promise<Uint8Array> {
    return this.run(async () => {
      const mask = await this.page.addStyleTag({ content: `*,*::before,*::after{color:transparent!important;text-shadow:none!important;background-image:none!important;caret-color:transparent!important}input,textarea,select,option{color:transparent!important;-webkit-text-fill-color:transparent!important}img,video,canvas,iframe,svg,picture{visibility:hidden!important}` });
      try { return await this.page.screenshot(); } finally { await mask.evaluate(element => element.parentNode?.removeChild(element)).catch(() => undefined); }
    });
  }

  isClosed(): boolean { return this.closed || this.networkGuard?.submitContextRetired() === true || this.page.isClosed() || !this.browser.isConnected(); }

  async flushRecordedResponses():Promise<void>{await this.networkGuard?.flushRecordedResponses();}

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await Promise.all([
      closeRemoteBrowser(this.browser, this.closingCdp),
      this.controls.dispose(),
    ]);
    await this.networkGuard?.flushRecordedResponses();
  }

  private async run<Value>(operation: () => Promise<Value>): Promise<Value> {
    if (this.closed) throw new BrowserRuntimeError("BROWSER_RUNTIME_FAILED", "Browser session is closed");
    try {
      return await operation();
    } catch (error) {
      if (error instanceof BrowserRuntimeError) throw error;
      throw new BrowserRuntimeError("BROWSER_RUNTIME_FAILED", "Browser Run operation failed", error);
    }
  }
}

