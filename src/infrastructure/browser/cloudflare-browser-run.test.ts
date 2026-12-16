import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";

import { CloudflareBrowserRun, type CloudflareBrowserRunConfig } from "./cloudflare-browser-run.js";
import { CloudflareBrowserSession, connectRemoteBrowser } from "./cloudflare-browser-session.js";
import type { BrowserEngine, BrowserRuntime } from './browser-runtime.js';

// Preserve every orchestration/guard/lifetime assertion. Only the component
// transport is replaced; real CDP/worker behavior has its own HTTP/PGlite suite.
class FixtureBrowserRun extends CloudflareBrowserRun {
  constructor(private readonly fixture: CloudflareBrowserRunConfig & {connectOverCdp?:typeof chromium.connectOverCDP}) { super(fixture); }
  protected override async openEngine(engine:BrowserEngine,input:Parameters<BrowserRuntime['openSession']>[0]) {
    const connect:(endpoint:string,options?:import('playwright-core').ConnectOverCDPOptions)=>Promise<import('playwright-core').Browser>=this.fixture.connectOverCdp??connectRemoteBrowser;
    const browser=await connect(this.connectionEndpoint(engine),{headers:{Authorization:'Bearer '+this.fixture.apiToken},timeout:this.fixture.connectTimeoutMs??12000});
    const session=await CloudflareBrowserSession.create(browser,engine,input.networkPolicy,input.recordResponse);
    input.signal.addEventListener('abort',()=>{void session.close();},{once:true});return session;
  }
}

function fakeBrowser(onClose: () => void, options: { guardedContextError?: Error; routeError?: Error; onContextClose?: () => void } = {}) {
  let connected=true;
  const page = {
    isClosed: () => !connected,
    goto: async () => null,
    content: async () => "<html><body>ok</body></html>",
    locator: () => ({ evaluateAll: async () => [], evaluate: async () => "", innerText: async () => "ok", click: async () => {}, fill: async () => {}, selectOption: async () => {}, waitFor: async () => {} }),
    title: async () => "ok",
    screenshot: async () => new Uint8Array(),
    url: () => "https://example.test",
  };
  const context = {
    newCDPSession: async () => ({ on: () => {}, send: async () => ({}) }),
    pages: () => [page], newPage: async () => page,
    route: async () => { if (options.routeError) throw options.routeError; },
    routeWebSocket: async () => {}, close: async () => { options.onContextClose?.(); },
  };
  return {
    isConnected: () => connected,
    contexts: () => [context],
    newContext: async () => {
      if (options.guardedContextError) throw options.guardedContextError;
      return context;
    },
    close: async () => { connected=false;onClose(); },
  };
}

test("Browser Run keeps Kitesurf on successful AUTO session creation", async () => {
  const endpoints: string[] = [];
  const runtime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token",
    connectOverCdp: async (endpoint) => { endpoints.push(String(endpoint)); return fakeBrowser(() => {}) as never; },
  });
  const session = await runtime.openSession({ signal: new AbortController().signal });
  assert.equal(session.isClosed?.(),false);
  assert.equal(session.metadata.engine, "KITESURF");
  assert.equal(endpoints.length, 1);
  assert.match(endpoints[0]!, /browser=kitesurf/);
  await session.close();
  assert.equal(session.isClosed?.(),true);
});

test("Browser Run rejects HAR replay before opening a remote browser", async () => {
  let connects = 0;
  const runtime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token",
    connectOverCdp: async () => { connects += 1; return fakeBrowser(() => {}) as never; },
  });
  await assert.rejects(
    runtime.openSession({ signal: new AbortController().signal, replayHarPath: "/tmp/replay.har" }),
    (error: unknown) => error instanceof Error && /does not support isolated HAR replay/.test(error.message),
  );
  assert.equal(connects, 0);
});

test("Browser Run preserves the Playwright receiver for its default CDP connector", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(chromium, "connectOverCDP");
  let receivedThis: unknown;
  Object.defineProperty(chromium, "connectOverCDP", {
    configurable: true,
    value: async function (this: unknown) {
      receivedThis = this;
      return fakeBrowser(() => {}) as never;
    },
  });
  try {
    const runtime = new FixtureBrowserRun({ accountId: "account", apiToken: "token" });
    const session = await runtime.openSession({ signal: new AbortController().signal });
    assert.equal(receivedThis, chromium);
    await session.close();
  } finally {
    if (descriptor) Object.defineProperty(chromium, "connectOverCDP", descriptor);
    else delete (chromium as { connectOverCDP?: unknown }).connectOverCDP;
  }
});

test("Browser Run falls back once from Kitesurf to Chromium and does not loop", async () => {
  const endpoints: string[] = [];
  const runtime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token",
    connectOverCdp: async (endpoint) => {
      const url = String(endpoint);
      endpoints.push(url);
      if (url.includes("kitesurf")) throw new Error("Kitesurf compatibility failure");
      return fakeBrowser(() => {}) as never;
    },
  });
  const session = await runtime.openSession({ signal: new AbortController().signal });
  assert.equal(session.metadata.engine, "CHROMIUM");
  assert.equal(endpoints.length, 2);
  await session.close();
});

test("Browser Run returns a stable failure after both engines fail", async () => {
  let attempts = 0;
  const runtime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token",
    connectOverCdp: async () => { attempts += 1; throw new Error("remote unavailable"); },
  });
  await assert.rejects(runtime.openSession({ signal: new AbortController().signal }), /Cloudflare Browser Run could not open/);
  assert.equal(attempts, 2);
});

test("Browser Run closes a remote session after AbortSignal", async () => {
  let closed = 0;
  const runtime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token",
    connectOverCdp: async () => fakeBrowser(() => { closed += 1; }) as never,
  });
  const controller = new AbortController();
  await runtime.openSession({ signal: controller.signal });
  controller.abort();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closed, 1);
});

test("Browser Run closes its remote browser when isolated guard setup fails", async () => {
  let closed = 0;
  let contextsClosed = 0;
  const runtime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token",
    connectOverCdp: async () => fakeBrowser(() => { closed += 1; }, { routeError: new Error("guard route unavailable"), onContextClose: () => { contextsClosed += 1; } }) as never,
  });
  await assert.rejects(
    runtime.openSession({ signal: new AbortController().signal, networkPolicy: { documentOrigins: ["https://public.example"], staticResources: [], dynamicReads: [] } }),
    /Cloudflare Browser Run could not open/,
  );
  assert.equal(closed, 2, "AUTO closes each connected engine after its isolated context fails");
  assert.equal(contextsClosed, 2, "guard setup does not leave isolated contexts behind");
});

test("Browser Run sends CDP Browser.close before disconnecting and still closes on CDP failure", async () => {
  const events: string[] = [];
  const withCdp = (failCdp: boolean) => ({
    ...fakeBrowser(() => { events.push("browser.close"); }),
    newBrowserCDPSession: async () => {
      if (failCdp) throw new Error("CDP session unavailable");
      events.push("newBrowserCDPSession");
      return {
        send: async (method: string) => {
          events.push(method);
          return {};
        },
      };
    },
  });

  const normalRuntime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token", engineMode: "CHROMIUM_ONLY",
    connectOverCdp: async () => withCdp(false) as never,
  });
  const normal = await normalRuntime.openSession({ signal: new AbortController().signal });
  await normal.close();
  assert.deepEqual(events, ["newBrowserCDPSession", "Browser.close", "browser.close"]);

  events.length = 0;
  const fallbackRuntime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token", engineMode: "CHROMIUM_ONLY",
    connectOverCdp: async () => withCdp(true) as never,
  });
  const fallback = await fallbackRuntime.openSession({ signal: new AbortController().signal });
  await fallback.close();
  assert.deepEqual(events, ["browser.close"]);

  events.length = 0;
  const createFailRuntime = new FixtureBrowserRun({
    accountId: "account", apiToken: "token", engineMode: "CHROMIUM_ONLY",
    connectOverCdp: async () => ({
      ...withCdp(false),
      newContext: async () => { throw new Error("context init failed"); },
    }) as never,
  });
  await assert.rejects(
    createFailRuntime.openSession({ signal: new AbortController().signal, networkPolicy: { documentOrigins: ["https://public.example"], staticResources: [], dynamicReads: [] } }),
    /Cloudflare Browser Run could not open/,
  );
  assert.deepEqual(events, ["newBrowserCDPSession", "Browser.close", "browser.close"]);
});

test("Browser Run does not grant a fresh FILL timeout after target resolution", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const session = await CloudflareBrowserSession.create(fakeBrowser(() => {}) as never, "CHROMIUM");
  const {controls} = session as unknown as {controls: {target: (ref: string) => Promise<unknown>}};
  const receivedTimeouts: number[] = [];
  controls.target = async () => {
    now += 3_000;
    return {fill: async (_: string, options: {timeout: number}) => { receivedTimeouts.push(options.timeout); }};
  };
  try {
    await session.fill("observed-input", "Ginza", {timeoutMs:8_000});
    assert.deepEqual(receivedTimeouts, [5_000]);
    await assert.rejects(session.fill("observed-input", "Ginza", {timeoutMs:2_000}), {code:"BROWSER_TIMEOUT"});
    assert.deepEqual(receivedTimeouts, [5_000]);
  } finally { await session.close(); }
});

test("Patch B an aborted browser connection never starts an AUTO fallback", async () => {
  const creation = new AbortController();
  const lifetime = new AbortController();
  let markStarted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  let opens = 0;
  class PendingConnection extends CloudflareBrowserRun {
    protected override async openEngine(_engine: BrowserEngine, input: Parameters<BrowserRuntime["openSession"]>[0]) {
      opens++;
      markStarted();
      return new Promise<never>((_, reject) => {
        input.creationSignal!.addEventListener("abort", () => reject(new Error("transport terminated")), { once: true });
      });
    }
  }
  const browser = new PendingConnection({ accountId: "fixture", apiToken: "fixture" });
  const pending = assert.rejects(browser.openSession({ signal: lifetime.signal, creationSignal: creation.signal }), { code: "BROWSER_ABORTED" });
  await started;
  creation.abort();
  await pending;
  assert.equal(opens, 1);
  assert.equal(lifetime.signal.aborted, false);
});
