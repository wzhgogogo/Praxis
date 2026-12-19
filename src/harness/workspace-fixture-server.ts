import { PilotAuthentication } from "../application/pilot-authentication.js";
import { PilotReadQuota } from "../application/pilot-read-quota.js";
import { PostgresPilotStore } from "../infrastructure/postgres/postgres-pilot-store.js";
import type { PhotoHttpPort } from "../integrations/restaurant-photos/public-photo-http.js";
import type { GooglePhotoTransport } from "../integrations/restaurant-photos/google-photos.js";
import { createLiveReadAssembly } from "../integrations/restaurant-search/live-read-assembly.js";
import { GooglePlacesClient } from "../integrations/google/google-places-client.js";
import { photoOutlets } from "./restaurant-photo-fixtures.js";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { PersistentRestaurantAgentApplication, PilotSessionService } from "../application/persistent-restaurant-agent.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET as readLimits } from "../application/live-read-investigation-budget.js";
import type { SqlDatabase, SqlExecutor, SqlQueryResult } from "../infrastructure/postgres/sql-database.js";
import { createMigratedTestDatabase } from "./pglite-test-database.js";
import { FixtureRestaurantSearch } from "../infrastructure/fixture/fixture-restaurant-search.js";
import { RestaurantSemanticInterpreter } from "../domains/restaurant/semantic-interpreter.js";
import { RestaurantAgentDecision } from "../domains/restaurant/agent-decision.js";
import type { ModelGateway, ModelRequest, ModelResponse } from "../core/model/contracts.js";
import { ModelGatewayError } from "../core/model/errors.js";
import type { RestaurantSemanticProposal } from "../domains/restaurant/semantic-proposal.js";
import type { RestaurantCandidate, RestaurantSearchRequest, RestaurantAvailabilityRequest } from "../domains/restaurant/contracts.js";
import { restaurantAvailabilityRequestFingerprint, restaurantSearchIntentFingerprint } from "../domains/restaurant/contracts.js";
import { groundTabelogAvailability, groundTableCheckAvailability } from "../domains/restaurant/read-grounding.js";
import { prepareBookingHandoff, type BookingHandoffContext, type BookingHandoffSource, type PreparedBookingHandoff } from "../domains/restaurant/booking-handoff.js";
import { createLocalWebServer, type LocalWebServerOptions } from "../server/local-web-server.js";
import { FakeClock } from "./fake-clock.js";
import { strictAction } from "./restaurant-read-test-fixtures.js";
import type { RestaurantPageAnswer, RestaurantPageQuestionRequest } from "../domains/restaurant/page-question.js";
import type { ServerResponse } from "node:http";

class Database implements SqlDatabase {
  constructor(readonly pglite: PGlite) {}
  async query<Row>(sql:string, parameters:readonly unknown[]=[]):Promise<SqlQueryResult<Row>> {
    const r=await this.pglite.query<Row>(sql,[...parameters]);return {rows:r.rows,affectedRows:r.affectedRows??0};
  }
  transaction<T>(callback:(tx:SqlExecutor)=>Promise<T>):Promise<T> {
    return this.pglite.transaction((tx:Transaction)=>callback({async query<Row>(sql:string,parameters:readonly unknown[]=[]):Promise<SqlQueryResult<Row>>{
      const r=await tx.query<Row>(sql,[...parameters]);return {rows:r.rows,affectedRows:r.affectedRows??0};
    }}));
  }
}

/** Date-bearing input for UI fixtures that exercise a complete availability request. */
export function datedWorkspaceRequest(message: string): string {
  return message + " on 2026-11-02";
}

type PilotFixtureOptions = {
  signupMode?: "OPEN" | "INVITE_ONLY";
  dailyReadLimit?: number;
  readLog?: (event: import("../application/pilot-read-quota.js").ReadLog) => void;
  turnstile?: LocalWebServerOptions["turnstile"];
};

/** Uses the existing B1 source fixture and restaurant fixture candidates. No external transport exists. */
export async function startWorkspaceFixture(options:{requestedResultCount?:number;sourceNames?:readonly string[];pilot?:boolean | PilotFixtureOptions;semanticProposal?:(message:string)=>RestaurantSemanticProposal|undefined;photoHttp?:PhotoHttpPort;photoGoogle?:GooglePhotoTransport;photoLongAddress?:boolean;revisionCuisine?:boolean;questionCitations?:boolean;naturalRecommendation?:boolean;matchReasons?:string[];staged?:boolean;safetyCriterion?:string;emptyArea?:string;recommendationFixture?:"single"|"chain-unknown";beforeFixtureFacts?:(id:string)=>Promise<void>;multiSlot?:boolean|string[];onlineBookingRequired?:boolean;bookingHandoffTime?:string;visualHandoffPrices?:boolean;offerRevision?:string;cuisineDisagreement?:boolean|string;provider?:"TABELOG"|"TABLECHECK";cancellationConflict?:boolean;questions?:boolean|{beforeAnswer:(input:RestaurantPageQuestionRequest,signal:AbortSignal)=>Promise<void>;answer?:(input:RestaurantPageQuestionRequest)=>Promise<RestaurantPageAnswer>};inferredParty?:boolean;extraCandidates?:boolean|"distinct";checkWholePool?:boolean;preferLaterReady?:boolean;laterBatchFirstOnRevision?:boolean;cachedCrossSourceDuplicate?:boolean|{newCandidates:number;beforeDecision?:()=>Promise<void>};sourceValidityMs?:number;revisionScenario?:"structured"|"missing";outcome?:"empty"|"all-sources-failed"|"partial"|"outside-japan"|"unresolved-location";continuation?:"pool"|"search";emptyNextBatch?:boolean;redactProviderErrors?:boolean;beerDiscoveryQuery?:string;discoveryCriterion?:string;beforeSemantic?:(message:string)=>Promise<void>;beforeSearch?:(signal:AbortSignal)=>Promise<void>;beforeReadCleanup?:()=>Promise<void>;semanticFailureMessage?:string;beforeAgentDecision?:()=>void;unreadPageOnSourceFailure?:boolean;retryCheckedOnFindMore?:boolean;visitRefill?:boolean;visitPriority?:"single"|"pair"|"history"|"fallback";refreshOutcome?:"empty"|"failed"|"unsupported"}={}) {
  const raw=JSON.parse(await readFile(new URL("../domains/restaurant/fixtures/booking-handoff/source.json",import.meta.url),"utf8")) as {context:BookingHandoffContext;source:BookingHandoffSource};
  const pglite=await createMigratedTestDatabase(),database=new Database(pglite),clock=new FakeClock(raw.context.now);
  let held=options.staged??false,release:()=>void=()=>{},gate=Promise.resolve(),checkStarted:()=>void=()=>{};
  let checking=new Promise<void>(resolve=>{checkStarted=resolve});
  let heldCandidateId:string|undefined;
  const requests:ModelRequest[]=[], providerCalls:Array<{candidateId:string;date:string;timeWindow:RestaurantAvailabilityRequest["timeWindow"];partySize:number;aborted:boolean;completed:boolean}>=[];
  const searches:RestaurantSearchRequest[]=[];
  let failuresRecovered=false, reserveUsed=false;
  let candidates:RestaurantCandidate[]=[];
  const cache=new Map<string,PreparedBookingHandoff>();
  const questionRequests:RestaurantPageQuestionRequest[]=[],answers=new Map<string,RestaurantPageAnswer>();
  const base=new FixtureRestaurantSearch(), provider=options.provider??"TABLECHECK";
  const batchPool=typeof options.cachedCrossSourceDuplicate==="object"?options.cachedCrossSourceDuplicate:undefined;
  const resetGate=(candidateId?:string)=>{held=true;heldCandidateId=candidateId;gate=new Promise<void>(resolve=>{release=resolve});checking=new Promise<void>(resolve=>{checkStarted=resolve});};
  if(held)resetGate();
  const model:ModelGateway={async complete(request):Promise<ModelResponse>{
    requests.push(structuredClone(request));
    let body:unknown;
    if(request.purpose==="restaurant_semantic_interpret"){
      const text=JSON.parse(request.messages.find(m=>m.role==="user")!.content.split("\n").at(-1)!.slice("User restaurant message as JSON string: ".length)) as string;
      await options.beforeSemantic?.(text);
      if(text===options.semanticFailureMessage)throw new ModelGatewayError("Fixture semantic transport failure","NETWORK",false);
      const lines=request.messages.find(m=>m.role==="user")!.content.split("\n"),contextLine=lines[lines.findIndex(line=>line.startsWith("Current authoritative context"))+1];
      const semanticContext=contextLine?JSON.parse(contextLine):{},viewed=semanticContext.viewingContext?.candidate;
      const inlineParty=text.match(/^Change \d+ guests to (\d+)(?: guests)?$/i);
      const edit=Object.keys(semanticContext).some(key=>key!=="viewingContext")&&(/three|3 guests/i.test(text)||!!inlineParty);
      const editedParty=inlineParty?Number(inlineParty[1]):3;
      const refer=/this one/i.test(text),inline=text.match(/^Change (.+) to (.+)$/);
      const removed=text.startsWith("Remove ")?text.slice("Remove ".length):undefined;
      const criterion=removed&&semanticContext.criteria?.find((item:{text:string})=>item.text===removed);
      const budget=semanticContext.budgetPerPerson;
      const requestedDate = /\b\d{4}-\d{2}-\d{2}\b/u.exec(text)?.[0];
      const dateFacts: RestaurantSemanticProposal["facts"] = requestedDate
        ? [{ field: "DATE", operation: "ASSERT", value: { kind: "DATE", value: requestedDate, raw: requestedDate } }]
        : [];
      let inlineFacts:RestaurantSemanticProposal["facts"]|undefined;
      if (options.beerDiscoveryQuery && (text === datedWorkspaceRequest("Find me a restaurant that serves beer") || text === datedWorkspaceRequest(options.beerDiscoveryQuery) || text === options.beerDiscoveryQuery)) {
        inlineFacts = [
          { field: "TARGET", operation: "ASSERT", value: { kind: "TARGET", goal: "AVAILABILITY", query: options.beerDiscoveryQuery, selectionScope: "OPEN_ENDED", goalBasis: {type:"JUDGMENT",reason:"Fixture discovery",quotes:[text]} } },
          ...dateFacts,
          { field: "TIME_WINDOW", operation: "ASSERT", value: {kind:"TIME_WINDOW",earliest:"19:00",latest:"19:30",raw:"19:00"} },
          { field: "PARTY_SIZE", operation: "ASSERT", value: {kind:"PARTY_SIZE",value:2,source:"EXPLICIT"} },
          { field: "CRITERION", operation: "ASSERT", value: {kind:"CRITERION",text:options.discoveryCriterion ?? "serves beer",polarity:"POSITIVE",strength:"SOFT"} },
        ];
      } else if (options.beerDiscoveryQuery && /^(Shibuya|Ginza|銀座|渋谷)$/.test(text)) {
        inlineFacts = [{field:"AREA",operation:"ASSERT",value:{kind:"AREA",query:text}}];
      } else if(criterion){
        inlineFacts=[{field:"CRITERION",operation:"NEGATE",value:{kind:"CRITERION",...criterion}}];
      }else if(budget&&removed==="¥"+Number(budget.max).toLocaleString("en-US")+" per guest"){
        inlineFacts=[{field:"BUDGET_PER_PERSON",operation:"NEGATE"}];
      }else if(/^(Keep the same dinner conditions|Same dinner, please)$/i.test(text)&&semanticContext.partySize){
        inlineFacts=[{field:"PARTY_SIZE",operation:"CORRECT",value:{kind:"PARTY_SIZE",value:semanticContext.partySize,source:semanticContext.partySizeSource??"EXPLICIT"}}];
      }else if(text==="Higashi-Ginza"&&semanticContext.area?.query==="nearby"){
        inlineFacts=[{field:"AREA",operation:"CORRECT",value:{kind:"AREA",query:text}}];
      }else if(inline&&semanticContext.area&&inline[1]===semanticContext.area.query){
        inlineFacts=[{field:"AREA",operation:"CORRECT",value:{kind:"AREA",query:inline[2]!}}];
      }else if(inline&&/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Za-z]{3} \d{1,2}$/.test(inline[1]!)&&/^\d{4}-\d{2}-\d{2}$/.test(inline[2]!)){
        inlineFacts=[{field:"DATE",operation:"CORRECT",value:{kind:"DATE",value:inline[2]!,raw:inline[2]!}}];
      }else if(inline&&/^\d{2}:\d{2}(?:–\d{2}:\d{2})?$/.test(inline[1]!)){
        const times=inline[2]!.match(/^(\d{2}:\d{2})(?:–(\d{2}:\d{2}))?$/);
        if(times)inlineFacts=[{field:"TIME_WINDOW",operation:"CORRECT",value:{kind:"TIME_WINDOW",earliest:times[1]!,latest:times[2]??times[1]!,raw:inline[2]!}}];
      }
      const facts:RestaurantSemanticProposal["facts"]=inlineFacts??(edit?[
        ...(options.revisionCuisine?[{field:"CRITERION" as const,operation:"ASSERT" as const,value:{kind:"CRITERION" as const,text:"tempura",polarity:"POSITIVE" as const,strength:"SOFT" as const}}]:[]),
        {field:"PARTY_SIZE",operation:"CORRECT",value:{kind:"PARTY_SIZE",value:editedParty,source:"EXPLICIT"}},
        ...(options.revisionScenario?[
          {field:"TARGET",operation:"CORRECT",value:{kind:"TARGET",goal:"AVAILABILITY",query:"sushi in Tokyo",selectionScope:"OPEN_ENDED",requestedResultCount:2,goalBasis:{type:"BOOKING_WORDING",reason:"Fixed updated request",quotes:[text]}}},
          {field:"TIME_WINDOW",operation:"CORRECT",value:{kind:"TIME_WINDOW",earliest:"20:00",latest:"20:30",raw:"20:00"}},
          {field:"BUDGET_PER_PERSON",operation:"ASSERT",value:{kind:"BUDGET_PER_PERSON",max:10_000,currency:"JPY"}},
        ] as RestaurantSemanticProposal["facts"]:[]),
      ]:refer?[
        {field:"TARGET",operation:"CORRECT",value:{kind:"TARGET",goal:"AVAILABILITY",query:viewed?.outletName??"UNRESOLVED",selectionScope:"SPECIFIC_OUTLET",goalBasis:{type:"JUDGMENT",reason:"Fixture current reference",quotes:[text]}}},
      ]:[
        {field:"TARGET",operation:"ASSERT",value:{kind:"TARGET",goal:"AVAILABILITY",query:"sushi in Tokyo",selectionScope:"OPEN_ENDED",
          ...(options.onlineBookingRequired?{openSearch:{topic:"sushi",independentFactRequest:false,onlineBookingRequired:true,visitPeriod:"dinner"}}:{}),
          ...(options.requestedResultCount ? {requestedResultCount: options.requestedResultCount} : (options.visitPriority==="single"||options.emptyNextBatch)?{requestedResultCount:1}:options.outcome==="partial"||options.visitRefill||(options.visitPriority==="pair"||options.visitPriority==="history")?{requestedResultCount:2}:{}),goalBasis:{type:"BOOKING_WORDING",reason:"Fixture booking wording",quotes:[text]}}},
        ...dateFacts,
        {field:"TIME_WINDOW",operation:"ASSERT",value:{kind:"TIME_WINDOW",earliest:"19:00",latest:"19:30",raw:"19:00"}},
        {field:"PARTY_SIZE",operation:"ASSERT",value:{kind:"PARTY_SIZE",value:options.inferredParty||options.visitRefill?4:2,source:options.inferredParty?"INFERRED_CLOSED_PARTY":"EXPLICIT"}},
        {field:"AREA",operation:"ASSERT",value:{kind:"AREA",query:"Tokyo"}},
        ...(options.safetyCriterion ? [{field:"CRITERION" as const,operation:"ASSERT" as const,
          value:{kind:"CRITERION" as const,text:options.safetyCriterion,polarity:"POSITIVE" as const,strength:"HARD" as const}}] : []),
      ]);
      body=options.semanticProposal?.(text)??{schemaVersion:"4",facts};
    } else if(request.purpose==="restaurant_agent_decide"){
      options.beforeAgentDecision?.();
      const {context,lastRejection}=JSON.parse(request.messages.find(m=>m.role==="user")!.content) as {
        context: import("../domains/restaurant/agent-context.js").RestaurantAgentContext;
        lastRejection?: { code: string; reason: string };
      };
      await batchPool?.beforeDecision?.();
      const ready=batchPool?context.legalActions?.presentResults??[]:context.presentation?.filter(item=>item.eligible&&!context.resultBatchTarget?.excludeCandidateIds.includes(item.candidateId)).map(item=>item.candidateId)??[];
      const excluded=context.resultBatchTarget?.excludeCandidateIds ?? [];
      const resultCount = options.requestedResultCount ?? 3;
      const recommendation = options.recommendationFixture;
      const facts = context.legalActions.investigateCandidateFacts;
      const candidatesForPresentation = context.legalActions.presentResults;
      body=recommendation
        ? !context.candidates.length && context.legalActions.search ? strictAction("SEARCH_RESTAURANTS")
        : facts.length ? strictAction("INVESTIGATE_CANDIDATE_FACTS", facts.slice(0, 1))
        : candidatesForPresentation.length ? strictAction("PRESENT_RESULTS", [candidatesForPresentation[1] ?? candidatesForPresentation[0]!])
        : strictAction("END_READ")
        : options.retryCheckedOnFindMore && excluded.length && context.checkableCandidateIds?.length && !lastRejection
        ? strictAction("CHECK_AVAILABILITY",[excluded[0]!])
        : options.beerDiscoveryQuery && context.missingBlockingFields?.includes("area")
        ? {...strictAction("ASK_USER"),question:"Which area works for you?",relatedFields:["area"]}
        : options.visitPriority==="history" && ready.length>=2
        ? strictAction("PRESENT_RESULTS",ready.slice(0,2))
        : options.visitPriority && ready.length && !context.checkableCandidateIds?.includes("fixture-restaurant-3")
          && (options.visitPriority==="single" || ready.length>=2)
        ? strictAction("PRESENT_RESULTS",ready)
        : options.visitPriority==="single" && context.checkableCandidateIds?.length===2
          && context.checkableCandidateIds.includes("fixture-restaurant-3")
        ? strictAction("CHECK_AVAILABILITY",["fixture-restaurant-3"])
        : options.visitRefill&&!context.checkableCandidateIds?.length&&ready.length<2&&context.legalActions?.search
        ? strictAction("SEARCH_RESTAURANTS")
        : (options.checkWholePool||options.cachedCrossSourceDuplicate)&&context.checkableCandidateIds?.length
        ?strictAction("CHECK_AVAILABILITY",[context.checkableCandidateIds[0]!]):ready.length>=resultCount?strictAction("PRESENT_RESULTS",options.preferLaterReady&&!excluded.length?ready.slice(-resultCount):ready.slice(0,resultCount)):!context.candidates?.length?strictAction("SEARCH_RESTAURANTS"):context.checkableCandidateIds?.length?
        strictAction("CHECK_AVAILABILITY",[context.checkableCandidateIds[0]!]):ready.length?strictAction("PRESENT_RESULTS",ready):(options.continuation==="search"||options.emptyNextBatch)&&context.legalActions?.search?strictAction("SEARCH_RESTAURANTS"):strictAction("END_READ");
    } else throw new Error("No external model or unsupported fixture purpose: "+request.purpose);
    return {invocationId:"workspace-fixture:"+requests.length,provider:"FIXTURE",model:"workspace-fixed-boundary",outputText:JSON.stringify(body),finishReason:"TOOL_CALLS",latencyMs:0};
  }};
  const restaurant={
    executionRoute:"STRUCTURED_ADAPTER" as const,
    async search(request:RestaurantSearchRequest,signal:AbortSignal){
      await options.beforeSearch?.(signal);
      searches.push(structuredClone(request));
      if (options.outcome === "unresolved-location") {
        throw Object.assign(new Error("Fixture could not verify country"), {code:"GOOGLE_LOCATION_UNRESOLVED"});
      }
      if (options.outcome === "outside-japan") {
        throw Object.assign(new Error("Fixture resolved the location outside Japan"), {code:"GOOGLE_LOCATION_OUTSIDE_JAPAN"});
      }
      if (options.emptyArea === request.intent.area?.query) {
        return { candidates: [], evidence: [], metadata: { provider: "FIXTURE" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 0 } };
      }
      const fixture=await base.search(request,signal);
      candidates=[structuredClone(raw.context.candidate),...fixture.candidates.slice(1)];
      candidates[0]!.matchReasons=[...fixture.candidates[0]!.matchReasons];
      if(options.revisionScenario&&request.intent.partySize===3){
        const added={...structuredClone(fixture.candidates[2]!),restaurant:{...structuredClone(fixture.candidates[2]!.restaurant),id:"fixture-revision-added",outletName:"Fixture new option"}};
        candidates=options.revisionScenario==="missing"?[candidates[0]!,added]:[...candidates,added];
      }
      if(options.visitRefill){
        const incoming=candidates[2]!;
        candidates=request.intent.partySize===4?candidates.slice(0,2)
          :[candidates[0]!,{...incoming,restaurant:{...incoming.restaurant,id:"fixture-refill-d",outletName:"Fixture replenished D"}}];
      }
      if(options.extraCandidates||options.continuation==="pool")candidates.push(...fixture.candidates.map((item,index)=>({...structuredClone(item),restaurant:{...structuredClone(item.restaurant),id:"fixture-later-"+index,outletName:"Fixture later restaurant "+(index+1),...(options.extraCandidates==="distinct"?{address:"Fixture later address "+(index+1)}:{})}})));
      if(options.recommendationFixture)candidates=candidates.slice(0,2);
      if(options.emptyNextBatch)candidates=searches.length===1?candidates.slice(0,1):[];
      if(options.continuation==="search")candidates=searches.length===1?candidates.slice(0,1):fixture.candidates.map((item,index)=>({...structuredClone(item),restaurant:{...structuredClone(item.restaurant),id:"fixture-continuation-"+index,outletName:"Fixture continued restaurant "+(index+1)}}));
      if(options.cachedCrossSourceDuplicate){
        const first=candidates[0]!;
        const cached=fixture.candidates.slice(0,batchPool?.newCandidates??fixture.candidates.length).map((item,index)=>({...structuredClone(item),restaurant:{
          ...structuredClone(item.restaurant),id:"fixture-cache-"+index,outletName:"Fixture cached restaurant "+(index+1),address:"Fixture cache address "+(index+1),
        }}));
        candidates.push({...structuredClone(first),restaurant:{...structuredClone(first.restaurant),id:"fixture-cache-alias"}},...cached);
      }
      candidates.forEach((c,i)=>{const serial=c.restaurant.id==="fixture-refill-d"?90:c.restaurant.id==="fixture-revision-added"?99:c.restaurant.id.startsWith("fixture-continuation-")?100+i:i;c.restaurant.sourceIds={tabelog:String(13123456+serial),...(provider==="TABLECHECK"?{tablecheck:serial===99?"fixture-revision-new":"fixture-sushi"+(serial||"")}:{})};c.executionConfidence="HIGH";});
      if(options.visitPriority)candidates[0]!.restaurant.sourceIds.tablecheckNativeGuideUri="https://www.tablecheck.com/en/fixture-sushi";
      if(options.visitPriority==="fallback"){
        candidates[0]!.restaurant.sourceIds.tabelogNativeDetailUri="https://tabelog.com/en/tokyo/A1301/A130101/13123456/";
        delete candidates[0]!.restaurant.sourceIds.tablecheckNativeGuideUri;
        candidates[2]!.restaurant.sourceIds.tabelogNativeDetailUri="https://www.tabelog.com/en/tokyo/A1301/A130101/13123458/";
      }
      if(options.cachedCrossSourceDuplicate)for(const [index,candidate] of candidates.entries()){
        candidate.restaurant.sourceIds.discoverySourceId=index<3?"tabelog":"tablecheck";
      }
      if(options.photoHttp||options.photoGoogle)for(const [index,item]of candidates.entries())if(photoOutlets[index]){
        item.restaurant.sourceIds.googleWebsiteUri='https://photos.example.org'+photoOutlets[index]!.path;
        if(options.photoGoogle){item.restaurant.sourceIds.googlePlaces='fixture_'+index;item.restaurant.sourceIds.googleMapsUri='https://maps.google.com/?cid=fixture'+index;}
        if(options.photoLongAddress){item.restaurant.address='Japan, 〒160-0022 '+photoOutlets[index]!.address+' ※ East entrance, 【annex building, level 8】 '+('Very long building and entrance description, '.repeat(10));}
      }
      if(options.laterBatchFirstOnRevision&&request.intent.partySize===3)candidates.push(...candidates.splice(0,3));
      const found=request.intent.target?.selectionScope==="SPECIFIC_OUTLET"?candidates.filter(c=>c.restaurant.outletName===request.intent.target!.query):candidates;
      if(options.matchReasons)for(const candidate of found)candidate.matchReasons=[...options.matchReasons];
      if(options.naturalRecommendation)for(const candidate of found)candidate.matchReasons=["A good fit for your dinner plans in this area."];
      const unreadPage = options.unreadPageOnSourceFailure && !failuresRecovered;
      return {candidates:found,evidence:found.map(c=>({evidenceId:"area:"+c.restaurant.id,kind:"DISCOVERY" as const,provider:"GOOGLE_PLACES" as const,candidateId:c.restaurant.id,sourceEntityId:"fixture-place:"+c.restaurant.id,observedAt:clock.now().toISOString(),requestFingerprint:"workspace-fixture-search",claims:{areaQuery:request.intent.area?.query??"Tokyo",areaMatch:true,...(options.photoLongAddress?{distanceMeters:450,areaMatchBasis:"TASK_LOCATION_RADIUS"}:{})}})),...(unreadPage?{continuation:{intentFingerprint:restaurantSearchIntentFingerprint(request.intent),usedPageTokens:[],pagesRead:1,exhausted:false,nextPageToken:"workspace-next"}}:(options.continuation==="search"||options.emptyNextBatch)?{continuation:{intentFingerprint:restaurantSearchIntentFingerprint(request.intent),usedPageTokens:searches.length===1?[]:["workspace-next"],pagesRead:searches.length,exhausted:searches.length>1,...(searches.length===1?{nextPageToken:"workspace-next"}:{})}}:batchPool?{continuation:{intentFingerprint:restaurantSearchIntentFingerprint(request.intent),usedPageTokens:[],pagesRead:1,exhausted:true}}:{}),metadata:{provider:"FIXTURE" as const,route:"STRUCTURED_ADAPTER" as const,latencyMs:0}};
    },
    async check(request:RestaurantAvailabilityRequest,signal:AbortSignal){
      const id=request.candidateIds[0]!,index=candidates.findIndex(c=>c.restaurant.id===id);
      const call={candidateId:id,date:request.date,timeWindow:structuredClone(request.timeWindow),partySize:request.partySize,aborted:false,completed:false};providerCalls.push(call);
      signal.addEventListener("abort",()=>{call.aborted=true;},{once:true});
      if(held&&(heldCandidateId===undefined?index===1:id===heldCandidateId)){checkStarted();await gate;}
      // Deliberately deliver a late fixture response even after abort. The real Router/Runtime must discard it.
      const candidate=candidates[index]!;
      const sourceEntityId=provider==="TABLECHECK"?candidate.restaurant.sourceIds.tablecheck!:candidate.restaurant.sourceIds.tabelog!;
      const sourceUrl=provider==="TABLECHECK"?"https://www.tablecheck.com/en/shops/"+sourceEntityId+"/reserve":"https://tabelog.com/en/tokyo/A1301/A130101/"+sourceEntityId+"/";
      const ground=provider==="TABLECHECK"?groundTableCheckAvailability:groundTabelogAvailability;
      const changed=!!options.revisionScenario&&request.partySize===3;
      const reserve=!!options.continuation&&!reserveUsed;
      const refresh=request.recheck?.reason==="USER_REQUESTED_REFRESH";
      const priorityFailure=(options.visitPriority==="single"||options.visitPriority==="pair") && index===0
        || options.visitPriority==="fallback" && index===1;
      const reasonCode=priorityFailure?"BROWSER_TIMEOUT":"BOT_CHALLENGE";
      const failed=priorityFailure||refresh&&options.refreshOutcome==="failed"||!failuresRecovered&&(options.outcome==="all-sources-failed"||(options.outcome==="partial"&&index===1)||(reserve&&options.continuation==="pool"));
      const noSlot=reserve||options.outcome==="empty"||refresh&&options.refreshOutcome==="empty"
        || options.visitRefill&&request.partySize===5&&id==="fixture-restaurant-2"||(changed&&id==="fixture-restaurant-3");
      const unsupported=refresh&&options.refreshOutcome==="unsupported" || options.visitPriority==="fallback" && index===0;
      const amount=changed&&id==="fixture-restaurant-2"?20_000:5_000;
      const result=ground(candidate,request,{candidateId:id,sourceEntityId,sourceUrl,observedAt:clock.now().toISOString(),...(options.sourceValidityMs?{sourceExpiresAt:new Date(clock.now().valueOf()+options.sourceValidityMs).toISOString()}:{}),requestedDate:request.date,requestedPartySize:request.partySize,visibleSlots:noSlot||failed||unsupported?[]:options.multiSlot===true?[request.timeWindow.earliest,request.timeWindow.latest]:options.multiSlot||[request.timeWindow.earliest],pageState:priorityFailure?"EXTRACTION_FAILED":failed?"BOT_CHALLENGE":unsupported?"SOURCE_UNSUPPORTED":noSlot?"NO_MATCHING_SLOT":"AVAILABLE",
        ...(priorityFailure?{failureCode:reasonCode}:unsupported?{failureCode:"ONLINE_AVAILABILITY_UNSUPPORTED"}:{}),entityMatch:priorityFailure
          ? {confidence:"LOW",matchedBy:[]} : {confidence:"HIGH",matchedBy:["SYNTHETIC_SAME_OUTLET"]},
        ...(options.revisionScenario||options.photoLongAddress?{priceFacts:{schemaVersion:"restaurant-price-facts@1" as const,listedCoursePricesYen:[{amount,kind:"MEAL" as const,meal:"DINNER" as const,tax:"INCLUDED" as const,quote:"Dinner course ¥"+amount,sourceUrl}]}}:{})},clock.now().toISOString());
      const sourceName = options.sourceNames?.[index];
      const identity = sourceName && result.evidence.find(item=>item.kind==="ENTITY_MATCH");
      if (identity && sourceName) {
        identity.claims.observedOutletName = sourceName;
        identity.sourceFieldQuotes = [{field:"NAME",quote:sourceName,sourceUrl}];
      }
      if (options.safetyCriterion && result.offers.length) {
        const fact = { evidenceId: "fixture-menu:"+id, kind:"RESTAURANT_FACT" as const, provider, candidateId:id,
          sourceEntityId, sourceUrl, observedAt:clock.now().toISOString(), requestFingerprint:"workspace-fixture",
          claims:{restaurantTypeFacts:["Sushi restaurant"]},
          sourceFieldQuotes:[{field:"CATEGORY" as const,quote:"Sushi restaurant",sourceUrl}] };
        result.evidence.push(fact, {...fact,evidenceId:"fixture-safety:"+id,provider:"MODEL_JUDGMENT",
          claims:{safetyUnverifiedCriteria:[options.safetyCriterion],supportingEvidenceIds:[fact.evidenceId]}});
      }
      if(options.cuisineDisagreement){
        const at=clock.now().toISOString(),placeId='fixture-place:'+id;
        result.evidence.push({evidenceId:'google-identity:'+id,kind:'ENTITY_MATCH',provider:'GOOGLE_PLACES',candidateId:id,sourceEntityId:placeId,observedAt:at,requestFingerprint:'fixture',claims:{},entityMatch:{confidence:'HIGH',matchedBy:['SYNTHETIC_SAME_OUTLET']}},
          {evidenceId:'google-category:'+id,kind:'RESTAURANT_FACT',provider:'GOOGLE_PLACES',candidateId:id,sourceEntityId:placeId,sourceUrl:'https://maps.google.com/?cid=123',observedAt:at,requestFingerprint:'fixture',claims:{restaurantTypeFacts:['cantonese restaurant','dim sum restaurant']}},
          {evidenceId:'source-category:'+id,kind:'RESTAURANT_FACT',provider,candidateId:id,sourceEntityId,sourceUrl,observedAt:at,requestFingerprint:'fixture',claims:{},sourceFieldQuotes:[{field:'CATEGORY',quote:typeof options.cuisineDisagreement==='string'?options.cuisineDisagreement:'Chinese, Dumpling, Izakaya',sourceUrl}]});
      }
      const check={...result.check,...(options.safetyCriterion?{evidenceIds:result.evidence.map(e=>e.evidenceId)}:{}),sourceProvider:provider,requestFingerprint:restaurantAvailabilityRequestFingerprint(request),...(failed?{
        sourceAttempts:[{source:provider,outcome:"FAILED" as const,reasonCode}],
      }:{})};
      if(!result.offers.length){if(reserve){reserveUsed=true;clock.advance(readLimits.maxAutomaticBrowserMs-19_000);}call.completed=true;return {...result,availabilityChecks:{[id]:check},metadata:{provider:"FIXTURE" as const,route:"STRUCTURED_ADAPTER" as const,latencyMs:0}};}
      const entity=result.evidence.find(e=>e.kind==="ENTITY_MATCH")!,availability=result.evidence.find(e=>e.kind==="AVAILABILITY")!;
      for(const offer of result.offers){
      if(options.offerRevision)offer.id+=":"+options.offerRevision;
      if(options.photoLongAddress)offer.price={amount,currency:"JPY",basis:"PER_PERSON"};
      if(options.visualHandoffPrices && index===0)offer.price=offer.dateTime.slice(11,16)===request.timeWindow.earliest
        ? {amount:9800,currency:"JPY",basis:"PER_PERSON"} : {amount:22000,currency:"JPY",basis:"TOTAL"};
      let source:BookingHandoffSource={...structuredClone(raw.source),observedAt:clock.now().toISOString(),candidateId:id,sourceEntityId,offerId:offer.id,availabilityEvidenceId:availability.evidenceId,
        url:index===0&&request.partySize===raw.context.request.partySize&&request.date===raw.context.request.date&&offer.dateTime===raw.context.offer.dateTime?raw.source.url:"https://tabelog.com/en/booking/form_course/new?rcd="+sourceEntityId+"&member="+request.partySize+"&visit_date="+request.date.replaceAll("-","")+"&visit_time="+offer.dateTime.slice(11,16).replace(":","")};
      // The source-cache preparation uses the same request binding that the
      // real reducer will independently attach to the returned availability event.
      if(index!==0)delete source.terms;
      if(provider==="TABLECHECK"){
        const shop=sourceEntityId,entrance="https://www.tablecheck.com/en/shops/"+shop+"/reserve";
        source={...source,provider:"TABLECHECK",linkBasis:"VERIFIED_PARAMETERS",sourceEntityId:shop,observedEntranceUrl:entrance,url:entrance+"?start_date="+request.date+"&start_time="+encodeURIComponent(offer.dateTime.slice(11,16))+"&num_people="+request.partySize};
      }
      if(source.terms){
        if(options.cancellationConflict&&provider==="TABELOG"){
          const english=structuredClone(source.terms.cancellation!),japanese=structuredClone(english);
          if(japanese.status!=="ANSWERED")throw new Error("Expected existing B1 answer fixture");
          const url="https://tabelog.com/tokyo/A1301/A130101/13123456/",quote="前日キャンセルは50％、当日は100％です。";
          japanese.answer="Cancellation costs 50% the day before and 100% on the day.";
          japanese.citations=[{...japanese.citations[0]!,url,text:quote}];japanese.checkedPages=[{url,readAt:clock.now().toISOString()}];
          source.terms.pages=[...source.terms.pages,{...source.terms.pages[0]!,url,text:quote}];
          source.terms.cancellationConflict={japanese,english};
        }
        for(const page of source.terms.pages){page.identityEvidenceId=entity.evidenceId;page.readAt=clock.now().toISOString();if(provider==="TABLECHECK"){page.provider="TABLECHECK";page.sourceEntityId=source.sourceEntityId;page.url="https://www.tablecheck.com/en/shops/"+source.sourceEntityId+"/reserve";}}
        for(const answer of [source.terms.cancellation,source.terms.card?.answer,source.terms.cancellationConflict?.japanese,source.terms.cancellationConflict?.english])if(answer){answer.candidateId=id;for(const p of answer.checkedPages){p.readAt=clock.now().toISOString();if(provider==="TABLECHECK")p.url=source.terms.pages[0]!.url;}if("citations" in answer)for(const c of answer.citations){c.readAt=clock.now().toISOString();c.identityEvidenceId=entity.evidenceId;if(provider==="TABLECHECK")c.url=source.terms.pages[0]!.url;}}
        if(source.terms.plan)source.terms.plan.readAt=clock.now().toISOString();
        if(source.terms.plan){source.terms.plan.identityEvidenceId=entity.evidenceId;if(provider==="TABLECHECK")source.terms.plan.url=source.terms.pages[0]!.url;}
      }
      if(options.bookingHandoffTime && offer.dateTime.slice(11,16)!==options.bookingHandoffTime)continue;
      const prepared=prepareBookingHandoff(source,{candidate,offer:offer,check,request:{...raw.context.request,date:request.date,timeWindow:request.timeWindow,partySize:request.partySize},evidence:result.evidence,now:clock.now().toISOString()});
      if(source.terms?.card?.answer){const answer=structuredClone(source.terms.card.answer);
        if(options.questionCitations&&answer.status==="ANSWERED")answer.citations=[0,1,2].map(i=>({...answer.citations[0]!,text:["Private rooms","Unavailable","Available"][i]!,readAt:new Date(clock.now().valueOf()-i*1000).toISOString()}));
        answers.set(id,answer);
      }
      if(prepared){
        cache.set(id+":"+offer.id,prepared);
        if(request.onlineBookingRequired)offer.verifiedOnlineHandoff=true;
      }
      else throw new Error("Fixture B1 source was not admitted for "+id);
      }
      call.completed=true;
      return {...result,availabilityChecks:{[id]:check},metadata:{provider:"FIXTURE" as const,route:"STRUCTURED_ADAPTER" as const,latencyMs:0}};
    },
    async inspectFacts(request: import("../domains/restaurant/contracts.js").RestaurantCandidateFactRequest) {
      if (!options.recommendationFixture) throw new Error("No fixture fact read was planned");
      const id = request.candidateIds[0]!;
      await options.beforeFixtureFacts?.(id);
      const identity: import("../domains/restaurant/contracts.js").RestaurantReadEvidence = {
        candidateId: id, sourceEntityId: id, provider: "TABLECHECK", kind: "ENTITY_MATCH", evidenceId: "fixture-identity:" + id,
        entityMatch: { confidence: "HIGH", matchedBy: ["FIXTURE"] }, observedAt: clock.now().toISOString(),
        sourceUrl: "https://www.tablecheck.com/en/" + id, requestFingerprint: "fixture-recommendation", claims: {},
      };
      const observation = { ...identity, kind: "RESTAURANT_FACT" as const, evidenceId: "fixture-fact:" + id,
        claims: { restaurantTypeFacts: ["Ramen restaurant"] },
        sourceFieldQuotes: [{ field: "SOURCE_TEXT" as const, quote: "Ramen restaurant", sourceUrl: identity.sourceUrl! }] };
      const evidence: import("../domains/restaurant/contracts.js").RestaurantReadEvidence[] = [identity, observation];
      if (options.recommendationFixture === "chain-unknown") evidence.push({
        ...observation, kind: "RESTAURANT_FACT", provider: "MODEL_JUDGMENT", evidenceId: "fixture-chain-unknown:" + id,
        claims: { categoryUnknownNegativeCriteria: ["chains"], supportingEvidenceIds: [observation.evidenceId] },
      });
      return { evidence, factChecks: { [id]: { status: "COMPLETED" as const, checkedAt: clock.now().toISOString(),
        evidenceIds: evidence.map(item => item.evidenceId), sourceProvider: "TABLECHECK" as const } },
        metadata: { provider: "FIXTURE" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 0 } };
    },
  };
  const pilotConfig = typeof options.pilot === "object" ? options.pilot : undefined;
  const pilotStore = options.pilot ? new PostgresPilotStore(database,
    pilotConfig?.dailyReadLimit !== undefined ? {dailyReadLimit:pilotConfig.dailyReadLimit} : undefined) : undefined;
  const readQuota = pilotStore && pilotConfig?.dailyReadLimit !== undefined ? new PilotReadQuota(pilotStore,()=>clock.now(),pilotConfig.readLog) : undefined;
  const availability = options.beforeReadCleanup ? {...restaurant,async withReadRun<T>(work:()=>Promise<T>){
    try { return await work(); } finally { await options.beforeReadCleanup!(); }
  }} : restaurant;
  const application=new PersistentRestaurantAgentApplication({database,clock,semanticInterpreter:new RestaurantSemanticInterpreter(model),agentDecision:new RestaurantAgentDecision(model),restaurantSearch:restaurant,restaurantAvailability:availability,restaurantFacts:restaurant,
    ...(readQuota ? {readQuota} : {}),
    ...(options.redactProviderErrors ? {redactProviderErrors:true} : {}),
    ...(options.questions?{restaurantQuestions:{executionRoute:"STRUCTURED_ADAPTER" as const,async answerQuestion(input:RestaurantPageQuestionRequest,signal:AbortSignal):Promise<RestaurantPageAnswer>{questionRequests.push(structuredClone(input));if(typeof options.questions==="object"){await options.questions.beforeAnswer(input,signal);if(options.questions.answer)return options.questions.answer(input);}return structuredClone(answers.get(input.candidate.restaurant.id)??{status:"UNVERIFIED",candidateId:input.candidate.restaurant.id,reason:"NO_BOUND_PAGE",checkedPages:[]});}}}:{}),
    workspaceMode:"LIVE_READ",executionRouterOptions:{structuredReadTimeoutMs:readLimits.maxStructuredReadMs,browserReadTimeoutMs:readLimits.maxAutomaticBrowserMs},agentLoopOptions:{maxSteps:readLimits.maxAgentSteps,maxRejectedActions:readLimits.maxRejectedActions,timeoutMs:readLimits.maxAutomaticBrowserMs}});
  let emailCode: string | undefined;
  const pilotAuth = pilotStore ? new PilotAuthentication(pilotStore,{
    ...(pilotConfig?.signupMode ? {signupMode:pilotConfig.signupMode} : {}),
    clientId:"offline",redirectUri:"https://unused.example.test/callback",proofSecret:"local-browser-fixture-only",
    async exchange(){return null;},async send(input){emailCode=input.code;},
  },()=>clock.now()) : undefined;
  const sessions=new PilotSessionService(application.store,[{accessToken:"workspace-fixture",id:"workspace-user",displayName:"Fixture account"},{accessToken:"workspace-other",id:"other-user",displayName:"Other account"}],clock,undefined,Boolean(options.pilot));
  const readAssembly=options.photoHttp||options.photoGoogle?createLiveReadAssembly(readLimits,{model,clock,google:new GooglePlacesClient({apiKey:'fixture-not-a-secret',fetchImplementation:async()=>{throw new Error('Photo fixture must not call Google');}}),browser:{async openSession(){throw new Error('Photo fixture must not launch a model browser');}},...(options.photoHttp?{photoHttp:options.photoHttp}:{}),...(options.photoGoogle?{googlePhotos:options.photoGoogle}:{})}):undefined;
  const server=createLocalWebServer({application,sessions,...(pilotAuth && pilotStore ? {pilotAuth,pilotStore} : {}),
    ...(pilotConfig?.turnstile ? {turnstile:pilotConfig.turnstile} : {}),...(readAssembly?{readAssembly}:{}),bookingHandoffs:{readPrepared:()=>[...cache.values()],now:()=>clock.now().toISOString()}});
  const streams=new Set<ServerResponse>();server.on("request",(request,response)=>{if(request.url?.endsWith("/events")){streams.add(response);response.on("close",()=>streams.delete(response));}});
  server.listen(0,"127.0.0.1");await once(server,"listening");
  return {database,server,baseUrl:"http://127.0.0.1:"+(server.address() as AddressInfo).port,application,clock,requests,providerCalls,questionRequests,searches,pilotCode:()=>emailCode,
    forgetPrepared(candidateId:string,offerId:string){return cache.delete(candidateId+":"+offerId);},
    recoverSources(){failuresRecovered=true;},
    disconnectStreams(){for(const stream of streams)stream.end();},
    activeStreamCount(){return streams.size;},
    release(){held=false;release();},hold(candidateId?:string){resetGate(candidateId);},waitForCheck(){return checking;},
    async close(){held=false;release();await application.stopActiveReads();server.close();server.closeAllConnections();await once(server,"close");await pglite.close();}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const host=await startWorkspaceFixture();process.stdout.write(JSON.stringify({mode:"LOCAL_CHROMIUM_FIXTURE",url:host.baseUrl,accessToken:"workspace-fixture",realProviderCalls:0})+"\n");
  process.on("SIGINT",()=>{void host.close().then(()=>process.exit(0));});
}
