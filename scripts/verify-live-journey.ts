import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { request as playwrightRequest, chromium } from "playwright-core";
import { createLocalWebServer, DEFAULT_FIXTURE_PILOT_ACCESS } from "../src/server/local-web-server.js";
import { PersistentRestaurantAgentApplication, PilotSessionService } from "../src/application/persistent-restaurant-agent.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET as budget } from "../src/application/live-read-investigation-budget.js";
import { PilotReadQuota } from "../src/application/pilot-read-quota.js";
import { DeliveryReservedModelGateway } from "../src/application/delivery-reserved-model-gateway.js";
import { RunBoundedModelGateway } from "../src/application/run-bounded-model-gateway.js";
import { withBookingHandoffs } from "../src/application/restaurant-booking-handoff.js";
import { PGlite } from "@electric-sql/pglite";
import { applyPostgresMigrations } from "../src/infrastructure/postgres/migrations.js";
import { RestaurantSemanticInterpreter } from "../src/domains/restaurant/semantic-interpreter.js";
import { RestaurantPartySizeSupplementResolver } from "../src/domains/restaurant/party-size-supplement-resolver.js";
import { RestaurantAgentDecision } from "../src/domains/restaurant/agent-decision.js";
import { BrowserTaskExecutor } from "../src/infrastructure/browser/browser-task-executor.js";
import { browserRuntimeFromEnvironment } from "../src/infrastructure/browser/browser-runtime-factory.js";
import { ModelBrowserReadActionDecision } from "../src/infrastructure/browser/browser-action-decision.js";
import { DeepSeekModelGateway } from "../src/infrastructure/deepseek/deepseek-model-gateway.js";
import { PostgresPilotStore } from "../src/infrastructure/postgres/postgres-pilot-store.js";
import { TabelogBrowserAvailability } from "../src/integrations/tabelog/tabelog-browser-availability.js";
import { tabelogPublicReadNetworkPolicy } from "../src/integrations/tabelog/tabelog-public-query.js";
import { hasTabelogSelectedQuery } from "../src/integrations/tabelog/tabelog-query-controls.js";
import { GooglePlacesClient } from "../src/integrations/google/google-places-client.js";
import { createLiveReadAssembly } from "../src/integrations/restaurant-search/live-read-assembly.js";
import type { BrowserExecutionDiagnostic } from "../src/infrastructure/browser/browser-task-executor.js";
import type { BrowserSnapshot, BrowserRuntime, BrowserSession, BrowserReadNetworkObservation } from "../src/infrastructure/browser/browser-runtime.js";
import type { ModelInvocationRecord } from "../src/core/model/contracts.js";
import { openJourneyHandoff, refreshedJourneyHandoff } from "../src/harness/live-journey-refresh.js";
import type { BookingHandoffView } from "../src/domains/restaurant/booking-handoff.js";
import type { RestaurantCaseView } from "../src/application/agent-workspace.js";
import type { SqlExecutor, SqlDatabase, SqlQueryResult } from "../src/infrastructure/postgres/sql-database.js";

const { values } = parseArgs({ options: {
  mode: { type: "string", default: "all" },
  engine: { type: "string", default: "LOCAL_CHROMIUM" },
  case: { type: "string", default: "sukiyaki" },
} });
const { mode, engine, case: journey } = values;
assert.ok(journey === "sukiyaki" || mode === "l2"
  && (journey === "shellfish-allergy" || journey === "seafood-free"), "Unknown journey or dietary journey requested outside --mode=l2");
assert.ok(mode === "l1" || mode === "l2" || mode === "all", "Use --mode=l1|l2|all");
assert.ok(engine === "LOCAL_CHROMIUM" || engine === "CHROMIUM", "Use --engine=LOCAL_CHROMIUM|CHROMIUM");

for (const gate of ["KEENWAY_ALLOW_LIVE_RESTAURANT_READ", "KEENWAY_ALLOW_BROWSER_RUN"]) {
  assert.equal(process.env[gate], "1", `Set ${gate}=1 only for an explicitly approved Live run`);
}
if (process.env.DATABASE_URL) {
  const dbUrl = URL.parse(process.env.DATABASE_URL);
  assert.ok(dbUrl && ["postgres:", "postgresql:"].includes(dbUrl.protocol) &&
    ["127.0.0.1", "[::1]", "localhost"].includes(dbUrl.hostname)
    && !/(?:prod|production)/i.test(dbUrl.pathname) && !dbUrl.search,
  "Remote and production DATABASE_URL values are forbidden for this journey");
}
delete process.env.DATABASE_URL;
process.env.KEENWAY_BROWSER_ENGINE = engine;
process.env.KEENWAY_AUTH_MODE = "FIXTURE";
process.env.KEENWAY_RESTAURANT_PROVIDER_MODE = "LIVE_READ";
const required = ["DEEPSEEK_API_KEY", "DEEPSEEK_MODEL",
  ...(mode === "l1" ? [] : ["GOOGLE_MAPS_API_KEY"]),
  ...(engine === "CHROMIUM" ? ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"] : [])];
for (const key of required) assert.ok(process.env[key]?.trim(), `${key} is required`);
const todayTokyo = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", dateStyle: "short" }).format(new Date());
const date = new Date(Date.parse(todayTokyo) + 86_400_000).toISOString().slice(0, 10);
const root = resolve(".eval-artifacts/local");
const outputPath = resolve(process.env.KEENWAY_LIVE_JOURNEY_ARTIFACTS ?? resolve(root, "verify-live-journey-" + new Date().toISOString().replace(/[:.]/g, "-")));
const relativeOutput = relative(root, outputPath);
assert.ok(relativeOutput && !relativeOutput.startsWith(".."), "Journey artifacts must live under .eval-artifacts/local/");
await mkdir(outputPath, { recursive: true, mode: 0o700 });
const out = pathToFileURL(outputPath + "/");
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const write = async (file: string, value: unknown) => writeFile(new URL(file, out), JSON.stringify(value, null, 2)+"\n", { mode: 0o600 });
const clock = { now: () => new Date() };
const dietaryInput = journey === "shellfish-allergy" ? "Dinner for 2 in Ginza tomorrow at 19:00, shellfish allergy"
  : journey === "seafood-free" ? "Dinner in Shinjuku for 2 tomorrow at 19:00, seafood-free" : undefined;
const tracking: Array<unknown> = [];
const err = (error: unknown) => ({
  name: error instanceof Error ? error.name : typeof error,
  code: error && typeof error === "object" && "code" in error ? error.code : undefined,
});
const asObserver = (record: ModelInvocationRecord) => ({
  purpose: record.purpose, model:record.model, promptVersion:record.promptVersion, outcome:record.outcome,
  latencyMs:record.latencyMs, inputTokens:record.usage?.inputTokens ?? null, cachedInputTokens:record.usage?.cachedInputTokens ?? null,
  outputTokens:record.usage?.outputTokens ?? null,
  providerStatus:record.providerStatus ?? null, errorCode:record.errorCode ?? null,
});

function trackedBrowserRuntime(options: {
  limit?: number;
  onSnapshot?: (snapshot: BrowserSnapshot) => void;
  track?: boolean;
} = {}) {
  const base = browserRuntimeFromEnvironment();
  assert.equal(base.readNetworkBoundaryCapability, "ISOLATED_CONTEXT");
  const active = new Map<BrowserSession, Promise<void> | undefined>();
  const guard = new Map<string, Pick<BrowserReadNetworkObservation, "method" | "outcome" | "origin" | "pathname" | "resourceType">>();
  const observe = (snapshot: BrowserSnapshot, ordinal: number) => {
    options.onSnapshot?.(snapshot);
    if (!options.track) return;
    for (const { method, outcome, origin, pathname, resourceType } of snapshot.networkRequests ?? []) {
      const observation = { method, outcome, origin, pathname, resourceType };
      guard.set(JSON.stringify([ordinal, observation]), observation);
    }
  };
  let attempts=0, opened=0, closed=0;
  const close = (session:BrowserSession) => {
    if(!active.has(session))return Promise.resolve();
    const pending=active.get(session);
    if(pending) return pending;
    const work=session.close().then(()=>{
      closed++;active.delete(session);
      if(options.track) tracking.push({ at: clock.now().toISOString(), event: "SESSION_CLOSED", remaining: active.size });
    },error=>{active.set(session,undefined);throw error;});
    active.set(session,work);
    return work;
  };
  const runtime:BrowserRuntime = {
    readNetworkBoundaryCapability:base.readNetworkBoundaryCapability,
    async openSession(input) {
      if (options.limit !== undefined && attempts >= options.limit) throw new Error("Local acceptance session limit reached");
      assert.ok(input.networkPolicy, "Live browser requires the installed read policy");
      assert.ok(input.networkPolicy.documentOrigins.every(origin=>new URL(origin).hostname!=="keenway.app"));
      attempts++;
      const ordinal = attempts;
      const started = performance.now();
      const session = await base.openSession(engine === "CHROMIUM" ? {...input,engineMode:"CHROMIUM_ONLY"} : input).catch(error => {
        if(options.track) tracking.push({ at: clock.now().toISOString(), event: "SESSION_OPEN_FAILED", ordinal, ms: Math.round(performance.now() - started), error: err(error) });
        throw error;
      });
      opened++;active.set(session,undefined);
      if(options.track) tracking.push({ at: clock.now().toISOString(), event: "SESSION_OPENED", ordinal, ms: Math.round(performance.now() - started), engine: session.metadata.engine });
      return new Proxy(session,{get(target,key) {
        if(key==="close")return ()=>close(session);
        if((options.onSnapshot || options.track) && key==="snapshot")return async (...args:Parameters<BrowserSession["snapshot"]>)=>{
          const snapshot=await target.snapshot(...args);observe(snapshot, ordinal);return snapshot;
        };
        if((options.onSnapshot || options.track) && key==="snapshotAndControls" && target.snapshotAndControls)
          return async (...args:Parameters<NonNullable<BrowserSession["snapshotAndControls"]>>)=>{
            const result=await target.snapshotAndControls!(...args);observe(result.snapshot, ordinal);return result;
          };
        const value=Reflect.get(target,key,target);
        return typeof value==="function"?value.bind(target):value;
      }});
    },
  };
  return {runtime, stats:()=>({attempts,opened,closed,remaining:active.size}),
    networkObservations: () => [...guard.values()],
    cleanup:async()=>{await Promise.allSettled([...active.keys()].map(close));}};
}

async function checkL1() {
  const candidateId = "praxis:restaurant:958e0b715cf9b04d8b6e27e4";
  const sourceEntityId = "en/tokyo/A1301/A130101/13320527";
  const sourceUrl = "https://tabelog.com/"+sourceEntityId+"/";
  const partySize=4, timeWindow={earliest:"18:00",latest:"18:00"};
  const input = {
    candidates: [{restaurant:{id:candidateId,outletName:"銀座 すき焼き司郎",
      address:"Japan, 〒104-0061 Tokyo, Chuo City, Ginza, 7-chōme−10−８ 第五太陽ビル 902",
      sourceIds:{phone:"03-6281-4142",googleWebsiteUri:"https://tabelog.com/tokyo/A1301/A130101/13320527/"},provenance:{}},
      matchReasons:[],warnings:[],executionConfidence:"HIGH" as const}],
    candidateIds:[candidateId],date,partySize,timeWindow,hardCriteria:[],
    verifiedOutletPages:[{candidateId,provider:"TABELOG" as const,sourceEntityId,sourceUrl}],
  };
  const modelRows: ReturnType<typeof asObserver>[] = [];
  const diagnostics: Array<Pick<BrowserExecutionDiagnostic,"event"|"stage"|"operationTiming"|"lifecycle"|"elapsedMs"|"detail">> = [];
  const network = new Map<string,BrowserReadNetworkObservation>();
  const responses = new Map<number,unknown>();
  let selected4=false;
  const browserRuns=trackedBrowserRuntime({limit:1,onSnapshot(snapshot){
    if(hasTabelogSelectedQuery(snapshot,date,partySize)) selected4=true;
    for (const request of snapshot.networkRequests ?? []) {
      if(request.pathname.includes("/booking/calendar/") && request.pathname.includes("vacancy"))
        network.set(JSON.stringify([request.pathname,request.outcome,request.queryKeys]),request);
    }
    for (const response of snapshot.responses ?? []) {
      const url=URL.parse(response.url);
      if(!url?.pathname.includes("/booking/calendar/") || !url.pathname.includes("vacancy"))continue;
      const body=response.body as {members?:unknown;base_date?:unknown;selection?:unknown} | undefined;
      const size=body?.selection && typeof body.selection==="object" ? Object.keys(body.selection).length : null;
      responses.set(response.sequence,{sequence:response.sequence,status:response.status,pathname:url.pathname,
        query:Object.fromEntries([...url.searchParams].filter(([key])=>["rst_id","svd","svps"].includes(key))),
        members:body?.members ?? null,base_date:body?.base_date ?? null,selectionCount:size});
    }
  }});
  const model=DeepSeekModelGateway.fromEnvironment(process.env,{observer:{observe:r=>{modelRows.push(asObserver(r));}}});
  const executor=new BrowserTaskExecutor(browserRuns.runtime,{
    maxAutomaticElapsedMs:45_000,maxElapsedMsPerCandidate:45_000,maxElapsedMsPerProvider:45_000,
    maxModelCallsPerCandidate:budget.maxBrowserModelCallsPerCandidate,maxModelCallsTotal:budget.maxBrowserModelCallsPerCandidate,
    maxOperationsPerCandidate:budget.maxBrowserOperationsPerCandidate,
    modelDecision:new ModelBrowserReadActionDecision(model),
    onDiagnostic: ({ event, stage, operationTiming, lifecycle, elapsedMs, detail }) =>
      diagnostics.push({ event, stage, lifecycle, elapsedMs,
        ...(operationTiming ? { operationTiming } : {}), ...(detail ? { detail } : {}) }),
  });
  const start=performance.now();let result:object={};
  try {
    const read=await new TabelogBrowserAvailability(executor,()=>clock.now().toISOString(),1,{networkPolicy:tabelogPublicReadNetworkPolicy})
      .check(input,AbortSignal.timeout(45_000));
    result={status:read.availabilityChecks[candidateId]?.status ?? null,reasonCode:read.metadata.failureCode ?? read.availabilityChecks[candidateId]?.reasonCode ?? null,
      offers:read.offers.map(offer=>({dateTime:offer.dateTime,partySize:offer.partySize}))};
  } catch(error){result={status:"HARNESS_ERROR",error:err(error)};}
  finally {try {await executor.closeAll();} finally {await browserRuns.cleanup();}}
  const snapshot=diagnostics.find(row=>row.operationTiming?.name==="SNAPSHOT" && row.event!=="OPERATION_STARTED");
  const report={revision,engine,timeWindow,partySize,date,...result,elapsedMs:Math.round(performance.now()-start),browser:browserRuns.stats(),
    firstSnapshot:snapshot?.operationTiming ? {ms:snapshot.operationTiming.durationMs,event:snapshot.event,failureCode:snapshot.lifecycle.failureCode ?? null}:null,
    clicks:diagnostics.filter(row=>row.operationTiming?.name==="CLICK_AUTHORITATIVE" && row.event!=="OPERATION_STARTED")
      .map(row=>({ms:row.operationTiming!.durationMs,event:row.event,failureCode:row.lifecycle.failureCode ?? null,detail:row.detail ?? null})),
    slashlessMemberAdmitted:[...network.values()].some(row=>row.pathname==="/en/booking/calendar/find_vacancy_member_by_date"&&row.outcome==="ADMITTED"),
    selected4,modelSteps:modelRows.filter(r=>r.purpose==="browser_read_decide"),googleRequests:0,
    network:[...network.values()].map(row=>({method:row.method,pathname:row.pathname,outcome:row.outcome,queryKeys:row.queryKeys})),
    responses:[...responses.values()],modelRows,diagnostics};
  await write("l1-result.json",report);
  console.log(JSON.stringify({...report,network:undefined,responses:undefined,diagnostics:undefined,modelRows:undefined}));
  return selected4 && browserRuns.stats().remaining === 0 && ("status" in result && ["AVAILABLE", "UNAVAILABLE"].includes(String(result.status)));
}

const browserOpsKeys=["SNAPSHOT","SESSION_OPEN","REJECTED","METHOD_INCOMPLETE"];
async function prepareL2() {
  const db=await PGlite.create();
  let closeServer: (() => Promise<void>) | undefined;
  try {
    const sql=(source:Pick<typeof db,"query">):SqlExecutor=>({
      async query<Row>(statement:string,parameters:readonly unknown[]=[]):Promise<SqlQueryResult<Row>>{
        const result=await source.query<Row>(statement,[...parameters]);return {rows:result.rows,affectedRows:result.affectedRows??0};
      },
    });
    const database:SqlDatabase={...sql(db),transaction:work=>db.transaction(tx=>work(sql(tx)))};
    await applyPostgresMigrations(database);
    const store=new PostgresPilotStore(database,{dailyReadLimit:4,appSha:revision});
    const quota=new PilotReadQuota(store,clock.now);
    const modelRows: ReturnType<typeof asObserver>[]=[];
    const provider=DeepSeekModelGateway.fromEnvironment(process.env,{observer:{observe:row=>{modelRows.push(asObserver(row));quota.observeModel(row);}}});
    const modelBudget=new RunBoundedModelGateway(provider,budget.maxModelCalls,budget.maxAutomaticBrowserMs);
    const model=new DeliveryReservedModelGateway(modelBudget);
    const browserRuns=trackedBrowserRuntime({ track: true });
    const live=createLiveReadAssembly(budget,{
      model,clock,browser:quota.measureBrowser(browserRuns.runtime),
      google:new GooglePlacesClient({apiKey:process.env.GOOGLE_MAPS_API_KEY!,proxyServer:process.env.KEENWAY_GOOGLE_API_PROXY_SERVER,timeoutMs:budget.maxStructuredReadMs}),
      onBrowserDiagnostic:event=>{
        quota.observeSource(event);
        tracking.push({ ...event, at: clock.now().toISOString() });
      },
      onTabelogIdentityDiagnostic: diagnostic => {
        if (!diagnostic.nameRetrieval) return;
        tracking.push({
          at:clock.now().toISOString(),event:"TABELOG_NAME_RESOLUTION_DETAILS",candidateId:diagnostic.candidateId,
          candidateAddress:diagnostic.google.address.value,
          detailPaths:diagnostic.details.map(detail=>URL.parse(detail.requestedUrl)?.pathname),
        });
      },
      remainingModelCalls:id=>modelBudget.remainingCalls(id),currentTaskId:()=>modelBudget.currentTaskId(),
    });
    const project=(view:RestaurantCaseView)=>withBookingHandoffs(view,live.bookingHandoffs.readPrepared(view),live.bookingHandoffs.now());
    const application=new PersistentRestaurantAgentApplication({
      database,readQuota:quota,redactProviderErrors:true,semanticInterpreter:new RestaurantSemanticInterpreter(model),
      partySizeSupplementResolver:new RestaurantPartySizeSupplementResolver(model),agentDecision:new RestaurantAgentDecision(model),
      restaurantSearch:live.search,restaurantAvailability:live.availability,restaurantFacts:live.facts,restaurantQuestions:live.questions,
      executionRouterOptions:live.router,agentLoopOptions:live.loop,liveReadLimits:live.runCeilings,modelRunBudget:modelBudget,
      workspaceMode:"LIVE_READ",pilotPresentationStats(view){return {
        handoffReadyCount:new Set(project(view).restaurant.bookingHandoffs?.map(item=>item.candidateId)).size,photoCount:0,
      };},
    });
    const sessions=new PilotSessionService(application.store,DEFAULT_FIXTURE_PILOT_ACCESS,clock);
    const server=createLocalWebServer({application,sessions,readAssembly:live});
    closeServer = async () => {
      server.beginShutdown();
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      server.closeAllConnections();
      await closed;
    };
    server.listen(0,"127.0.0.1");await once(server,"listening");
    const baseURL="http://127.0.0.1:"+(server.address() as AddressInfo).port;
    const uid=DEFAULT_FIXTURE_PILOT_ACCESS.find(item=>item.accessToken==="praxis-fixture-a")!.id;
    return {database,application,closeServer,baseURL,uid,modelRows,project,browserRuns,db};
  } catch (error) {
    try { await closeServer?.(); } finally { await db.close(); }
    throw error;
  }
}

async function runL2() {
  const env=await prepareL2();
  const {database,application,closeServer,baseURL,uid,modelRows,project,browserRuns,db}=env;
  try {
    const api=await playwrightRequest.newContext({baseURL});
    try {
        const steps:Array<Record<string,unknown>>=[];
        let state:RestaurantCaseView|undefined;
        let screenshot:string|null=null;
        let screenshotStage:unknown=null;
        let refreshTarget: string | undefined;
        let refreshedHandoff: BookingHandoffView | undefined;
        const screenshotErrors:unknown[]=[];
        let reportError:unknown=null;

        const initial=dietaryInput ?? `Ginza sukiyaki ${date} 18:00 for 2 guests`;
        const dietaryScreens: Array<{ candidateId: string; card: string; handoff: string; cardSafety: boolean; handoffSafety: boolean }> = [];
        const update4="4 guests";
        const viewContext={view:"CONVERSATION",comparedCandidateIds:[]};
        const login=async()=>{assert.equal((await api.post("/api/session",{data:{accessToken:"praxis-fixture-a"}})).status(),201);};
        const apiStep=async(stage:string,path:string,data:Record<string,unknown>)=>{
          assert.ok(steps.length<3);
          const started=performance.now();
          const startedAt = clock.now().toISOString();
          const response=await api.post(path,{data:{...data,requestId:randomUUID()},timeout:100_000});
          const payload=await response.json();
          const step:Record<string,unknown>={stage,startedAt,httpStatus:response.status(),accepted:response.ok(),measuredMs:Math.round(performance.now()-started)};
          steps.push(step);
          if(!response.ok() || !payload.view){step.code=payload.code??null;return false;}
          state=payload.view;
          const id=state!.case.caseId;
          const until=Date.now()+budget.maxAutomaticBrowserMs+30_000;
          for(;;){
            state=await application.getCase(uid,id);
            const recorded=(await database.query<{n:number}>("SELECT count(*)::int AS n FROM pilot_analytics_events WHERE uid=$1 AND event_type='READ_FINISHED'",[uid])).rows[0]!.n;
            if(!state.restaurant.progress.active && recorded>=steps.filter(s=>s.accepted).length)break;
            if(Date.now()>=until)throw new Error("Local stage did not settle within existing run budget");
            await delay(400);
          }
          Object.assign(step,{phase:state.case.phase,readStatus:state.restaurant.readStatus.kind,partySize:state.restaurant.intentDraft?.partySize??null,
            eligible:state.restaurant.readyCandidateIds.length,measuredMs:Math.round(performance.now()-started)});
          step.finishedAt = clock.now().toISOString();
          await write("l2-" + stage.toLowerCase() + "-view.json", project(state!));
          console.log(JSON.stringify(step));return true;
        };
        const edit=(stage:string,message:string)=>apiStep(stage,"/api/conversations/"+encodeURIComponent(state!.conversation.id)+"/messages",
          {message,viewContext,taskVersion:state!.case.taskVersion});
        const byCase=(action:string)=>"/api/cases/"+encodeURIComponent(state!.case.caseId)+action;
        const available=()=>state?.restaurant.presentedCandidateIds?.find(id=>state!.restaurant.availability[id]?.some(offer=>offer.partySize===state!.restaurant.intentDraft?.partySize));
        const captureIfReady=async(refreshSelection?: BookingHandoffView)=>{
          if (state && available()) {
            const view=project(state);
            const stage = String(steps.at(-1)?.stage).toLowerCase();
            await write("l2-" + stage + "-view.json", view);
            const id=refreshSelection?.candidateId
              ?? view.restaurant.presentedCandidateIds?.find(candidate=>view.restaurant.bookingHandoffs?.some(handoff=>handoff.candidateId===candidate));
            if(id){
              const browser=await chromium.launch({headless:true,args:["--disable-background-networking"]});
              try{
                const context=await browser.newContext({baseURL,storageState:await api.storageState(),viewport:{width:390,height:844},serviceWorkers:"block"});
                await context.route("**/*",route=>{
                  const url=new URL(route.request().url());
                  const isPhotoRead = url.pathname.startsWith("/api/cases/") && /\/photos(?:\/|$)/.test(url.pathname);
                  if (url.origin !== baseURL || isPhotoRead || route.request().method() !== "GET") return route.abort();
                  return route.continue();
                });
                const page=await context.newPage();
                await page.goto("/");
                await page.locator("#app").waitFor({ timeout: 8_000 });
                await page.locator("#menu").click();
                await page.locator(`.case-link[data-case-id="${state.case.caseId}"]`).click();
                const card=page.locator("#candidate-card");
                await card.waitFor();
                for(let i=0;i<(view.restaurant.presentedCandidateIds?.length??0)&&await card.getAttribute("data-candidate-id")!==id;i++)
                  await page.locator("#next").click();
                assert.equal(await card.getAttribute("data-candidate-id"),id);
                await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
                const visibleSafety = async () => (await page.locator(".safety-notice:visible").count()) > 0;
                const cardFile = "l2-card-" + stage + "-390.png";
                const cardSafety = dietaryInput ? await visibleSafety() : false;
                if (dietaryInput) await page.screenshot({ path: new URL(cardFile, out).pathname, animations: "disabled" });
                await openJourneyHandoff(page, refreshSelection);
                const file="l2-handoff-"+String(steps.at(-1)?.stage).toLowerCase()+"-390.png";
                await page.screenshot({path:new URL(file,out).pathname,animations:"disabled"});
                screenshot=file;
                screenshotStage=steps.at(-1)?.stage ?? null;
                if (dietaryInput) dietaryScreens.push({ candidateId: id, card: cardFile, handoff: file, cardSafety, handoffSafety: await visibleSafety() });
              }catch(error){screenshotErrors.push(err(error));}
              finally{await browser.close();}
            }
          }
        };
        try {
          await login();
          const started=await apiStep("SEARCH","/api/cases",{message:initial,viewContext:{view:"HOME",comparedCandidateIds:[]}});
          if(started){
            await captureIfReady();
            if(!dietaryInput && await edit("EDIT",update4)){
              const candidate=state!.restaurant.intentDraft?.partySize===4 ? available() : undefined;
              if(candidate){
                await captureIfReady();
                refreshTarget = candidate;
                if (await apiStep("REFRESH", byCase("/refresh"), { candidateId: refreshTarget, taskVersion: state!.case.taskVersion })) {
                  refreshedHandoff = refreshedJourneyHandoff(project(state!).restaurant, refreshTarget);
                  if (refreshedHandoff) await captureIfReady(refreshedHandoff);
                }
              }
            }
          }

        } catch(error){reportError=err(error);console.log(JSON.stringify({error:reportError}));}
        finally {
          await application.stopActiveReads();
          await browserRuns.cleanup();
        }
      const stages=await database.query<{stage:string;duration_ms:number;failure_code:string|null;props: {
        phaseMs?: unknown; firstCardMs?: number; batchPresentedMs?: number; browserSessionMs?: number;
        deliveredCount?: number; availableCount?: number; handoffReadyCount?: number; googleRequests?: { total?: number };
        browserOps?: Record<string, { count?: number; totalMs?: number }>;
      }}>(
        "SELECT stage,duration_ms,failure_code,props FROM pilot_analytics_events WHERE uid=$1 AND event_type='READ_FINISHED' ORDER BY occurred_at,id",[uid]);
      const stageTable=stages.rows.map(({stage,duration_ms,failure_code,props})=>({
        stage,total_s:duration_ms/1000,failure_code,phase_ms:props.phaseMs??null,first_card_ms:props.firstCardMs??null,batch_presented_ms:props.batchPresentedMs??null,
        browser_session_ms:props.browserSessionMs??null,session_opens:props.browserOps?.SESSION_OPEN?.count??0,session_open_ms:props.browserOps?.SESSION_OPEN?.totalMs??0,
        delivered:props.deliveredCount??null,available:props.availableCount??null,handoff_ready:props.handoffReadyCount??null,
        google_reqs:props.googleRequests?.total??null,browser_ops:Object.fromEntries(browserOpsKeys.map(key=>[key,props.browserOps?.[key]??null])),
      }));
      const sqlModel=await database.query(
        `SELECT purpose,count(*)::int AS calls,round(avg(latency_ms),1)::double precision AS avg_ms,
         sum(input_tokens)::int AS input_tokens,sum(cached_input_tokens)::int AS cached_tokens,
         round(100.0*sum(cached_input_tokens)/nullif(sum(input_tokens),0),1)::double precision AS cache_hit
         FROM pilot_model_invocations WHERE uid=$1 GROUP BY purpose ORDER BY purpose`,[uid]);
      const modelTable=sqlModel.rows;
      const sourceHealth=(await database.query(
        "SELECT props FROM pilot_analytics_events WHERE uid=$1 AND event_type='SOURCE_READ_HEALTH' ORDER BY occurred_at,id",[uid])).rows;
      if(state) await write("l2-read-artifact.json", await application.exportReadArtifact(state.case.rootTaskId));
      await write("l2-result.json",{revision,engine,journey,initial,database:"in-memory PGlite",steps,stageTable,modelTable,sourceHealth,screenshot,screenshotStage,dietaryScreens,error:reportError,
        caseId:state?.case.caseId??null,refreshTarget,refreshedOfferId:refreshedHandoff?.offerId,screenshotErrors,browser:browserRuns.stats(),model:process.env.DEEPSEEK_MODEL,modelRows});
      console.log(JSON.stringify({steps,stageTable,modelTable,screenshot,screenshotStage,browser:browserRuns.stats(),error:reportError}));
        if (dietaryInput) {
          const screen = dietaryScreens[0];
          const needsSafety = journey === "shellfish-allergy";
          return reportError === null && steps.length === 1 && steps[0]?.eligible !== 0 && !!screen
            && screen.cardSafety === needsSafety && screen.handoffSafety === needsSafety && browserRuns.stats().remaining === 0;
        }
        return reportError === null && steps.length === 3 && steps.every(step => step.accepted && step.eligible)
          && refreshedHandoff !== undefined && screenshot !== null && screenshotStage === "REFRESH" && browserRuns.stats().remaining === 0;
    } finally { await api.dispose(); }
  } finally {
    try { await closeServer(); } finally {
      try { await browserRuns.cleanup(); } finally { await db.close(); }
    }
    await write("l2-cleanup.json", { loopbackClosed: true, databaseClosed: true, browser: browserRuns.stats() });
    await write("l2-browser-diagnostics.json", tracking);
    await write("l2-guard-observations.json", browserRuns.networkObservations());
  }
}
const actions = mode === "all" ? [checkL1, runL2] : [mode === "l1" ? checkL1 : runL2];
for (const run of actions) {
  try {
    if (!await run()) process.exitCode = 1;
  } catch (error) {
    const failure = err(error);
    await write(run === checkL1 ? "l1-error.json" : "l2-error.json", failure);
    console.error(JSON.stringify(failure));
    process.exitCode = 1;
  }
}
