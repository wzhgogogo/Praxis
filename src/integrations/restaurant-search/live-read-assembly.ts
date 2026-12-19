import { isDeviceNearbyArea } from "../../core/location/nearby.js";
import { inJapan } from "./japan-geography.js";
import { AsyncLocalStorage } from "node:async_hooks";
import type { PhotoHttpPort } from "../restaurant-photos/public-photo-http.js";
import { RestaurantDisplayPhotos } from "../restaurant-photos/display-photos.js";
import type { GooglePhotoTransport } from "../restaurant-photos/google-photos.js";
import {initialDiscoveryRetrieval, ModelDiscoveryRetrievalPlanner} from "./discovery-retrieval-planner.js";
import {restaurantAvailabilityRequestFingerprint,restaurantSearchIntentFingerprint, type RestaurantSearchRequest, type RestaurantSearchRead} from "../../domains/restaurant/contracts.js";
import {outletNameKey,type NamedOutletReference} from "../../domains/restaurant/named-outlet-resolution.js";
import type { LiveReadInvestigationBudget } from "../../application/live-read-investigation-budget.js";
import type { RestaurantAgentLoopOptions } from "../../application/restaurant-agent-loop.js";
import type { RestaurantExecutionRouterOptions } from "../../application/restaurant-execution-router.js";
import type {RestaurantCandidateFactPort} from "../../application/restaurant-execution-router.js";
import type { ModelGateway } from "../../core/model/contracts.js";
import type { RuntimeClock } from "../../core/task-runtime/contracts.js";
import type { BrowserExecutionBudget } from "../../infrastructure/browser/browser-task-executor.js";
import type { BrowserRuntime } from "../../infrastructure/browser/browser-runtime.js";
import { GooglePlacesClient } from "../google/google-places-client.js";
import { GooglePlacesRestaurantSearch } from "../google/google-places-restaurant-search.js";
import { LiveBrowserAvailability, type LiveBrowserAvailabilityOptions } from "../restaurant-availability/live-browser-availability.js";
import { composeNativeRestaurantRead } from "./native-read-composition.js";
import { candidateAvailabilityPath, discoveryPackNetworkPolicy, restaurantDiscoveryPacks, type DiscoverySourcePack } from "./source-packs.js";
import { TabelogBookingHandoffReader } from "../tabelog/tabelog-booking-handoff-reader.js";
import { TableCheckBookingHandoffReader } from "../tablecheck/tablecheck-booking-handoff-reader.js";
import { RestaurantBookingTerms } from "../restaurant-facts/booking-terms.js";
import {ObservedOutletNames} from "../restaurant-identity/observed-outlet-names.js";

export interface LiveReadAssemblyConfig extends LiveReadInvestigationBudget {
  /** Existing Pack selection; controlled sources may explicitly restrict coverage. */
  packs?: readonly DiscoverySourcePack[];
  evaluationLocation?: { latitude: number; longitude: number; radiusMeters: number; label: string };
}

export interface LiveReadTransports {
  model: ModelGateway;
  google: GooglePlacesClient;
  googlePhotos?: GooglePhotoTransport;
  photoHttp?: PhotoHttpPort;
  browser: BrowserRuntime;
  clock: RuntimeClock;
  onBrowserDiagnostic?: LiveBrowserAvailabilityOptions["onBrowserDiagnostic"];
  onTableCheckIdentityDiagnostic?: LiveBrowserAvailabilityOptions["onTableCheckIdentityDiagnostic"];
  onTabelogIdentityDiagnostic?: LiveBrowserAvailabilityOptions["onTabelogIdentityDiagnostic"];
  onTabelogUserInterventionRequired?: LiveBrowserAvailabilityOptions["onTabelogUserInterventionRequired"];
  remainingModelCalls?: RestaurantAgentLoopOptions["remainingModelCalls"];
  /** Persistent Web root task scope; absent outside that authenticated composition. */
  currentTaskId?: () => string | undefined;
}

/** One production assembly for in-memory Runner, persistent Web and offline controls. */
export function createLiveReadAssembly(config: LiveReadAssemblyConfig, transports: LiveReadTransports) {
  const { packs, evaluationLocation, ...ceilings } = config;
  for (const [key, value] of Object.entries(ceilings)) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError(`Explicit positive read limit required: ${key}`);
  }
  const runCeilings = Object.freeze({ ...ceilings });
  const now = () => transports.clock.now().toISOString();
  const taskId = transports.currentTaskId ?? (() => undefined);
  const photos=new RestaurantDisplayPhotos(transports.googlePhotos,transports.photoHttp,now,taskId);
  const availabilityPacks = packs?.some(pack => pack.availability) ? packs : restaurantDiscoveryPacks;
  const discoveryPacks = packs ?? restaurantDiscoveryPacks;
  // Both phases use the same installed policy and dynamic-read rule ordering.
  const guardedPacks = [...discoveryPacks, ...availabilityPacks.filter(pack =>
    !discoveryPacks.some(discovery => discovery.meta.id === pack.meta.id))];
  const sharedPolicy = transports.browser.readNetworkBoundaryCapability === "ISOLATED_CONTEXT"
    ? discoveryPackNetworkPolicy(guardedPacks) : undefined;
  const sourceNames=new ObservedOutletNames(transports.browser,now);
  const tabelogHandoffs = new TabelogBookingHandoffReader(sourceNames.runtime, taskId, now);
  const tablecheckHandoffs = new TableCheckBookingHandoffReader(tabelogHandoffs.runtime, taskId, now);
  const bookingLinks = {
    runtime: tablecheckHandoffs.runtime, now,
    capture: (request: Parameters<typeof tablecheckHandoffs.capture>[0], signal: AbortSignal, read: () => ReturnType<typeof tablecheckHandoffs.capture>) =>
      tabelogHandoffs.capture(request, signal, () => tablecheckHandoffs.capture(request, signal, read)),
    readPrepared: (...input: Parameters<typeof tablecheckHandoffs.readPrepared>) => [
      ...tabelogHandoffs.readPrepared(...input), ...tablecheckHandoffs.readPrepared(...input),
    ],
  };
  const runBudgets = new AsyncLocalStorage<{ budget: BrowserExecutionBudget; scopeId?: string }>();
  const newBudget = () => ({ totalModelCalls: 0, maxModelCalls: config.maxBrowserModelCallsTotal, rateLimitedSources: new Set<string>() });
  const standaloneBudget = newBudget();
  // All concrete readers keep this same reference; its counters belong to the current async read.
  const browserBudget: BrowserExecutionBudget = {
    get rateLimitedSources() { return runBudgets.getStore()?.budget.rateLimitedSources ?? standaloneBudget.rateLimitedSources; },
    get totalModelCalls() { return (runBudgets.getStore()?.budget ?? standaloneBudget).totalModelCalls; },
    set totalModelCalls(value: number) { (runBudgets.getStore()?.budget ?? standaloneBudget).totalModelCalls = value; },
    get maxModelCalls() { return (runBudgets.getStore()?.budget ?? standaloneBudget).maxModelCalls ?? config.maxBrowserModelCallsTotal; },
    set maxModelCalls(value: number) { (runBudgets.getStore()?.budget ?? standaloneBudget).maxModelCalls = value; },
  };
  const google = new GooglePlacesRestaurantSearch(transports.google, now, config.maxDiscoveryCandidates, { maxRequests: config.maxGoogleRequests });
  const native = composeNativeRestaurantRead(google, bookingLinks.runtime, transports.model, browserBudget,
    transports.onBrowserDiagnostic, evaluationLocation, now, {
      maxModelCallsPerCandidate: config.maxBrowserModelCallsPerCandidate,
      maxModelCallsTotal: config.maxBrowserModelCallsTotal,
      maxOperationsPerCandidate: config.maxBrowserOperationsPerCandidate,
      maxAutomaticElapsedMs: config.maxAutomaticBrowserMs,
    }, {
      maxModelCallsPerCandidate: config.maxFactModelCallsPerCandidate,
      maxModelCallsTotal: config.maxBrowserModelCallsTotal,
      maxOperationsPerCandidate: config.maxFactBrowserOperationsPerCandidate,
      maxAutomaticElapsedMs: config.maxFactBrowserMs,
      maxElapsedMsPerCandidate: config.maxFactBrowserMs,
      maxElapsedMsPerProvider: config.maxFactProviderMs,
    }, packs,sourceNames.categoryQuotes.bind(sourceNames),photos.observe, () => sourceAvailability.discoveryWorker(), sharedPolicy);
  const terms = new RestaurantBookingTerms(native.questions, bookingLinks.readPrepared, taskId,
    transports.remainingModelCalls ?? (()=>undefined), now, config.maxAutomaticBrowserMs);
  const bookingHandoffs = {...bookingLinks,readPrepared:terms.readPrepared};
  const questions=Object.assign(native.questions,{readBookingTerms:terms.readBookingTerms.bind(terms),readBookingTermsDiagnostics:terms.readBookingTermsDiagnostics});
  const sourceAvailability = new LiveBrowserAvailability(bookingHandoffs.runtime, transports.model, {
    now, browserBudget,
    japaneseName: google.japaneseName.bind(google),
    maxAvailabilitySourceBrowserSessions: config.maxAvailabilitySourceBrowserSessions,
    maxAvailabilitySourceCandidateMatches: config.maxAvailabilitySourceCandidateMatches,
    maxModelCallsPerCandidate: config.maxBrowserModelCallsPerCandidate,
    maxModelCallsTotal: config.maxBrowserModelCallsTotal,
    maxOperationsPerCandidate: config.maxBrowserOperationsPerCandidate,
    maxElapsedMsPerCandidate: config.maxCandidateBrowserMs,
    maxElapsedMsPerProvider: config.maxProviderBrowserMs,
    maxAutomaticElapsedMs: config.maxAutomaticBrowserMs,
    packs: availabilityPacks,
    ...(sharedPolicy ? { networkPolicy: sharedPolicy } : {}),
    ...(transports.onBrowserDiagnostic ? { onBrowserDiagnostic: transports.onBrowserDiagnostic } : {}),
    ...(transports.onTableCheckIdentityDiagnostic ? { onTableCheckIdentityDiagnostic: transports.onTableCheckIdentityDiagnostic } : {}),
    ...(transports.onTabelogIdentityDiagnostic ? { onTabelogIdentityDiagnostic: transports.onTabelogIdentityDiagnostic } : {}),
    ...(transports.onTabelogUserInterventionRequired ? { onTabelogUserInterventionRequired: transports.onTabelogUserInterventionRequired } : {}),
  });
  const availability = {
    executionRoute: sourceAvailability.executionRoute,
    withReadRun: <T>(read: () => Promise<T>, scopeId?: string, signal?: AbortSignal): Promise<T> => {
      const active = runBudgets.getStore();
      if (active && (scopeId === undefined || active.scopeId === scopeId)) return read();
      const budget = newBudget();
      return runBudgets.run({ budget, ...(scopeId !== undefined ? { scopeId } : {}) }, () => sourceAvailability.withReadRun(read, scopeId, signal, budget));
    },
    beginReadRun: () => sourceAvailability.beginReadRun(),
    endReadRun: () => sourceAvailability.endReadRun(),
    browserModelBudgetExhausted: () => sourceAvailability.browserModelBudgetExhausted(),
    withReadWorker: sourceAvailability.withReadWorker.bind(sourceAvailability),
    check: async (request: Parameters<LiveBrowserAvailability["check"]>[0], signal: AbortSignal, readRunId?: string) => {
      const read = await sourceNames.capture(()=>bookingHandoffs.capture(request, signal, () => sourceAvailability.check(request, signal, readRunId)),{readRunId,observe:page=>{native.questions.retainBoundPage(page);photos.observe(page);}});
      const rootTaskId = taskId();
      if (request.onlineBookingRequired && rootTaskId && !signal.aborted) {
        const requestFingerprint = restaurantAvailabilityRequestFingerprint(request);
        const prepared = bookingLinks.readPrepared({ case: { rootTaskId }, restaurant: {
          candidates: request.candidates, readEvidence: read.evidence,
          availabilityChecks: Object.fromEntries(Object.entries(read.availabilityChecks).map(([id, check]) => [id, { ...check, requestFingerprint }])),
          availability: Object.fromEntries(request.candidateIds.map(id => [id, read.offers.filter(offer => offer.restaurantId === id)])),
        } }, { timezone: "Asia/Tokyo", date: request.date, partySize: request.partySize, criteria: [],
          timeWindow: request.requestedTimeWindow ?? request.timeWindow,
          ...(request.requestedTimeWindow ? { permittedAlternativeTimeWindow: request.timeWindow } : {}),
        });
        const onlineOffers = new Set(prepared.map(item => item.source.offerId));
        read.offers = read.offers.map(offer => onlineOffers.has(offer.id) ? { ...offer, verifiedOnlineHandoff: true } : offer);
      }
      return {...read,evidence:[...read.evidence,...await google.observedSourceNames(request.candidates,readRunId)],metadata:{...read.metadata,googleRequests:google.googleRequestUsage(readRunId)}};
    },
  };
  const modelReadReserve = transports.model as ModelGateway & Partial<NonNullable<RestaurantExecutionRouterOptions["modelReadReserve"]>>;
  const router: RestaurantExecutionRouterOptions = {
    structuredReadTimeoutMs: config.maxStructuredReadMs,
    browserReadTimeoutMs: transports.onTabelogUserInterventionRequired ? null : config.maxAutomaticBrowserMs,
    ...(modelReadReserve.runRead ? { modelReadReserve: { runRead: modelReadReserve.runRead.bind(modelReadReserve) } } : {}),
  };
  const loop: RestaurantAgentLoopOptions = {
    maxSteps: config.maxAgentSteps, maxRejectedActions: config.maxRejectedActions, timeoutMs: config.maxAutomaticBrowserMs,
    ...(transports.remainingModelCalls ? { remainingModelCalls: transports.remainingModelCalls } : {}),
  };
  const retrievalPlanner=new ModelDiscoveryRetrievalPlanner(transports.model,browserBudget);
  const plannedSearch = packs?.length===1&&packs[0]&&!packs[0].browser?{
    executionRoute:google.executionRoute,
    googleRequestUsage:google.googleRequestUsage.bind(google),
    async search(request:RestaurantSearchRequest,signal:AbortSignal):Promise<RestaurantSearchRead>{
      const locationName=isDeviceNearbyArea(request.intent.area?.query) ? '' : request.intent.area?.query ?? '';
      if (request.intent.target?.selectionScope === 'SPECIFIC_OUTLET') return google.search(request, signal);
      const selection = request.continuation?.structuredRetrieval ?? await initialDiscoveryRetrieval(retrievalPlanner, {
        taskId: request.readRunId ?? 'discovery', intent: request.intent, locationName,
        attemptedRetrievals: [], rewrites: 0, timeoutMs: config.maxStructuredReadMs,
      });
      if (!selection.accepted) return {candidates:[],evidence:[],
        continuation:{intentFingerprint:restaurantSearchIntentFingerprint(request.intent),usedPageTokens:request.continuation?.usedPageTokens??[],pagesRead:request.continuation?.pagesRead??0,exhausted:true,structuredRetrieval:selection,lastFailureCode:'DISCOVERY_SOURCE_INCOMPLETE',...(request.continuation?.locationContext?{locationContext:request.continuation.locationContext}:{})},
        metadata:{provider:'GOOGLE_PLACES',route:'STRUCTURED_ADAPTER',latencyMs:0,failureCode:'DISCOVERY_SOURCE_INCOMPLETE',googleRequests:google.googleRequestUsage(request.readRunId)}};
      const read=await google.search({...request,discoveryRetrieval:selection},signal);
      return {...read,...(read.continuation?{continuation:{...read.continuation,structuredRetrieval:selection}}:{})};
    },
  }:native.search;
  const search = {
    ...plannedSearch,
    executionRoute: plannedSearch.executionRoute,
    googleRequestUsage: plannedSearch.googleRequestUsage?.bind(plannedSearch),
    async search(request: RestaurantSearchRequest, signal: AbortSignal,userSelectedOutlet?:NamedOutletReference):Promise<RestaurantSearchRead> {
      // A source-native prior choice has no Google ID to re-read. Its cached
      // discovery is only a lookup seed: no old identity/fact/slot is admitted.
      const reference=userSelectedOutlet?.restaurant;
      if(request.intent.target?.selectionScope==="SPECIFIC_OUTLET"&&reference&&!reference.sourceIds.googlePlaces
        &&(reference.sourceIds.tabelog||reference.sourceIds.tablecheck)){
        const area=request.intent.area,provider=reference.sourceIds.tabelog?"TABELOG" as const:"TABLECHECK" as const;
        const cached=userSelectedOutlet!.discovery.find(e=>e.provider===provider&&e.candidateId===reference.id);
        const sameArea=Boolean(area&&cached&&typeof cached.claims.areaQuery==="string"&&outletNameKey(cached.claims.areaQuery)===outletNameKey(area.query));
        const evidence=cached&&inJapan({formattedAddress:reference.address,...(reference.coordinates ? {
          location:{latitude:reference.coordinates.lat,longitude:reference.coordinates.lng},
        } : {})})?[{...structuredClone(cached),evidenceId:cached.evidenceId+":selected:"+userSelectedOutlet!.userEventId,
          requestFingerprint:restaurantSearchIntentFingerprint(request.intent),claims:{...(sameArea?cached.claims:{outletName:reference.outletName,address:reference.address}),observationKind:"USER_SELECTION_REFERENCE",
            ...(area?{areaQuery:area.query,areaMatch:sameArea&&cached.claims.areaMatch===true}:{locationBasis:"NAMED_OUTLET_RESOLUTION"}),
            requestedOutletName:request.intent.target.query,namedOutletStatus:"UNIQUE",namedOutletCandidateCount:1,namedOutletSearchComplete:true,
            userSelectionEventId:userSelectedOutlet!.userEventId,...Object.fromEntries(["tabelog","tablecheck"].flatMap(key=>reference.sourceIds[key]?[[`selectedIdentity:${key}`,reference.sourceIds[key]!]]:[]))}}]:[];
        return {candidates:evidence.length?[{restaurant:structuredClone(reference),matchReasons:[],warnings:[],executionConfidence:"LOW" as const}]:[],evidence,
          continuation:{intentFingerprint:restaurantSearchIntentFingerprint(request.intent),pagesRead:0,usedPageTokens:[],exhausted:true},
          metadata:{provider,route:"STRUCTURED_ADAPTER" as const,latencyMs:0,googleRequests:google.googleRequestUsage(request.readRunId)}};
      }
      const read = await (request.intent.target?.selectionScope==="SPECIFIC_OUTLET"?google:plannedSearch).search(request, signal,userSelectedOutlet);
      return { ...read, evidence: read.evidence.map(evidence => {
        const candidate = read.candidates.find(item => item.restaurant.id === evidence.candidateId);
        return evidence.kind === "DISCOVERY" && candidate
          ? { ...evidence, claims: { ...evidence.claims, availabilityPath: candidateAvailabilityPath(candidate.restaurant, availabilityPacks) } }
          : evidence;
      }) };
    },
  };
  const facts:RestaurantCandidateFactPort={...native.facts,executionRoute:native.facts.executionRoute,
    inspectFacts:(request,signal,identityOnly,onSafetyUnknown)=>sourceNames.capture(()=>{
      const {date,timeWindow,partySize}=request.intent;
      return identityOnly&&date&&timeWindow&&partySize!==undefined?sourceAvailability.identify({candidateIds:request.candidateIds,candidates:request.candidates,
        ...(request.intent.target?{selectionScope:request.intent.target.selectionScope}:{}),
        date,timeWindow,partySize,
        hardCriteria:[]},signal,request.readRunId,request.intent.target?.selectionScope==="SPECIFIC_OUTLET"?request.intent.target.query:undefined):native.facts.inspectFacts(request,signal,false,onSafetyUnknown);
    })};
  return { ...native, facts, questions, search, google, photos, availability, bookingHandoffs, router, loop, browserBudget, runCeilings };
}
