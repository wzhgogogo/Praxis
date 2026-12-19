import { restaurantFailureCode, type RestaurantFailureCode } from "../../domains/restaurant/failure-codes.js";
import type {
  RestaurantAvailabilityCheck,
  RestaurantAvailabilityRead,
  RestaurantAvailabilityRequest,
  RestaurantCandidateFactUpdate,
  RestaurantReadEvidence,
  RestaurantReadExecutionMetadata,
} from "../../domains/restaurant/contracts.js";
import type { RestaurantAvailabilityProvider } from "./contracts.js";
import type { DiscoverySourcePack } from "../restaurant-search/source-packs.js";

/** A pack owns its provider label and candidate affinity; the resolver only orders bindings. */
export interface AvailabilitySourceBinding {
  pack: Pick<DiscoverySourcePack, "meta" | "availability" | "documentOrigins">;
  provider: RestaurantAvailabilityProvider;
}

function hasVerifiedPage(request: RestaurantAvailabilityRequest, candidateId: string, provider: RestaurantAvailabilityProvider["provider"]): boolean {
  return request.verifiedOutletPages?.filter(page=>page.candidateId===candidateId && page.provider===provider).length===1;
}

function hintedProviderOrder(
  request: RestaurantAvailabilityRequest,
  bindings: readonly AvailabilitySourceBinding[],
): readonly RestaurantAvailabilityProvider[] {
  const candidate = request.candidates[0]?.restaurant;
  if (!candidate) return [];
  const ranked = bindings.map((binding) => ({ binding, affinity: binding.pack.availability?.candidateBinding(candidate) ?? "INAPPLICABLE" }));
  const exclusive = ranked.filter((item) => item.affinity === "EXCLUSIVE");
  if (exclusive.length === 1) return [exclusive[0]!.binding.provider];
  if (exclusive.length > 1) return [];
  const applicable = ranked.filter((item) => item.affinity !== "INAPPLICABLE");
  const byPackPriority = (left: typeof applicable[number], right: typeof applicable[number]) =>
    (right.binding.pack.availability?.availabilityPriority ?? 0) - (left.binding.pack.availability?.availabilityPriority ?? 0);
  const originalOrder = [...applicable.filter((item) => item.affinity === "PREFERRED").sort(byPackPriority),
    ...applicable.filter((item) => item.affinity === "NEUTRAL").sort(byPackPriority)];
  const verified = ({binding}: typeof applicable[number])=>hasVerifiedPage(request,candidate.id,binding.provider.provider);
  return originalOrder.sort((left,right)=>Number(verified(right))-Number(verified(left)))
    .map((item) => item.binding.provider);
}

function singleCandidateRequest(
  request: RestaurantAvailabilityRequest,
  candidateId: string,
): RestaurantAvailabilityRequest {
  const candidate = request.candidates.find((item) => item.restaurant.id === candidateId);
  if (!candidate) throw new Error(`Availability source resolver cannot bind unknown candidate ${candidateId}`);
  return { ...request, candidateIds: [candidateId], candidates: [structuredClone(candidate)] };
}

function stableFailureCode(error: unknown): RestaurantFailureCode {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? restaurantFailureCode(error.code, "PROVIDER_READ_FAILED")
    : "PROVIDER_READ_FAILED";
}

function usable(check: RestaurantAvailabilityCheck | undefined): check is RestaurantAvailabilityCheck & { status: "AVAILABLE" | "UNAVAILABLE" } {
  return check !== undefined && (check.status === "AVAILABLE" || check.status === "UNAVAILABLE");
}

/** Pack-bound deterministic Restaurant routing. Provider choice remains internal to the Adapter. */
export class AvailabilitySourceResolver {
  readonly executionRoute = "GENERIC_BROWSER" as const;
  constructor(
    private readonly bindings: readonly AvailabilitySourceBinding[],
    private readonly options: { afterRead?: () => Promise<void>;identityOnly?:boolean } = {},
  ) {
    if (!bindings.length || bindings.some(({ pack, provider }) => !pack.availability || pack.availability.provider !== provider.provider)) {
      throw new Error("Availability source resolver requires each provider to be bound by its Pack metadata");
    }
  }

  async check(request: RestaurantAvailabilityRequest, signal: AbortSignal): Promise<RestaurantAvailabilityRead> {
    const startedAt = Date.now();
    const offers = [] as RestaurantAvailabilityRead["offers"];
    const evidence = [] as RestaurantReadEvidence[];
    const resultCandidateFactUpdates = [] as RestaurantCandidateFactUpdate[];
    const availabilityChecks: Record<string, RestaurantAvailabilityCheck> = {};
    const attempts: NonNullable<RestaurantReadExecutionMetadata["providerAttempts"]> = [];
    const skippedSources:NonNullable<RestaurantReadExecutionMetadata['skippedSources']>=[];
    const providersUsed = new Set<RestaurantAvailabilityProvider["provider"]>();
    const expectedSourceCounts = new Map<string,number>();
    let lastBrowser: RestaurantReadExecutionMetadata["browser"];

    try {
      for (const candidateId of request.candidateIds) {
        const candidateRequest = singleCandidateRequest(request, candidateId);
        let conclusive = false;
        let nameResolutionAttempted = false;
        let lastCheck: RestaurantAvailabilityCheck | undefined;
        const candidateEvidence: RestaurantReadEvidence[] = [];
        const accumulatedCandidateFactUpdates: RestaurantCandidateFactUpdate[] = [];
        const skipped=this.bindings.filter(binding=>binding.pack.availability?.areaEvidenceRequired
          && candidateRequest.selectionScope!=="SPECIFIC_OUTLET"
          && binding.pack.availability.candidatePath(candidateRequest.candidates[0]!.restaurant)==="NAME_RESOLUTION"
          && (this.options.identityOnly || !hasVerifiedPage(candidateRequest,candidateId,binding.provider.provider)));
        for(const binding of skipped)skippedSources.push({candidateId,provider:binding.provider.provider,reason:binding.pack.availability!.areaEvidenceRequired!.notEvidencedReason});
        const providers=hintedProviderOrder(candidateRequest,this.bindings.filter(binding=>!skipped.includes(binding)));
        expectedSourceCounts.set(candidateId,providers.length);
        for (const provider of providers) {
          try {
            const read = await provider.check(candidateRequest, signal);
            const check = read.availabilityChecks[candidateId];
            lastBrowser = read.metadata.browser ?? lastBrowser;
            providersUsed.add(provider.provider);
            candidateEvidence.push(...read.evidence
              .filter((item) => item.candidateId === candidateId)
              .map((item) => structuredClone(item)));
            accumulatedCandidateFactUpdates.push(...(read.candidateFactUpdates ?? [])
              .filter((item) => item.candidateId === candidateId)
              .map((item) => structuredClone(item)));
            if (check) lastCheck = structuredClone(check);
            nameResolutionAttempted ||= check?.nameResolutionAttempted === true;
            if(this.options.identityOnly&&candidateEvidence.some(e=>e.provider===provider.provider&&e.kind==="ENTITY_MATCH"&&e.entityMatch?.confidence==="HIGH")){
              conclusive=true;attempts.push({candidateId,provider:provider.provider,outcome:"UNKNOWN"});
              evidence.push(...candidateEvidence.filter(e=>e.kind==="ENTITY_MATCH"));
              break;
            }
            if (usable(check)) {
              conclusive = true;
              attempts.push({ candidateId, provider: provider.provider, outcome: check.status });
              availabilityChecks[candidateId] = {
                ...structuredClone(check),
                ...(nameResolutionAttempted ? { nameResolutionAttempted: true } : {}),
                sourceProvider: provider.provider,
                sourceAttempts: attempts
                  .filter((attempt) => attempt.candidateId === candidateId)
                  .map((attempt) => ({
                    source: attempt.provider,
                    outcome: attempt.outcome === "PROVIDER_FAILURE" ? "FAILED" : attempt.outcome,
                    ...(attempt.failureCode ? { reasonCode: attempt.failureCode } : {}),
                  })),
              };
              offers.push(...read.offers.filter((offer) => offer.restaurantId === candidateId).map((offer) => structuredClone(offer)));
              evidence.push(...candidateEvidence);
              resultCandidateFactUpdates.push(...accumulatedCandidateFactUpdates);
              break;
            }
            attempts.push({
              candidateId,
              provider: provider.provider,
              outcome: check?.status === "SOURCE_UNSUPPORTED" ? "SOURCE_UNSUPPORTED" : (check?.reasonCode === "PARTY_SIZE_NOT_SELECTABLE" || check?.reasonCode === "SELECTED_MEALTIME_EMPTY") ? "UNKNOWN" : "PROVIDER_FAILURE",
              failureCode: restaurantFailureCode(check?.reasonCode ?? read.metadata.failureCode, "PROVIDER_OBSERVATION_MISSING"),
            });
            if (check?.reasonCode === "PARTY_SIZE_NOT_SELECTABLE") break;
          } catch (error) {
            if (signal.aborted) throw error;
            if (error && typeof error === "object" && "code" in error && (
              error.code === "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED"
              || error.code === "MODEL_CALL_BUDGET_EXHAUSTED"
              || error.code === "BROWSER_RUNTIME_UNAVAILABLE"
              || error.code === "BROWSER_ABORTED"
            )) throw error;
            attempts.push({ candidateId, provider: provider.provider, outcome: "PROVIDER_FAILURE", failureCode: stableFailureCode(error) });
          }
        }
        if (!conclusive) {
          evidence.push(...candidateEvidence);
          resultCandidateFactUpdates.push(...accumulatedCandidateFactUpdates);
          availabilityChecks[candidateId] = {
            ...(lastCheck ? structuredClone(lastCheck) : {}),
            ...(nameResolutionAttempted ? { nameResolutionAttempted: true } : {}),
            status: attempts.filter(a => a.candidateId === candidateId).every(a => a.outcome === "SOURCE_UNSUPPORTED") && lastCheck?.status === "SOURCE_UNSUPPORTED" ? "SOURCE_UNSUPPORTED" : "UNKNOWN",
            checkedAt: lastCheck?.checkedAt ?? new Date().toISOString(),
            evidenceIds: [...new Set(candidateEvidence.map((item) => item.evidenceId))],
            reasonCode: lastCheck?.reasonCode ?? "AVAILABILITY_SOURCES_EXHAUSTED",
            sourceAttempts: attempts
              .filter((attempt) => attempt.candidateId === candidateId)
              .map((attempt) => ({
                source: attempt.provider,
                outcome: attempt.outcome === "PROVIDER_FAILURE" ? "FAILED" : attempt.outcome,
                ...(attempt.failureCode ? { reasonCode: attempt.failureCode } : {}),
              })),
          };
        }
      }
      const allFailed = request.candidateIds.every((candidateId) => {
        const check = availabilityChecks[candidateId];
        const expectedSources=expectedSourceCounts.get(candidateId) ?? 0;
        return expectedSources > 0 && check?.status === "UNKNOWN" && (check.sourceAttempts?.length ?? 0) >= expectedSources &&
          check?.sourceAttempts?.every((attempt) => attempt.outcome === "FAILED");
      });
      return {
        offers,
        availabilityChecks,
        evidence,
        ...(resultCandidateFactUpdates.length ? { candidateFactUpdates: resultCandidateFactUpdates } : {}),
        metadata: {
          provider: providersUsed.size === 1 ? [...providersUsed][0]! : "AVAILABILITY_SOURCE_RESOLVER",
          route: this.executionRoute,
          latencyMs: Date.now() - startedAt,
          ...(allFailed ? { failureCode: "AVAILABILITY_SOURCES_EXHAUSTED" } : {}),
          providerAttempts: attempts,
          skippedSources,
          ...(lastBrowser ? { browser: lastBrowser } : {}),
        },
      };
    } finally {
      await this.options.afterRead?.();
    }
  }
}
