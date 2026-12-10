import type { RestaurantFactPageObserver } from "../restaurant-facts/fact-source-document.js";
import { RestaurantPageQuestionReader } from "../restaurant-facts/page-question-reader.js";
import { pageQuestionRuntime } from "../restaurant-facts/page-question-read-budget.js";
import {ModelDiscoveryRetrievalPlanner} from "./discovery-retrieval-planner.js";
import type { BrowserTaskExecutor, BrowserTaskExecutorOptions } from "../../infrastructure/browser/browser-task-executor.js";
import type { ModelGateway } from "../../core/model/contracts.js";
import type { BrowserExecutionBudget, BrowserExecutionDiagnostic } from "../../infrastructure/browser/browser-task-executor.js";
import type { BrowserReadNetworkPolicy, BrowserRuntime } from "../../infrastructure/browser/browser-runtime.js";
import { ModelBrowserReadActionDecision } from "../../infrastructure/browser/browser-action-decision.js";
import { GooglePlacesRestaurantSearch } from "../google/google-places-restaurant-search.js";
import { composeLiveRestaurantFactRead } from "../restaurant-facts/live-restaurant-facts.js";
import { ModelRestaurantFactJudgment } from "../restaurant-facts/model-fact-judgment.js";
import { NativeSourceFactRead, SourceAwareFactRead } from "../restaurant-facts/native-source-facts.js";
import { NativeRestaurantSearch } from "./native-restaurant-search.js";
import { discoveryPackNetworkPolicy, restaurantDiscoveryPacks, type DiscoverySourcePack } from "./source-packs.js";

/** Shared Web/Hybrid composition; every production discovery read follows the injected pack cursor. */
export function composeNativeRestaurantRead(
  google: GooglePlacesRestaurantSearch,
  runtime: BrowserRuntime,
  model: ModelGateway,
  browserBudget: BrowserExecutionBudget | undefined,
  onBrowserDiagnostic: ((diagnostic: BrowserExecutionDiagnostic) => void) | undefined,
  evaluationLocation: { latitude: number; longitude: number; radiusMeters: number; label: string } | undefined,
  now: (() => string) | undefined,
  nativeDiscoveryLimits: BrowserTaskExecutorOptions,
  factLimits: BrowserTaskExecutorOptions,
  packs?: readonly DiscoverySourcePack[],
  categoryQuotes?: (e: import("../../domains/restaurant/contracts.js").RestaurantReadEvidence)=>string[],
  onSourcePage?: RestaurantFactPageObserver,
  discoveryWorker?: () => BrowserTaskExecutor | undefined,
  sharedPolicy?: BrowserReadNetworkPolicy,
) {
  const selectedPacks = packs ?? restaurantDiscoveryPacks;
  const networkPolicy = runtime.readNetworkBoundaryCapability === "ISOLATED_CONTEXT" ? discoveryPackNetworkPolicy(selectedPacks) : undefined;
  const factJudgment = new ModelRestaurantFactJudgment(model, now, categoryQuotes);
  const questions: RestaurantPageQuestionReader = new RestaurantPageQuestionReader(model, (observe, scopedBudget, scopedModel = model, visits, beforeRead) => {
    const observed:RestaurantFactPageObserver=page=>{observe(page);onSourcePage?.(page);};
    const browser = visits||beforeRead ? pageQuestionRuntime(runtime, visits, beforeRead) : runtime;
    return new SourceAwareFactRead(
      new NativeSourceFactRead(factLimits, browser, new ModelRestaurantFactJudgment(scopedModel, now,categoryQuotes), now, new ModelBrowserReadActionDecision(scopedModel), scopedBudget, onBrowserDiagnostic, networkPolicy, observed, scopedModel, (runId, candidateId) => questions.currentFactPages(runId, candidateId)),
      composeLiveRestaurantFactRead(factLimits, google, browser, scopedModel, scopedBudget, now, onBrowserDiagnostic, observed,categoryQuotes),
      new ModelRestaurantFactJudgment(scopedModel,now,categoryQuotes), now,
    );
  }, now, nativeDiscoveryLimits.maxAutomaticElapsedMs ?? 500_000, browserBudget);
  return {
    questions, factJudgment,
    search: new NativeRestaurantSearch(runtime, google, new ModelDiscoveryRetrievalPlanner(model,browserBudget), now, evaluationLocation, new ModelBrowserReadActionDecision(model), browserBudget, onBrowserDiagnostic, nativeDiscoveryLimits, networkPolicy, selectedPacks, discoveryWorker, sharedPolicy),
    facts: questions.facts,
  };
}
