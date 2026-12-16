import { readFile } from "node:fs/promises";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import type {Worker} from 'node:worker_threads';
import {loopbackCdp} from './fixtures/cdp-faults/loopback-cdp.js';
import {CloudflareBrowserRun} from '../../infrastructure/browser/cloudflare-browser-run.js';
import {BrowserRuntimeError, classifyBrowserActionError, type BrowserTransportError} from '../../infrastructure/browser/browser-runtime-errors.js';
import {IsolatedCloudflareSession} from '../../infrastructure/browser/cloudflare-session-proxy.js';
import {BrowserTaskExecutor, type BrowserExecutionDiagnostic} from '../../infrastructure/browser/browser-task-executor.js';
import {setTimeout as delay} from 'node:timers/promises';
import {PilotReadQuota} from '../../application/pilot-read-quota.js';
import type {PilotProperties, PostgresPilotStore} from '../../infrastructure/postgres/postgres-pilot-store.js';
type HostMessage={kind:string;url?:string;uncaughtListeners?:number;reports?:Array<{status:string;code?:string;engine?:string;title?:string;isRuntimeFailure?:boolean}>};
async function service(cdp:Awaited<ReturnType<typeof loopbackCdp>>,auto=false){
 const built=process.env.KEENWAY_CDP_DIST==='1',file=new URL(built?'../../../dist/harness/fixtures/cdp-service-host.js':'../fixtures/cdp-service-host.ts',import.meta.url);let stderr='',reports:NonNullable<HostMessage['reports']>=[];
 const child=fork(file,[],{execArgv:built?[]:['--import','tsx'],env:{PATH:process.env.PATH!,HOME:process.env.HOME!,TMPDIR:process.env.TMPDIR!,KEENWAY_CDP_FIXTURE_ENDPOINT:cdp.endpoint,KEENWAY_CDP_FIXTURE_PAGE:cdp.page,KEENWAY_CDP_FIXTURE_AUTO:auto?'1':'0'},stdio:['ignore','ignore','pipe','ipc']});child.stderr!.on('data',b=>stderr+=String(b));child.on('message',(m:HostMessage)=>{if(m.kind==='reports')reports=m.reports!;});
 const ready=await Promise.race([new Promise<HostMessage>(resolve=>child.on('message',(m:HostMessage)=>{if(m.kind==='ready')resolve(m);})),once(child,'exit').then(()=>{throw Error('Host exited at startup: '+stderr);})]);assert.equal(ready.uncaughtListeners,0);const login=await fetch(ready.url+'/api/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accessToken:'workspace-fixture'})});assert.equal(login.status,201);const cookie=login.headers.get('set-cookie')!.split(';')[0]!;let sequence=0;
 return {child,get stderr(){return stderr;},get reports(){return reports;},async read(){const r=await fetch(ready.url+'/api/cases',{method:'POST',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json',cookie},body:JSON.stringify({requestId:'cdp:'+ ++sequence,message:'Dinner in Tokyo on 2026-11-02',viewContext:{view:'HOME',comparedCandidateIds:[]}})});type Result={view:{case:{caseId:string;phase:string};restaurant:{readStatus:{kind:string};progress:{active:boolean}}}};let body=await r.json() as Result;const until=Date.now()+12000;while(body.view.restaurant.progress.active&&Date.now()<until){await new Promise(resolve=>setTimeout(resolve,30));try{const next=await fetch(ready.url+'/api/cases/'+body.view.case.caseId,{headers:{cookie},signal:AbortSignal.timeout(3000)});body=await next.json() as Result;}catch(error){throw Error('HTTP host failed: '+stderr,{cause:error});}}return{status:r.status,body};},async alive(){return(await fetch(ready.url+'/api/session',{headers:{cookie}})).status;},async close(){if(child.exitCode===null&&child.signalCode===null){child.send('close');await Promise.race([once(child,'exit'),new Promise<void>(r=>{const timer=setTimeout(()=>{child.kill('SIGKILL');r();},5000);timer.unref();})]);}}};
}
function assertReadFaultBinding(cdp:Awaited<ReturnType<typeof loopbackCdp>>){
 const held=cdp.events.find(e=>e.event==='HELD_READ'),duplicate=cdp.events.find(e=>e.event==='DUPLICATE_DURING_READ');
 assert.ok(held?.sessionId&&held.targetId);assert.ok(duplicate);assert.equal(duplicate.sessionId,held.sessionId);assert.equal(duplicate.targetId,held.targetId);
 console.log('CDP_FAULT_BINDING',JSON.stringify({held,duplicate}));
}
test('Round25 C1: real CDP init duplicate fails only its session; AUTO next engine reads through HTTP/PGlite',{timeout:35000},async()=>{const cdp=await loopbackCdp();cdp.plan('INIT','HEALTHY');const host=await service(cdp,true);try{const r=await host.read();assert.equal(r.status,201);assert.equal(r.body.view.restaurant.readStatus.kind,'RESULTS');assert.equal(await host.alive(),200);assert.ok(cdp.events.some(e=>e.event==='DUPLICATE_DURING_INIT'));assert.equal(host.reports.at(-1)?.engine,'CHROMIUM');assert.doesNotMatch(host.stderr,/Duplicate target/);}finally{await host.close();await cdp.close();}});
test('Round25 C1: real CDP read duplicate isolates concurrent healthy HTTP read and subsequent request',{timeout:45000},async()=>{const cdp=await loopbackCdp();cdp.plan('READ','HEALTHY','HEALTHY');const host=await service(cdp);try{const victim=host.read().then(value=>({value}),error=>({error:String(error)}));await cdp.waitForRead();const healthy=await host.read();assert.equal(healthy.body.view.restaurant.readStatus.kind,'RESULTS');cdp.releaseRead();const failed=await victim;assert.ok('value'in failed,JSON.stringify(failed));assert.ok(host.reports.some(r=>r.status==='FAILED'&&r.code==='BROWSER_RUNTIME_FAILED'&&r.isRuntimeFailure),'Per-read reports: '+JSON.stringify(host.reports));assert.equal(await host.alive(),200);const next=await host.read();assert.equal(next.body.view.restaurant.readStatus.kind,'RESULTS');assertReadFaultBinding(cdp);}finally{await host.close();await cdp.close();}});
test('Round25 C1: unrelated host uncaught exceptions still terminate the real HTTP host',{timeout:20000},async()=>{const cdp=await loopbackCdp(),host=await service(cdp);try{const exited=once(host.child,'exit');host.child.send('unrelated');const [code]=await exited;assert.equal(code,1);assert.match(host.stderr,/UNRELATED_HOST_ERROR_SENTINEL/);}finally{await host.close();await cdp.close();}});
test('Round25 C1: failed CDP operation rejects while a parallel session and next session remain readable',{timeout:20000},async()=>{
 const cdp=await loopbackCdp();cdp.plan('READ','HEALTHY','HEALTHY');const Runtime=process.env.KEENWAY_CDP_DIST==='1'?(await import(new URL('../../../dist/infrastructure/browser/cloudflare-browser-run.js',import.meta.url).href)).CloudflareBrowserRun as typeof CloudflareBrowserRun:CloudflareBrowserRun;const runtime=new Runtime({accountId:'fixture',apiToken:'fixture',engineMode:'CHROMIUM_ONLY',cdpEndpoint:cdp.endpoint});const sessions:Awaited<ReturnType<typeof runtime.openSession>>[]=[];
 const open = async () => {
  // Match the production HTTP host: each session owns a distinct isolated page.
  const session = await runtime.openSession({signal:new AbortController().signal,networkPolicy:{
   documentOrigins:[new URL(cdp.page).origin],startupDocuments:[cdp.page],staticResources:[],dynamicReads:[],
  }});
  sessions.push(session);
  await session.prepareNavigation?.(cdp.page,{timeoutMs:3000});
  await session.navigate(cdp.page,{timeoutMs:3000});
  return session;
 };
 try {
  const a = await open();
  const failed = a.snapshot().then(()=>({code:'UNEXPECTED_SUCCESS',cause:undefined}),error=>({code:error.code,cause:error.cause}));
  await cdp.waitForRead();
  const b = await open();
  assert.match((await b.snapshot()).text,/Controlled read succeeded/);
  cdp.releaseRead();
  const failure = await failed;
  assert.equal(failure.code,'BROWSER_RUNTIME_FAILED');
  assert.match(JSON.stringify(failure.cause),/Duplicate target/);
  assertReadFaultBinding(cdp);
  assert.equal(a.isClosed?.(),true);
  assert.match((await b.snapshot()).text,/Controlled read succeeded/);
  const next = await open();
  assert.match((await next.snapshot()).text,/Controlled read succeeded/);
 }finally{await Promise.all(sessions.map(s=>s.close()));await cdp.close();}
});

test("isolated CDP forwards 429 status and Retry-After to the host", { timeout: 20_000 }, async () => {
  const cdp = await loopbackCdp();
  const url = new URL("/rate-limited", cdp.page).href;
  const runtime = new CloudflareBrowserRun({ accountId: "fixture", apiToken: "fixture", engineMode: "CHROMIUM_ONLY", cdpEndpoint: cdp.endpoint });
  const observed: import("../../infrastructure/browser/browser-runtime.js").BrowserResponseHeaders[] = [];
  const origin = new URL(url).origin;
  let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
  try {
    session = await runtime.openSession({
      signal: new AbortController().signal,
      networkPolicy: { documentOrigins: [origin], startupDocuments: [url], staticResources: [], dynamicReads: [] },
      onResponseHeaders: event => observed.push(event),
    });
    await session.prepareNavigation?.(url, { timeoutMs: 3000 });
    await session.navigate(url, { timeoutMs: 3000 });
    assert.deepEqual(observed.find(event => event.status === 429), {
      url, status: 429, retryAfter: "60", method: "GET", resourceType: "document", mainDocument: true,
    });
  } finally {
    await session?.close();
    await cdp.close();
  }
});

test("isolated CDP keeps a failed session closed after a queued worker reply", {timeout:20_000}, async () => {
  const cdp = await loopbackCdp();
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",cdpEndpoint:cdp.endpoint});
  const controller = new AbortController();
  let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
  try {
    session = await runtime.openSession({signal:controller.signal});
    const worker = (session as unknown as {worker:Worker}).worker;
    const entries = session.entryNavigationEvents?.();
    controller.abort();
    assert.equal(session.isClosed?.(),true);
    // Deliver a queued reply on the same turn, before worker exit removes the listener.
    assert.equal(worker.emit("message",{kind:"reply",id:1,value:undefined,state:{closed:false,entries:[]}}),true);
    assert.equal(session.isClosed?.(),true);
    assert.equal(session.entryNavigationEvents?.(),entries);
    await assert.rejects(session.snapshot(),{code:"BROWSER_ABORTED"});
  } finally {
    await session?.close();
    await cdp.close();
  }
});

test("remote CDP observes hundreds of controls with bounded requests and preserves action identity", {timeout:45_000}, async () => {
  const page = `<!doctype html><title>Batch control fixture</title>
    <button id="replace" onclick="document.querySelector('#replaceable').replaceWith(document.querySelector('#replaceable').cloneNode(true))">Replace node</button>
    <button id="replaceable">Same target</button>
    <input id="query" aria-label="Search terms">
    <select id="party" aria-label="Party size"><option value="2">Two</option><option value="4">Four</option></select>
    <div role="combobox" aria-label="Area" aria-expanded="true" aria-controls="areas">Pick an area</div>
    <div role="listbox" id="areas"><div role="option">Shibuya</div></div>
    <div id="shadow"></div><button style="display:contents"><span>Contents button</span></button>
    <table><caption>December 2026</caption><tbody><tr><td>1</td><td><button data-year="2026" data-month="12" data-day="2" class="date-hint">2</button></td></tr></tbody></table>
    <div>${Array.from({length:520}, (_, i) => `<button>Control ${i}</button>`).join('')}</div>
    <div hidden>${'<button>Hidden control</button>'.repeat(30)}</div>
    <script>
      const root = document.querySelector('#shadow').attachShadow({mode:'open'});
      root.innerHTML = '<button>Shadow button</button>';
      root.firstChild.onclick = event => { event.currentTarget.textContent = 'Clicked shadow' };
    </script>`;
  const cdp = await loopbackCdp(page);
  const Runtime = process.env.KEENWAY_CDP_DIST === '1'
    ? (await import(new URL('../../../dist/infrastructure/browser/cloudflare-browser-run.js', import.meta.url).href)).CloudflareBrowserRun as typeof CloudflareBrowserRun
    : CloudflareBrowserRun;
  const runtime = new Runtime({accountId:'fixture', apiToken:'fixture', engineMode:'CHROMIUM_ONLY', cdpEndpoint:cdp.endpoint});
  let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
  try {
    session = await runtime.openSession({signal:new AbortController().signal});
    await session.navigate(cdp.page);
    const observe = async () => {
      cdp.requestCounts.clear();
      const controls = await session!.observeControls!([{selector:'.date-hint', labelPrefix:'Day', value:'DATE_PARTS'}]);
      const requests = [...cdp.requestCounts.values()].reduce((sum, count) => sum + count, 0);
      return {controls, requests, releases:cdp.requestCounts.get('Runtime.releaseObject') ?? 0};
    };
    const first = await observe();
    const second = await observe();
    console.log('CDP_OBSERVE_COUNTS', JSON.stringify([first,second].map(({controls,requests,releases}) => ({controls:controls.length,requests,releases}))));
    for (const {controls,requests} of [first,second]) {
      assert.ok(controls.length >= 530, `observed ${controls.length} controls`);
      assert.ok(requests <= 24, `observed ${requests} CDP requests`);
      assert.equal(controls.filter(control => control.value === '2026-12-02').length, 1);
      assert.ok(controls.some(control => control.calendarDate === '2026-12-01'));
      assert.ok(!controls.some(control => control.label === 'Hidden control'));
    }
    const control = (label: string, controls = second.controls) => {
      const match = controls.find(item => item.label === label);
      assert.ok(match, label);
      return match;
    };
    assert.equal(control('Contents button').visible, true);
    for (const label of ['Party size', 'Area']) {
      assert.match(control(label).stableKey, /\|control:\d+$/);
      assert.equal(control(label, first.controls).stableKey, control(label).stableKey);
    }
    assert.deepEqual(control('Party size').options?.map(option => option.value), ['2','4']);
    assert.equal(control('Shibuya').optionOwnerId, control('Area').id);
    assert.equal(control('Area').selectionReadback?.menuClosed, false);
    await session.click(control('Shadow button').id);
    await session.fill(control('Search terms').id, 'sushi');
    assert.deepEqual(await session.select!(control('Party size').id, '4'), ['4']);
    await session.click(control('Replace node').id);
    cdp.requestCounts.clear();
    await assert.rejects(session.click(control('Same target').id), {code:'BROWSER_STALE_TARGET'});
    assert.equal(cdp.requestCounts.get('Runtime.callFunctionOn'), 1, 'A stale target needs only one page-side preflight');
    assert.equal(cdp.requestCounts.get('Input.dispatchMouseEvent') ?? 0, 0, 'A replaced node is never clicked');
    const next = await observe();
    assert.ok(next.controls.some(item => item.label === 'Clicked shadow'));
    assert.equal(control('Search terms', next.controls).value, 'sushi');
    assert.equal(control('Party size', next.controls).value, '4');
    await session.navigate(cdp.page);
    assert.notEqual(control('Party size', (await observe()).controls).stableKey, control('Party size').stableKey);
  } finally {
    await session?.close();
    await cdp.close();
  }
});

for (const mode of ["BLOCK_THEN_RECOVER", "DISPATCH_THEN_TIMEOUT"] as const) {
  test(`isolated CDP native GET submit: ${mode}`, { timeout: 25_000 }, async () => {
    const overlay = "query-overlay";
    const requests: string[] = [];
    const rejected: Array<{ detail: string | undefined; requests: number; closed: boolean | undefined }> = [];
    const diagnostics: BrowserExecutionDiagnostic[] = [];
    const cdp = await loopbackCdp(`<!doctype html><title>Public query</title>
      <form method="get" action="/results">
        <input type="hidden" name="area" value="Tokyo">
        <button type="submit" name="search_type" value="restaurants">Find results</button>
      </form>
      <div id="${overlay}" style="position:fixed; inset:0; z-index:1; background:#fff"></div>
      <script>document.addEventListener('keydown', event => {
        if (event.key === 'Escape') document.getElementById('${overlay}')?.remove();
      });</script>`, (request, response) => {
      if (!request.url?.startsWith("/results?")) return false;
      requests.push(request.url);
      if (mode === "BLOCK_THEN_RECOVER") {
        response.writeHead(200, { "content-type": "text/html" });
        response.end("<title>Public result</title><h1>Search completed</h1>");
      }
      // In timeout mode the admitted navigation reaches the receiver and
      // leaves its response pending until the browser abandons the document.
      return true;
    });
    const runtime = new CloudflareBrowserRun({ accountId: "fixture", apiToken: "fixture", engineMode: "CHROMIUM_ONLY", cdpEndpoint: cdp.endpoint });
    const signal = new AbortController().signal;
    const origin = new URL(cdp.page).origin;
    let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
    let attempts = 0;
    const executor = new BrowserTaskExecutor(runtime, {
      maxAutomaticElapsedMs: 22_000, maxModelCallsPerCandidate: 4, maxModelCallsTotal: 4, maxOperationsPerCandidate: 32,
      modelDecision: { async decide(value) {
        const target = value.observation.targets.find(item => item.label === "Find results");
        assert.ok(target && target.availableActions?.includes("CLICK"), JSON.stringify(value.observation.targets));
        if (++attempts > 2) throw new Error("Unexpected extra submit decision");
        return { type: "CLICK", targetRef: target.ref, reason: "Read the current public search" };
      } },
      onDiagnostic(event) {
        diagnostics.push(event);
        if (event.event === "REJECTED") rejected.push({ detail: event.detail, requests: requests.length, closed: session?.isClosed?.() });
      },
    });
    try {
      session = await executor.acquire(signal, "CDP_FIXTURE", "DISCOVERY", {
        documentOrigins: [origin], startupDocuments: [cdp.page], genericPublicRead: true, staticResources: [], dynamicReads: [],
      });
      assert.ok(session instanceof IsolatedCloudflareSession);
      await session.prepareNavigation?.(cdp.page);
      await session.navigate(cdp.page);
      // Shorten only this fixture's real worker operation. The executor still
      // supplies its normal production navigation budget.
      const click = session.click.bind(session);
      let workerFailure: BrowserTransportError | undefined;
      session.click = async (target, options) => {
        try { await click(target, { ...options, timeoutMs: 2_500 }); }
        catch (error) {
          assert.ok(error instanceof BrowserRuntimeError);
          workerFailure = error.cause as BrowserTransportError;
          throw error;
        }
      };
      const run = executor.runSkill({
        taskId: "remote-get-form", session, signal, source: "CDP_FIXTURE", stage: "DISCOVERY",
        allowedOrigins: [origin], objective: "Read the observed public GET result", goal: { outlet: { name: "Public fixture" }, hardCriteria: [] },
        onBeforeClick: () => {
          if (mode === "DISPATCH_THEN_TIMEOUT") cdp.uncoverAfterHit(overlay);
        },
        completion: page => ({
          complete: page.text.includes("Search completed"), reason: "Wait for the public result",
          resultBusy: false, resultKey: page.url,
        }),
      });
      if (mode === "BLOCK_THEN_RECOVER") {
        const result = await run;
        assert.equal(result.status, "COMPLETED");
        assert.deepEqual(rejected, [{ detail: "ACTION_OBSTRUCTED", requests: 0, closed: false }]);
        assert.equal(requests.length, 1);
        assert.equal(attempts, 2);
        assert.equal(session.isClosed(), false);
        assert.equal(workerFailure?.clickPhase, "BEFORE_DISPATCH");
        assert.equal(workerFailure?.actionability, "POINTER_OBSTRUCTED");
        assert.equal(workerFailure?.timeout, true);
        assert.doesNotMatch(JSON.stringify(workerFailure), /query-overlay|<div|Call log/);
        const receipt = result.snapshot.networkRequests?.find(row => row.pathname === "/results" && row.formSubmission)?.formSubmission;
        assert.ok(receipt, "the Guard admits the named submitter with a form receipt");
        assert.equal(receipt.actionPathname, "/results");
        assert.deepEqual(receipt.fields.map(field => [field.key, field.source]), [["area", "PAGE"], ["search_type", "PAGE"]]);
        const received = new URL(requests[0]!, origin);
        assert.equal(received.searchParams.get("area"), "Tokyo");
        assert.equal(received.searchParams.get("search_type"), "restaurants");
      } else {
        await assert.rejects(run, { code: "BROWSER_TIMEOUT" });
        assert.ok(cdp.events.some(event => event.event === "OBSTRUCTION_HIT"), "Playwright saw the overlay before dispatch");
        assert.deepEqual(rejected.map(({detail, requests}) => ({detail, requests})), [{ detail: "ACTION_POST_CLICK_TIMEOUT", requests: 1 }]);
        assert.equal(requests.length, 1);
        assert.equal(attempts, 1);
        assert.equal(workerFailure?.clickPhase, "AFTER_DISPATCH");
        assert.equal(workerFailure?.actionability, undefined);
        assert.equal(workerFailure?.timeout, true);
        assert.equal(workerFailure?.cause?.message, "The browser observed a main-frame navigation during the click");
        for (let i = 0; i < 100 && !session.isClosed(); i++) await delay(25);
        assert.equal(session.isClosed(), true);
        assert.equal(diagnostics.some(event => event.detail?.startsWith("ACTION_OBSTRUCTION_RECOVERED")), false);
      }
      const submits = diagnostics.filter(event => event.event === "OPERATION_STARTED" && event.detail === "SUBMIT_PUBLIC_QUERY");
      const dismisses = diagnostics.filter(event => event.event === "OPERATION_STARTED" && event.detail === "DISMISS_TRANSIENT_OBSTRUCTION");
      assert.equal(submits.length, mode === "BLOCK_THEN_RECOVER" ? 2 : 1);
      assert.equal(dismisses.length, mode === "BLOCK_THEN_RECOVER" ? 1 : 0);
      assert.equal(cdp.events.filter(event => event.event === "CONNECTED").length, 1);
    } finally {
      await executor.closeAll();
      await session?.close();
      await cdp.close();
    }
  });
}

const submitDeadlineCases = [
  { mode: "EVIDENCE_BLOCKED", stage: "FORM_EVIDENCE_BLOCKED", first: 0, next: 0, retire: false },
  { mode: "EVIDENCE_TIMEOUT", stage: "FORM_EVIDENCE_TIMEOUT", first: 0, next: 0, retire: false },
  { mode: "FIRST_HEADERS", stage: "ROUTE_FETCH_HEADERS", first: 1, next: 0, retire: false },
  { mode: "REDIRECT_HEADERS", stage: "REDIRECT_WAIT", first: 1, next: 1, retire: true },
  { mode: "REDIRECT_BODY", stage: "REDIRECT_WAIT", first: 1, next: 1, retire: true },
  { mode: "REDIRECT_OK", stage: undefined, first: 1, next: 1, retire: false },
] as const;

for (const sample of submitDeadlineCases) {
  test(`isolated CDP settles the guarded form inside the click RPC: ${sample.mode}`, { timeout: 25_000 }, async () => {
    const formTimeout = 1_500, clickTimeout = 5_000;
    assert.ok(clickTimeout > formTimeout);
    const field = '<input type="hidden" name="area" value="Tokyo">';
    // A cross-origin form cannot borrow the observed document's evidence.
    const action = sample.mode === "EVIDENCE_BLOCKED"
      ? `onsubmit="this.action = 'http://localhost:' + location.port + '/results'"` : "";
    const arrivals: string[] = [];
    const cdp = await loopbackCdp(`<!doctype html><title>Form deadline</title>
      <form action="/results" method="get" ${action}>${field}<button type="submit">Find results</button></form>`,
    (request, response) => {
      const path = request.url?.split("?", 1)[0];
      if (path !== "/results" && path !== "/terminal") return false;
      arrivals.push(path);
      if (sample.mode === "FIRST_HEADERS" || path === "/terminal" && sample.mode === "REDIRECT_HEADERS") return true;
      if (path === "/results") {
        response.writeHead(302, { location: "/terminal" });
        response.end();
      } else {
        response.writeHead(200, { "content-type": "text/html" });
        if (sample.mode === "REDIRECT_BODY") {
          // Enough document bytes for Chromium to commit, then leave the body open.
          response.write("<title>Result</title><h1>Partial result</h1>" + " ".repeat(4_096));
        } else response.end("<title>Result</title><h1>Search completed</h1>");
      }
      return true;
    });
    const runtime = new CloudflareBrowserRun({ accountId: "fixture", apiToken: "fixture", engineMode: "CHROMIUM_ONLY", cdpEndpoint: cdp.endpoint });
    type Finish = Parameters<PostgresPilotStore["finishRead"]>;
    let recorded: PilotProperties | undefined;
    const quota = new PilotReadQuota({
      admitRead: async () => null,
      async finishRead(...args: Finish) { recorded = (await args[6]?.())?.props; },
      report() {},
    } as unknown as PostgresPilotStore, () => new Date());
    const signal = new AbortController().signal;
    const origin = new URL(cdp.page).origin;
    let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
    let decisions = 0;
    let clickMs = 0, attemptedClicks = 0, returnedNormally = false;
    const diagnostics: BrowserExecutionDiagnostic[] = [];
    const executor = new BrowserTaskExecutor(runtime, {
      maxAutomaticElapsedMs: 22_000, maxModelCallsPerCandidate: 4, maxModelCallsTotal: 4, maxOperationsPerCandidate: 32,
      modelDecision: { async decide(value) {
        if (++decisions > 1) return { type: "REQUEST_HUMAN_HELP", reason: "This fixture only submits once" };
        const button = value.observation.targets.find(item => item.label === "Find results");
        assert.ok(button && button.availableActions?.includes("CLICK"));
        return { type: "CLICK", targetRef: button.ref, reason: "Read the observed result" };
      } },
      onDiagnostic(event) { diagnostics.push(event); quota.observeSource(event); },
    });
    try {
      await quota.run("receiver-fixture", "case:receiver-fixture", sample.mode, "REFRESH", async () => {
        session = await executor.acquire(signal, "CDP_FIXTURE", "DISCOVERY", {
          documentOrigins: [origin], startupDocuments: [cdp.page], staticResources: [], dynamicReads: [],
        });
        assert.ok(session instanceof IsolatedCloudflareSession);
        await session.prepareNavigation?.(cdp.page, { timeoutMs: formTimeout });
        await session.navigate(cdp.page);
        const click = session.click.bind(session);
        session.click = async (id, options) => {
          attemptedClicks++;
          const start = performance.now();
          try {
            await click(id, { ...options, timeoutMs: clickTimeout });
            returnedNormally = true;
          } finally { clickMs = performance.now() - start; }
        };
        const reading = executor.runSkill({
          taskId: "fixed-form-deadline", session, signal, source: "CDP_FIXTURE", stage: "DISCOVERY",
          allowedOrigins: [origin], objective: "Read the observed GET result", goal: { outlet: { name: "Public fixture" }, hardCriteria: [] },
          onBeforeClick() { if (sample.mode === "EVIDENCE_TIMEOUT") cdp.holdNextFormEvidence(); },
          completion: page => ({ complete: page.text.includes("Search completed"), reason: "Wait for public results",
            resultBusy: false, resultKey: page.url }),
        });
        if (sample.retire) {
          await assert.rejects(reading, (error: unknown) => {
            assert.ok(error instanceof BrowserRuntimeError);
            assert.equal(error.code, "BROWSER_TIMEOUT");
            const facts = classifyBrowserActionError(error);
            assert.equal(facts.timeout, true);
            assert.equal(facts.clickPhase, "AFTER_DISPATCH");
            assert.equal(facts.submitStage, "REDIRECT_WAIT");
            return true;
          });
          assert.equal(session.isClosed(), true, JSON.stringify({ clickMs, events: cdp.events, arrivals }));
          const cleanupDeadline = performance.now() + 1_000;
          while (!cdp.requestCounts.get("Target.disposeBrowserContext") && performance.now() < cleanupDeadline) await delay(20);
          assert.ok(cdp.requestCounts.get("Target.disposeBrowserContext"), "Guard retirement must reach Chromium");
        } else if (sample.mode === "REDIRECT_OK") {
          const result = await reading;
          assert.equal(result.status, "COMPLETED");
          await delay(formTimeout + 100);
          assert.match((await session.snapshot()).text, /Search completed/);
          assert.equal(session.isClosed(), false);
        } else {
          try { await reading; }
          catch (error) {
            // Chromium can display its own error document after Guard aborts.
            assert.ok(error instanceof BrowserRuntimeError && error.code === "UNEXPECTED_PAGE");
          }
          assert.equal(session.isClosed(), false);
        }
      });
      assert.equal(attemptedClicks, 1);
      assert.equal(returnedNormally, !sample.retire);
      assert.equal(arrivals.filter(path => path === "/results").length, sample.first);
      assert.equal(arrivals.filter(path => path === "/terminal").length, sample.next);
      if (sample.mode === "EVIDENCE_TIMEOUT") assert.ok(cdp.events.some(event => event.event === "HELD_FORM_EVIDENCE"));
      if (sample.mode === "REDIRECT_BODY") assert.ok(cdp.events.some(event => event.event === "TERMINAL_COMMIT"));
      assert.ok(clickMs < clickTimeout - 1_000, JSON.stringify({ clickMs, mode: sample.mode }));
      if (!["REDIRECT_OK", "EVIDENCE_BLOCKED"].includes(sample.mode)) assert.ok(clickMs >= formTimeout - 160, JSON.stringify({ clickMs, mode: sample.mode }));
      const operations = diagnostics.filter(event => event.operationTiming?.name === "SUBMIT_PUBLIC_QUERY");
      assert.equal(operations.length, 1);
      assert.equal(operations[0]?.event, sample.retire ? "OPERATION_FAILED" : "OPERATION_FINISHED");
      assert.equal(operations[0]?.submitStage, sample.stage);
      assert.equal(diagnostics.filter(event => event.event === "REJECTED").length, sample.retire ? 1 : 0);
      assert.equal(diagnostics.some(event => event.detail === "DISMISS_TRANSIENT_OBSTRUCTION"), false);
      assert.equal(cdp.events.filter(event => event.event === "CONNECTED").length, 1);
      const browserOps = recorded?.browserOps as { POST_CLICK_STAGE?: unknown } | undefined;
      assert.ok(browserOps);
      assert.deepEqual(browserOps.POST_CLICK_STAGE, sample.stage ? { [sample.stage]: 1 } : undefined);
    } finally {
      await executor.closeAll();
      await session?.close();
      await cdp.close();
    }
  });
}

for (const form of ["named submitter", "Tabelog click-time sw"] as const) {
  test(`isolated CDP captures ${form} with 175 ms one-way latency`, { timeout: 65_000 }, async () => {
    const document = form === "named submitter"
      ? '<form method="get" action="/results"><input name="q" aria-label="Query"><button type="submit" name="search_type" value="restaurants">Search</button></form>'
      : (await readFile(new URL("../fixtures/seed-readiness/search-entrance.html", import.meta.url), "utf8"))
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<link\b[^>]*>/gi, "")
        .replace('action="https://tabelog.com/en/rstLst/"', 'action="/results"')
        .replace("</body>", `<style>.js-keyword-suggest-input,.js-keyword-suggest-form-submit{position:fixed;top:10px;left:10px;z-index:999;width:180px;height:36px}
          .js-keyword-suggest-form-submit{left:205px}</style><script>
          const form=document.querySelector(".js-keyword-suggest-form");
          form.querySelector("button.js-keyword-suggest-form-submit").onclick=()=>{
            form.querySelector("[name=sw]").value=form.querySelector(".js-keyword-suggest-input").value;
            form.submit();
          };
        </script></body>`);
    const arrivals: URL[] = [];
    const cdp = await loopbackCdp(document, (request, response) => {
      const url = new URL(request.url!, "http://127.0.0.1");
      response.setHeader("content-type", "text/html");
      response.setHeader("content-security-policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'self'");
      if (url.pathname === "/results") arrivals.push(url);
      response.end(url.pathname === "/page" ? document : "<h1>Verified result</h1>");
      return true;
    }, { oneWayDelayMs: 175 });
    const runtime = new CloudflareBrowserRun({ accountId: "fixture", apiToken: "fixture", cdpEndpoint: cdp.endpoint,
      engineMode: "CHROMIUM_ONLY", connectTimeoutMs: 20_000 });
    const origin = new URL(cdp.page).origin;
    const signal = new AbortController().signal;
    let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
    try {
      session = await runtime.openSession({ signal, networkPolicy: { documentOrigins: [origin], startupDocuments: [cdp.page], staticResources: [], dynamicReads: [] } });
      await session.prepareNavigation?.(cdp.page, { timeoutMs: 20_000 });
      await session.navigate(cdp.page, { timeoutMs: 20_000 });
      const controls = await session.observeControls!();
      const native = form === "named submitter";
      const query = native ? 'input[name=q]' : '.js-keyword-suggest-input';
      await session.fill(query, "Shibuya", { inputSource: "AREA", timeoutMs: 12_000 });
      const button = controls.find(item => item.kind === "BUTTON" && (native ? item.label === "Search"
        : item.structure?.classes.includes("js-keyword-suggest-form-submit")));
      assert.ok(button);
      await session.click(button.id, { timeoutMs: 20_000 });
      assert.equal(session.lastSubmitFailureStage?.(), undefined);
      const result = await session.snapshot();
      assert.match(result.text, /Verified result/);
      assert.equal(arrivals.length, 1);
      assert.equal(arrivals[0]!.searchParams.get(native ? "q" : "sw"), "Shibuya");
      if (native) assert.equal(arrivals[0]!.searchParams.get("search_type"), "restaurants");
      const receipt = result.networkRequests?.find(read => read.pathname === "/results" && read.formSubmission)?.formSubmission;
      assert.ok(receipt);
      assert.ok(receipt.fields.some(field => field.key === (native ? "search_type" : "sw")));
    } finally {
      await session?.close();
      await cdp.close();
    }
  });
}

test("Phase 3e: guarded snapshot and controls use fewer physical CDP commands", {timeout:25_000}, async () => {
  const cdp = await loopbackCdp('<!doctype html><title>Observed read</title><form method="get"><input name="q" aria-label="Search"><button>Find</button></form>', undefined, {oneWayDelayMs:10});
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",cdpEndpoint:cdp.endpoint});
  const origin = new URL(cdp.page).origin;
  let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
  try {
    session = await runtime.openSession({signal:new AbortController().signal,networkPolicy:{documentOrigins:[origin],startupDocuments:[cdp.page],staticResources:[],dynamicReads:[]}});
    await session.prepareNavigation?.(cdp.page,{timeoutMs:5_000});
    await session.navigate(cdp.page,{timeoutMs:5_000});
    cdp.requestCounts.clear();
    const {snapshot, controls} = session.snapshotAndControls
      ? await session.snapshotAndControls()
      : {snapshot: await session.snapshot(), controls: await session.observeControls!()};
    const requests = [...cdp.requestCounts.values()].reduce((sum, count) => sum + count, 0);
    console.log("PHASE_3E_CDP_OBSERVATION", JSON.stringify(Object.fromEntries(cdp.requestCounts)));
    assert.equal(snapshot.title,"Observed read");
    assert.match(snapshot.visibleHtml ?? "", /<form/);
    assert.ok(controls.some(control => control.label === "Search"));
    assert.ok(requests <= 15, "guarded snapshot plus controls used " + requests + " actual CDP commands");
  } finally {
    await session?.close();
    await cdp.close();
  }
});

test("Phase 3e: combined CDP observation preserves PENDING and native form provenance", {timeout:25_000}, async () => {
  let arrived = 0;
  const cdp = await loopbackCdp(
    '<!doctype html><title>Wait for current results</title><body aria-busy="true">'
      + '<p>Old results</p><form method="get" action="/results"><button name="area" value="Tokyo">Find</button></form>'
      + '<div style="display:contents"><label>Guests <select name="guests"><option value="2">2</option><option value="4" selected>4</option></select></label></div>'
      + '<div hidden>Hidden fixture node</div>',
    (request, response) => {
      if (request.url !== "/results?area=Tokyo") return false;
      arrived++;
      response.setHeader("content-type","text/html");
      response.end("<title>Current results</title><h1>Current results</h1>");
      return true;
    }, {oneWayDelayMs:10},
  );
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",cdpEndpoint:cdp.endpoint});
  const origin = new URL(cdp.page).origin;
  let session: Awaited<ReturnType<typeof runtime.openSession>> | undefined;
  try {
    session = await runtime.openSession({signal:new AbortController().signal,networkPolicy:{
      documentOrigins:[origin],startupDocuments:[cdp.page],staticResources:[],dynamicReads:[],genericPublicRead:true,
    }});
    await session.prepareNavigation?.(cdp.page,{timeoutMs:5_000});
    await session.navigate(cdp.page,{timeoutMs:5_000});
    const before = await session.snapshot();
    assert.equal(await session.waitForSettled?.(before,400),false);
    const pending = await session.snapshotAndControls!();
    assert.equal(pending.snapshot.settlement,"PENDING");
    assert.match(pending.snapshot.text,/Old results/);
    assert.match(pending.snapshot.visibleHtml ?? "",/<option[^>]+value="4"[^>]+selected/);
    assert.doesNotMatch(pending.snapshot.visibleHtml ?? "",/Hidden fixture node/);
    assert.ok(pending.controls.some(control => control.options?.some(option => option.value === "4" && option.selected)));
    assert.ok(pending.snapshot.settlementDiagnostics?.contentBusySelectors?.includes('[aria-busy="true"]'));
    assert.equal(arrived,0);
    const find = pending.controls.find(control => control.label === "Find");
    assert.ok(find?.formObservation,"combined observation attaches trusted form provenance");
    await session.click(find.id,{timeoutMs:8_000});
    assert.equal(await session.waitForSettled?.(pending.snapshot,4_000),true);
    const after = await session.snapshotAndControls!();
    assert.equal(after.snapshot.settlement,"SETTLED");
    assert.match(after.snapshot.text,/Current results/);
    assert.equal(arrived,1);
    const receipt = after.snapshot.networkRequests?.find(row => row.pathname === "/results")?.formSubmission;
    assert.equal(receipt?.actionPathname,"/results");
    assert.deepEqual(receipt?.fields.map(field => [field.key, field.source]),[["area","PAGE"]]);
  } finally {
    await session?.close();
    await cdp.close();
  }
});

test("worker RPC preserves the inner action deadline plus five seconds before retiring", {timeout: 20_000}, async t => {
  const cdp = await loopbackCdp();
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",cdpEndpoint:cdp.endpoint});
  const session = await runtime.openSession({signal:new AbortController().signal});
  try {
    const {worker} = session as unknown as {worker: import("node:worker_threads").Worker};
    const send = worker.postMessage.bind(worker);
    const shutdowns: unknown[] = [];
    worker.postMessage = message => {
      if (message.kind === "call" && message.method === "fill") return; // Simulate a lost RPC.
      if (message.kind === "shutdown") shutdowns.push(message);
      send(message);
    };
    t.mock.timers.enable({apis:["setTimeout"]});
    const error = session.fill("unobserved fixture input", "query", {timeoutMs: 8_000}).catch(value => value);
    // Keep execution on this turn so the worker cannot deliver any reply.
    t.mock.timers.tick(12_999);
    assert.equal(session.isClosed?.(), false);
    t.mock.timers.tick(1);
    assert.equal(session.isClosed?.(), true);
    assert.match(String(await error), /Remote browser operation timed out/);
    assert.equal(shutdowns.length, 1);
    t.mock.timers.reset();
    await session.close();
    assert.equal(cdp.requestCounts.get("Browser.close"), 1);
  } finally {
    t.mock.timers.reset();
    await session.close();
    await cdp.close();
  }
});

test("worker proactively closes the proxy when its current popup closes", {timeout: 20_000}, async () => {
  const cdp = await loopbackCdp('<a href="/popup" target="_blank" rel="opener">Open</a>', (request, response) => {
    if (request.url !== "/popup") return false;
    response.setHeader("content-type", "text/html");
    response.end('<title>Popup</title><script>setTimeout(() => window.close(), 900)</script>');
    return true;
  });
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",cdpEndpoint:cdp.endpoint});
  const session = await runtime.openSession({signal:new AbortController().signal});
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await session.navigate(cdp.page);
    const {worker} = session as unknown as {worker: import("node:worker_threads").Worker};
    const notice = new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), 2_500);
      worker.on("message", message => { if (message.kind === "closed") resolve(true); });
    });
    const link = (await session.observeControls!()).find(control => control.label === "Open");
    assert.ok(link);
    await session.openLink!(link.id, link.href);
    assert.equal(await notice, true);
    assert.equal(session.isClosed?.(), true);
  } finally {
    clearTimeout(timer);
    await session.close();
    await cdp.close();
  }
});

test("Patch B cancelling a pending remote handshake closes its actual worker socket", {timeout:15_000}, async () => {
  const {createServer} = await import("node:http");
  const server = createServer();
  const sockets = new Set<import("node:stream").Duplex>();
  let observed!: () => void;
  let disconnected!: () => void;
  const started = new Promise<void>(resolve => { observed = resolve; });
  const closed = new Promise<void>(resolve => { disconnected = resolve; });
  server.on("upgrade", (_request, socket) => {
    sockets.add(socket);
    socket.on("close", () => { sockets.delete(socket); disconnected(); });
    socket.on("end", () => socket.end());
    socket.resume();
    observed();
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",
    connectTimeoutMs:12_000,cdpEndpoint:"ws://127.0.0.1:"+address.port});
  const creation = new AbortController();
  try {
    const pending = runtime.openSession({signal:new AbortController().signal,creationSignal:creation.signal});
    await started;
    const refused = assert.rejects(pending,{code:"BROWSER_ABORTED"});
    creation.abort();
    await Promise.race([refused, delay(2_000).then(()=>assert.fail("Cancelled worker did not exit"))]);
    await Promise.race([closed, delay(2_000).then(()=>assert.fail("Cancelled worker still owns the handshake"))]);
    assert.equal(sockets.size,0);
  } finally {
    creation.abort();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
});

test("Patch B records only the allowlisted engine and code from a real Cloudflare-style 429", {timeout:15_000}, async () => {
  const {createServer} = await import("node:http");
  const server = createServer();
  server.on("upgrade", (_request, socket) => {
    socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nX-Private: secret-canary\r\nContent-Length: 13\r\n\r\nsecret-canary");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const runtime = new CloudflareBrowserRun({accountId:"fixture",apiToken:"fixture",engineMode:"CHROMIUM_ONLY",
    cdpEndpoint:"ws://127.0.0.1:"+address.port});
  const reports: Array<{type:string;props?:PilotProperties}> = [];
  const quota = new PilotReadQuota({
    async admitRead(){ return undefined; },
    async finishRead(_uid:unknown,_key:unknown,_stage:unknown,_now:unknown,_duration:unknown,_failure:unknown,summary:()=>Promise<{props?:PilotProperties}>) {
      const props = (await summary()).props;
      reports.push({type:"READ_FINISHED",...(props ? {props} : {})});
    },
    report(work:()=>Promise<void>){ void work(); },
    async recordEvent(record:{type:string;props?:PilotProperties}) { reports.push(record); },
  } as unknown as PostgresPilotStore,()=>new Date());
  const diagnostics: BrowserExecutionDiagnostic[] = [];
  const executor = new BrowserTaskExecutor(runtime,{maxAutomaticElapsedMs:30_000,maxModelCallsPerCandidate:4,
    maxModelCallsTotal:4,maxOperationsPerCandidate:8,onDiagnostic:event=>{ diagnostics.push(event);quota.observeSource(event); }});
  try {
    await quota.run("pilot","case","request","EDIT",async()=>{
      await assert.rejects(executor.acquire(new AbortController().signal,"WEBSITE","FACTS"),{code:"BROWSER_RUNTIME_FAILED"});
    });
    const failure = diagnostics.find(event=>event.event==="SESSION_OPEN_FAILED");
    assert.deepEqual(failure?.openFailure,{engine:"CHROMIUM",reason:"CF_429"});
    const readFinished=reports.find(report=>report.type==="READ_FINISHED");
    assert.deepEqual((readFinished?.props?.browserOps as Record<string,unknown>)?.SESSION_OPEN_FAILURES,{CHROMIUM:{CF_429:1}});
    assert.ok(reports.some(report=>report.type==="SOURCE_READ_HEALTH" && report.props?.browser_engine==="CHROMIUM"
      && report.props.session_open_reason==="CF_429" && report.props.is_429===true));
    assert.doesNotMatch(JSON.stringify({diagnostics,reports}),/secret-canary|127\.0\.0\.1|X-Private/);
  } finally {
    await executor.closeAll();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
});
