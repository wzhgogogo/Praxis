import { AsyncLocalStorage } from "node:async_hooks";
import type { BrowserReadLimits } from "../../infrastructure/browser/browser-task-executor.js";
import type { ModelGateway } from "../../core/model/contracts.js";
import type { RestaurantAvailabilityRead, RestaurantAvailabilityRequest,RestaurantCandidateFactRead } from "../../domains/restaurant/contracts.js";
import { ModelBrowserReadActionDecision, type BrowserReadActionDecisionPort } from "../../infrastructure/browser/browser-action-decision.js";
import { BrowserTaskExecutor, type BrowserExecutionBudget, type BrowserExecutionDiagnostic } from "../../infrastructure/browser/browser-task-executor.js";
import type { BrowserReadNetworkPolicy, BrowserRuntime } from "../../infrastructure/browser/browser-runtime.js";
import { TableCheckEntryLedger } from "../tablecheck/tablecheck-browser-availability.js";
import type { TableCheckIdentityDiagnostic } from "../tablecheck/tablecheck-contracts.js";

import type { TabelogIdentityDiagnostic, TabelogUserInterventionHandler } from "../tabelog/tabelog-contracts.js";
import { AvailabilitySourceResolver } from "./availability-source-resolver.js";
import { restaurantPublicReadNetworkPolicy } from "./public-browser-read-network-policy.js";
import { restaurantDiscoveryPacks } from "../restaurant-search/source-packs.js";
import type { DiscoverySourcePack } from "../restaurant-search/source-packs.js";
import { ModelNamedSourceQuery, type NamedSourceAlternative } from "../restaurant-search/named-source-query.js";
import type { GooglePlacesSourceName } from "../google/google-places-contracts.js";

export interface LiveBrowserAvailabilityOptions extends BrowserReadLimits {
  now?: () => string;
  /** Shared with fact reads for one Router-owned investigation, never process-global. */
  browserBudget?: BrowserExecutionBudget;
  maxAvailabilitySourceBrowserSessions?: number;
  maxAvailabilitySourceCandidateMatches?: number;
  maxElapsedMsPerCandidate?: number;
  maxElapsedMsPerProvider?: number;
  onBrowserDiagnostic?: (diagnostic: BrowserExecutionDiagnostic) => void;
  onTableCheckIdentityDiagnostic?: (diagnostic: TableCheckIdentityDiagnostic) => void;
  onTabelogIdentityDiagnostic?: (diagnostic: TabelogIdentityDiagnostic) => void;
  onTabelogUserInterventionRequired?: TabelogUserInterventionHandler;
  /** Frozen offline Replay may supply prior sanitized wires; live reads create the model decision below. */
  modelDecision?: BrowserReadActionDecisionPort;
  /** Required before this composition uses its broader observed-query controls. */
  networkPolicy?: BrowserReadNetworkPolicy;
  /**
   * A source-stage read may deliberately exercise one reviewed Pack. Normal
   * Hybrid execution keeps the registered set and therefore unchanged routing.
   */
  packs?: readonly DiscoverySourcePack[];
  /** Offline Replay may bind a frozen fragment instead of a new model proposal. */
  alternativeSearch?: NamedSourceAlternative;
  japaneseName?: (placeId: string, readRunId: string | undefined, signal: AbortSignal) => Promise<GooglePlacesSourceName>;
}

/**
 * The one real Live availability composition used by both the local Web and H001.
 * An Agent read owns source-specific sessions; standalone calls close after their source chain.
 */
export class LiveBrowserAvailability {
  readonly executionRoute = "GENERIC_BROWSER" as const;
  private readonly readRuns = new AsyncLocalStorage<{
    browserBudget: BrowserExecutionBudget; tableCheckEntryLedger: TableCheckEntryLedger;
    namedQueries: ModelNamedSourceQuery; workers: [BrowserTaskExecutor?, BrowserTaskExecutor?]; scopeId?: string; signal?: AbortSignal;
  }>();
  private readonly legacyRun: NonNullable<ReturnType<typeof this.readRuns.getStore>>;
  private readonly networkPolicy: BrowserReadNetworkPolicy | undefined;
  private readonly workerExecutor = new AsyncLocalStorage<BrowserTaskExecutor>();
  private readonly checkUsage = new AsyncLocalStorage<{calls:number;inputTokens:number;outputTokens:number;totalTokens:number}>();
  private readonly trackedModel: ModelGateway;
  private get run() { return this.readRuns.getStore() ?? this.legacyRun; }
  private get browserBudget() { return this.run.browserBudget; }
  private get tableCheckEntryLedger() { return this.run.tableCheckEntryLedger; }
  private set tableCheckEntryLedger(value: TableCheckEntryLedger) { this.run.tableCheckEntryLedger = value; }
  private get namedQueries() { return this.run.namedQueries; }
  private get readExecutor() { return this.run.workers[0]; }

  constructor(
    private readonly runtime: BrowserRuntime,
    model: ModelGateway,
    private readonly options: LiveBrowserAvailabilityOptions,
  ) {
    this.trackedModel = { complete:async (request,opts)=>{
      const usage = this.checkUsage.getStore();
      if (usage) usage.calls++;
      const result = await model.complete(request,opts);
      if (usage) {
        usage.inputTokens += result.usage?.inputTokens ?? 0;
        usage.outputTokens += result.usage?.outputTokens ?? 0;
        usage.totalTokens += result.usage?.totalTokens ?? 0;
      }
      return result;
    } };
    const browserBudget = options.browserBudget ?? { totalModelCalls: 0 };
    this.legacyRun = { browserBudget, tableCheckEntryLedger: new TableCheckEntryLedger(),
      namedQueries: new ModelNamedSourceQuery(this.trackedModel, browserBudget), workers: [] };
    this.networkPolicy = options.networkPolicy
      ?? (runtime.readNetworkBoundaryCapability === "ISOLATED_CONTEXT" ? restaurantPublicReadNetworkPolicy : undefined);
    if (options.maxModelCallsTotal !== undefined) this.browserBudget.maxModelCalls = options.maxModelCallsTotal;
  }

  /** One invocation owns its sessions/ledger, including work after the Agent loop. */
  async withReadRun<T>(read: () => Promise<T>, scopeId?: string, signal?: AbortSignal, sharedBudget?: BrowserExecutionBudget): Promise<T> {
    const active = this.readRuns.getStore();
    if (active && (scopeId === undefined || active.scopeId === scopeId) && (!sharedBudget || active.browserBudget === sharedBudget)) return read();
    const browserBudget = sharedBudget ?? { totalModelCalls: 0, maxModelCalls: this.options.maxModelCallsTotal };
    return this.readRuns.run({ browserBudget, signal: signal ?? new AbortController().signal, ...(scopeId !== undefined ? { scopeId } : {}), tableCheckEntryLedger: new TableCheckEntryLedger(),
      namedQueries: new ModelNamedSourceQuery(this.trackedModel, browserBudget), workers: [] }, async () => {
      this.beginReadRun();
      try { return await read(); } finally { await this.endReadRun(); }
    });
  }

  /** Standalone discovery cannot borrow a Case's worker. */
  discoveryWorker(): BrowserTaskExecutor | undefined {
    return this.readRuns.getStore()?.workers[0];
  }

  browserModelBudgetExhausted(): boolean {
    return this.browserBudget.totalModelCalls >= Math.min(this.options.maxModelCallsTotal, this.browserBudget.maxModelCalls ?? Infinity);
  }

  /** Called by the Router once per Agent loop, not once per candidate batch. */
  beginReadRun(): void {
    if (this.readExecutor) throw new Error("A browser read run is already active");
    (this.browserBudget.rateLimitedSources ??= new Set()).clear();
    this.browserBudget.totalModelCalls = 0;
    this.tableCheckEntryLedger = new TableCheckEntryLedger();
    this.namedQueries.clear();
    this.run.workers[0] = this.createExecutor(true);
  }

  /** Session ownership ends at the Agent read boundary, never at a candidate checkpoint. */
  async endReadRun(): Promise<void> {
    const { workers } = this.run;
    this.run.workers = [];
    this.browserBudget.totalModelCalls = 0;
    this.tableCheckEntryLedger = new TableCheckEntryLedger();
    this.namedQueries.clear();
    await Promise.allSettled(workers.map(executor => executor?.closeAll()));
  }

  /** A worker owns separate source contexts until its investigation ends. */
  async withReadWorker<T>(index: 0 | 1, read: () => Promise<T>): Promise<T> {
    const scoped = this.readExecutor !== undefined;
    const executor = scoped ? (this.run.workers[index] ??= this.createExecutor(true)) : this.createExecutor(true);
    try {
      return await this.workerExecutor.run(executor, read);
    } finally {
      if (scoped) executor.endReadScope();
      else await executor.closeAll();
    }
  }

  async check(request: RestaurantAvailabilityRequest, signal: AbortSignal, readRunId?: string): Promise<RestaurantAvailabilityRead> {
    const usage = { calls:0, inputTokens:0, outputTokens:0, totalTokens:0 };
    const read = await this.checkUsage.run(usage,()=>this.read(request,signal,readRunId,false));
    return usage.calls ? {...read,metadata:{...read.metadata,modelUsage:usage}} : read;
  }

  /** Existing source search/match, stopped before any inventory controls. */
  async identify(request:RestaurantAvailabilityRequest,signal:AbortSignal,readRunId?:string,targetQuery?:string):Promise<RestaurantCandidateFactRead>{
    const read=await this.read(request,signal,readRunId,true,targetQuery);
    const evidence=read.evidence.filter(e=>e.kind==="ENTITY_MATCH"&&e.entityMatch?.confidence==="HIGH");
    return {evidence,factChecks:Object.fromEntries(request.candidateIds.map(candidateId=>{
      const bound=evidence.filter(e=>e.candidateId===candidateId);
      return [candidateId,{status:bound.length?"COMPLETED" as const:"UNKNOWN" as const,
        checkedAt:this.options.now?.()??new Date().toISOString(),evidenceIds:bound.map(e=>e.evidenceId),
        reasonCode:bound.length?"NAMED_OUTLET_IDENTITY_ONLY":"NAMED_OUTLET_IDENTITY_UNCONFIRMED"}];
    })),metadata:read.metadata};
  }

  private createExecutor(reuseSourceSessions:boolean):BrowserTaskExecutor {
    return new BrowserTaskExecutor(this.runtime, { reuseSourceSessions, ...(this.run.signal ? {sessionLifetimeSignal: this.run.signal} : {}), maxAutomaticElapsedMs: this.options.maxAutomaticElapsedMs,
      maxModelCallsPerCandidate: this.options.maxModelCallsPerCandidate,
      maxModelCallsTotal: this.options.maxModelCallsTotal,
      maxOperationsPerCandidate: this.options.maxOperationsPerCandidate,
      modelDecision: this.options.modelDecision ?? new ModelBrowserReadActionDecision(this.trackedModel),
      ...(this.options.maxElapsedMsPerCandidate !== undefined ? { maxElapsedMsPerCandidate: this.options.maxElapsedMsPerCandidate } : {}),
      ...(this.options.maxElapsedMsPerProvider !== undefined ? { maxElapsedMsPerProvider: this.options.maxElapsedMsPerProvider } : {}),
      ...(this.options.maxAutomaticElapsedMs !== undefined ? { maxAutomaticElapsedMs: this.options.maxAutomaticElapsedMs } : {}),
      ...(this.options.onBrowserDiagnostic ? { onDiagnostic: this.options.onBrowserDiagnostic } : {}),
      budget: this.browserBudget,
    });
  }

  private async read(request:RestaurantAvailabilityRequest,signal:AbortSignal,readRunId:string|undefined,identityOnly:boolean,targetQuery?:string):Promise<RestaurantAvailabilityRead>{
    const worker = this.workerExecutor.getStore();
    const owner = worker ?? this.readExecutor;
    const executor = owner ?? this.createExecutor(true);
    const ledger = worker ? new TableCheckEntryLedger() : this.tableCheckEntryLedger;
    const namedQueries = worker ? new ModelNamedSourceQuery(this.trackedModel,this.browserBudget) : this.namedQueries;
    if(identityOnly&&targetQuery)request={...request,selectionScope:"SPECIFIC_OUTLET"};
    const providerContext = {
      executor,
      ...(identityOnly?{identityOnly:true}:{}),
      ...(targetQuery?{targetQuery}:{}),
      sourceFactsModel: this.trackedModel,
      ...(this.options.now ? { now: this.options.now } : {}),
      ...(this.options.maxAvailabilitySourceBrowserSessions !== undefined ? { maxBrowserSessions: this.options.maxAvailabilitySourceBrowserSessions } : {}),
      ...(this.options.maxAvailabilitySourceCandidateMatches !== undefined ? { maxCandidateMatches: this.options.maxAvailabilitySourceCandidateMatches } : {}),
      tableCheckEntryLedger: ledger,
      alternativeSearch: this.options.alternativeSearch ?? namedQueries.alternative,
      ...(this.options.japaneseName ? {japaneseName: (candidate: RestaurantAvailabilityRequest["candidates"][number], nameSignal: AbortSignal) =>
        this.options.japaneseName!(candidate.restaurant.sourceIds.googlePlaces!, readRunId, nameSignal)} : {}),
      ...(this.options.onTableCheckIdentityDiagnostic ? { onTableCheckIdentityDiagnostic: this.options.onTableCheckIdentityDiagnostic } : {}),
      ...(this.options.onTabelogIdentityDiagnostic ? { onTabelogIdentityDiagnostic: this.options.onTabelogIdentityDiagnostic } : {}),
      ...(this.options.onTabelogUserInterventionRequired ? { onTabelogUserInterventionRequired: this.options.onTabelogUserInterventionRequired } : {}),
      ...(this.networkPolicy ? { networkPolicy: this.networkPolicy } : {}),
    };
    const bindings = (this.options.packs ?? restaurantDiscoveryPacks)
      .flatMap((pack) => pack.availability ? [{ pack, provider: pack.availability.createProvider(providerContext) }] : []);
    return new AvailabilitySourceResolver(bindings, { afterRead: async () => {
      if (owner) executor.endReadScope();
      else await executor.closeAll();
    },...(identityOnly?{identityOnly:true}:{}) }).check(request, signal);
  }
}
