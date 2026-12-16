import type { EventEnvelope } from "../core/task-runtime/contracts.js";
import type { RestaurantEvent } from "../domains/restaurant/contracts.js";
import { projectRestaurantAgentContext } from "../domains/restaurant/agent-context.js";
import { validateRestaurantAction } from "../domains/restaurant/action-validator.js";
import { assessRestaurantRead } from "../domains/restaurant/read-assessment.js";
import { createHash } from "node:crypto";
import { PilotAuthentication, hashPilotToken } from "../application/pilot-authentication.js";
import { PilotReadQuota } from "../application/pilot-read-quota.js";
import { PostgresPilotStore } from "../infrastructure/postgres/postgres-pilot-store.js";
import { pilotObservability } from "./pilot-observability.js";
import { googleVerifiedEmail, sendResendCode, verifyTurnstile } from "../infrastructure/auth/pilot-auth-transports.js";
import {fixtureGetRuntime} from "../harness/fixtures/observed-get-session.js";
import {scriptedBrowserObservation} from "../harness/fixtures/restaurant-observation-model.js";
import { prepareBookingHandoff, type BookingHandoffContext, type BookingHandoffSource, type PreparedBookingHandoff } from "../domains/restaurant/booking-handoff.js";
import { groundTabelogAvailability } from "../domains/restaurant/read-grounding.js";
import { RestaurantPageQuestionReader } from "../integrations/restaurant-facts/page-question-reader.js";
import { GoogleListedWebsiteFactRead } from "../integrations/restaurant-facts/google-listed-website-facts.js";
import { ModelRestaurantFactJudgment } from "../integrations/restaurant-facts/model-fact-judgment.js";
import type { BrowserRuntime, BrowserSession } from "../infrastructure/browser/browser-runtime.js";
import { BrowserTaskExecutor, type BrowserExecutionDiagnostic } from "../infrastructure/browser/browser-task-executor.js";
import { BrowserRuntimeError } from "../infrastructure/browser/browser-runtime-errors.js";
import { fixtureGoalBasis } from "../harness/restaurant-read-test-fixtures.js";
import {scriptedRetrieval} from "../harness/restaurant-read-test-fixtures.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { archivePilotTrajectories } from "./pilot-trajectory-archive.js";
import { sampleSourceConnectivity } from "./source-connectivity-probe.js";

import type { PGlite, Results, Transaction } from "@electric-sql/pglite";

import type { RestaurantCaseView } from "../application/agent-workspace.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET as readLimits } from "../application/live-read-investigation-budget.js";
import {
  PersistentRestaurantAgentApplication,
  PilotSessionService,
  type PilotAccessEntry,
  type PersistentRestaurantAgentOptions,
} from "../application/persistent-restaurant-agent.js";
import type { RestaurantAvailabilityPort, RestaurantCandidateFactPort, RestaurantSearchPort } from "../application/restaurant-execution-router.js";
import { evaluateRestaurantHybridLiveArtifact, RESTAURANT_HYBRID_DIAGNOSTIC_EVALUATOR_VERSION } from "../eval/restaurant/agent-loop/diagnostic-evaluator.js";
import { FakeClock } from "../harness/fake-clock.js";
import { RestaurantSemanticInterpreter } from "../domains/restaurant/semantic-interpreter.js";
import { RestaurantAgentDecision, ScriptedRestaurantAgentDecisionPort, type RestaurantAgentDecisionPort } from "../domains/restaurant/agent-decision.js";
import type { RestaurantSemanticInterpreterPort, RestaurantPartySizeSupplementResolverPort } from "../application/restaurant-message-handler.js";
import type { RestaurantPartySizeSupplementResult } from "../domains/restaurant/party-size-supplement-resolver.js";
import type { RestaurantSemanticProposal } from "../domains/restaurant/semantic-proposal.js";
import { FixtureModelGateway } from "../infrastructure/fixture/fixture-model-gateway.js";
import { RunBoundedModelGateway } from "../application/run-bounded-model-gateway.js";
import type { ModelGateway, ModelRequest, ModelResponse } from "../core/model/contracts.js";
import { ModelGatewayError } from "../core/model/errors.js";
import { FixtureRestaurantSearch } from "../infrastructure/fixture/fixture-restaurant-search.js";
import { createLiveReadAssembly } from "../integrations/restaurant-search/live-read-assembly.js";
import { googlePlacesDiscoveryPack } from "../integrations/restaurant-search/source-packs.js";
import { GooglePlacesClient } from "../integrations/google/google-places-client.js";
import type { RestaurantAvailabilityRequest, RestaurantCandidate, RestaurantCandidateFactRequest, RestaurantReadEvidence, RestaurantSearchRequest, RestaurantTaskState } from "../domains/restaurant/contracts.js";
import { createMigratedTestDatabase } from "../harness/pglite-test-database.js";
import type {
  SqlDatabase,
  SqlExecutor,
  SqlQueryResult,
} from "../infrastructure/postgres/sql-database.js";
import { assertLocalLiveReadEnvironment, createLocalWebServer, localPostgresConnectionString, localRestaurantProviderMode, localTurnstileConfig, type LocalWebServerOptions } from "./local-web-server.js";

const COMPLETE_REQUEST =
  "Tonight at 7pm near Shinjuku for two, yakiniku, around 5000 yen each.";
const COMPLETE_NEARBY_REQUEST =
  "Tonight at 7pm nearby for two, yakiniku, around 5000 yen each.";
const ACCESS: PilotAccessEntry[] = [
  { accessToken: "token-a", id: "user-a", displayName: "User A" },
  { accessToken: "token-b", id: "user-b", displayName: "User B" },
];

class PGliteSqlExecutor implements SqlExecutor {
  constructor(private readonly executor: Pick<PGlite | Transaction, "query">) {}

  async query<Row>(
    sql: string,
    parameters: readonly unknown[] = [],
  ): Promise<SqlQueryResult<Row>> {
    const result = (await this.executor.query<Row>(sql, [...parameters])) as Results<Row>;
    return { rows: result.rows, affectedRows: result.affectedRows ?? 0 };
  }
}

class PGliteSqlDatabase extends PGliteSqlExecutor implements SqlDatabase {
  constructor(private readonly database: PGlite) {
    super(database);
  }

  transaction<Result>(callback: (transaction: SqlExecutor) => Promise<Result>): Promise<Result> {
    return this.database.transaction((transaction) =>
      callback(new PGliteSqlExecutor(transaction)),
    );
  }
}

interface TestServer {
  baseUrl: string;
  application: PersistentRestaurantAgentApplication;
  close(): Promise<void>;
  beginShutdown(): void;
}

interface StartServerOptions {
  bookingHandoffs?: import("./local-web-server.js").LocalWebServerOptions["bookingHandoffs"];
  readAssembly?: ReturnType<typeof createLiveReadAssembly>;
  restaurantQuestions?: import("../domains/restaurant/page-question.js").RestaurantPageQuestionPort;
  readTimeouts?: import("../application/restaurant-execution-router.js").RestaurantExecutionRouterOptions;
  mode?: "FIXTURE" | "LIVE_READ";
  restaurant?: RestaurantSearchPort & RestaurantAvailabilityPort & RestaurantCandidateFactPort;
  model?: ModelGateway;
  artifactDirectory?: string;
  checkReady?: () => Promise<void>;
  readQuota?: PilotReadQuota;
  pilot?: { auth: PilotAuthentication; store: PostgresPilotStore; origin: string };
  turnstile?: LocalWebServerOptions["turnstile"];
  log?: LocalWebServerOptions["log"];
  liveReadLimits?: Readonly<Record<string, number>>;
  semanticInterpreter?: RestaurantSemanticInterpreterPort;
  partySizeSupplementResolver?: RestaurantPartySizeSupplementResolverPort;
  agentDecision?: RestaurantAgentDecisionPort;
  modelRunBudget?: PersistentRestaurantAgentOptions["modelRunBudget"];
}

async function startServer(database: SqlDatabase, clock: FakeClock, options: StartServerOptions = {}): Promise<TestServer> {
  const model = options.model ?? new FixtureModelGateway();
  const restaurant = options.restaurant ?? new FixtureRestaurantSearch();
  const application = new PersistentRestaurantAgentApplication({
    database,
    clock,
    ...(options.readQuota ? { readQuota: options.readQuota } : {}),
    redactProviderErrors: !!options.pilot,
    semanticInterpreter: options.semanticInterpreter ?? new RestaurantSemanticInterpreter(model),
    ...(options.partySizeSupplementResolver ? { partySizeSupplementResolver: options.partySizeSupplementResolver } : {}),
    agentDecision: options.agentDecision ?? new RestaurantAgentDecision(model),
    restaurantSearch: options.readAssembly?.search ?? restaurant,
    restaurantAvailability: options.readAssembly?.availability ?? restaurant,
    restaurantFacts: options.readAssembly?.facts ?? restaurant,
    ...(options.restaurantQuestions || options.readAssembly?.questions ? {restaurantQuestions:options.restaurantQuestions ?? options.readAssembly!.questions} : {}),
    executionRouterOptions: options.readTimeouts ?? options.readAssembly?.router ?? { structuredReadTimeoutMs: readLimits.maxStructuredReadMs, browserReadTimeoutMs: readLimits.maxAutomaticBrowserMs },
    agentLoopOptions: options.readAssembly?.loop ?? { maxSteps: readLimits.maxAgentSteps, maxRejectedActions: readLimits.maxRejectedActions, timeoutMs: readLimits.maxAutomaticBrowserMs },
    ...(options.liveReadLimits ? { liveReadLimits: options.liveReadLimits } : {}),
    ...(options.mode ? { workspaceMode: options.mode } : {}),
    ...(options.modelRunBudget ? { modelRunBudget: options.modelRunBudget } : {}),
  });
  const sessions = new PilotSessionService(application.store, ACCESS, clock, undefined, !!options.pilot);
  await application.recoverInterruptedReads();
  const server = createLocalWebServer({
    application,
    sessions,
    ...(options.pilot ? {pilotAuth:options.pilot.auth,pilotStore:options.pilot.store,publicOrigin:options.pilot.origin} : {}),
    ...(options.turnstile ? {turnstile:options.turnstile} : {}),
    ...(options.log ? {log:options.log} : {}),
    ...(options.checkReady ? { checkReady: options.checkReady } : {}),
    ...(options.readAssembly ? {readAssembly:options.readAssembly} : {}),
    ...(options.bookingHandoffs ? {bookingHandoffs:options.bookingHandoffs} : {}),
    ...(options.artifactDirectory ? { artifactDirectory: options.artifactDirectory } : {}),
  });
  server.listen(0, "127.0.0.1");
  await withinTestTimeout(once(server, "listening"), "local HTTP server to listen");
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    application,
    beginShutdown: () => server.beginShutdown(),
    async close() {
      server.close();
      // A cancelled SSE client may leave a keep-alive socket until Node's
      // idle timeout. Test cleanup owns all local connections at this point.
      server.closeAllConnections();
      await withinTestTimeout(once(server, "close"), "local HTTP server to close");
    },
  };
}

class SemanticModelFailure implements ModelGateway {
  complete(_request: ModelRequest): Promise<ModelResponse> {
    return Promise.reject(new ModelGatewayError("Injected semantic transport failure", "NETWORK", true));
  }
}

class MeteredGoogleFixtureRestaurantSearch implements RestaurantSearchPort, RestaurantAvailabilityPort, RestaurantCandidateFactPort {
  readonly executionRoute = "STRUCTURED_ADAPTER" as const;
  private readonly fixture = new FixtureRestaurantSearch();

  async search(request: RestaurantSearchRequest, signal: AbortSignal) {
    const read = await this.fixture.search(request, signal);
    return {
      ...read,
      evidence: read.candidates.map((candidate) => ({
        evidenceId: `metered-discovery:${candidate.restaurant.id}`, kind: "DISCOVERY" as const, provider: "GOOGLE_PLACES" as const,
        candidateId: candidate.restaurant.id, sourceEntityId: candidate.restaurant.id, observedAt: "2026-08-08T09:00:00.000Z", requestFingerprint: "metered-discovery",
        claims: { areaMatch: true, areaQuery: request.intent.area!.query },
      })),
      metadata: {
        ...read.metadata,
        provider: "GOOGLE_PLACES" as const,
        googleRequests: { limit: 50, total: 4, namedPlaceResolution: 1, discovery: 2, placeDetails: 1, reverseAddressObservation: 0 },
      },
    };
  }

  async check(request: RestaurantAvailabilityRequest, signal: AbortSignal) {
    const read = await this.fixture.check(request, signal);
    const evidence: RestaurantReadEvidence[] = request.candidateIds.flatMap((candidateId) => {
      const price = read.offers.find(offer => offer.restaurantId === candidateId)?.price;
      assert.ok(price, "metered fixture must preserve the source offer's quoted price");
      const amount = price.amount;
      const sourceUrl = `https://fixture.invalid/${candidateId}`;
      return [
      { evidenceId: `metered-identity:${candidateId}`, kind: "ENTITY_MATCH" as const, provider: "TABLECHECK" as const, candidateId, sourceEntityId: candidateId,
        observedAt: "2026-08-08T09:00:00.000Z", requestFingerprint: "metered-availability", claims: {}, entityMatch: { confidence: "HIGH" as const, matchedBy: ["FIXTURE_SOURCE"] } },
      { evidenceId: `metered-hours:${candidateId}`, kind: "RESTAURANT_FACT" as const, provider: "TABLECHECK" as const, candidateId, sourceEntityId: candidateId,
        sourceUrl, priceFacts: { schemaVersion: "restaurant-price-facts@1", listedCoursePricesYen: [{ amount, quote: `Fixture dinner course ¥${amount}`, sourceUrl, kind: "MEAL", meal: "DINNER", tax: "UNSPECIFIED" }] },
        observedAt: "2026-08-08T09:00:00.000Z", requestFingerprint: "metered-availability", claims: { openingHoursMatch: true, restaurantTypeFacts: ["fixture restaurant"] }, entityMatch: { confidence: "HIGH" as const, matchedBy: ["FIXTURE_SOURCE"] } },
      { evidenceId: `metered-availability:${candidateId}`, kind: "AVAILABILITY" as const, provider: "TABLECHECK" as const, candidateId, sourceEntityId: candidateId,
        observedAt: "2026-08-08T09:00:00.000Z", expiresAt: "2026-12-31T23:59:00.000Z", displayExpiresAt: "2026-12-31T23:59:00.000Z", requestFingerprint: "metered-availability",
        claims: { date: request.date, partySize: request.partySize, visibleSlots: read.offers.filter(offer => offer.restaurantId === candidateId).map(offer => offer.dateTime.slice(11, 16)) }, entityMatch: { confidence: "HIGH" as const, matchedBy: ["FIXTURE_SOURCE"] } },
    ];
    });
    return { ...read, evidence, availabilityChecks: Object.fromEntries(Object.entries(read.availabilityChecks).map(([candidateId, check]) => [candidateId, { ...check, evidenceIds: [`metered-identity:${candidateId}`, `metered-hours:${candidateId}`, `metered-availability:${candidateId}`] }])) };
  }

  inspectFacts(...arguments_: Parameters<FixtureRestaurantSearch["inspectFacts"]>) {
    return this.fixture.inspectFacts(...arguments_);
  }
}

class BlockingRestaurantSearch extends FixtureRestaurantSearch {
  private resolveStarted?: () => void;
  readonly started = new Promise<void>((resolve) => { this.resolveStarted = resolve; });
  aborted = false;

  override async search(_request: RestaurantSearchRequest, signal: AbortSignal) {
    this.resolveStarted?.();
    return new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => { this.aborted = true; reject(signal.reason ?? new Error("aborted")); }, { once: true });
    });
  }
}

class SearchThenBlockRestaurantSearch extends FixtureRestaurantSearch {
  private releaseSearch?: () => void;
  private startCheck?: () => void;
  readonly searchGate = new Promise<void>((resolve) => { this.releaseSearch = resolve; });
  readonly checking = new Promise<void>((resolve) => { this.startCheck = resolve; });

  allowSearch(): void { this.releaseSearch?.(); }

  override async search(request: RestaurantSearchRequest, signal: AbortSignal) {
    await withinTestTimeout(this.searchGate, "test to release the source search");
    return super.search(request, signal);
  }

  override async check(_request: RestaurantAvailabilityRequest, signal: AbortSignal) {
    this.startCheck?.();
    return new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason ?? new Error("aborted")), { once: true });
    });
  }
}

async function withDatabase(
  run: (input: { database: SqlDatabase; clock: FakeClock }) => Promise<void>,
): Promise<void> {
  const pglite = await createMigratedTestDatabase();
  const database = new PGliteSqlDatabase(pglite);
  const clock = new FakeClock("2026-08-08T09:00:00.000Z");
  try {
    await run({ database, clock });
  } finally {
    await pglite.close();
  }
}

function cookieFrom(response: Response): string {
  const value = response.headers.get("set-cookie");
  assert.ok(value);
  return value.split(";", 1)[0]!;
}

async function login(baseUrl: string, accessToken: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accessToken }),
  });
  assert.equal(response.status, 201);
  return cookieFrom(response);
}

async function api(
  baseUrl: string,
  cookie: string,
  path: string,
  options: RequestInit = {},
): Promise<{ response: Response; payload: Record<string, unknown> }> {
  // These HTTP fixtures operate from Home or the conversation view unless a
  // test explicitly supplies a candidate reference. No identity is inferred.
  if (typeof options.body === "string" && (path === "/api/cases" || /\/messages$/.test(path))) {
    try {
      const body = JSON.parse(options.body) as Record<string, unknown>;
      if (body && typeof body === "object" && !Array.isArray(body) && body.viewContext === undefined) {
        body.viewContext = {view:path === "/api/cases" ? "HOME" : "CONVERSATION", comparedCandidateIds:[]};
        options = {...options, body:JSON.stringify(body)};
      }
    } catch { /* Invalid-body tests must reach the real HTTP decoder. */ }
  }
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      cookie,
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers,
    },
  });
  return { response, payload: (await response.json()) as Record<string, unknown> };
}

async function createCase(baseUrl: string, cookie: string, requestId = "request-create", message = COMPLETE_REQUEST) {
  const result = await api(baseUrl, cookie, "/api/cases", {
    method: "POST",
    body: JSON.stringify({ message, requestId }),
  });
  assert.equal(result.response.status, 201);
  return result.payload.view as RestaurantCaseView;
}

const wallSetTimeout = globalThis.setTimeout;
const wallClearTimeout = globalThis.clearTimeout;

async function withinTestTimeout<T>(promise: Promise<T>, label: string, timeoutMs = 10_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = wallSetTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) wallClearTimeout(timer);
  }
}

function availabilityProposal(partySize?: number, rawDate = "2026-08-09"): RestaurantSemanticProposal {
  return {
    schemaVersion: "4",
    facts: [
      { field: "TARGET", operation: "ASSERT", value: { goalBasis: { type: "JUDGMENT" as const, reason: "Controlled fixture target.", quotes: ["find"] }, kind: "TARGET", goal: "AVAILABILITY", query: "find a table" } },
      { field: "DATE", operation: "ASSERT", value: { kind: "DATE", value: "2026-08-09", raw: rawDate } },
      { field: "TIME_WINDOW", operation: "ASSERT", value: { kind: "TIME_WINDOW", earliest: "19:00", latest: "19:00", raw: "7pm" } },
      { field: "AREA", operation: "ASSERT", value: { kind: "AREA", query: "Shibuya" } },
      ...(partySize === undefined ? [] : [{ field: "PARTY_SIZE" as const, operation: "ASSERT" as const, value: { kind: "PARTY_SIZE" as const, value: partySize, source: "EXPLICIT" as const } }]),
    ],
  };
}

class MessageProposalInterpreter implements RestaurantSemanticInterpreterPort {
  async interpret(input: { message: string }): ReturnType<RestaurantSemanticInterpreterPort["interpret"]> {
    const proposal = input.message === "recommendation"
      ? { schemaVersion: "4" as const, facts: [{ field: "TARGET" as const, operation: "ASSERT" as const, value: { goalBasis: { type: "JUDGMENT" as const, reason: "Controlled fixture target.", quotes: ["recommend"] }, kind: "TARGET" as const, goal: "RECOMMENDATION" as const, query: "recommend a cafe" } }] }
      : input.message === "explicit on 2026-08-09" ? availabilityProposal(4) : availabilityProposal();
    if (!input.message.includes("2026-08-09")) proposal.facts = proposal.facts.filter(fact => fact.field !== "DATE");
    return { status: "PROPOSED", proposal, attempts: [] };
  }
}

class MessagePartySupplementResolver implements RestaurantPartySizeSupplementResolverPort {
  readonly messages: string[] = [];
  constructor(
    private readonly resultFor: (message: string) => RestaurantPartySizeSupplementResult | Promise<RestaurantPartySizeSupplementResult>,
  ) {}

  async resolve(input: { message: string }): Promise<RestaurantPartySizeSupplementResult> {
    this.messages.push(input.message);
    return this.resultFor(input.message);
  }
}

function askForPartyDecision(count: number): RestaurantAgentDecisionPort {
  return new ScriptedRestaurantAgentDecisionPort(
    Array.from({ length: count }, () => ({ type: "ASK_USER" as const, question: "Please provide the party size.", relatedFields: ["partySize"] })),
  );
}

async function readFirstCaseEvent(
  baseUrl: string,
  cookie: string,
  caseId: string,
  lastEventId?: string,
): Promise<RestaurantCaseView> {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/api/cases/${encodeURIComponent(caseId)}/events`, {
    headers: { cookie, ...(lastEventId ? { "last-event-id": lastEventId } : {}) },
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  assert.ok(response.body);
  const reader = response.body.getReader();
  try {
    return await nextCaseEvent(reader, new TextDecoder());
  } finally {
    await reader.cancel();
    controller.abort();
  }
}

async function nextCaseEvent(reader: ReadableStreamDefaultReader<Uint8Array>, decoder: TextDecoder, timeoutMs = 1_000): Promise<RestaurantCaseView> {
  return withinTestTimeout((async () => {
    let content = "";
    while (!content.includes("\n\n")) {
      const part = await reader.read();
      if (part.done) throw new Error("SSE stream ended before the next case event");
      content += decoder.decode(part.value, { stream: true });
    }
    const data = content
      .split("\n")
      .find((line) => line.startsWith("data: "))
      ?.slice(6);
    assert.ok(data);
    return JSON.parse(data) as RestaurantCaseView;
  })(), "next SSE event", timeoutMs);
}

test("T1 Web waits fail with the target signal label when no SSE event arrives (timeoutMs=20)", async () => {
  const stream = new ReadableStream<Uint8Array>();
  const reader = stream.getReader();
  try {
    const error = await withinTestTimeout(
      nextCaseEvent(reader, new TextDecoder(), 20).then(() => undefined, error => error),
      "outer test control", 200,
    ).catch(error => error);
    assert.ok(error instanceof Error);
    assert.match(error.message, /Timed out waiting for next SSE event/, "the SSE wait itself must fail, not the outer test deadline");
    assert.equal(await withinTestTimeout(Promise.resolve("ready"), "resolved signal", 20), "ready");
  } finally {
    await reader.cancel();
  }
});

function strictFixtureAction(type: "ANSWER_PAGE_QUESTION" | "SEARCH_RESTAURANTS" | "INVESTIGATE_CANDIDATE_FACTS" | "PRESENT_RESULTS", candidateIds: string[] = []): ModelResponse {
  return {
    invocationId: `selection-model:${type}:${candidateIds.join(",")}`,
    provider: "FIXTURE", model: "selection-session-fixture",
    outputText: JSON.stringify({ type, question: "", relatedFields: [], retrievalHint: "", candidateIds, candidateId: "", offerId: "", decisionSummary: "controlled selection-session route" }),
    finishReason: "TOOL_CALLS", latencyMs: 0,
  };
}

function selectionSessionFixture(
  calls: { search: number; facts: number; availability: number },
  paginated = false,
  initiallyUnverifiedCandidateIds: readonly string[] = [],
  openingHoursMatch = false,
): RestaurantSearchPort & RestaurantAvailabilityPort & RestaurantCandidateFactPort {
  const candidates: RestaurantCandidate[] = ["a", "b", "c", "d", "e", "f"].map((id) => ({
    restaurant: { id, outletName: `Session Restaurant ${id.toUpperCase()}`, address: "Shinjuku, Tokyo", sourceIds: { googlePlaces: `place-${id}` }, provenance: {} },
    matchReasons: ["fixture"], warnings: [], executionConfidence: "HIGH",
  }));
  const evidence: RestaurantReadEvidence[] = candidates.flatMap((candidate) => {
    const id = candidate.restaurant.id;
    const sourceEntityId = candidate.restaurant.sourceIds.googlePlaces!;
    return [
      { evidenceId: `area:${id}`, kind: "DISCOVERY" as const, provider: "GOOGLE_PLACES" as const, candidateId: id, sourceEntityId, observedAt: "2026-08-08T09:00:00.000Z", requestFingerprint: "session", claims: { areaQuery: "Shinjuku", areaMatch: true } },
      { evidenceId: `identity:${id}`, kind: "ENTITY_MATCH" as const, provider: "GOOGLE_PLACES" as const, candidateId: id, sourceEntityId, observedAt: "2026-08-08T09:00:00.000Z", requestFingerprint: "session", claims: {}, entityMatch: { confidence: "HIGH" as const, matchedBy: ["FIXTURE"] } },
      { evidenceId: `fact:${id}`, kind: "RESTAURANT_FACT" as const, provider: "GOOGLE_PLACES" as const, candidateId: id, sourceEntityId, observedAt: "2026-08-08T09:00:00.000Z", requestFingerprint: "session", claims: openingHoursMatch ? {openingHoursMatch:true} : {} },
    ];
  });
  return {
    executionRoute: "STRUCTURED_ADAPTER" as const,
    async search(request: RestaurantSearchRequest) {
      calls.search += 1;
      const continuation = request.continuation;
      const selected = paginated ? (continuation ? candidates.slice(3) : candidates.slice(0, 3)) : candidates;
      const selectedIds = new Set(selected.map((candidate) => candidate.restaurant.id));
      return {
        candidates: selected,
        evidence: evidence.filter((item) => selectedIds.has(item.candidateId ?? "")
          && (Boolean(continuation)
            || item.kind !== "RESTAURANT_FACT"
            || !initiallyUnverifiedCandidateIds.includes(item.candidateId ?? ""))),
        continuation: {
          intentFingerprint: JSON.stringify(request.intent),
          ...(paginated && !continuation ? { nextPageToken: "fixture:page-2" } : {}),
          usedPageTokens: continuation ? ["fixture:page-2"] : [],
          pagesRead: continuation ? 2 : 1,
          exhausted: !paginated || Boolean(continuation),
        },
        metadata: { provider: "FIXTURE" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 0 },
      };
    },
    async check() { calls.availability += 1; return { offers: [], availabilityChecks: {}, evidence: [], metadata: { provider: "FIXTURE" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 0 } }; },
    async inspectFacts(request: RestaurantCandidateFactRequest) {
      calls.facts += 1;
      const requestedIds = new Set(request.candidateIds);
      const factEvidence = evidence.filter((item) => item.kind === "RESTAURANT_FACT" && requestedIds.has(item.candidateId ?? ""));
      return {
        evidence: factEvidence,
        factChecks: Object.fromEntries(request.candidateIds.map((candidateId) => [candidateId, {
          status: "COMPLETED" as const,
          checkedAt: "2026-08-08T09:00:00.000Z",
          evidenceIds: factEvidence.filter((item) => item.candidateId === candidateId).map((item) => item.evidenceId),
          sourceProvider: "GOOGLE_PLACES" as const,
        }])),
        metadata: { provider: "FIXTURE" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 0 },
      };
    },
  };
}

function selectionSessionModel(calls: { model: number }, supportsConditionRevision = false, completeVisit = false): ModelGateway {
  return {
    async complete(request) {
    if(request.purpose==='restaurant_discovery_retrieval')return scriptedRetrieval(request)!;
      calls.model += 1;
      if (request.purpose === "restaurant_semantic_interpret") {
        const userMessage = request.messages.find((message) => message.role === "user")?.content ?? "";
        if (supportsConditionRevision && userMessage.includes("Make it four on 2026-09-19")) {
          return {
            invocationId: `selection-semantic-revision:${calls.model}`, provider: "FIXTURE", model: "selection-session-fixture",
            outputText: JSON.stringify({ schemaVersion: "4", facts: [
              { field: "PARTY_SIZE", operation: "CORRECT", value: { kind: "PARTY_SIZE", value: 4 } },
              { field: "DATE", operation: "CORRECT", value: { kind: "DATE", value: "2026-09-19", raw: "2026-09-19" } },
            ] }), finishReason: "TOOL_CALLS", latencyMs: 0,
          };
        }
        return {
          invocationId: `selection-semantic:${calls.model}`, provider: "FIXTURE", model: "selection-session-fixture",
          outputText: JSON.stringify({ schemaVersion: "4", facts: [
            { field: "TARGET", operation: "ASSERT", value: { goalBasis: fixtureGoalBasis(request), kind: "TARGET", goal: "RECOMMENDATION", query: "restaurants", selectionScope: "OPEN_ENDED" } },
            { field: "AREA", operation: "ASSERT", value: { kind: "AREA", query: "Shinjuku" } },
            ...(completeVisit ? [
              { field: "DATE", operation: "ASSERT", value: { kind: "DATE", value: "2026-09-18", raw: "2026-09-18" } },
              { field: "TIME_WINDOW", operation: "ASSERT", value: { kind: "TIME_WINDOW", earliest: "19:00", latest: "20:00", raw: "19:00–20:00" } },
              { field: "PARTY_SIZE", operation: "ASSERT", value: { kind: "PARTY_SIZE", value: 2, source: "EXPLICIT" } },
            ] : []),
          ] }), finishReason: "TOOL_CALLS", latencyMs: 0,
        };
      }
      const context = JSON.parse(request.messages.find((message) => message.role === "user")!.content).context as {
        candidates: Array<{ id: string }>;
        presentation: Array<{ candidateId: string; eligible: boolean }>;
        resultBatchTarget?: { candidateCount: number };
        legalActions: { investigateCandidateFacts: string[]; presentResults: string[] };
      };
      return context.candidates.length === 0
        ? strictFixtureAction("SEARCH_RESTAURANTS")
        : context.legalActions.presentResults.length < (context.resultBatchTarget?.candidateCount ?? 1)
          ? context.legalActions.investigateCandidateFacts.length > 0
            ? strictFixtureAction("INVESTIGATE_CANDIDATE_FACTS", context.legalActions.investigateCandidateFacts.slice(0, 3))
            : strictFixtureAction("SEARCH_RESTAURANTS")
          : strictFixtureAction("PRESENT_RESULTS", context.legalActions.presentResults.slice(0, context.resultBatchTarget?.candidateCount ?? 3));
    },
  };
}

test("Stage 2B serves the fixture workspace and rejects unauthenticated case access", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const response = await fetch(running.baseUrl);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const page = await response.text();
      assert.match(page, /type="module" src="\/assets\/workspace\/entry.js"/);
      const module = await fetch(running.baseUrl + "/assets/workspace/views.js");
      assert.equal(module.status, 200);
      assert.match(module.headers.get("content-type")!, /javascript/);
      assert.match(await module.text(), /Fixture only/i);
      const unauthorized = await fetch(`${running.baseUrl}/api/cases`);
      assert.equal(unauthorized.status, 401);
    } finally {
      await running.close();
    }
  });
});

test("H002 persistent Runtime preserves explicit or inferred party size and safely asks when the supplement is unknown or fails", async () => {
  await withDatabase(async ({ database, clock }) => {
    const resolver = new MessagePartySupplementResolver((message) => {
      if (message === "relational on 2026-08-09") {
        return {
          status: "RESOLVED",
          partySize: 3,
          attempts: [{ invocationId: "supplement-relational", provider: "FIXTURE", model: "fixture", purpose: "restaurant_party_size_supplement", promptVersion: "v2", outputSchema: { name: "restaurant-party-size-supplement", version: "2" }, finishReason: "TOOL_CALLS", latencyMs: 0 }],
        };
      }
      if (message === "unknown on 2026-08-09") {
        return {
          status: "UNKNOWN",
          attempts: [{ invocationId: "supplement-unknown", provider: "FIXTURE", model: "fixture", purpose: "restaurant_party_size_supplement", promptVersion: "v2", outputSchema: { name: "restaurant-party-size-supplement", version: "2" }, finishReason: "TOOL_CALLS", latencyMs: 0 }],
        };
      }
      return { status: "MODEL_FAILURE", errorCode: "NETWORK", retryable: false, attempts: [] };
    });
    const running = await startServer(database, clock, {
      semanticInterpreter: new MessageProposalInterpreter(),
      partySizeSupplementResolver: resolver,
      agentDecision: askForPartyDecision(6),
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const explicit = await createCase(running.baseUrl, cookie, "h002-explicit", "explicit on 2026-08-09");
      assert.equal(explicit.restaurant.intentDraft?.partySize, 4);
      assert.equal(explicit.restaurant.intentDraft?.partySizeSource, "EXPLICIT");
      assert.deepEqual(resolver.messages, [], "T1 primary explicit party must not call the supplement");

      const relational = await createCase(running.baseUrl, cookie, "h002-relational", "relational on 2026-08-09");
      assert.equal(relational.restaurant.intentDraft?.partySize, 3);
      assert.equal(relational.restaurant.intentDraft?.partySizeSource, "INFERRED_CLOSED_PARTY");
      assert.deepEqual(resolver.messages, ["relational on 2026-08-09"], "T2 closed-party result is applied once by the real Runtime");

      const unknown = await createCase(running.baseUrl, cookie, "h002-unknown", "unknown on 2026-08-09");
      assert.equal(unknown.case.phase, "NEEDS_INPUT");
      assert.equal(unknown.restaurant.intentDraft?.partySize, undefined);
      assert.ok(unknown.restaurant.missingRequiredFields.includes("partySize"), "T4 UNKNOWN remains a user-input requirement");

      const failed = await createCase(running.baseUrl, cookie, "h002-failed", "failure on 2026-08-09");
      assert.equal(failed.case.phase, "NEEDS_INPUT");
      assert.equal(failed.restaurant.intentDraft?.partySize, undefined);
      assert.ok(failed.restaurant.missingRequiredFields.includes("partySize"), "T5 model failure must not invent a party size");

      const revised = await api(running.baseUrl, cookie, `/api/conversations/${encodeURIComponent(explicit.conversation.id)}/messages`, {
        method: "POST",
        body: JSON.stringify({ requestId: "h002-existing-party", taskVersion: explicit.case.taskVersion, message: "keep party" }),
      });
      assert.equal(revised.response.status, 200, String(revised.payload.error));
      const revisedView = revised.payload.view as RestaurantCaseView;
      assert.equal(revisedView.restaurant.intentDraft?.partySize, 4, "a later omitted party must not overwrite the current Draft");
      assert.deepEqual(resolver.messages, ["relational on 2026-08-09", "unknown on 2026-08-09", "failure on 2026-08-09"], "existing party suppresses a second supplement invocation");

      const recommendation = await createCase(running.baseUrl, cookie, "h002-recommendation", "recommendation");
      assert.equal(recommendation.restaurant.intentDraft?.target?.goal, "RECOMMENDATION");
      assert.deepEqual(resolver.messages, ["relational on 2026-08-09", "unknown on 2026-08-09", "failure on 2026-08-09"], "T6 recommendation requests never invoke party supplementation");
    } finally {
      await running.close();
    }
  });
});

test("H002 persistent duplicate message delivery invokes the supplement once; completed retries and refresh do not invoke it", async () => {
  await withDatabase(async ({ database, clock }) => {
    let release: (() => void) | undefined;
    let started: (() => void) | undefined;
    let secondResolverCall: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const secondCall = new Promise<void>((resolve) => { secondResolverCall = resolve; });
    let relationalCalls = 0;
    const resolver = new MessagePartySupplementResolver(async (message) => {
      if (message === "initial on 2026-08-09") {
        return {
          status: "UNKNOWN",
          attempts: [{ invocationId: "supplement-initial", provider: "FIXTURE", model: "fixture", purpose: "restaurant_party_size_supplement", promptVersion: "v2", outputSchema: { name: "restaurant-party-size-supplement", version: "2" }, finishReason: "TOOL_CALLS", latencyMs: 0 }],
        };
      }
      relationalCalls += 1;
      if (relationalCalls === 1) {
        started?.();
        await gate;
      } else {
        secondResolverCall?.();
      }
      return {
        status: "RESOLVED",
        partySize: 2,
        attempts: [{ invocationId: "supplement-duplicate", provider: "FIXTURE", model: "fixture", purpose: "restaurant_party_size_supplement", promptVersion: "v2", outputSchema: { name: "restaurant-party-size-supplement", version: "2" }, finishReason: "TOOL_CALLS", latencyMs: 0 }],
      };
    });
    const running = await startServer(database, clock, {
      semanticInterpreter: new MessageProposalInterpreter(),
      partySizeSupplementResolver: resolver,
      agentDecision: askForPartyDecision(1),
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const initial = await createCase(running.baseUrl, cookie, "h002-duplicate-create", "initial on 2026-08-09");
      assert.equal(initial.case.phase, "NEEDS_INPUT");
      let readsFinished = 0;
      running.application.subscribeReadFinished(() => { readsFinished++; });
      const inFlight = (running.application as unknown as { applyingUserMessages: Map<string, Promise<unknown>> }).applyingUserMessages;
      const originalGet = inFlight.get.bind(inFlight);
      let secondJoinedGuard: (() => void) | undefined;
      const joinedGuard = new Promise<void>((resolve) => { secondJoinedGuard = resolve; });
      inFlight.get = ((key: string) => {
        const pending = originalGet(key);
        if (!pending) return pending;
        return new Proxy(pending, {
          get(target, property) {
            if (property === "then") {
              return (...arguments_: Parameters<Promise<unknown>["then"]>) => {
                secondJoinedGuard?.();
                return target.then(...arguments_);
              };
            }
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      }) as typeof inFlight.get;
      // Dispatch both deliveries before either reaches the resolver. The
      // guarded second Promise marks itself only if submitMessage actually
      // awaits the already-registered work; a bypass instead reaches the
      // resolver and is independently observable below.
      const messagePath = `/api/conversations/${encodeURIComponent(initial.conversation.id)}/messages`;
      const originalRequest = { method: "POST", body: JSON.stringify({
        message: "relational on 2026-08-09", requestId: "h002-duplicate-submit", taskVersion: initial.case.taskVersion,
      }) };
      const first = api(running.baseUrl, cookie, messagePath, originalRequest);
      const duplicate = api(running.baseUrl, cookie, messagePath, originalRequest);
      await withinTestTimeout(entered, "one simultaneous duplicate submission to enter the supplement");
      const path = await withinTestTimeout(
        Promise.race([
          joinedGuard.then(() => "JOINED_GUARD" as const),
          secondCall.then(() => "SECOND_RESOLVER_CALL" as const),
        ]),
        "the second duplicate submission to join the guard or enter the resolver",
      );
      inFlight.get = originalGet as typeof inFlight.get;
      release?.();
      const settled = await withinTestTimeout(Promise.allSettled([first, duplicate]), "duplicate user messages to settle");
      assert.equal(path, "JOINED_GUARD", "a second resolver call proves duplicate delivery escaped the in-flight guard");
      assert.ok(settled.every(result => result.status === "fulfilled" && result.value.response.status === 200),
        "both concurrent HTTP deliveries must resolve from one durable event");
      const firstView = settled[0].status === "fulfilled" ? settled[0].value.payload.view as RestaurantCaseView : undefined;
      assert.deepEqual(resolver.messages, ["initial on 2026-08-09", "relational on 2026-08-09"], "concurrent delivery shares one in-flight supplement");
      assert.equal(firstView?.restaurant.intentDraft?.partySize, 2);
      const retried = await api(running.baseUrl, cookie, messagePath, originalRequest);
      assert.equal(retried.response.status, 200);
      assert.equal((retried.payload.view as RestaurantCaseView).case.taskVersion, firstView!.case.taskVersion);
      const events = (await running.application.exportReadArtifact(initial.case.caseId)).events as Array<{trace:{actor:string},event:{type:string}}>;
      assert.equal(events.filter(e => e.trace.actor === "USER").length, 2, "one create and one accepted user message");
      assert.equal(readsFinished,1,"the concurrent deliveries and durable retry share one read");
      assert.deepEqual(resolver.messages, ["initial on 2026-08-09", "relational on 2026-08-09"], "a completed message retry is idempotent");
      const persisted = await running.application.getCase("user-a", initial.case.caseId);
      assert.equal(persisted.restaurant.intentDraft?.partySize, 2, "the persisted replay result remains authoritative");
    } finally {
      await running.close();
    }

    for (const completeVisit of [false, true]) {
      const refreshResolver = new MessagePartySupplementResolver(() => ({
        status: "MODEL_FAILURE", errorCode: "NETWORK", retryable: false, attempts: [],
      }));
      const refreshCalls = { model: 0, search: 0, facts: 0, availability: 0 };
      const refreshModel = new RunBoundedModelGateway(selectionSessionModel(refreshCalls, false, completeVisit), 50, 500_000);
      const restaurant = selectionSessionFixture(refreshCalls, completeVisit, [], completeVisit);
      const inspect = restaurant.inspectFacts.bind(restaurant);
      let pending: RestaurantTaskState | undefined;
      restaurant.inspectFacts = async (...args) => {
        pending ??= ((await refreshServer.application.exportReadArtifact(caseId)).finalSnapshot as {domainState:RestaurantTaskState}).domainState;
        return inspect(...args);
      };
      let caseId: string;
      const refreshServer = await startServer(database, clock, {
        partySizeSupplementResolver: refreshResolver,
        restaurant,
        model: refreshModel,
        modelRunBudget: refreshModel,
      });
      try {
        const cookie = await login(refreshServer.baseUrl, "token-a");
        const created = await createCase(refreshServer.baseUrl, cookie, `h002-refresh-${completeVisit}`,
          completeVisit ? "Recommend restaurants in Shinjuku for two on 2026-09-18 from 19:00 to 20:00." : "Recommend restaurants in Shinjuku.");
        caseId = created.case.caseId;
        assert.equal(refreshResolver.messages.length, 0, "a recommendation request suppresses supplementation");
        assert.equal(created.case.phase, "PRESENT_RESULTS");
        const refreshed = await api(refreshServer.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/refresh`, {
          method: "POST",
          body: JSON.stringify({ requestId: "h002-refresh-action", taskVersion: created.case.taskVersion }),
        });
        assert.equal(refreshed.response.status, 200, String(refreshed.payload.error));
        const view = refreshed.payload.view as RestaurantCaseView;
        assert.equal(view.case.phase, "PRESENT_RESULTS");
        assert.deepEqual(view.restaurant.presentedCandidateIds, ["a","b","c"]);
        assert.equal(refreshCalls.facts, 3, "one refresh reads all three original targets");
        assert.equal(refreshCalls.availability, 0);
        const execution = await refreshServer.application.exportReadArtifact(created.case.caseId);
        const events = (execution.events as Array<{event:{type:string,candidateIds?:string[],request?:{candidateIds:string[]}}}>).map(e => e.event);
        assert.deepEqual(events.filter(e => e.type === "CANDIDATE_FACTS_REFRESH_REQUESTED").map(e => e.candidateIds), [["a","b","c"]]);
        assert.deepEqual(events.filter(e => e.type === "CANDIDATE_FACTS_CHECKED").flatMap(e => e.request!.candidateIds), ["a","b","c"]);
        assert.ok(pending);
        const now = clock.now().toISOString();
        const context = projectRestaurantAgentContext(pending, now);
        assert.equal(context.searchAvailability.available, false);
        assert.equal(context.legalActions.search, false);
        assert.deepEqual(context.legalActions.checkAvailability, []);
        assert.deepEqual(context.legalActions.presentResults, []);
        assert.deepEqual(context.legalActions.investigateCandidateFacts, ["a","b","c"]);
        const targetPresentation = context.presentation.filter(item => ["a","b","c"].includes(item.candidateId));
        assert.equal(targetPresentation.length,3);
        assert.ok(targetPresentation.every(item => !item.eligible && !item.recheckReason));
        assert.equal(context.legalActions.endRead,false);
        if (!completeVisit) {
          assert.ok(context.presentation.some(item => item.candidateId === "d" && item.eligible));
          assert.equal(validateRestaurantAction(pending,{type:"INVESTIGATE_CANDIDATE_FACTS",candidateIds:["d"]},now).status,"REJECTED");
        }
        if (completeVisit) {
          assert.equal(pending.searchContinuation?.exhausted, false);
          assert.ok(pending.searchContinuation?.nextPageToken);
          assert.equal(pending.intentDraft?.date, "2026-09-18");
          assert.equal(pending.intentDraft?.partySize, 2);
          assert.deepEqual(pending.intentDraft?.timeWindow, {earliest:"19:00",latest:"20:00"});
          assert.deepEqual(pending.availabilityChecks, {});
          const {factRefreshRequestedCandidateIds: _, ...ordinary} = pending;
          assert.deepEqual(assessRestaurantRead(ordinary, now).checkableCandidateIds, ["a","b","c"]);
          assert.equal(projectRestaurantAgentContext(ordinary, now).legalActions.search, true);
        }
        for (const action of [
          {type:"SEARCH_RESTAURANTS"},
          {type:"CHECK_AVAILABILITY",candidateIds:["a"]},
          {type:"PRESENT_RESULTS",candidateIds:["a"]},
        ] as const) {
          const input = "candidateIds" in action ? {...action,candidateIds:[...action.candidateIds]} : action;
          assert.equal(validateRestaurantAction(pending, input, now).status, "REJECTED", action.type);
        }
        assert.equal(validateRestaurantAction(pending,{type:"INVESTIGATE_CANDIDATE_FACTS",candidateIds:["a","b","c"]},now).status,"ALLOWED");
        assert.equal(refreshResolver.messages.length, 0, "availability refresh never re-interprets or supplements the original request");
        assert.ok((refreshModel.usage(created.case.caseId)?.calls ?? 0) > 0, "a direct refresh owns a fresh bounded model scope rather than borrowing the completed message run");
      } finally {
        await refreshServer.close();
      }
    }
  });
});

test("selection-session browse and shortlist use the persistent Web entry without new model or source work", async () => {
  await withDatabase(async ({ database, clock }) => {
    const calls = { model: 0, search: 0, facts: 0, availability: 0 };
    const quota = new PilotReadQuota(new PostgresPilotStore(database),()=>clock.now());
    const running = await startServer(database, clock, { readQuota:quota, restaurant: selectionSessionFixture(calls), model: selectionSessionModel(calls) });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "selection-session", "Recommend restaurants in Shinjuku.");
      assert.equal(created.case.phase, "PRESENT_RESULTS");
      assert.deepEqual(created.restaurant.presentedCandidateIds, ["a", "b", "c"]);
      assert.deepEqual(created.restaurant.resultBatchTarget, { candidateCount: 3, met: true });
      assert.deepEqual(calls, { model: 3, search: 1, facts: 0, availability: 0 });
      const viewed = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/browse-next`, {
        method: "POST", body: JSON.stringify({ requestId: "view-first", taskVersion: created.case.taskVersion }),
      });
      assert.equal(viewed.response.status, 200, String(viewed.payload.error));
      const viewedCase = viewed.payload.view as RestaurantCaseView;
      assert.deepEqual(viewedCase.restaurant.viewedCandidateIds, ["a"]);
      assert.equal(viewedCase.activities.at(-1)?.type, "RESULT_VIEWED");
      const shortlisted = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/shortlist`, {
        method: "POST", body: JSON.stringify({ requestId: "shortlist-first", taskVersion: viewedCase.case.taskVersion, candidateId: "a", shortlisted: true }),
      });
      assert.equal(shortlisted.response.status, 200, String(shortlisted.payload.error));
      const shortlistCase = shortlisted.payload.view as RestaurantCaseView;
      assert.deepEqual(shortlistCase.restaurant.shortlistCandidateIds, ["a"]);
      const feedback = await api(running.baseUrl, cookie, `/api/conversations/${encodeURIComponent(created.conversation.id)}/messages`, {
        method: "POST", body: JSON.stringify({ requestId: "price-feedback", taskVersion: shortlistCase.case.taskVersion, message: "These are too expensive" }),
      });
      assert.equal(feedback.response.status, 200, String(feedback.payload.error));
      const feedbackCase = feedback.payload.view as RestaurantCaseView;
      assert.deepEqual(feedbackCase.restaurant.selectionFeedback, ["These are too expensive"]);
      assert.equal(feedbackCase.activities.at(-1)?.type, "SELECTION_FEEDBACK_RECORDED");
      const another = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/another-batch`, {
        method: "POST", body: JSON.stringify({ requestId: "another-batch", taskVersion: feedbackCase.case.taskVersion }),
      });
      assert.equal(another.response.status, 200, String(another.payload.error));
      const anotherCase = another.payload.view as RestaurantCaseView;
      assert.deepEqual(anotherCase.restaurant.presentedCandidateIds, ["d", "e", "f"]);
      assert.deepEqual(anotherCase.restaurant.shortlistCandidateIds, ["a"]);
      const viaNaturalMessage = await api(running.baseUrl, cookie, `/api/conversations/${encodeURIComponent(created.conversation.id)}/messages`, {
        method: "POST", body: JSON.stringify({ requestId: "view-second-natural", taskVersion: anotherCase.case.taskVersion, message: "next" }),
      });
      assert.equal(viaNaturalMessage.response.status, 200, String(viaNaturalMessage.payload.error));
      assert.deepEqual((viaNaturalMessage.payload.view as RestaurantCaseView).restaurant.viewedCandidateIds, ["a", "d"]);
      assert.deepEqual(calls, { model: 3, search: 1, facts: 0, availability: 0 });
      assert.equal((await database.query<{count:number}>("SELECT count FROM pilot_daily_quota WHERE uid='user-a'")).rows[0]?.count,1);
    } finally { await running.close(); }
  });
});

test("selection-session fills an open-ended result target with candidate fact reads before presenting", async () => {
  await withDatabase(async ({ database, clock }) => {
    const calls = { model: 0, search: 0, facts: 0, availability: 0 };
    const running = await startServer(database, clock, {
      restaurant: selectionSessionFixture(calls, false, ["b", "c", "d", "e", "f"]),
      model: selectionSessionModel(calls),
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "selection-fact-replenishment", "Recommend restaurants in Shinjuku.");
      assert.equal(created.case.phase, "PRESENT_RESULTS");
      assert.deepEqual(calls, { model: 4, search: 1, facts: 3, availability: 0 }, "three outlet checkpoints retain one Agent fact action and event");
      assert.deepEqual(created.restaurant.presentedCandidateIds, ["a", "b", "c"]);
      assert.deepEqual(created.restaurant.resultBatchTarget, { candidateCount: 3, met: true });
      assert.equal(created.activities.some((activity) => activity.type === "CANDIDATE_FACTS_CHECKED"), true);
      assert.equal(created.activities.filter((activity) => activity.type === "SEARCH_COMPLETED").length, 1);
    } finally { await running.close(); }
  });
});

test("selection-session replenishes an inadequate same-condition pool through its durable cursor", async () => {
  await withDatabase(async ({ database, clock }) => {
    const calls = { model: 0, search: 0, facts: 0, availability: 0 };
    const quota = new PilotReadQuota(new PostgresPilotStore(database),()=>clock.now());
    const running = await startServer(database, clock, { readQuota:quota, restaurant: selectionSessionFixture(calls, true), model: selectionSessionModel(calls) });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "selection-replenishment", "Recommend restaurants in Shinjuku.");
      assert.deepEqual(created.restaurant.presentedCandidateIds, ["a", "b", "c"]);
      const another = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/another-batch`, {
        method: "POST", body: JSON.stringify({ requestId: "replenish-batch", taskVersion: created.case.taskVersion }),
      });
      assert.equal(another.response.status, 200, String(another.payload.error));
      const view = another.payload.view as RestaurantCaseView;
      assert.equal(view.case.phase, "PRESENT_RESULTS");
      assert.deepEqual(view.restaurant.presentedCandidateIds, ["d", "e", "f"]);
      assert.equal(view.activities.some((activity) => activity.type === "NEXT_BATCH_REPLENISHMENT_REQUESTED"), true);
      assert.deepEqual(calls, { model: 5, search: 2, facts: 0, availability: 0 });
      assert.equal((await database.query<{count:number}>("SELECT count FROM pilot_daily_quota WHERE uid='user-a'")).rows[0]?.count,2);
    } finally { await running.close(); }
  });
});

test("selection-session visit revision preserves shortlist and qualifies the reusable candidates again", async () => {
  await withDatabase(async ({ database, clock }) => {
    const calls = { model: 0, search: 0, facts: 0, availability: 0 };
    const quota = new PilotReadQuota(new PostgresPilotStore(database),()=>clock.now());
    const running = await startServer(database, clock, { readQuota:quota, restaurant: selectionSessionFixture(calls), model: selectionSessionModel(calls, true) });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "selection-revision", "Recommend restaurants in Shinjuku.");
      const shortlist = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/shortlist`, {
        method: "POST", body: JSON.stringify({ requestId: "revision-shortlist", taskVersion: created.case.taskVersion, candidateId: "a", shortlisted: true }),
      });
      const revised = await api(running.baseUrl, cookie, `/api/conversations/${encodeURIComponent(created.conversation.id)}/messages`, {
        method: "POST", body: JSON.stringify({ requestId: "revision-message", taskVersion: (shortlist.payload.view as RestaurantCaseView).case.taskVersion, message: "Make it four on 2026-09-19." }),
      });
      assert.equal(revised.response.status, 200, String(revised.payload.error));
      const view = revised.payload.view as RestaurantCaseView;
      assert.equal(view.restaurant.intentDraft?.partySize, 4);
      assert.equal(view.restaurant.intentDraft?.date, "2026-09-19");
      assert.deepEqual(view.restaurant.shortlistCandidateIds, ["a"]);
      assert.deepEqual(view.restaurant.presentedCandidateIds, ["a", "b", "c"]);
      assert.equal(view.activities.filter((activity) => activity.type === "SEARCH_COMPLETED").length, 1);
      assert.deepEqual(calls, { model: 6, search: 1, facts: 3, availability: 0 });
      assert.equal((await database.query<{count:number}>("SELECT count FROM pilot_daily_quota WHERE uid='user-a'")).rows[0]?.count,2);
    } finally { await running.close(); }
  });
});

test("local workspace Live mode is explicit and never falls back to fixture on a misspelled provider mode", () => {
  assert.equal(localRestaurantProviderMode({}), "FIXTURE");
  assert.equal(localRestaurantProviderMode({ KEENWAY_RESTAURANT_PROVIDER_MODE: "LIVE_READ" }), "LIVE_READ");
  assert.throws(
    () => localRestaurantProviderMode({ KEENWAY_RESTAURANT_PROVIDER_MODE: "live" }),
    /FIXTURE or LIVE_READ/,
  );
});

test("local workspace Live mode rejects missing server-only gates and accepts LOCAL_CHROMIUM without Cloudflare credentials", () => {
  assert.throws(
    () => assertLocalLiveReadEnvironment({ KEENWAY_ALLOW_BROWSER_RUN: "1" }),
    /KEENWAY_ALLOW_LIVE_RESTAURANT_READ=1/,
  );
  assert.throws(
    () => assertLocalLiveReadEnvironment({
      KEENWAY_ALLOW_LIVE_RESTAURANT_READ: "1", KEENWAY_ALLOW_BROWSER_RUN: "1",
      DEEPSEEK_API_KEY: "test", DEEPSEEK_MODEL: "test", GOOGLE_MAPS_API_KEY: "test", KEENWAY_BROWSER_ENGINE: "AUTO",
    }),
    /CLOUDFLARE_ACCOUNT_ID/,
  );
  assert.doesNotThrow(() => assertLocalLiveReadEnvironment({
    KEENWAY_ALLOW_LIVE_RESTAURANT_READ: "1", KEENWAY_ALLOW_BROWSER_RUN: "1",
    DEEPSEEK_API_KEY: "test", DEEPSEEK_MODEL: "test", GOOGLE_MAPS_API_KEY: "test", KEENWAY_BROWSER_ENGINE: "LOCAL_CHROMIUM",
  }));
});

test("local workspace rejects copied non-PostgreSQL URLs before migrations", () => {
  assert.throws(
    () => localPostgresConnectionString({ DATABASE_URL: "https://api.example.test" }),
    /must use postgresql/i,
  );
  assert.equal(
    localPostgresConnectionString({ DATABASE_URL: "postgresql://localhost:55432/praxis_web" }),
    "postgresql://localhost:55432/praxis_web",
  );
});

test("W01 restores a conversation, case and task after server restart", async () => {
  await withDatabase(async ({ database, clock }) => {
    const first = await startServer(database, clock);
    const cookie = await login(first.baseUrl, "token-a");
    const created = await createCase(first.baseUrl, cookie);
    assert.equal(created.case.phase, "AWAITING_AUTHORIZATION");
    assert.equal(created.restaurant.candidates.length, 3);
    await first.close();

    const restarted = await startServer(database, clock);
    try {
      const restored = await api(
        restarted.baseUrl,
        cookie,
        `/api/cases/${encodeURIComponent(created.case.caseId)}`,
      );
      assert.equal(restored.response.status, 200);
      const view = restored.payload.view as RestaurantCaseView;
      assert.equal(view.case.rootTaskId, created.case.rootTaskId);
      assert.deepEqual(view.conversation.messages, created.conversation.messages);
      assert.deepEqual(view.activities, created.activities);
    } finally {
      await restarted.close();
    }
  });
});

test("W02 resumes the same case from a second mobile-web session", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const desktopCookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, desktopCookie);
      const mobileCookie = await login(running.baseUrl, "token-a");
      assert.notEqual(mobileCookie, desktopCookie);
      const cases = await api(running.baseUrl, mobileCookie, "/api/cases");
      const summaries = cases.payload.cases as Array<{ caseId: string }>;
      assert.deepEqual(summaries.map((item) => item.caseId), [created.case.caseId]);
      const resumed = await api(
        running.baseUrl,
        mobileCookie,
        `/api/cases/${encodeURIComponent(created.case.caseId)}`,
      );
      assert.equal(resumed.response.status, 200);
      const view = resumed.payload.view as RestaurantCaseView;
      assert.equal(view.case.taskVersion, created.case.taskVersion);
      assert.equal(view.case.rootTaskId, created.case.rootTaskId);
      assert.deepEqual(view.conversation.messages, created.conversation.messages);
    } finally {
      await running.close();
    }
  });
});

test("W03 denies cross-user case and event-stream access", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const ownerCookie = await login(running.baseUrl, "token-a");
      const otherCookie = await login(running.baseUrl, "token-b");
      const created = await createCase(running.baseUrl, ownerCookie);
      const caseResponse = await fetch(
        `${running.baseUrl}/api/cases/${encodeURIComponent(created.case.caseId)}`,
        { headers: { cookie: otherCookie } },
      );
      assert.equal(caseResponse.status, 404);
      const streamResponse = await fetch(
        `${running.baseUrl}/api/cases/${encodeURIComponent(created.case.caseId)}/events`,
        { headers: { cookie: otherCookie } },
      );
      assert.equal(streamResponse.status, 404);
    } finally {
      await running.close();
    }
  });
});

test("Web liveness, DB readiness and SSE drain work without a session on the probe routes", async () => {
  await withDatabase(async ({ database, clock }) => {
    let dbAvailable = true;
    const running = await startServer(database, clock, { async checkReady() {
      if (!dbAvailable) throw Error("sensitive connection detail");
      await database.query("SELECT 1");
    } });
    try {
      assert.equal((await fetch(running.baseUrl + "/healthz")).status, 200);
      assert.equal((await fetch(running.baseUrl + "/readyz")).status, 200);
      dbAvailable = false;
      const unavailable = await fetch(running.baseUrl + "/readyz");
      assert.equal(unavailable.status, 503);
      assert.deepEqual(await unavailable.json(), { status: "unavailable" });
      assert.equal((await fetch(running.baseUrl + "/healthz")).status, 200);

      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie);
      const stream = await fetch(running.baseUrl + `/api/cases/${encodeURIComponent(created.case.caseId)}/events`, {
        headers: { cookie },
      });
      assert.equal(stream.headers.get("x-accel-buffering"), "no");
      running.beginShutdown();
      assert.match(await withinTestTimeout(stream.text(), "SSE to end on drain"), /event: case/);
      assert.equal((await fetch(running.baseUrl + "/readyz")).status, 503);
    } finally {
      await running.close();
    }
  });
});

test("W04 SSE reconnect sends an idempotent Agent-loop snapshot", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie);
      const first = await readFirstCaseEvent(running.baseUrl, cookie, created.case.caseId);
      const replay = await readFirstCaseEvent(
        running.baseUrl,
        cookie,
        created.case.caseId,
        String(first.case.taskVersion),
      );
      assert.equal(replay.case.taskVersion, first.case.taskVersion);
      assert.deepEqual(
        replay.activities.map((item) => item.activityId),
        first.activities.map((item) => item.activityId),
      );

      const latest = replay;
      assert.equal(latest.case.phase, "AWAITING_AUTHORIZATION");
      assert.equal(
        new Set(latest.activities.map((item) => item.activityId)).size,
        latest.activities.length,
      );
      assert.equal(latest.activities.filter((item) => item.type === "CANDIDATE_SELECTED").length, 1);
      assert.equal(latest.activities.filter((item) => item.type === "AVAILABILITY_CHECKED").length, 1);
    } finally {
      await running.close();
    }
  });
});

test("W06 Live read creates a recoverable active Case and cancellation reaches the in-flight provider", async () => {
  await withDatabase(async ({ database, clock }) => {
    const restaurant = new BlockingRestaurantSearch();
    const running = await startServer(database, clock, { mode: "LIVE_READ", restaurant });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "live-cancel");
      assert.equal(created.mode, "LIVE_READ");
      assert.equal(created.case.status, "ACTIVE");
      assert.equal(created.case.phase, "UNDERSTANDING");
      await withinTestTimeout(restaurant.started, "W06 source search to start");
      const stopped = await api(
        running.baseUrl,
        cookie,
        `/api/cases/${encodeURIComponent(created.case.caseId)}/run`,
        { method: "DELETE", body: JSON.stringify({readRunId:created.restaurant.sourceReadContext!.runId,taskVersion:created.case.taskVersion}) },
      );
      assert.equal(stopped.response.status, 200);
      const view = stopped.payload.view as RestaurantCaseView;
      assert.equal(view.case.phase, "FAILED");
      assert.match(view.conversation.messages.at(-1)?.content ?? "", /cancelled/i);
      assert.equal(view.activities.at(-1)?.type, "AGENT_LOOP_TERMINATED");
    } finally {
      await running.close();
    }
  });
});

test("W08 ordinary Web cancellation writes an immutable execution artifact and independent evaluation", async () => {
  await withDatabase(async ({ database, clock }) => {
    const artifactDirectory = await mkdtemp(join(tmpdir(), "praxis-web-artifact-"));
    const restaurant = new BlockingRestaurantSearch();
    const fixture = new FixtureModelGateway();
    const running = await startServer(database, clock, {
      mode: "LIVE_READ",
      restaurant,
      artifactDirectory,
      model: { async complete(request) {
    if(request.purpose==='restaurant_discovery_retrieval')return scriptedRetrieval(request)!;
        const response = await fixture.complete(request);
        if (request.purpose !== "restaurant_semantic_interpret") return response;
        const proposal = JSON.parse(response.outputText);
        const time = proposal.facts.find((fact: {field: string}) => fact.field === "TIME_WINDOW");
        Object.assign(time.value, { earliest: "19:00", latest: "19:00", alternativeEarliest: "18:30", alternativeLatest: "19:30", alternativeRaw: "18:30 to 19:30 is acceptable" });
        return { ...response, outputText: JSON.stringify(proposal) };
      } },
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "web-artifact-cancel", COMPLETE_REQUEST + " 18:30 to 19:30 is acceptable.");
      await withinTestTimeout(restaurant.started, "W08 source search to start");
      const stopped = await api(
        running.baseUrl,
        cookie,
        `/api/cases/${encodeURIComponent(created.case.caseId)}/run`,
        { method: "DELETE", body: JSON.stringify({readRunId:created.restaurant.sourceReadContext!.runId,taskVersion:created.case.taskVersion}) },
      );
      assert.equal(stopped.response.status, 200);
      const files = await readdir(artifactDirectory);
      const resultName = files.find((file) => file.endsWith(".result.json"));
      const evaluationName = files.find((file) => file.includes(".evaluation."));
      assert.ok(resultName, "ordinary Web must persist a finished execution result");
      assert.ok(evaluationName, "ordinary Web must run the existing independent evaluator");
      const result = JSON.parse(await readFile(join(artifactDirectory, resultName), "utf8")) as Record<string, unknown>;
      const evaluation = JSON.parse(await readFile(join(artifactDirectory, evaluationName), "utf8")) as Record<string, unknown>;
      assert.equal(result.mode, "WEB_READ");
      assert.equal(result.status, "CANCELLED");
      const semantic = (result.materializedCase as {semantic: Record<string, unknown>}).semantic;
      assert.equal(semantic.party_size_source, "EXPLICIT");
      const partySourceEvent = (result.events as Array<{ event: Record<string, unknown> }>).find((item) => item.event.type === "SEMANTIC_PROPOSAL_COMPILED");
      assert.equal(partySourceEvent?.event.partySizeSourceMessageRequestId, "user:web-artifact-cancel");
      assert.deepEqual(semantic.time, {value: "19:00"});
      assert.deepEqual(semantic.permittedAlternativeTimeWindow, {earliest: "18:30", latest: "19:30"});
      assert.equal(evaluation.evaluatorVersion, RESTAURANT_HYBRID_DIAGNOSTIC_EVALUATOR_VERSION);
      assert.equal((evaluation.execution as { status?: string }).status, "CANCELLED");
    } finally {
      await running.close();
    }
  });
});

test("W10 ordinary Web persists a semantic-model failure as a failed case and artifact", async () => {
  await withDatabase(async ({ database, clock }) => {
    const artifactDirectory = await mkdtemp(join(tmpdir(), "praxis-web-semantic-failure-"));
    const running = await startServer(database, clock, {
      mode: "LIVE_READ",
      model: new SemanticModelFailure(),
      artifactDirectory,
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const result = await api(running.baseUrl, cookie, "/api/cases", {
        method: "POST",
        body: JSON.stringify({ message: COMPLETE_REQUEST, requestId: "semantic-model-failure" }),
      });
      assert.equal(result.response.status, 201, String(result.payload.error));
      const view = result.payload.view as RestaurantCaseView;
      assert.equal(view.case.phase, "FAILED");
      assert.equal(view.activities.at(-1)?.type, "SEMANTIC_INTERPRETATION_FAILED");
      assert.match(view.conversation.messages.at(-1)?.content ?? "", /No verified availability result was presented/i);

      const files = await readdir(artifactDirectory);
      const resultName = files.find((file) => file.endsWith(".result.json"));
      const evaluationName = files.find((file) => file.includes(".evaluation."));
      assert.ok(resultName, "semantic-model failures must persist an ordinary Web execution artifact");
      assert.ok(evaluationName, "semantic-model failures must be independently evaluated");
      const artifact = JSON.parse(await readFile(join(artifactDirectory, resultName), "utf8")) as Record<string, unknown>;
      const evaluation = JSON.parse(await readFile(join(artifactDirectory, evaluationName), "utf8")) as Record<string, unknown>;
      assert.equal(artifact.status, "FAILED");
      assert.equal((artifact.finalSnapshot as { domainState?: { failure?: { code?: string } } }).domainState?.failure?.code, "SEMANTIC_INTERPRETATION_FAILED");
      assert.equal((evaluation.execution as { status?: string }).status, "FAILED");
    } finally {
      await running.close();
    }
  });
});

test("W11 ordinary Web artifact retains shared Google request limits and category totals", async () => {
  await withDatabase(async ({ database, clock }) => {
    const boundedModel = new RunBoundedModelGateway(new FixtureModelGateway(), 50, 500_000);
    const fixtureIds = ["fixture-restaurant-1", "fixture-restaurant-2", "fixture-restaurant-3"];
    const running = await startServer(database, clock, {
      mode: "LIVE_READ",
      model: boundedModel,
      modelRunBudget: boundedModel,
      restaurant: new MeteredGoogleFixtureRestaurantSearch(),
      agentDecision: new ScriptedRestaurantAgentDecisionPort([
        { type: "SEARCH_RESTAURANTS" },
        { type: "CHECK_AVAILABILITY", candidateIds: fixtureIds },
        { type: "PRESENT_RESULTS", candidateIds: fixtureIds },
      ]),
      liveReadLimits: { maxGoogleRequests: 100 },
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const finished = new Promise<void>((resolve) => {
        const unsubscribe = running.application.subscribeReadFinished(() => { unsubscribe(); resolve(); });
      });
      const created = await createCase(running.baseUrl, cookie, "web-google-accounting");
      await withinTestTimeout(finished, "W11 read-finished notification");
      // `readFinished` subscribers deliberately run concurrently so artifact
      // persistence cannot delay UI completion. Export from the completed
      // application state here to test the production accounting contract.
      const artifact = await running.application.exportReadArtifact(created.case.caseId) as {
        limits?: Record<string, number>;
        resourceUsage?: { googleRequests?: Record<string, number>; modelCallsStarted?: number; elapsedMs?: number };
        finalSnapshot?: { domainState?: { phase?: string; presentedResults?: { candidateIds?: string[] } } };
        trajectories?: unknown;
      };
      assert.equal(artifact.limits?.maxGoogleRequests, 100);
      assert.deepEqual(artifact.resourceUsage?.googleRequests, {
        limit: 50,
        total: 4,
        namedPlaceResolution: 1,
        discovery: 2,
        placeDetails: 1, reverseAddressObservation: 0,
      });
      assert.ok((artifact.resourceUsage?.modelCallsStarted ?? 0) > 0, "the artifact records the model calls made under its live per-run scope");
      assert.ok((artifact.resourceUsage?.elapsedMs ?? 0) >= 0, "resource elapsed time is taken from the same completed per-run scope");
      assert.equal(artifact.finalSnapshot?.domainState?.phase, "PRESENT_RESULTS", JSON.stringify({ snapshot: artifact.finalSnapshot, trajectories: artifact.trajectories }));
      assert.ok((artifact.finalSnapshot?.domainState?.presentedResults?.candidateIds?.length ?? 0) > 0);
    } finally {
      await running.close();
    }
  });
});

test("W13 ordinary Web presents a qualified short batch using its shared model-call reserve", async () => {
  await withDatabase(async ({ database, clock }) => {
    const calls = { model: 0, search: 0, facts: 0, availability: 0 };
    const semanticModel = selectionSessionModel(calls);
    const boundedModel = new RunBoundedModelGateway({ async complete(request) {
    if(request.purpose==='restaurant_discovery_retrieval')return scriptedRetrieval(request)!;
      if (request.purpose === "restaurant_semantic_interpret") return semanticModel.complete(request);
      calls.model += 1;
      const { context } = JSON.parse(request.messages.find(message => message.role === "user")!.content);
      return !context.candidates.length ? strictFixtureAction("SEARCH_RESTAURANTS")
        : context.legalActions.investigateCandidateFacts.length
          ? strictFixtureAction("INVESTIGATE_CANDIDATE_FACTS", context.legalActions.investigateCandidateFacts.slice(0, 1))
          : strictFixtureAction("PRESENT_RESULTS", context.legalActions.presentResults);
    } }, 6, 500_000);
    const running = await startServer(database, clock, {
      mode: "LIVE_READ", model: boundedModel, modelRunBudget: boundedModel,
      restaurant: selectionSessionFixture(calls, false, ["b", "c", "d", "e", "f"]),
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const finished = new Promise<void>(resolve => {
        const unsubscribe = running.application.subscribeReadFinished(() => { unsubscribe(); resolve(); });
      });
      const created = await createCase(running.baseUrl, cookie, "web-model-call-delivery", "Recommend restaurants in Shinjuku.");
      await withinTestTimeout(finished, "the model-call delivery window");
      const artifact = await running.application.exportReadArtifact(created.case.caseId);
      const state = (artifact.finalSnapshot as { domainState: RestaurantTaskState }).domainState;
      assert.equal(state.phase, "PRESENT_RESULTS");
      assert.deepEqual(state.presentedResults?.candidateIds, ["a"]);
      assert.deepEqual(state.selectionSession?.resultBatchTarget, { candidateCount: 3, met: false });
      assert.equal(calls.facts, 0, "the shared reserve blocks further fact reads while a qualified result exists");
      assert.equal(calls.model, 2, "semantic and discovery use the shared scope, deterministic short delivery uses no model");
      assert.ok((artifact.events as Array<{ event: { type: string } }>).some(event => event.event.type === "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED"));
      assert.equal(evaluateRestaurantHybridLiveArtifact(artifact, { path: "w13-call-delivery.result.json", sha256: "fixture" }).execution.completion, "PRESENTATION_RECORDED");
    } finally {
      await running.close();
    }
  });
});

test("W12 F6 Live Persistent run inherits the semantic-started deadline and its twenty-second reserve", { timeout: 30_000 }, async t => {
  await withDatabase(async ({ database, clock }) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
    const initial = clock.now().valueOf();
    const restaurant = new BlockingRestaurantSearch();
    const fixture = new FixtureModelGateway();
    const boundedModel = new RunBoundedModelGateway({ async complete(request) {
      const value = await fixture.complete(request);
      if (request.purpose === "restaurant_semantic_interpret") {
        clock.advance(100_000);
        t.mock.timers.tick(100_000);
      }
      return value;
    } }, 50, 500_000);
    const running = await startServer(database, clock, {
      mode: "LIVE_READ", restaurant, model: boundedModel, modelRunBudget: boundedModel,
      readTimeouts: { structuredReadTimeoutMs: 500_000, browserReadTimeoutMs: 500_000 },
    });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const finished = new Promise<void>((resolve) => {
        const unsubscribe = running.application.subscribeReadFinished(() => { unsubscribe(); resolve(); });
      });
      const created = await createCase(running.baseUrl, cookie, "web-whole-read-deadline");
      await restaurant.started;
      clock.advance(379_999);
      t.mock.timers.tick(379_999);
      assert.equal(restaurant.aborted, false, "the admitted read remains valid until the original reserve boundary");
      clock.advance(1);
      t.mock.timers.tick(1);
      assert.equal(restaurant.aborted, true, "F6 must cancel at the semantic-started deadline minus 20 seconds, not restart 500 seconds after semantic work");
      await finished;
      const artifact = await running.application.exportReadArtifact(created.case.caseId);
      const state = (artifact.finalSnapshot as { domainState: RestaurantTaskState }).domainState;
      assert.equal(state.phase, "NO_VERIFIED_RESULT", JSON.stringify({failure:state.failure,window:state.readEndWindow,trajectories:artifact.trajectories}));
      assert.equal(state.failure, undefined);
      const window = (artifact.events as Array<{event: import("../domains/restaurant/contracts.js").RestaurantEvent}>).find(entry => entry.event.type === "READ_END_WINDOW_OPENED")?.event;
      assert.equal(window?.type, "READ_END_WINDOW_OPENED");
      assert.ok(window?.type === "READ_END_WINDOW_OPENED");
      assert.equal(window.reason, "DELIVERY_TIME");
      assert.equal(window.deadlineAt, new Date(initial + 500_000).toISOString());
      assert.equal(clock.now().valueOf(), initial + 480_000);
      assert.ok(state.noVerifiedResult?.remainingGaps.some(gap => gap.includes("READ_TIME_RESERVE")));
      assert.equal(evaluateRestaurantHybridLiveArtifact(artifact, { path: "w12-deadline.result.json", sha256: "fixture" }).execution.completion, "NO_VERIFIED_RESULT");
    } finally {
      t.mock.timers.reset();
      await running.close();
    }
  });
});

test("W09 HTTP/SSE publishes background progress and accepts an edit based on the last user-visible version", async () => {
  await withDatabase(async ({ database, clock }) => {
    const restaurant = new SearchThenBlockRestaurantSearch();
    const running = await startServer(database, clock, { mode: "LIVE_READ", restaurant });
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie, "web-progress-edit");
      assert.equal(created.case.taskVersion, 1);
      const controller = new AbortController();
      const response = await fetch(`${running.baseUrl}/api/cases/${encodeURIComponent(created.case.caseId)}/events`, {
        headers: { cookie }, signal: controller.signal,
      });
      assert.ok(response.body);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      try {
        const initial = await nextCaseEvent(reader, decoder);
        assert.equal(initial.case.taskVersion, created.case.taskVersion);
        restaurant.allowSearch();
        await withinTestTimeout(restaurant.checking, "W09 availability check to start");
        const progressed = await nextCaseEvent(reader, decoder);
        assert.ok(progressed.case.taskVersion > created.case.taskVersion);
        assert.equal(progressed.case.phase, "SEARCHING");
        const edited = await api(
          running.baseUrl,
          cookie,
          `/api/conversations/${encodeURIComponent(created.conversation.id)}/messages`,
          { method: "POST", body: JSON.stringify({ taskVersion: created.case.taskVersion, requestId: "web-progress-edit-message", message: "Change party size to three." }) },
        );
        assert.equal(edited.response.status, 200, String(edited.payload.error));
        const view = edited.payload.view as RestaurantCaseView;
        assert.equal(view.restaurant.intentDraft?.partySize, 3);
        assert.ok(view.case.taskVersion > progressed.case.taskVersion);
      } finally {
        await reader.cancel();
        controller.abort();
      }
    } finally {
      await running.application.stopActiveReads();
      await running.close();
    }
  });
});

test("T1 Web shared assembly keeps ownership during semantic parsing and completes after a concurrent list (packs=Google)", async () => {
  await withDatabase(async ({ database, clock }) => {
    let announceSemantic!: () => void;
    let releaseSemantic!: () => void;
    let announceFinished!: () => void;
    const semanticStarted = new Promise<void>(resolve => { announceSemantic = resolve; });
    const semanticGate = new Promise<void>(resolve => { releaseSemantic = resolve; });
    const finished = new Promise<void>(resolve => { announceFinished = resolve; });
    let modelCalls = 0;
    const model: ModelGateway = { async complete(request) {
    if(request.purpose==='restaurant_discovery_retrieval')return scriptedRetrieval(request)!;
      modelCalls++;
      if (request.purpose === "restaurant_semantic_interpret") {
        announceSemantic();
        await withinTestTimeout(semanticGate, "test to release the semantic transport");
        return { invocationId: "delayed-semantic", provider: "FIXTURE", model: "controlled-delay", latencyMs: 0, finishReason: "TOOL_CALLS", outputText: JSON.stringify({ schemaVersion: "4", facts: [
          { field: "TARGET", operation: "ASSERT", value: { goalBasis: fixtureGoalBasis(request), kind: "TARGET", goal: "RECOMMENDATION", query: "restaurants" } },
          { field: "DATE", operation: "ASSERT", value: { kind: "DATE", value: "2026-08-09", raw: "tomorrow" } },
          { field: "TIME_WINDOW", operation: "ASSERT", value: { kind: "TIME_WINDOW", earliest: "19:00", latest: "19:30", raw: "7pm" } },
          { field: "PARTY_SIZE", operation: "ASSERT", value: { kind: "PARTY_SIZE", value: 2 } },
          { field: "AREA", operation: "ASSERT", value: { kind: "AREA", query: "near Shinjuku" } },
        ] }) };
      }
      assert.equal(request.purpose, "restaurant_agent_decide");
      return { invocationId: `search-${modelCalls}`, provider: "FIXTURE", model: "controlled-delay", latencyMs: 0, finishReason: "TOOL_CALLS", outputText: JSON.stringify({
        type: "SEARCH_RESTAURANTS", question: "", relatedFields: [], retrievalHint: "", candidateIds: [], candidateId: "", offerId: "", decisionSummary: "read independently empty source",
      }) };
    } };
    let googleCalls = 0;
    const google = new GooglePlacesClient({ apiKey: "fixture", fetchImplementation: async (_url,init) => {
      googleCalls++;
      if (JSON.parse(String(init?.body)).textQuery === "Shinjuku") return new Response(JSON.stringify({places:[{id:"fixture-station",displayName:{text:"Actual source supplied location"},formattedAddress:"Shinjuku, Tokyo, Japan",types:["train_station"],location:{latitude:35.69,longitude:139.70}}]}),{status:200});
      return new Response(JSON.stringify({ places: [] }), { status: 200 });
    } });
    const readAssembly = createLiveReadAssembly({ ...readLimits, packs: [googlePlacesDiscoveryPack] }, {
      model, google, clock, browser: { async openSession() { throw new Error("Empty Google discovery must not open a browser"); } },
    });
    const running = await startServer(database, clock, { mode: "LIVE_READ", model, readAssembly, liveReadLimits: readAssembly.runCeilings });
    running.application.subscribeReadFinished(() => { announceFinished(); });
    let creation: ReturnType<typeof createCase> | undefined;
    try {
      const cookie = await login(running.baseUrl, "token-a");
      creation = createCase(running.baseUrl, cookie, "semantic-concurrent-list", "Tomorrow at 7pm near Shinjuku for two, recommend restaurants.");
      // Catch a rejected creation even when the ownership assertion fails first.
      void creation.catch(() => {});
      await withinTestTimeout(semanticStarted, "semantic model transport to start");
      const listed = await api(running.baseUrl, cookie, "/api/cases");
      assert.equal(listed.response.status, 200);
      const summaries = listed.payload.cases as Array<{ phase: string }>;
      assert.equal(summaries.length, 1);
      assert.equal(summaries[0]!.phase, "UNDERSTANDING", "a current-process semantic call must not become EXECUTION_FAILURE");
      assert.equal(googleCalls, 0, "list cannot start discovery or finish a pending semantic call");
      releaseSemantic();
      const created = await withinTestTimeout(creation, "case creation after semantic release");
      await withinTestTimeout(finished, "assembled Web read to finish");
      const result = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}`);
      const view = result.payload.view as RestaurantCaseView;
      assert.equal(view.case.phase, "NO_VERIFIED_RESULT", JSON.stringify(view));
      assert.equal(googleCalls, 2, "named-place observation and assembled general Nearby discovery follow semantic release");
      const artifact = await running.application.exportReadArtifact(created.case.caseId);
      const snapshot = artifact.finalSnapshot as { domainState: RestaurantTaskState };
      const adopted = snapshot.domainState.searchContinuation?.locationContext;
      assert.equal(adopted?.label, "Actual source supplied location");
      assert.deepEqual(view.restaurant.searchLocation, adopted, "Web and exported evaluator input use the identical adopted center");
      assert.match(view.conversation.messages.at(-1)!.content, /Searching around Actual source supplied location/);
      const resolution = snapshot.domainState.readEvidence.find(e => e.claims.resolvedPlaceName);
      assert.equal(resolution?.claims.resolvedPlaceName, adopted?.label);
      assert.equal(resolution?.claims.latitude, adopted?.latitude);
      assert.equal(resolution?.claims.longitude, adopted?.longitude);
      assert.equal(snapshot.domainState.failure, undefined);
      assert.ok(snapshot.domainState.noVerifiedResult);
      assert.notEqual(snapshot.domainState.noVerifiedResult.termination.type, "EXECUTION_FAILURE");
    } finally {
      releaseSemantic();
      if (creation) await creation.catch(() => {});
      await running.application.stopActiveReads();
      await running.close();
    }
  });
});

test("W07 a Live Case left without an in-process owner is ended explicitly after restart", async () => {
  await withDatabase(async ({ database, clock }) => {
    const restaurant = new BlockingRestaurantSearch();
    const first = await startServer(database, clock, { mode: "LIVE_READ", restaurant });
    let second: TestServer | undefined;
    try {
      const cookie = await login(first.baseUrl, "token-a");
      const created = await createCase(first.baseUrl, cookie, "live-interrupted");
      await withinTestTimeout(restaurant.started, "W07 pre-restart source search to start");
      second = await startServer(database, clock, { mode: "LIVE_READ" });
      const startup = await second.application.exportReadArtifact(created.case.caseId);
      assert.equal((startup.finalSnapshot as { domainState: RestaurantTaskState }).domainState.phase, "FAILED",
        "startup must reconcile before a case request can trigger lazy recovery");
      await second.application.recoverInterruptedReads();
      const restored = await api(second.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}`);
      assert.equal(restored.response.status, 200);
      const view = restored.payload.view as RestaurantCaseView;
      assert.equal(view.case.phase, "FAILED");
      assert.match(view.activities.at(-1)?.display.detail ?? "", /not resumed automatically/i);
    } finally {
      await first.application.stopActiveReads();
      await first.close();
      if (second) await second.close();
    }
  });
});

test("W05 conversation claims cannot change authoritative task state or outcome", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const created = await createCase(running.baseUrl, cookie);
      await database.query(
        `INSERT INTO conversation_messages (
           id, conversation_id, role, content, request_id, created_at
         ) VALUES ($1, $2, 'ASSISTANT', $3, $4, $5)`,
        [
          "message:untrusted-claim",
          created.conversation.id,
          "Your reservation is confirmed.",
          "assistant:untrusted-claim",
          clock.now().toISOString(),
        ],
      );
      const fetched = await api(
        running.baseUrl,
        cookie,
        `/api/cases/${encodeURIComponent(created.case.caseId)}`,
      );
      const view = fetched.payload.view as RestaurantCaseView;
      assert.equal(view.case.phase, "AWAITING_AUTHORIZATION");
      assert.equal(view.case.taskVersion, created.case.taskVersion);
      assert.equal(view.artifacts.some((item) => item.type === "OUTCOME"), false);
      assert.equal(
        view.activities.some((item) => item.type === "BOOKING_VERIFIED"),
        false,
      );
    } finally {
      await running.close();
    }
  });
});

test("Web location is bound once to the authenticated nearby case and is rejected for a named area", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const createdResult = await api(running.baseUrl, cookie, "/api/cases", { method: "POST", body: JSON.stringify({ message: COMPLETE_NEARBY_REQUEST, requestId: "location-case" }) });
      assert.equal(createdResult.response.status, 201);
      const created = createdResult.payload.view as RestaurantCaseView;
      const located = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(created.case.caseId)}/location`, { method: "POST", body: JSON.stringify({ taskVersion: created.case.taskVersion, requestId: "device-location", latitude: 35.6697, longitude: 139.767, accuracyMeters: 25 }) });
      assert.equal(located.response.status, 200, String(located.payload.error));
      const view = located.payload.view as RestaurantCaseView;
      assert.equal(view.restaurant.intentDraft?.area?.coordinates?.source, "DEVICE");
      assert.equal(view.restaurant.intentDraft?.area?.coordinates?.latitude, 35.6697);
      const namedArea = await createCase(running.baseUrl, cookie, "named-area");
      const rejected = await api(running.baseUrl, cookie, `/api/cases/${encodeURIComponent(namedArea.case.caseId)}/location`, { method: "POST", body: JSON.stringify({ taskVersion: namedArea.case.taskVersion, requestId: "named-location", latitude: 35.6697, longitude: 139.767 }) });
      assert.equal(rejected.response.status, 400);
      assert.match(String(rejected.payload.error), /only for a nearby request/i);
    } finally { await running.close(); }
  });
});

test("Web nearby fallback accepts a manually supplied place through the normal message path", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const createdResult = await api(running.baseUrl, cookie, "/api/cases", { method: "POST", body: JSON.stringify({ message: COMPLETE_NEARBY_REQUEST, requestId: "manual-place-case" }) });
      const created = createdResult.payload.view as RestaurantCaseView;
      const continued = await api(running.baseUrl, cookie, `/api/conversations/${encodeURIComponent(created.conversation.id)}/messages`, { method: "POST", body: JSON.stringify({ taskVersion: created.case.taskVersion, requestId: "manual-place", message: "Use Higashi-Ginza instead." }) });
      assert.equal(continued.response.status, 200, String(continued.payload.error));
      const view = continued.payload.view as RestaurantCaseView;
      assert.equal(view.restaurant.intentDraft?.area?.query, "Higashi-Ginza");
      assert.equal(view.restaurant.intentDraft?.area?.coordinates, undefined);
    } finally { await running.close(); }
  });
});

test("Stage 2B continues an incomplete request and enforces optimistic concurrency", async () => {
  await withDatabase(async ({ database, clock }) => {
    const running = await startServer(database, clock);
    try {
      const cookie = await login(running.baseUrl, "token-a");
      const createdResult = await api(running.baseUrl, cookie, "/api/cases", {
        method: "POST",
        body: JSON.stringify({ message: "Find yakiniku in Shinjuku.", requestId: "incomplete" }),
      });
      const incomplete = createdResult.payload.view as RestaurantCaseView;
      assert.equal(incomplete.case.phase, "NEEDS_INPUT");
      assert.deepEqual(incomplete.restaurant.missingRequiredFields, [
        "date",
        "timeWindow",
        "partySize",
      ]);

      const stale = await api(
        running.baseUrl,
        cookie,
        `/api/conversations/${encodeURIComponent(incomplete.conversation.id)}/messages`,
        {
          method: "POST",
          body: JSON.stringify({
            message: COMPLETE_REQUEST,
            requestId: "revised-stale",
            taskVersion: 0,
          }),
        },
      );
      assert.equal(stale.response.status, 409);

      const revised = await api(
        running.baseUrl,
        cookie,
        `/api/conversations/${encodeURIComponent(incomplete.conversation.id)}/messages`,
        {
          method: "POST",
          body: JSON.stringify({
            message: COMPLETE_REQUEST,
            requestId: "revised",
            taskVersion: incomplete.case.taskVersion,
          }),
        },
      );
      assert.equal(revised.response.status, 200);
      assert.equal((revised.payload.view as RestaurantCaseView).case.phase, "AWAITING_AUTHORIZATION");
    } finally {
      await running.close();
    }
  });
});


// Persistent HTTP/Agent/Validator/Router/Reducer controls with real identity parsing and G1 core.
// A manually built PageQuestionReader/GoogleListedWebsiteFactRead and a stub search Port warm
// the page cache. This bypasses live-read-assembly and GoogleThenWebsiteFactRead; it does not
// prove production page acquisition. Full G1 assembly coverage belongs to a separate test.
function questionSessionFixture(clock: FakeClock, output?: (request: ModelRequest) => unknown) {
  const calls = {model:0,search:0,facts:0,availability:0,pages:0};
  let beforeAnswer: (()=>Promise<void>) | undefined;
  let extraReadCalls = 0;
  const spend:ModelRequest={taskId:"fixture-budget",purpose:"question_budget_fixture",promptVersion:"1",messages:[],responseFormat:"TEXT",outputSchema:{name:"fixture",version:"1"},timeoutMs:8000,fallback:"FAIL_CLOSED"};
  const ordinary = selectionSessionFixture(calls);
  const ordinaryModel = selectionSessionModel(calls);
  const quote = "Credit cards accepted: Visa and MasterCard.";
  const model: ModelGateway = {async complete(request) {
    if (request.purpose === "question_budget_fixture") {calls.model++;return {invocationId:"budget-fixture",provider:"FIXTURE",model:"fixture",finishReason:"STOP",latencyMs:0,outputText:"{}"};}
    if (request.purpose === "restaurant_page_question") {
      calls.model++;
      await beforeAnswer?.();
      const wire = JSON.parse(request.messages[1]!.content);
      const d = wire.sourceDocuments[0], statement = d.statements.find((x:{text:string})=>x.text===quote);
      return {invocationId:"question-fixture",provider:"FIXTURE",model:"fixture",finishReason:"TOOL_CALLS",latencyMs:0,
        outputText:JSON.stringify({sourceConflict:false,...(output ? output(request) as object : {status:"ANSWERED",answer:"They accept Visa and MasterCard.",sensitiveCategory:"NONE",citations:[{documentId:d.id,statementId:statement.id,quote}]})})};
    }
    if (request.purpose === "restaurant_agent_decide" && JSON.parse(request.messages[1]!.content).context.pageQuestion) {
      calls.model++;return strictFixtureAction("ANSWER_PAGE_QUESTION");
    }
    return ordinaryModel.complete(request);
  }};
  const now = () => clock.now().toISOString();
  const browser: BrowserRuntime = {async openSession() {
    let target = "";
    return {metadata:{runtimeProvider:"LOCAL_PLAYWRIGHT_CHROMIUM",engine:"CHROMIUM",startedAt:now()},
      async navigate(url) {target=url;calls.pages++;},async snapshot() {
        const id = new URL(target).pathname.slice(1); const name = `Session Restaurant ${id.toUpperCase()}`;
        return {url:target,title:name,text:[name,"Shinjuku, Tokyo",quote].join("\n"),settlement:"SETTLED",html:`<script type="application/ld+json">${JSON.stringify({"@type":"Restaurant",name,address:"Shinjuku, Tokyo"})}</script>`};
      },async observeControls(){return[];},async click(){},async fill(){},async select(){return[];},async waitFor(){},async waitForSettled(){return true;},async screenshot(){return new Uint8Array();},async close(){}};
  }};
  const budget = new RunBoundedModelGateway(model,50,500_000);
  const questions = new RestaurantPageQuestionReader(budget, (observe, _scope, scopedModel:ModelGateway=budget) => {
    const reader=new GoogleListedWebsiteFactRead(
      {maxAutomaticElapsedMs:30_000,maxModelCallsPerCandidate:6,maxModelCallsTotal:12,maxOperationsPerCandidate:24},browser,new ModelRestaurantFactJudgment(scopedModel,now),now,undefined,undefined,undefined,undefined,observe);
    return {executionRoute:reader.executionRoute,async inspectFacts(request:RestaurantCandidateFactRequest,signal:AbortSignal){
      for(let n=0;n<extraReadCalls;n++)await scopedModel.complete(spend);
      return reader.inspectFacts(request,signal);
    }};
  },now);
  const restaurant = {...ordinary,async search(request:RestaurantSearchRequest,signal:AbortSignal) {
    const read = await ordinary.search(request,signal);
    const candidates = read.candidates.map(c=>({...c,restaurant:{...c.restaurant,sourceIds:{...c.restaurant.sourceIds,googleWebsiteUri:`https://merchant.example/${c.restaurant.id}`}}}));
    // Actual original fact read warms the current-run cache; no hand-built observation is injected.
    await questions.facts.inspectFacts({candidateIds:[candidates[0]!.restaurant.id],candidates:[candidates[0]!],intent:request.intent,...(request.readRunId ? {readRunId:request.readRunId} : {})},signal);
    return {...read,candidates};
  }};
  return {calls,model,budget,restaurant,questions,quote,setBeforeAnswer:(hook:(()=>Promise<void>)|undefined)=>{beforeAnswer=hook;},setExtraReadCalls:(n:number)=>{extraReadCalls=n;},spend};
}

test("G1 displayed restaurant follow-up answers through the persistent HTTP entry", async () => {
  await withDatabase(async ({ database, clock }) => {
    const f = questionSessionFixture(clock);
    const budget = f.budget;
    const running = await startServer(database,clock,{restaurant:f.restaurant,model:budget,modelRunBudget:budget,restaurantQuestions:f.questions});
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const view = await createCase(running.baseUrl,cookie,"g1-create","Recommend restaurants in Shinjuku.");
      assert.equal(view.case.phase,"PRESENT_RESULTS");
      const candidateId = view.restaurant.presentedCandidateIds![0]!;
      assert.equal(f.calls.pages,1);
      const before = budget.usage(view.case.caseId)!;
      const ask = (body:Record<string,unknown>,session=cookie) => api(running.baseUrl,session,`/api/cases/${encodeURIComponent(view.case.caseId)}/questions`,{method:"POST",body:JSON.stringify(body)});
      const body = {candidateId,question:"Do they take credit cards?",taskVersion:view.case.taskVersion,requestId:"g1-credit"};
      const reply = await ask(body);
      assert.equal(reply.response.status,200,"A user must be able to ask a question about a displayed restaurant");
      const answered = reply.payload.view as RestaurantCaseView;
      const result = answered.restaurant.pageQuestion?.result;
      assert.equal(result?.status,"ANSWERED",JSON.stringify(result));
      assert.ok(result?.status==="ANSWERED");
      assert.equal(result.answer,"They accept Visa and MasterCard.");
      assert.deepEqual(result.citations.map(x=>({text:x.text,url:x.url,readAt:x.readAt})),[{text:f.quote,url:`https://merchant.example/${candidateId}`,readAt:clock.now().toISOString()}]);
      assert.equal(f.calls.pages,1,"current-run cached page is reused without source navigation");
      assert.deepEqual(budget.usage(view.case.caseId),before,"question does not consume or restart the search budget");
      assert.equal(budget.usage(view.case.caseId)!.deadlineAt,before.deadlineAt,"the original search deadline stays unchanged");
      const trajectory = await running.application.listAgentTrajectory("user-a",view.case.caseId);
      assert.equal(trajectory.at(-1)?.agentAction?.type,"ANSWER_PAGE_QUESTION");
      assert.equal(trajectory.at(-1)?.modelAttempt,undefined,"the sole-action path must not fabricate an Agent invocation");
      assert.match(trajectory.at(-1)?.decisionSummary ?? "",/selected by code/);
      const callCount = f.calls.model;
      assert.equal((await ask(body)).response.status,200,"repeated completed request is idempotent despite old taskVersion");
      assert.equal(f.calls.model,callCount);
      assert.equal((await ask({...body,requestId:"g1-url",taskVersion:answered.case.taskVersion,url:"https://other.example"})).response.status,400);
      assert.equal((await ask({...body,requestId:"g1-other-outlet",candidateId:"f",taskVersion:answered.case.taskVersion})).response.status,400,"unshown candidate rejected");
      const stranger = await login(running.baseUrl,"token-b");
      assert.equal((await ask({...body,requestId:"g1-stranger"},stranger)).response.status,404);
      assert.equal(f.calls.model,callCount);
      assert.equal((await ask({...body,requestId:"g1-stale"})).response.status,409);
      const nextId = view.restaurant.presentedCandidateIds![1]!;
      const fresh = await ask({...body,candidateId:nextId,requestId:"g1-no-cache",taskVersion:answered.case.taskVersion});
      assert.equal(fresh.response.status,200);
      assert.equal((fresh.payload.view as RestaurantCaseView).restaurant.pageQuestion?.result?.status,"ANSWERED");
      assert.equal(f.calls.pages,2,"cache miss reuses the existing identity-checking website reader");
    } finally {await running.close();}
  });
});


test("G1 persistent follow-up preserves NOT_STATED, sensitivity and quote rejection", async () => {
  await withDatabase(async ({database,clock}) => {
    for (const [index,variant] of ["absence","sensitive","forged","yes-no"].entries()) {
      const f = questionSessionFixture(clock,request => {
        if (variant==="absence") return {status:"NOT_STATED",answer:null,sensitiveCategory:"NONE",citations:[]};
        const d=JSON.parse(request.messages[1]!.content).sourceDocuments[0];
        const statement=d.statements.find((x:{text:string})=>x.text.startsWith("Credit cards accepted"));
        return {status:"ANSWERED",answer:variant==="yes-no"?"Yes, accessible.":"The page describes accepted payment cards.",sensitiveCategory:variant==="sensitive"||variant==="yes-no"?"ACCESSIBILITY":"NONE",
          citations:[{documentId:d.id,statementId:statement.id,quote:variant==="forged"?"Unwritten guarantee":statement.text}]};
      });
      const server=await startServer(database,clock,{restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:f.questions});
      try {
        const cookie=await login(server.baseUrl,"token-a");
        const view=await createCase(server.baseUrl,cookie,`g1-contract-${index}`,"Recommend restaurants in Shinjuku.");
        const reply=await api(server.baseUrl,cookie,`/api/cases/${encodeURIComponent(view.case.caseId)}/questions`,{method:"POST",body:JSON.stringify({candidateId:view.restaurant.presentedCandidateIds![0],question:"What does the page state?",requestId:`answer-${index}`,taskVersion:view.case.taskVersion})});
        assert.equal(reply.response.status,200);
        const result=(reply.payload.view as RestaurantCaseView).restaurant.pageQuestion!.result!;
        if(variant==="absence") {assert.equal(result.status,"NOT_STATED");assert.equal(result.checkedPages.length,1);}
        else if(variant==="sensitive") {assert.equal(result.status,"ANSWERED");assert.ok(result.confirmationRequired);}
        else {assert.equal(result.status,"UNVERIFIED");assert.ok(result.status==="UNVERIFIED"&&result.reason==="INVALID_MODEL_OUTPUT");assert.equal("answer" in result,false);}
      } finally {await server.close();}
    }
  });
});

function questionPath(view:RestaurantCaseView):string {return "/api/cases/"+encodeURIComponent(view.case.caseId)+"/questions";}

for(const scenario of ["after 520 seconds","after 49 original calls","after process restart"] as const) {
  test("G1 independent question answers "+scenario,async()=>{
    await withDatabase(async({database,clock})=>{
      let f=questionSessionFixture(clock);
      let server=await startServer(database,clock,{restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:f.questions});
      try {
        let cookie=await login(server.baseUrl,"token-a");
        let view=await createCase(server.baseUrl,cookie,"g1-independent","Recommend restaurants in Shinjuku.");
        if(scenario==="after 520 seconds")clock.advance(520_000);
        if(scenario==="after 49 original calls") {
          await f.budget.run(view.case.caseId,async()=>{for(let n=0;n<49;n++)await f.budget.complete(f.spend);});
          assert.equal(f.budget.usage(view.case.caseId)?.calls,49);
        }
        if(scenario==="after process restart") {
          await server.close();f=questionSessionFixture(clock);
          server=await startServer(database,clock,{restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:f.questions});
          cookie=await login(server.baseUrl,"token-a");view=await server.application.getCase("user-a",view.case.caseId);
        }
        const original=f.budget.usage(view.case.caseId),calls=f.calls.model,pages=f.calls.pages;
        const reply=await api(server.baseUrl,cookie,questionPath(view),{method:"POST",body:JSON.stringify({candidateId:view.restaurant.presentedCandidateIds![0],question:"Do they take cards?",requestId:"independent-question",taskVersion:view.case.taskVersion})});
        assert.equal(reply.response.status,200);
        const after=reply.payload.view as RestaurantCaseView;
        assert.equal(after.restaurant.pageQuestion!.result!.status,"ANSWERED");
        assert.deepEqual(after.restaurant.presentedCandidateIds,view.restaurant.presentedCandidateIds);
        assert.deepEqual(f.budget.usage(view.case.caseId),original,"the search's accounting is not spent or restarted");
        assert.equal(f.calls.model-calls,1,"a sole legal action needs only the answer model");
        if(scenario==="after process restart")assert.equal(f.calls.pages-pages,1,"fresh process uses the existing identity-bound reader");
      } finally {await server.close();}
    });
  });
}

for(const limit of ["60 seconds","3 model calls"] as const) {
  test("G1 independent question stops at its own "+limit+" and the next question still answers",async()=>{
    await withDatabase(async({database,clock})=>{
      const f=questionSessionFixture(clock);
      const server=await startServer(database,clock,{restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:f.questions});
      try {
        const cookie=await login(server.baseUrl,"token-a");
        let view=await createCase(server.baseUrl,cookie,"g1-own-limit","Recommend restaurants in Shinjuku.");
        const ids=[...view.restaurant.presentedCandidateIds!],original=f.budget.usage(view.case.caseId);
        const ask=(requestId:string,id:string)=>api(server.baseUrl,cookie,questionPath(view),{method:"POST",body:JSON.stringify({candidateId:id,question:"Do they take cards?",requestId,taskVersion:view.case.taskVersion})});
        if(limit==="60 seconds")f.setBeforeAnswer(async()=>{clock.advance(60_001);});
        else f.setExtraReadCalls(3);
        const calls=f.calls.model;
        const reply=await ask("over-limit",limit==="60 seconds"?ids[0]!:ids[1]!);
        assert.equal(reply.response.status,200);view=reply.payload.view as RestaurantCaseView;
        const result=view.restaurant.pageQuestion!.result!;
        assert.ok(result.status==="UNVERIFIED"&&result.reason==="BUDGET_EXHAUSTED","question must stop at its own limit");
        if(limit==="3 model calls")assert.equal(f.calls.model-calls,3,"fourth transport call must never start");
        assert.deepEqual(f.budget.usage(view.case.caseId),original);
        f.setBeforeAnswer(undefined);f.setExtraReadCalls(0);
        const next=await ask("after-limit",ids[0]!);assert.equal(next.response.status,200);
        view=next.payload.view as RestaurantCaseView;assert.equal(view.restaurant.pageQuestion!.result!.status,"ANSWERED");
        assert.deepEqual(view.restaurant.presentedCandidateIds,ids);
      } finally {await server.close();}
    });
  });
}

test("G1 twenty-question conversation limit survives restart and duplicate delivery",async()=>{
  await withDatabase(async({database,clock})=>{
    let f=questionSessionFixture(clock);
    let server=await startServer(database,clock,{restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:f.questions});
    try {
      let cookie=await login(server.baseUrl,"token-a");
      let view=await createCase(server.baseUrl,cookie,"g1-session-limit","Recommend restaurants in Shinjuku.");
      for(let n=0;n<20;n++){
        const body={candidateId:view.restaurant.presentedCandidateIds![0],question:"Do they take cards?",requestId:"session-question-"+n,taskVersion:view.case.taskVersion};
        const reply=await api(server.baseUrl,cookie,questionPath(view),{method:"POST",body:JSON.stringify(body)});
        assert.equal(reply.response.status,200);view=reply.payload.view as RestaurantCaseView;
        assert.equal(view.restaurant.pageQuestion!.result!.status,"ANSWERED");
        if(n===0){const duplicate=await api(server.baseUrl,cookie,questionPath(view),{method:"POST",body:JSON.stringify(body)});assert.equal(duplicate.response.status,200);}
      }
      await server.close();f=questionSessionFixture(clock);
      server=await startServer(database,clock,{restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:f.questions});
      cookie=await login(server.baseUrl,"token-a");view=await server.application.getCase("user-a",view.case.caseId);
      const reply=await api(server.baseUrl,cookie,questionPath(view),{method:"POST",body:JSON.stringify({candidateId:view.restaurant.presentedCandidateIds![0],question:"Do they take cards?",requestId:"question-21",taskVersion:view.case.taskVersion})});
      assert.equal(reply.response.status,400);assert.match(String(reply.payload.error),/start a new search/i);
      assert.equal(f.calls.model,0);assert.equal(f.calls.pages,0);
    } finally {await server.close();}
  });
});

test("G1 async cancellation and newer question discard a late model answer", async () => {
  await withDatabase(async({database,clock})=>{
    const f=questionSessionFixture(clock);
    let release: (()=>void)|undefined;
    let entered: (()=>void)|undefined;
    let modelStarted=Promise.resolve();
    const blockAnswer=()=>{const gate=new Promise<void>(resolve=>{release=resolve;});modelStarted=new Promise<void>(resolve=>{entered=resolve;});f.setBeforeAnswer(async()=>{entered?.();await gate;});};
    const questions={executionRoute:f.questions.executionRoute,async answerQuestion(input:Parameters<typeof f.questions.answerQuestion>[0],signal:AbortSignal){
      signal.addEventListener("abort",()=>{f.setBeforeAnswer(undefined);release?.();},{once:true});
      return f.questions.answerQuestion(input,signal);
    }};
    const server=await startServer(database,clock,{mode:"LIVE_READ",restaurant:f.restaurant,model:f.budget,modelRunBudget:f.budget,restaurantQuestions:questions});
    let releaseAppend!:()=>void;
    const appendGate=new Promise<void>(resolve=>{releaseAppend=resolve;});
    let announceAppend!:()=>void;
    const appendEntered=new Promise<void>(resolve=>{announceAppend=resolve;});
    const append=server.application.store.appendMessage.bind(server.application.store);
    server.application.store.appendMessage=async input=>{if(input.requestId==="user:question-old"){announceAppend();await appendGate;}return append(input);};
    let finish!:()=>void;const firstFinished=new Promise<void>(resolve=>{finish=resolve;});
    server.application.subscribeReadFinished(()=>finish());
    try {
      const cookie=await login(server.baseUrl,"token-a");
      const initial=await createCase(server.baseUrl,cookie,"g1-async","Recommend restaurants in Shinjuku.");
      await withinTestTimeout(firstFinished,"initial fixture read to finish");
      let view=await server.application.getCase("user-a",initial.case.caseId);
      const ask=(requestId:string,current:RestaurantCaseView)=>api(server.baseUrl,cookie,`/api/cases/${encodeURIComponent(current.case.caseId)}/questions`,{method:"POST",body:JSON.stringify({candidateId:current.restaurant.presentedCandidateIds![0],question:"Do they take credit cards?",requestId,taskVersion:current.case.taskVersion})});
      blockAnswer();
      const firstRequest=ask("question-old",view);void firstRequest.catch(()=>{});
      await withinTestTimeout(appendEntered,"question user message append to block");
      const duringAppend=await server.application.getCase("user-a",view.case.caseId);
      assert.equal(duringAppend.restaurant.pageQuestion?.result,undefined,"a current-process preparation must not be marked as an orphan by concurrent GET");
      releaseAppend();
      const first=await withinTestTimeout(firstRequest,"question HTTP mutation to return");assert.equal(first.response.status,200);
      await withinTestTimeout(modelStarted,"first G1 fixture model answer to block");
      view=await server.application.getCase("user-a",view.case.caseId);
      let completed!: (view:RestaurantCaseView)=>void;
      const newerFinished=new Promise<RestaurantCaseView>(resolve=>{completed=resolve;});
      const unsubscribe=server.application.subscribeCaseUpdates(v=>{if(v.restaurant.pageQuestion?.requestId==="question-new"&&v.restaurant.pageQuestion.result)completed(v);});
      const next=await ask("question-new",view);assert.equal(next.response.status,200);
      view=await withinTestTimeout(newerFinished,"newer question to finish after cancellation");unsubscribe();
      assert.equal(view.restaurant.pageQuestion!.requestId,"question-new");assert.equal(view.restaurant.pageQuestion!.result?.status,"ANSWERED");
      const artifact=await server.application.exportReadArtifact(view.case.caseId);
      const events=artifact.events as Array<{event:{type:string;requestId?:string;result?:{status:string;reason?:string}}}>;
      const old=events.find(e=>e.event.type==="PAGE_QUESTION_COMPLETED"&&e.event.requestId==="question-old")?.event.result;
      assert.equal(old?.status,"UNVERIFIED");assert.equal(old?.reason,"CANCELLED","a late answer cannot restore old success after supersession");
      blockAnswer();await ask("question-cancel",view);
      await withinTestTimeout(modelStarted,"second fixture model answer to block");
      const active=await server.application.getCase("user-a",view.case.caseId);
      const cancelled=await server.application.cancelCase("user-a",view.case.caseId,{readRunId:active.restaurant.sourceReadContext!.runId,expectedVersion:active.case.taskVersion});
      const result=cancelled.restaurant.pageQuestion!.result!;
      assert.ok(result.status==="UNVERIFIED"&&result.reason==="CANCELLED");
      assert.equal(cancelled.case.phase,"PRESENT_RESULTS","question cancellation does not destroy the displayed batch");
    } finally {releaseAppend();release?.();await server.application.stopActiveReads();await server.close();}
  });
});

// Authenticated HTTP/Interpreter/Compiler/Agent/Validator/Router/Reducer/PGlite -> B1 projection.
// Business Ports, evidence and handoff cache are constructed here, bypassing live-read-assembly;
// this verifies projection/rechecks/owner isolation, not production source-link acquisition.
// The "B1 ordinary assembly" test below covers the actual factory/source-response chain.
test("B1 persistent HTTP composition projects a cached source link, rechecks it and isolates owners", async()=>{
  await withDatabase(async({database,clock})=>{
    const raw=JSON.parse(await readFile(new URL("../domains/restaurant/fixtures/booking-handoff/source.json",import.meta.url),"utf8")) as {context:BookingHandoffContext;source:BookingHandoffSource};
    clock.advance(Date.parse(raw.context.now)-clock.now().valueOf());
    let cached:PreparedBookingHandoff[]=[];let sourceReads=0;
    const restaurant:RestaurantSearchPort & RestaurantAvailabilityPort & RestaurantCandidateFactPort={
      executionRoute:"STRUCTURED_ADAPTER",
      async search(){return {candidates:[raw.context.candidate],evidence:[{evidenceId:"b1:area",kind:"DISCOVERY",provider:"GOOGLE_PLACES",candidateId:raw.context.candidate.restaurant.id,sourceEntityId:"synthetic-place",observedAt:clock.now().toISOString(),requestFingerprint:"b1:search",claims:{areaQuery:"Tokyo",areaMatch:true}}],metadata:{provider:"FIXTURE",route:"STRUCTURED_ADAPTER",latencyMs:0}};},
      async check(request){
        sourceReads++;
        const grounded=groundTabelogAvailability(raw.context.candidate,request,{
          candidateId:raw.context.candidate.restaurant.id,sourceEntityId:"13123456",sourceUrl:"https://tabelog.com/en/tokyo/A1301/A130101/13123456/",
          observedAt:clock.now().toISOString(),requestedDate:"2026-11-02",requestedPartySize:2,visibleSlots:["19:00"],pageState:"AVAILABLE",
          entityMatch:{confidence:"HIGH",matchedBy:["SYNTHETIC_SAME_OUTLET"]},
        },clock.now().toISOString());
        const availability=grounded.evidence.find(e=>e.kind==="AVAILABILITY")!;
        const source={...raw.source,offerId:grounded.offers[0]!.id,availabilityEvidenceId:availability.evidenceId};delete source.terms;
        const prepared=prepareBookingHandoff(source,{candidate:raw.context.candidate,offer:grounded.offers[0]!,check:{...grounded.check,sourceProvider:"TABELOG",requestFingerprint:raw.context.check.requestFingerprint!},request:raw.context.request,evidence:grounded.evidence,now:clock.now().toISOString()});
        assert.ok(prepared,"first server check must accept independent synthetic source response");cached=[prepared];
        return {offers:grounded.offers,availabilityChecks:{[raw.context.candidate.restaurant.id]:grounded.check},evidence:grounded.evidence,metadata:{provider:"TABELOG",route:"STRUCTURED_ADAPTER",latencyMs:0}};
      },
      async inspectFacts(){throw new Error("B1 must not trigger a new source read for a link");},
    };
    const message="Book Fixture Sushi for 2026-11-02 at 19:00 for two in Tokyo.";
    const proposal:RestaurantSemanticProposal={schemaVersion:"4",facts:[
      {field:"TARGET",operation:"ASSERT",value:{kind:"TARGET",goal:"AVAILABILITY",query:"Fixture Sushi",selectionScope:"SPECIFIC_OUTLET",goalBasis:{type:"BOOKING_WORDING",reason:"Explicit booking request",quotes:["Book Fixture Sushi"]}}},
      {field:"DATE",operation:"ASSERT",value:{kind:"DATE",value:"2026-11-02",raw:"2026-11-02"}},
      {field:"TIME_WINDOW",operation:"ASSERT",value:{kind:"TIME_WINDOW",earliest:"19:00",latest:"19:30",raw:"19:00"}},
      {field:"PARTY_SIZE",operation:"ASSERT",value:{kind:"PARTY_SIZE",value:2,source:"EXPLICIT"}},
      {field:"AREA",operation:"ASSERT",value:{kind:"AREA",query:"Tokyo"}},
    ]};
    let decision=0;
    const model:ModelGateway={async complete(request){
      const actions=[{type:"SEARCH_RESTAURANTS",candidateIds:[]},{type:"CHECK_AVAILABILITY",candidateIds:["fixture:outlet"]},{type:"PRESENT_RESULTS",candidateIds:["fixture:outlet"]}];
      const action=request.purpose==="restaurant_agent_decide" ? actions[decision++] : undefined;
      assert.ok(request.purpose==="restaurant_semantic_interpret" || action,"unexpected model fixture call");
      return {invocationId:"b1-fixture:"+decision,provider:"FIXTURE",model:"b1-offline",latencyMs:0,finishReason:"TOOL_CALLS",
        outputText:JSON.stringify(action ? {...action,question:"",relatedFields:[],retrievalHint:"",candidateId:"",offerId:"",decisionSummary:"Frozen B1 fixture"} : proposal)};
    }};
    let running=await startServer(database,clock,{restaurant,model,
      bookingHandoffs:{readPrepared:()=>cached,now:()=>clock.now().toISOString()},
    });
    try {
      const cookie=await login(running.baseUrl,"token-a");
      const view=await createCase(running.baseUrl,cookie,"b1-create",message);
      assert.equal(view.case.phase,"PRESENT_RESULTS");
      const summary=view.conversation.messages.filter(m=>m.role==="ASSISTANT").at(-1)!.content;
      assert.match(summary,/Found 1 restaurant/);assert.match(summary,/Fixture Sushi/);assert.match(summary,/19:00/);assert.match(summary,/2 guests/);assert.doesNotMatch(summary,/present results/i);
      assert.equal(view.restaurant.bookingHandoffs?.[0]?.url,"https://tabelog.com/en/booking/form_course/new?rcd=13123456&member=2&visit_date=20261102&visit_time=1900");
      assert.equal(view.restaurant.selectedCandidateId,"fixture:outlet");
      const path="/api/cases/"+encodeURIComponent(view.case.caseId);
      const olderLeave=await api(running.baseUrl,cookie,path+"/booking-departures",{method:"POST",body:JSON.stringify({candidateId:"fixture:outlet",offerId:view.restaurant.bookingHandoffs![0]!.offerId,requestId:"b1-older-departure",taskVersion:view.case.taskVersion})});
      assert.equal(olderLeave.response.status,201);
      const olderDeparture=olderLeave.payload.departure as {id:string};
      clock.advance(1);
      const leave=await api(running.baseUrl,cookie,path+"/booking-departures",{method:"POST",body:JSON.stringify({candidateId:"fixture:outlet",offerId:view.restaurant.bookingHandoffs![0]!.offerId,requestId:"b1-departure",taskVersion:view.case.taskVersion})});
      assert.equal(leave.response.status,201,"a validated B1 departure must be durable before leaving");
      const departure=leave.payload.departure as {id:string;provenance:string};assert.equal(departure.provenance,"USER_REPORTED");
      const duplicate=await api(running.baseUrl,cookie,path+"/booking-departures",{method:"POST",body:JSON.stringify({candidateId:"fixture:outlet",offerId:view.restaurant.bookingHandoffs![0]!.offerId,requestId:"b1-departure",taskVersion:view.case.taskVersion})});
      assert.equal((duplicate.payload.departure as {id:string}).id,departure.id);
      assert.equal((await api(running.baseUrl,cookie,path+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:departure.id,answer:"YES"})})).response.status,400,"answer before a prompt is not accepted");

      cached[0]!.source.url=cached[0]!.source.url.replace("member=2","member=3");
      const modified=(await api(running.baseUrl,cookie,path)).payload.view as RestaurantCaseView;
      assert.deepEqual(modified.restaurant.bookingHandoffs,[],"second server check rejects a modified cache object");
      cached[0]!.source.url=raw.source.url;
      const stranger=await login(running.baseUrl,"token-b");
      assert.equal((await api(running.baseUrl,stranger,path)).response.status,404);
      clock.advance(600_000);
      assert.deepEqual(((await api(running.baseUrl,cookie,path)).payload.view as RestaurantCaseView).restaurant.bookingHandoffs,[]);
      assert.equal(sourceReads,1,"projection and expiry may not open any booking page or rerun availability");
      // Recreate the complete server/application without a source cache; receipts must survive.
      const before=await running.application.getCase("user-a",view.case.caseId);assert.equal(before.restaurant.bookingFeedbackAvailable,true);
      await running.close();running=await startServer(database,clock);
      const claims=await Promise.all(Array.from({length:4},()=>api(running.baseUrl,cookie,path+"/booking-feedback/claim",{method:"POST",body:"{}"})));
      const shown=claims.map(item=>item.payload.prompt).filter(Boolean) as Array<{question:string;departure:{id:string}}>;
      assert.equal(shown.length,1,"concurrent clients can only claim the latest departure once");
      assert.equal(shown[0]!.question,"Did you get the booking?");assert.equal(shown[0]!.departure.id,departure.id);
      assert.equal((await api(running.baseUrl,stranger,path+"/booking-feedback/claim",{method:"POST",body:"{}"})).response.status,404);
      await running.close();running=await startServer(database,clock);
      assert.equal((await api(running.baseUrl,cookie,path+"/booking-feedback/claim",{method:"POST",body:"{}"})).payload.prompt,null,"an unanswered prompt also survives restart without re-asking");
      const answer=await api(running.baseUrl,cookie,path+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:departure.id,answer:"YES"})});
      assert.equal(answer.response.status,200);assert.equal((answer.payload.departure as {answer:string;provenance:string}).answer,"YES");
      assert.equal((answer.payload.departure as {provenance:string}).provenance,"USER_REPORTED");
      const repeated=await api(running.baseUrl,cookie,path+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:departure.id,answer:"YES"})});assert.deepEqual(repeated.payload,answer.payload);
      const changed=await api(running.baseUrl,cookie,path+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:departure.id,answer:"NO"})});assert.equal(changed.response.status,400);
      const privateData=await api(running.baseUrl,cookie,path+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:departure.id,answer:"YES",email:"do-not-store@example.invalid"})});assert.equal(privateData.response.status,400);
      await running.close();running=await startServer(database,clock);
      assert.equal((await api(running.baseUrl,cookie,path+"/booking-feedback/claim",{method:"POST",body:"{}"})).payload.prompt,null,"restart and answered/ignored prompts never re-ask");
      const after=await running.application.getCase("user-a",view.case.caseId);
      assert.equal(after.restaurant.bookingFeedbackAvailable,false);
      assert.equal(after.case.taskVersion,before.case.taskVersion);assert.equal(after.case.phase,before.case.phase);
      assert.deepEqual(after.restaurant.availability,before.restaurant.availability);assert.equal(after.restaurant.selectedCandidateId,before.restaurant.selectedCandidateId);
      const rows=await database.query<{id:string;prompted_at:unknown}>("SELECT id,prompted_at FROM restaurant_booking_departures ORDER BY departed_at,id");
      assert.deepEqual(rows.rows.map(row=>row.id),[olderDeparture.id,departure.id]);
      assert.equal(rows.rows[0]!.prompted_at,null,"claiming the latest receipt must never expose an earlier departure");
      assert.ok(rows.rows[1]!.prompted_at);
      for(const choice of ["NO","SKIP"] as const){
        await running.close();decision=0;raw.source.observedAt=clock.now().toISOString();
        running=await startServer(database,clock,{restaurant,model,bookingHandoffs:{readPrepared:()=>cached,now:()=>clock.now().toISOString()}});
        const other=await createCase(running.baseUrl,cookie,"b1-"+choice,message),otherPath="/api/cases/"+encodeURIComponent(other.case.caseId);
        const out=await api(running.baseUrl,cookie,otherPath+"/booking-departures",{method:"POST",body:JSON.stringify({candidateId:"fixture:outlet",offerId:other.restaurant.bookingHandoffs![0]!.offerId,requestId:"depart-"+choice,taskVersion:other.case.taskVersion})});assert.equal(out.response.status,201);
        const prompt=(await api(running.baseUrl,cookie,otherPath+"/booking-feedback/claim",{method:"POST",body:"{}"})).payload.prompt as {departure:{id:string}};assert.ok(prompt);
        assert.equal((await api(running.baseUrl,cookie,otherPath+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:departure.id,answer:choice})})).response.status,400,"another Case's receipt cannot be used");
        const saved=await api(running.baseUrl,cookie,otherPath+"/booking-feedback",{method:"POST",body:JSON.stringify({departureId:prompt.departure.id,answer:choice})});assert.equal(saved.response.status,200);assert.equal((saved.payload.departure as {answer:string}).answer,choice);
        assert.equal((await api(running.baseUrl,cookie,otherPath+"/booking-feedback/claim",{method:"POST",body:"{}"})).payload.prompt,null);
      }


    } finally {await running.close();}
  });
});

// Real persistent HTTP/assembly/Router/Reducer/availability/parser path; only model,
// Google and BrowserSession transports are constructed fixtures. No prepared B1 record.
test("B1 ordinary assembly exposes only the exact G3 source link", async t => {
  await withDatabase(async ({database, clock}) => {
    const pageUrl = "https://tabelog.com/en/tokyo/A1301/A130101/13123456/";
    const original = "https://tabelog.com/en/booking/form_course/new?visit_time=%31%39%30%30&member=2&rcd=13123456&visit_date=20260809";
    let sourceLink: string | undefined = original;
    let decisions = 0;
    let opens = 0;
    let useJapanese = false;
    let japaneseLookups = 0;
    const navigations: string[] = [];
    const fixture: ModelGateway = {async complete(request) {
      const observed=scriptedBrowserObservation(request);if(observed)return observed;
      let output: unknown;
      if (request.purpose === "restaurant_semantic_interpret") output = availabilityProposal(2, "Tomorrow");
      else if (request.purpose === "restaurant_source_facts") output = {selections: []};
      else if (request.purpose === "restaurant_named_source_query") output = {field:"name",fragment:"Fixture Sushi"};
      else {
        assert.equal(request.purpose, "restaurant_agent_decide");
        const context = JSON.parse(request.messages[1]!.content).context;
        const ids = context.candidates.map((c: {id:string}) => c.id);
        const hasOffer = Object.values(context.availability).some(v => Array.isArray(v) && v.length);
        const action = decisions++ === 0 ? {type:"SEARCH_RESTAURANTS",candidateIds:[]}
          : decisions === 2 ? {type:"CHECK_AVAILABILITY",candidateIds:ids}
          : hasOffer ? {type:"PRESENT_RESULTS",candidateIds:ids} : {type:"END_READ",candidateIds:[]};
        output = {...action,question:"",relatedFields:[],retrievalHint:"",candidateId:"",offerId:"",decisionSummary:"Offline B1 transport fixture"};
      }
      return {invocationId:"b1-g3-fixture",provider:"FIXTURE",model:"offline",latencyMs:0,finishReason:"TOOL_CALLS",outputText:JSON.stringify(output)};
    }};
    const model = new RunBoundedModelGateway(fixture, 50, readLimits.maxAutomaticBrowserMs);
    const google = new GooglePlacesClient({apiKey:"fixture",fetchImplementation:async (_url,init) => {
      if (new URL(String(_url)).searchParams.get("languageCode") === "ja") {
        japaneseLookups++;
        assert.equal(new URL(String(_url)).pathname,"/v1/places/b1-g3-outlet");
        assert.equal(new Headers(init?.headers).get("X-Goog-FieldMask"),"id,displayName");
        return new Response(JSON.stringify({id:"b1-g3-outlet",displayName:{text:"すし本店",languageCode:"ja"}}));
      }
      const query = init?.body ? JSON.parse(String(init.body)).textQuery : undefined;
      return new Response(JSON.stringify({places:query === "Shibuya" ? [{id:"b1-location",displayName:{text:"Shibuya"},formattedAddress:"Shibuya, Tokyo, Japan",types:["train_station"],location:{latitude:35.66,longitude:139.70}}]
        : [{id:"b1-g3-outlet",displayName:{text:useJapanese ? "Fixture Sushi Tokyo" : "Fixture Sushi"},formattedAddress:"1-2-3 Shibuya Tokyo",types:["restaurant"],location:{latitude:35.66,longitude:139.70},nationalPhoneNumber:"03-1234-5678",...(useJapanese ? {} : {websiteUri:pageUrl})}]}),{status:200});
    }});
    const browser: BrowserRuntime = {readNetworkBoundaryCapability:"ISOLATED_CONTEXT",async openSession() {
      opens++;
      let currentUrl=pageUrl,query="";
      return {metadata:{runtimeProvider:"LOCAL_PLAYWRIGHT_CHROMIUM",engine:"CHROMIUM",startedAt:clock.now().toISOString(),readNetworkBoundary:"INSTALLED"},
        async navigate(url) {navigations.push(url);currentUrl=url;assert.ok(url===pageUrl || (useJapanese && ["/en/","/en/rstLst/"].includes(new URL(url).pathname)),"never open a workflow to check the link");},
        async snapshot() {
          if (new URL(currentUrl).pathname.includes("rstLst")||new URL(currentUrl).pathname==="/en/") {
            const found=new URL(currentUrl).searchParams.get("sw")==="すし本店";
            return {url:currentUrl,title:"Search",text:found ? "すし本店" : "No restaurants were found that match your search criteria",html:found ? `<a href="${pageUrl}">すし本店</a>` : ""};
          }
          return {url:pageUrl,title:"Fixture Sushi",text:"Fixture Sushi Availability Guests 2 19:00",
          html:`<script type="application/ld+json">${JSON.stringify({"@type":"Restaurant",name:"Fixture Sushi",address:"1-2-3 Shibuya Tokyo",telephone:"03-1234-5678"})}</script><select name="party"><option selected value="2">2 guests</option></select><select name="date"><option selected value="2026-08-09">2026-08-09</option></select>`,
          responses:[{url:"https://tabelog.com/en/booking/calendar/find_vacancy/?rst_id=13123456&svd=20260809&svps=2",status:200,sequence:7,observedAt:clock.now().toISOString(),
            body:{base_date:{year:2026,month:8,day:9},members:2,selection:sourceLink === undefined ? [] : [{time:"19:00",url:sourceLink}]}}]};},
        async observeControls(){return new URL(currentUrl).pathname===new URL(pageUrl).pathname?[]:[{id:"query",stableKey:"query",kind:"INPUT",role:"searchbox",label:"Name",type:"search",value:query,structure:{tag:"INPUT",name:"sw",classes:[],dialogLabel:"",formClass:"",sliderCount:0},formMethod:"GET",formObservation:{owner:"search",visibleLines:["Name","Search"]},visible:true,disabled:false},{id:"submit",stableKey:"submit",kind:"BUTTON",role:"button",label:"Search",type:"submit",formMethod:"GET",formObservation:{owner:"search",visibleLines:["Name","Search"]},visible:true,disabled:false}];},async select(_selector,value) {return [value];},async click() {currentUrl="https://tabelog.com/en/rstLst/?sw="+encodeURIComponent(query);navigations.push(currentUrl);},async fill(_id,value){query=value;},async waitFor(){},async waitForSettled(){return true;},async screenshot(){return new Uint8Array();},async close(){}};
    }};
    const readAssembly = createLiveReadAssembly({...readLimits,packs:[googlePlacesDiscoveryPack]}, {
      google,browser:fixtureGetRuntime(browser),model,clock,currentTaskId:()=>model.currentTaskId(),
    });
    let running = await startServer(database,clock,{model,modelRunBudget:model,readAssembly,mode:"LIVE_READ",liveReadLimits:readAssembly.runCeilings});
    try {
      const cookie = await login(running.baseUrl,"token-a");
      let last:RestaurantCaseView | undefined;
      for (const [label,link,accepted] of [
        ["original",original,true],
        ["relative",original.slice("https://tabelog.com".length),true],
        ["missing",undefined,false],
        ["date",original.replace("20260809","20260810"),false],
        ["party",original.replace("member=2","member=3"),false],
        ["time",original.replace("%31%39%30%30","1930"),false],
        ["outlet",original.replace("rcd=13123456","rcd=99999999"),false],
        ["domain",original.replace("tabelog.com","example.invalid"),false],
        ["path",original.replace("/en/booking/form_course/new","/yoyaku/tabelog_booking/confirm"),false],
        ["extra-query",original+"&redirect=https%3A%2F%2Fexample.invalid",false],
        ["japanese-name",original,true],
      ] as const) await t.test(label,async()=>{
        sourceLink=link;decisions=0;useJapanese=label==="japanese-name";
        const navigationStart=navigations.length;
        let finish!:()=>void;const done=new Promise<void>(resolve=>{finish=resolve;});
        const unsubscribe=running.application.subscribeReadFinished(()=>{finish();});
        try {
          const created=await createCase(running.baseUrl,cookie,"b1-g3-"+label,"Tomorrow at 7pm for two in Shibuya, find a table.");
          await withinTestTimeout(done,"G3 availability and B1 projection");
          const result=await api(running.baseUrl,cookie,"/api/cases/"+encodeURIComponent(created.case.caseId));
          const view=result.payload.view as RestaurantCaseView;
          const handoffs=view.restaurant.bookingHandoffs ?? [];
          if(useJapanese && process.env.KEENWAY_G4_JAPANESE_DIAGNOSTIC === "1"){
            const artifact=await running.application.exportReadArtifact(created.case.caseId);
            console.log("G4_JAPANESE_DIAGNOSTIC "+JSON.stringify({phase:view.case.phase,handoffs:handoffs.length,checks:view.restaurant.availabilityChecks,
              evidence:view.restaurant.readEvidence.map(e=>({kind:e.kind,provider:e.provider,sourceEntityId:e.sourceEntityId,confidence:e.entityMatch?.confidence})),
              resourceUsage:artifact.resourceUsage,navigations:navigations.slice(navigationStart)}));
          }
          if(accepted){
            assert.equal(view.case.phase,"PRESENT_RESULTS",JSON.stringify(view));
            if(useJapanese)assert.equal(view.restaurant.availabilityChecks[view.restaurant.candidates[0]!.restaurant.id]?.sourceProvider,"TABELOG");
            assert.equal(handoffs.length,1,"ordinary startup assembly must supply the source reader without a test-prepared handoff");
            assert.equal(handoffs[0]!.url,original,"original bytes/order/encoding must survive, with only the source origin for a relative URL");
            assert.equal(handoffs[0]!.directLabel,"Book on Tabelog");
            assert.equal(handoffs[0]!.sourceSelection,"UNKNOWN");
            last=view;
            if(label === "original" && process.env.KEENWAY_B1_UI_SNAPSHOT === "1") console.log("B1_G3_HTTP_VIEW " + Buffer.from(JSON.stringify(view)).toString("base64"));
            if(useJapanese){
              assert.deepEqual(navigations.slice(navigationStart).filter(url=>url.includes("rstLst")).map(url=>new URL(url).searchParams.get("sw")),["Fixture Sushi Tokyo","Fixture Sushi","すし本店"]);
              assert.equal(japaneseLookups,1,"one same-ID source name, after both earlier terms fail");
              const artifact=await running.application.exportReadArtifact(created.case.caseId);
              assert.equal((artifact.resourceUsage as {googleRequests?:{placeDetails:number}}).googleRequests?.placeDetails,1,"the source-name Details request appears in the ordinary run artifact");
            }
          }else assert.equal(handoffs.length,0,"mismatched or unsupported link must hide the button");
        }finally{unsubscribe();}
      });
      assert.ok(last);
      const stranger=await login(running.baseUrl,"token-b");
      assert.equal((await api(running.baseUrl,stranger,"/api/cases/"+encodeURIComponent(last.case.caseId))).response.status,404);
      const before=opens;
      const current=(await api(running.baseUrl,cookie,"/api/cases/"+encodeURIComponent(last.case.caseId))).payload.view as RestaurantCaseView;
      assert.equal(current.restaurant.bookingHandoffs?.[0]?.url,original,"other Cases with identical clocks/evidence IDs cannot replace this Case cache");
      const freshAssembly=createLiveReadAssembly({...readLimits,packs:[googlePlacesDiscoveryPack]}, {google,browser:fixtureGetRuntime(browser),model,clock,currentTaskId:()=>model.currentTaskId()});
      await running.close();
      running=await startServer(database,clock,{model,modelRunBudget:model,readAssembly:freshAssembly,mode:"LIVE_READ"});
      const restarted=(await api(running.baseUrl,cookie,"/api/cases/"+encodeURIComponent(last.case.caseId))).payload.view as RestaurantCaseView;
      assert.deepEqual(restarted.restaurant.bookingHandoffs,[],"a new process cache cannot reconstruct a lost source URL from the offer");
      assert.ok(Object.values(restarted.restaurant.availability).some(items=>items.length),"restart control retains fresh authoritative availability");
      assert.equal(opens,before,"restart/projection never triggers a new source read");
      clock.advance(600_000);
      const stale=(await api(running.baseUrl,cookie,"/api/cases/"+encodeURIComponent(last.case.caseId))).payload.view as RestaurantCaseView;
      assert.deepEqual(stale.restaurant.bookingHandoffs,[]);
      assert.equal(opens,before,"projection/expiry may not open or re-read a source");
      assert.ok(navigations.length>0);
    }finally{await running.application.stopActiveReads();await running.close();}
  });
});

function pausePoint() {
  let resume!: () => void;
  const reached = new Promise<void>(resolve => { resume = resolve; });
  return { reached, resume };
}

function mutationTestBoundary(application: PersistentRestaurantAgentApplication) {
  return application as unknown as {
    cancelActiveRead(record: unknown, prior: unknown, reason: string): Promise<boolean>;
    runtime: { dispatch(event: EventEnvelope<RestaurantEvent>, version?: number): Promise<{duplicateEvent:boolean}> };
  };
}

for (const operation of ["refresh","another-batch"] as const) test(`HTTP stale ${operation} cannot target the next batch after its preflight`, async () => {
  await withDatabase(async ({database,clock}) => {
    const calls = {model:0,search:0,facts:0,availability:0};
    const running = await startServer(database,clock,{restaurant:selectionSessionFixture(calls),model:selectionSessionModel(calls)});
    const parked = pausePoint(), release = pausePoint();
    let stale: ReturnType<typeof api> | undefined;
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const initial = await createCase(running.baseUrl,cookie,"batch-race", "Recommend restaurants in Shinjuku.");
      assert.deepEqual(initial.restaurant.presentedCandidateIds,["a","b","c"]);
      const boundary = mutationTestBoundary(running.application);
      if (operation === "refresh") {
        const dispatch = boundary.runtime.dispatch.bind(boundary.runtime);
        boundary.runtime.dispatch = async (...args) => {
          if (args[0].event.type === "CANDIDATE_FACTS_REFRESH_REQUESTED") {
            boundary.runtime.dispatch = dispatch;
            parked.resume();
            await release.reached;
          }
          return dispatch(...args);
        };
      } else {
        const cancel = boundary.cancelActiveRead.bind(boundary);
        boundary.cancelActiveRead = async (...args) => {
          if (args[2].startsWith("A new result batch")) {
            boundary.cancelActiveRead = cancel;
            parked.resume();
            await release.reached;
          }
          return cancel(...args);
        };
      }
      const endpoint = `/api/cases/${encodeURIComponent(initial.case.caseId)}`;
      const post = (op: string, requestId: string) => api(running.baseUrl,cookie,endpoint+"/"+op,{
        method:"POST",body:JSON.stringify({requestId,taskVersion:initial.case.taskVersion}),
      });
      stale = post(operation,"stale-operation");
      await withinTestTimeout(parked.reached,"old operation to finish preflight");
      const winner = await post("another-batch","winning-batch");
      assert.equal(winner.response.status,200,JSON.stringify(winner.payload.error));
      assert.deepEqual((winner.payload.view as RestaurantCaseView).restaurant.presentedCandidateIds,["d","e","f"]);
      release.resume();
      const rejected = await stale;
      assert.equal(rejected.response.status,409,JSON.stringify(rejected.payload));
      const events = (await running.application.exportReadArtifact(initial.case.caseId)).events as Array<{trace:{actor:string},event:RestaurantEvent}>;
      assert.deepEqual(events.filter(e=>e.trace.actor==="USER").map(e=>e.event.type),["SEMANTIC_PROPOSAL_COMPILED","RESULTS_PRESENTED"]);
      assert.equal(calls.facts,0);
      assert.equal(calls.availability,0);
      assert.equal((await post("another-batch","winning-batch")).response.status,200,"use the original version on the durable retry");
    } finally {
      release.resume();
      await stale?.catch(()=>{});
      await running.close();
    }
  });
});

test("HTTP duplicate refresh crossing the Runtime dispatch boundary starts exactly one read", async () => {
  await withDatabase(async ({database,clock}) => {
    const calls = {model:0,search:0,facts:0,availability:0};
    const running = await startServer(database,clock,{restaurant:selectionSessionFixture(calls),model:selectionSessionModel(calls)});
    const both = pausePoint(), release = pausePoint();
    let pending: Array<ReturnType<typeof api>> = [];
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const initial = await createCase(running.baseUrl,cookie,"refresh-runtime-duplicate","Recommend restaurants in Shinjuku.");
      const runtime = mutationTestBoundary(running.application).runtime;
      const dispatch = runtime.dispatch.bind(runtime);
      const results: boolean[] = [];
      let contenders = 0, messages = 0, finished = 0;
      const append = running.application.store.appendMessage.bind(running.application.store);
      running.application.store.appendMessage = async message => {
        if (message.requestId === "user:duplicate-refresh") messages++;
        return append(message);
      };
      running.application.subscribeReadFinished(() => { finished++; });
      runtime.dispatch = async (...args) => {
        if (args[0].event.type !== "CANDIDATE_FACTS_REFRESH_REQUESTED") return dispatch(...args);
        if (++contenders === 2) both.resume();
        await release.reached;
        const result = await dispatch(...args);
        results.push(result.duplicateEvent);
        return result;
      };
      const post = () => api(running.baseUrl,cookie,`/api/cases/${encodeURIComponent(initial.case.caseId)}/refresh`,{
        method:"POST",body:JSON.stringify({requestId:"duplicate-refresh",taskVersion:initial.case.taskVersion}),
      });
      pending = [post(),post()];
      await withinTestTimeout(both.reached,"both original requests at the Runtime boundary");
      release.resume();
      for (const {response,payload} of await Promise.all(pending)) assert.equal(response.status,200,JSON.stringify(payload.error));
      assert.equal((await post()).response.status,200,"completed retry uses the original request body");
      assert.deepEqual(results,[false,true],"one commit and one Runtime duplicate");
      const events = (await running.application.exportReadArtifact(initial.case.caseId)).events as Array<{event:RestaurantEvent}>;
      assert.equal(events.filter(e=>e.event.type==="CANDIDATE_FACTS_REFRESH_REQUESTED").length,1);
      assert.equal(messages,1);
      assert.equal(finished,1);
      assert.equal(calls.facts,3);
      assert.equal(calls.availability,0);
    } finally {
      release.resume();
      await Promise.allSettled(pending);
      await running.close();
    }
  });
});

for (const finishNaturally of [true,false]) test(`HTTP next G1 question continues after prior G1 ${finishNaturally ? "normal completion" : "cancellation"}`, async () => {
  await withDatabase(async ({database,clock}) => {
    const calls = {model:0,search:0,facts:0,availability:0};
    const readStarted = pausePoint(), complete = pausePoint(), atCancel = pausePoint(), resumeCancel = pausePoint();
    const seen: string[] = [];
    let firstAborted = false;
    const running = await startServer(database,clock,{
      mode:"LIVE_READ", restaurant:selectionSessionFixture(calls),model:selectionSessionModel(calls),
      restaurantQuestions:{
        executionRoute:"STRUCTURED_ADAPTER",
        async answerQuestion(input,signal) {
          seen.push(input.question);
          if (seen.length === 1) {
            signal.addEventListener("abort", () => { firstAborted = true; complete.resume(); }, {once:true});
            readStarted.resume();
            await complete.reached;
          }
          return {status:"UNVERIFIED",candidateId:input.candidate.restaurant.id,reason:"NO_BOUND_PAGE",checkedPages:[]};
        },
      },
    });
    let next: ReturnType<typeof api> | undefined;
    const idle = async (caseId: string) => {
      const end = Date.now()+5_000;
      while (Date.now()<end) {
        const current = await running.application.getCase("user-a",caseId);
        if (!current.restaurant.progress.active) return current;
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      throw new Error("Fixture did not become idle");
    };
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const created = await createCase(running.baseUrl,cookie,"g1-race", "Recommend restaurants in Shinjuku.");
      const initial = await idle(created.case.caseId);
      assert.deepEqual(initial.restaurant.presentedCandidateIds,["a","b","c"]);
      const post = (version: number, requestId: string, question: string) => api(running.baseUrl,cookie,`/api/cases/${encodeURIComponent(initial.case.caseId)}/questions`,{
        method:"POST",body:JSON.stringify({requestId,taskVersion:version,candidateId:"a",question}),
      });
      const first = await post(initial.case.taskVersion,"first-g1","Do you have a terrace?");
      assert.equal(first.response.status,200,JSON.stringify(first.payload.error));
      await withinTestTimeout(readStarted.reached,"first G1 reader");
      const active = await running.application.getCase("user-a",initial.case.caseId);
      const boundary = mutationTestBoundary(running.application);
      const dispatch = boundary.runtime.dispatch.bind(boundary.runtime);
      boundary.runtime.dispatch = async (...args) => {
        if (args[0].event.type === "PAGE_QUESTION_REQUESTED" && args[0].event.question.requestId === "next-g1") {
          atCancel.resume();
          if (finishNaturally) await resumeCancel.reached;
        }
        return dispatch(...args);
      };
      next = post(active.case.taskVersion,"next-g1","Is there an indoor table?");
      await withinTestTimeout(atCancel.reached,"following question past preflight");
      if (finishNaturally) {
        complete.resume();
        const completed = await idle(initial.case.caseId);
        assert.equal(completed.restaurant.pageQuestion?.result?.status,"UNVERIFIED");
        assert.ok(completed.case.taskVersion>active.case.taskVersion);
        resumeCancel.resume();
      }
      const result = await next;
      assert.equal(result.response.status,200,JSON.stringify(result.payload.error));
      const done = await idle(initial.case.caseId);
      assert.deepEqual(done.restaurant.presentedCandidateIds,["a","b","c"]);
      assert.equal(done.restaurant.pageQuestion?.requestId,"next-g1");
      const artifact = await running.application.exportReadArtifact(initial.case.caseId);
      const events = (artifact.events as Array<{event:RestaurantEvent}>).map(e=>e.event);
      const oldCompletion = events.find(e=>e.type==="PAGE_QUESTION_COMPLETED"&&e.requestId==="first-g1");
      assert.equal(oldCompletion?.type==="PAGE_QUESTION_COMPLETED" && oldCompletion.result.status==="UNVERIFIED" && oldCompletion.result.reason,
        finishNaturally ? "NO_BOUND_PAGE" : "CANCELLED");
      assert.equal(firstAborted,!finishNaturally);
      assert.equal((await post(active.case.taskVersion,"next-g1","Is there an indoor table?")).response.status,200);
      assert.deepEqual(seen,["Do you have a terrace?","Is there an indoor table?"]);
    } finally {
      complete.resume();
      resumeCancel.resume();
      await next?.catch(()=>{});
      await running.application.stopActiveReads();
      await running.close();
    }
  });
});

test("3d Turnstile requires a complete key pair in production and permits an empty local configuration", () => {
  assert.equal(localTurnstileConfig({}),undefined);
  assert.throws(() => localTurnstileConfig({NODE_ENV:"production"}),/required together/);
  assert.throws(() => localTurnstileConfig({TURNSTILE_SITE_KEY:"site"}),/required together/);
  assert.throws(() => localTurnstileConfig({TURNSTILE_SECRET_KEY:"secret",TURNSTILE_SITE_KEY:" "}),/required together/);
  assert.deepEqual(localTurnstileConfig({NODE_ENV:"production",TURNSTILE_SITE_KEY:"site",TURNSTILE_SECRET_KEY:"secret"}),
    {siteKey:"site",secretKey:"secret"});
});

test("3d Turnstile guards email sends and quota while logging only fixed failure details", {timeout:20_000}, async t => {
  const records: Array<Record<string, unknown>> = [];
  t.mock.method(console, "log", (value: unknown) => {
    if (typeof value !== "string") return;
    try { records.push(JSON.parse(value) as Record<string, unknown>); } catch { /* Unrelated output. */ }
  });
  await withDatabase(async ({database,clock}) => {
    const store = new PostgresPilotStore(database);
    const origin = "https://praxis.example.test";
    const hostname = new URL(origin).hostname;
    const secretKey = "turnstile-fixture-secret";
    const sent: string[] = [];
    const auth = new PilotAuthentication(store,{
      clientId:"fixture",redirectUri:origin+"/api/auth/google/callback",proofSecret:"offline-test-secret-that-is-long-enough",
      exchange:async () => ({email:"fallback@gmail.com",subject:"fixture-subject",authoritative:true}),
      send:async ({email}) => { sent.push(email); },
    },()=>clock.now());
    const calls: Array<{url:string;method:string|undefined;redirect:RequestRedirect|undefined;body:URLSearchParams}> = [];
    let aborted = false;
    const running = await startServer(database,clock,{pilot:{store,auth,origin},log:pilotObservability(undefined),turnstile:{
      siteKey:"turnstile-fixture-site",
      verify:(token,remoteIp) => verifyTurnstile({secretKey,hostname},token,remoteIp,async (url,init) => {
        const body = init?.body as URLSearchParams;
        calls.push({url:String(url),method:init?.method,redirect:init?.redirect,body});
        switch (body.get("response")) {
          case "rejected": return Response.json({success:false,hostname,"error-codes":[
            "invalid-input-response", "upstream-person@example.test", "invalid-input-response",
            "timeout-or-duplicate", "missing-input-secret", "invalid-input-secret", "missing-input-response",
            "bad-request", "internal-error", "raw-upstream-token",
          ]});
          case "network-error": throw new Error("raw-upstream-network-error");
          case "wrong-host": return Response.json({success:true,hostname:"other.example.test"});
          case "no-host": return Response.json({success:true});
          case "bad-status": return Response.json({success:true,hostname},{status:503});
          case "timeout": {
            const signal = init?.signal;
            assert.ok(signal);
            return new Promise((_,reject) => signal.addEventListener("abort",() => {
              aborted = true;
              reject(signal.reason);
            },{once:true}));
          }
          default: return Response.json({success:true,hostname});
        }
      }),
    }});
    const post = (path: string, body: URLSearchParams | object) => {
      const form = body instanceof URLSearchParams;
      return fetch(running.baseUrl+path,{method:"POST",redirect:"manual",
        headers:{origin,"content-type":form ? "application/x-www-form-urlencoded" : "application/json"},
        body:form ? body : JSON.stringify(body)});
    };
    const emailStart = "/api/auth/email/start";
    const email = "protected@example.test";
    async function assertWidget(response: Response) {
      const csp = response.headers.get("content-security-policy") ?? "";
      assert.match(csp,/script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
      assert.match(csp,/frame-src https:\/\/challenges\.cloudflare\.com;/);
      const html = await response.text();
      assert.match(html,/<div class="cf-turnstile" data-sitekey="turnstile-fixture-site" data-theme="light"[^>]*data-callback="keenwayTurnstilePassed"[^>]*data-expired-callback="keenwayTurnstileExpired"[^>]*data-error-callback="keenwayTurnstileError"/);
      assert.match(html,/<button type="submit" hidden><\/button>/);
      assert.match(html,/<button class="email-submit" disabled>/);
      assert.match(html,/<p[^>]*aria-live="polite"[^>]*>Completing security check…<\/p>/);
      assert.match(html,/<script src="\/assets\/pilot-login\.js" defer><\/script>\s*<script id="turnstile-api" src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" defer>/);
      assert.ok(!html.includes(secretKey));
      return html;
    }
    try {
      for (const path of ["/","/login"]) await assertWidget(await fetch(running.baseUrl+path));
      for (const path of ["/login?step=code","/privacy"]) {
        const page = await fetch(running.baseUrl+path);
        assert.doesNotMatch(page.headers.get("content-security-policy") ?? "",/challenges\.cloudflare\.com/);
        assert.doesNotMatch(await page.text(),/class="cf-turnstile"/);
      }
      const missing = await post(emailStart,new URLSearchParams({email}));
      assert.equal(missing.status,400);
      assert.match(await assertWidget(missing),/Complete the security check and try again\./);
      const blank = await post(emailStart,{email,"cf-turnstile-response":"   "});
      assert.equal(blank.status,400);
      assert.equal(calls.length,0);
      for (const token of ["rejected","wrong-host","no-host","bad-status","timeout","network-error"]) {
        const denied = await post(emailStart,{email,"cf-turnstile-response":token});
        assert.equal(denied.status,400,token);
        assert.equal((await denied.json()).code,"TURNSTILE_FAILED");
      }
      assert.equal(aborted,true);
      const failures = records.filter(row => row.event === "TURNSTILE_VERIFY_FAILED");
      const envelope = { event: "TURNSTILE_VERIFY_FAILED", stage: "AUTH", code: "TURNSTILE_FAILED" };
      assert.deepEqual(failures, [
        {...envelope, reason: "MISSING_TOKEN"},
        {...envelope, reason: "MISSING_TOKEN"},
        {...envelope, reason: "REJECTED", errorCodes: ["invalid-input-response","unknown-error-code","timeout-or-duplicate",
          "missing-input-secret","invalid-input-secret","missing-input-response","bad-request","internal-error"]},
        {...envelope, reason: "HOSTNAME_MISMATCH"},
        {...envelope, reason: "HOSTNAME_MISMATCH"},
        {...envelope, reason: "HTTP_STATUS", status: 503},
        {...envelope, reason: "TIMEOUT"},
        {...envelope, reason: "NETWORK_ERROR"},
      ]);
      const logs = JSON.stringify(records);
      for (const sensitive of [secretKey,email,hostname,"other.example.test","127.0.0.1","upstream-person@example.test",
        "raw-upstream-token","raw-upstream-network-error","wrong-host","no-host","bad-status"]) {
        assert.ok(!logs.includes(sensitive), "Turnstile logs must omit request and upstream values");
      }
      assert.deepEqual(sent,[]);
      const emailQuota = () => database.query<{count:number}>("SELECT count FROM pilot_global_daily_limits WHERE scope='EMAIL_UTC'");
      assert.deepEqual((await emailQuota()).rows,[]);

      const google = await post("/api/auth/google/start",new URLSearchParams());
      assert.equal(google.status,303);
      const googleUrl = new URL(google.headers.get("location")!);
      assert.equal(googleUrl.hostname,"accounts.google.com");
      assert.equal(calls.length,6);
      const query = new URLSearchParams({state:googleUrl.searchParams.get("state")!,code:"fixture"});
      const login = await fetch(running.baseUrl+"/api/auth/google/callback?"+query,
        {redirect:"manual",headers:{cookie:cookieFrom(google)}});
      assert.equal(login.status,303);
      const session = await fetch(running.baseUrl+"/api/session",{headers:{cookie:cookieFrom(login)}});
      assert.equal((await session.json()).user.displayName,"fallback");

      const accepted = await post(emailStart,{email,"cf-turnstile-response":"accepted"});
      assert.equal(accepted.status,202);
      assert.deepEqual(sent,[email]);
      assert.deepEqual((await emailQuota()).rows,[{count:1}]);
      const verification = calls.at(-1)!;
      assert.equal(verification.url,"https://challenges.cloudflare.com/turnstile/v0/siteverify");
      assert.equal(verification.method,"POST");
      assert.equal(verification.redirect,"error");
      assert.deepEqual(Object.fromEntries(verification.body),{secret:secretKey,response:"accepted",remoteip:"127.0.0.1"});
    } finally { await running.close(); }
  });
});

test("3d pilot HTTP combines Resend and verified Google into one uid, consumes proof once, and revokes logout", async () => {
  await withDatabase(async ({database,clock}) => {
    const store = new PostgresPilotStore(database);
    const origin = "https://praxis.example.test";
    const redirectUri = origin+"/api/auth/google/callback";
    const email = "invited@gmail.com";
    const invite = "fixture-invite-for-one-recipient";
    await database.query("INSERT INTO pilot_invite_codes (code_hash,email,expires_at) VALUES ($1,$2,$3)",
      [hashPilotToken(invite),email,"2026-08-09T00:00:00Z"]);
    let authorizationUrl: URL | undefined;
    let verified: unknown = "true";
    let exchangeCalls = 0;
    const sent: string[] = [];
    const auth = new PilotAuthentication(store,{
      signupMode:"INVITE_ONLY",clientId:"fixture",redirectUri,proofSecret:"offline-test-secret-that-is-long-enough",
      send: input => sendResendCode({apiKey:"fixture",from:"pilot@example.test"},input,async (url,init) => {
        assert.equal(url,"https://api.resend.com/emails");
        assert.ok(new Headers(init?.headers).get("idempotency-key"));
        const body = JSON.parse(String(init?.body));
        assert.equal(body.subject,"Your Keenway sign-in code");
        assert.match(body.text,/^Your Keenway sign-in code is \d{8}\./);
        assert.deepEqual(body.to,[email]);
        sent.push(body.text.match(/\b\d{8}\b/)[0]);
        return new Response("{}",{status:200});
      }),
      exchange: (code,verifier) => googleVerifiedEmail({clientId:"fixture",clientSecret:"fixture",redirectUri},code,verifier,async (url,init) => {
        if (url === "https://oauth2.googleapis.com/token") {
          exchangeCalls++;
          const body = init?.body as URLSearchParams;
          assert.equal(body.get("redirect_uri"),redirectUri);
          assert.equal(createHash("sha256").update(body.get("code_verifier")!).digest("base64url"),
            authorizationUrl?.searchParams.get("code_challenge"));
          return Response.json({access_token:"fixture",token_type:"Bearer"});
        }
        assert.equal(url,"https://openidconnect.googleapis.com/v1/userinfo");
        return Response.json({email:"INVITED@GMAIL.COM",email_verified:verified,sub:"google-fixture",
          name:"  Zo\u0000e\u0085"+"日".repeat(70)+"  "});
      }),
    },()=>clock.now());
    const running = await startServer(database,clock,{pilot:{store,auth,origin},readQuota:new PilotReadQuota(store,()=>clock.now())});
    const call = (path:string, method:string, payload?:object, cookie="", requestOrigin:string|null=origin) =>
      fetch(running.baseUrl+path,{method,redirect:"manual",headers:{cookie,
        ...(requestOrigin ? {origin:requestOrigin} : {}),...(payload ? {"content-type":"application/json"} : {})},
        ...(payload ? {body:JSON.stringify(payload)} : {})});
    try {
      const landing = await call("/?invite="+invite,"GET");
      assert.equal(landing.status,200);
      const landingHtml = await landing.text();
      assert.match(landingHtml,/Keenway/);
      assert.doesNotMatch(landingHtml,/Praxis/);
      assert.match(landingHtml,/Have an invite code\?/);
      assert.doesNotMatch(landingHtml,/class="cf-turnstile"/);
      assert.doesNotMatch(landing.headers.get("content-security-policy") ?? "",/challenges\.cloudflare\.com/);
      assert.match(landingHtml,new RegExp(`value="${invite}"`));
      assert.equal((await call("/api/session","POST",{accessToken:"token-a"})).status,404);
      const crossSite = await call("/api/auth/email/start","POST",{email,invite},"","https://evil.example.test");
      assert.equal(crossSite.status,403);
      assert.equal((await crossSite.json()).code,"ORIGIN_REJECTED");
      assert.equal((await call("/api/auth/email/start","POST",{email,invite},"",null)).status,403);
      const denied = await call("/api/auth/email/start","POST",{email:"other@gmail.com",invite});
      assert.equal(denied.status,202);
      assert.equal(sent.length,0);
      const start = await call("/api/auth/email/start","POST",{email:" Invited@GMail.COM ",invite});
      assert.equal(start.status,202);
      assert.match(start.headers.get("set-cookie")!,/; Secure/);
      const challenge = cookieFrom(start);
      const proof = await call("/api/auth/email/verify","POST",{code:sent[0]},challenge);
      assert.equal(proof.status,201);
      const emailUser = (await proof.json()).user;
      assert.equal(emailUser.displayName,"invited");
      assert.equal((await call("/api/auth/email/verify","POST",{code:sent[0]},challenge)).status,401);
      const row = (await database.query<{email:string;used_at:unknown;proof_hash:string}>(
        "SELECT c.email,i.used_at,c.proof_hash FROM pilot_invite_codes i JOIN pilot_email_challenges c ON c.email=i.email")).rows[0]!;
      assert.equal(row.email,email);
      assert.ok(row.used_at);
      assert.notEqual(row.proof_hash,sent[0]);

      async function startGoogle() {
        const result = await call("/api/auth/google/start","POST",{});
        assert.equal(result.status,303);
        authorizationUrl = new URL(result.headers.get("location")!);
        assert.equal(authorizationUrl.searchParams.get("scope"),"openid email profile");
        assert.equal(authorizationUrl.searchParams.get("code_challenge_method"),"S256");
        return {cookie:cookieFrom(result), state:authorizationUrl.searchParams.get("state")!};
      }
      let google = await startGoogle();
      const callback = (state:string, cookie:string) =>
        call("/api/auth/google/callback?"+new URLSearchParams({state,code:"fixture"}),"GET",undefined,cookie,null);
      assert.equal((await callback("x".repeat(43),google.cookie)).status,401);
      assert.equal(exchangeCalls,0);
      assert.equal((await callback(google.state,google.cookie)).status,401);
      verified = true;
      assert.equal((await callback(google.state,google.cookie)).status,401,"used state cannot be replayed");
      google = await startGoogle();
      const success = await callback(google.state,google.cookie);
      assert.equal(success.status,303);
      const googleCookie = cookieFrom(success);
      assert.deepEqual((await (await call("/api/session","GET",undefined,googleCookie)).json()).user,emailUser);
      await database.query("UPDATE workspace_users SET display_name='Pilot member' WHERE id=$1",[emailUser.id]);
      const legacyGoogle = await startGoogle();
      const renamed = await callback(legacyGoogle.state,legacyGoogle.cookie);
      assert.equal(renamed.status,303);
      const renamedSession = await call("/api/session","GET",undefined,cookieFrom(renamed));
      assert.deepEqual((await renamedSession.json()).user,{id:emailUser.id,displayName:"Zoe"+"日".repeat(57)});
      assert.equal((await database.query("SELECT id FROM workspace_users WHERE email=$1",[email])).rows.length,1);
      const blockedLogout = await call("/api/session","DELETE",undefined,googleCookie,"https://evil.example.test");
      assert.equal(blockedLogout.status,403);
      const logout = await call("/api/session","DELETE",undefined,googleCookie);
      assert.equal(logout.status,200);
      assert.match(logout.headers.get("set-cookie")!,/Max-Age=0; Secure/);
      assert.equal((await call("/api/session","GET",undefined,googleCookie)).status,401);
      assert.equal((await call("/api/session","GET",undefined,cookieFrom(proof))).status,200,"other verified sessions remain active");
      const accountCookie = cookieFrom(proof);
      const created = await call("/api/cases","POST",{
        message:COMPLETE_REQUEST,requestId:"pilot-owned-case",viewContext:{view:"HOME",comparedCandidateIds:[]},
      },accountCookie);
      assert.equal(created.status,201);
      const caseId = (await created.json()).view.case.caseId;
      const useful = {caseId,useful:true,comment:"Helpful"};
      assert.equal((await call("/api/pilot-feedback","POST",useful)).status,401);
      assert.equal((await call("/api/pilot-feedback","POST",useful,accountCookie)).status,200);
      assert.equal((await call("/api/pilot-feedback","POST",useful,accountCookie)).status,200);
      assert.equal((await database.query("SELECT 1 FROM pilot_usefulness_feedback WHERE case_id=$1",[caseId])).rows.length,1);
      assert.equal((await database.query<{count:number}>("SELECT count FROM pilot_daily_quota WHERE uid=$1",[emailUser.id])).rows[0]?.count,1);
      assert.equal(await store.deleteUser(emailUser.id),true);
      assert.equal((await database.query("SELECT 1 FROM tasks WHERE id=$1",[caseId])).rows.length,0);
      assert.equal((await database.query("SELECT 1 FROM pilot_analytics_events WHERE uid=$1",[emailUser.id])).rows.length,0);
      assert.equal((await call("/api/session","GET",undefined,cookieFrom(proof))).status,401);
      assert.equal((await database.query("SELECT 1 FROM pilot_email_challenges WHERE email=$1",[email])).rows.length,0);
    } finally { await running.close(); }
  });
});

test("3d email challenges enforce attempts, expiry, and recipient throttle", async () => {
  await withDatabase(async ({database,clock}) => {
    const store = new PostgresPilotStore(database);
    let now = clock.now();
    let code = "";
    const email = "pilot@example.test";
    await database.query("INSERT INTO pilot_invited_emails VALUES ($1)",[email]);
    const auth = new PilotAuthentication(store,{
      clientId:"fixture",redirectUri:"https://example.test/callback",proofSecret:"only-used-for-local-fixture-code-signing",
      async exchange(){ return null; },
      async send(input){ code=input.code; },
    },()=>now);
    const first = await auth.startEmail(email,undefined);
    const wrong = (code[0]==="0" ? "1" : "0") + code.slice(1);
    for (let index=0;index<5;index++) await assert.rejects(auth.finishEmail(first,wrong),{code:"SIGN_IN_FAILED"});
    await assert.rejects(auth.finishEmail(first,code),{code:"SIGN_IN_FAILED"});
    const second = await auth.startEmail(email,undefined);
    const secondCode = code;
    await auth.startEmail(email,undefined);
    await assert.rejects(auth.startEmail(email.toUpperCase(),undefined),{code:"AUTH_THROTTLED"});
    now = new Date(now.valueOf()+11*60_000);
    await assert.rejects(auth.finishEmail(second,secondCode),{code:"SIGN_IN_FAILED"});
    await store.cleanup(now);
    assert.equal((await database.query("SELECT id FROM pilot_email_challenges")).rows.length,0);
  });
});

test("3d live HTTP quota rejects the sixth active read and eleventh Tokyo-day query without charging history or retries", async () => {
  await withDatabase(async ({database,clock}) => {
    const store = new PostgresPilotStore(database);
    let now = new Date("2026-08-08T14:59:00Z");
    const restaurant = new BlockingRestaurantSearch();
    const running = await startServer(database,clock,{
      mode:"LIVE_READ",restaurant,readQuota:new PilotReadQuota(store,()=>now),
    });
    const create = (cookie:string, index:number) => api(running.baseUrl,cookie,"/api/cases",{
      method:"POST",body:JSON.stringify({message:COMPLETE_REQUEST,requestId:"quota-"+index}),
    });
    try {
      const cookie = await login(running.baseUrl,"token-a");
      assert.equal((await create(cookie,0)).response.status,201);
      await restaurant.started;
      const starts = await Promise.all([1,2,3,4,5].map(i=>create(cookie,i)));
      assert.equal(starts.filter(r=>r.response.status===201).length,4);
      const sixth = starts.find(r=>r.response.status===429);
      assert.equal(sixth?.payload.code,"CONCURRENT_QUOTA");
      assert.equal((await create(cookie,0)).response.status,201,"same create request resolves existing case");
      assert.equal((await api(running.baseUrl,cookie,"/api/cases")).response.status,200);
      await running.application.stopActiveReads();
      for (let i=6;i<11;i++) {
        assert.equal((await create(cookie,i)).response.status,201);
        await running.application.stopActiveReads();
      }
      assert.equal((await create(cookie,11)).payload.code,"DAILY_QUOTA");
      now = new Date("2026-08-08T15:00:00Z");
      assert.equal((await create(cookie,11)).response.status,201);
      await running.application.stopActiveReads();
      assert.deepEqual((await database.query<{count:number}>("SELECT count FROM pilot_daily_quota ORDER BY tokyo_date")).rows.map(row=>row.count),[10,1]);
      assert.equal((await database.query("SELECT uid FROM pilot_read_requests WHERE finished_at IS NULL")).rows.length,0);
    } finally { await running.application.stopActiveReads(); await running.close(); }
  });
});

test("3d HTTP strips upstream and database details from errors", async () => {
  await withDatabase(async ({database,clock}) => {
    const running = await startServer(database,clock);
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const original = running.application.listCases;
      running.application.listCases = async () => { throw Object.assign(new Error("password=private token@example.test"),{code:"XX000"}); };
      const response = await api(running.baseUrl,cookie,"/api/cases");
      assert.equal(response.response.status,500);
      assert.deepEqual(response.payload,{error:"The request could not be completed.",code:"HTTP_INTERNAL_ERROR"});
      running.application.listCases = original;
    } finally { await running.close(); }
  });
});

test("3B caps decline atomically, and Tokyo reads and UTC mail roll at their own midnight", async () => {
  await withDatabase(async ({database,clock}) => {
    const ten = new PostgresPilotStore(database,{dailyReadLimit:10,dailyEmailLimit:1});
    const eleven = new PostgresPilotStore(database,{dailyReadLimit:11});
    for (const uid of ["one","two"]) {
      await database.query("INSERT INTO workspace_users (id,display_name,created_at,updated_at) VALUES ($1,'Fixture',$2,$2)",[uid,clock.now().toISOString()]);
    }
    const beforeTokyo = new Date("2026-08-08T14:59:59.999Z");
    const afterTokyo = new Date("2026-08-08T15:00:00Z");
    for (let i=0;i<10;i++) {
      assert.equal(await ten.admitRead("one","read-"+i,"SEARCH",beforeTokyo),undefined);
      await ten.finishRead("one","read-"+i,"SEARCH",beforeTokyo,10,null);
    }
    assert.equal(await eleven.admitRead("one","personal-full","SEARCH",beforeTokyo),"DAILY_QUOTA");
    assert.equal(await ten.admitRead("two","global-full","SEARCH",beforeTokyo),"GLOBAL_DAILY_QUOTA");
    assert.deepEqual((await database.query("SELECT uid,count FROM pilot_daily_quota ORDER BY uid")).rows,[{uid:"one",count:10}]);
    assert.deepEqual((await database.query("SELECT count FROM pilot_global_daily_limits WHERE scope='READ_TOKYO'")).rows,[{count:10}]);
    const last = await Promise.all([
      eleven.admitRead("two","last","SEARCH",beforeTokyo),
      eleven.admitRead("two","another","SEARCH",beforeTokyo),
    ]);
    assert.equal(last.filter(result=>result===undefined).length,1);
    assert.equal(last.filter(result=>result==="GLOBAL_DAILY_QUOTA").length,1);
    assert.equal(await ten.admitRead("one","new-day","SEARCH",afterTokyo),undefined);
    assert.deepEqual((await database.query("SELECT bucket_date::text AS day,count FROM pilot_global_daily_limits ORDER BY bucket_date")).rows,
      [{day:"2026-08-08",count:11},{day:"2026-08-09",count:1}]);
    assert.equal(await ten.reserveEmail(beforeTokyo),true);
    assert.equal(await ten.reserveEmail(afterTokyo),false,"Tokyo midnight does not reset email");
    assert.equal(await ten.reserveEmail(new Date("2026-08-08T23:59:59.999Z")),false);
    assert.equal(await ten.reserveEmail(new Date("2026-08-09T00:00:00Z")),true);
  });
});

test("3B completion releases an active slot even when telemetry insertion fails, including early failure", {timeout:15_000}, async () => {
  await withDatabase(async ({database,clock}) => {
    let failed!: () => void;
    const failedEvent = new Promise<void>(resolve=>{failed=resolve;});
    function withFailure(executor: SqlExecutor): SqlExecutor {
      return {async query<Row>(sql: string, parameters?: readonly unknown[]) {
        if (sql.includes("INSERT INTO pilot_analytics_events") && parameters?.[7] === "invalid-event-case")
          throw new Error("Injected finish telemetry failure");
        return executor.query<Row>(sql,parameters);
      }};
    }
    const failing: SqlDatabase = {
      ...withFailure(database),
      transaction: work => database.transaction(tx=>work(withFailure(tx))),
    };
    const store = new PostgresPilotStore(failing,{onTelemetryFailure:failed});
    await database.query("INSERT INTO workspace_users (id,display_name,created_at,updated_at) VALUES ('slot-owner','Fixture',$1,$1)",[clock.now().toISOString()]);
    for (let i=0;i<5;i++) assert.equal(await store.admitRead("slot-owner","read-"+i,"SEARCH",clock.now()),undefined);
    await store.finishRead("slot-owner","read-0","SEARCH",clock.now(),1,"READ_REQUEST_FAILED",
      async()=>({caseId:"invalid-event-case",props:{}}));
    await withinTestTimeout(failedEvent,"finish telemetry failure to be reported");
    assert.equal(await store.admitRead("slot-owner","replacement","SEARCH",clock.now()),undefined);
    await store.finishRead("slot-owner","read-1","SEARCH",clock.now(),1,"READ_REQUEST_FAILED");
    const rows = await database.query("SELECT case_id,failure_code FROM pilot_analytics_events WHERE event_type='READ_FINISHED'");
    assert.deepEqual(rows.rows,[{case_id:null,failure_code:"READ_REQUEST_FAILED"}]);
  });
});

function timingFixtureSession(overrides: Partial<BrowserSession>): BrowserSession {
  return {
    metadata: { runtimeProvider:"LOCAL_PLAYWRIGHT_CHROMIUM", engine:"CHROMIUM", startedAt:"2026-08-08T09:00:00Z" },
    async navigate() {},
    async snapshot() { return {url:"https://www.tablecheck.com/en/japan", title:"Fixture", text:"", html:""}; },
    async observeControls() { return []; },
    async click() {},
    async fill() {},
    async select() { return []; },
    async waitFor() {},
    async screenshot() { return new Uint8Array(); },
    async close() {},
    ...overrides,
  };
}

test("READ_FINISHED stores browser attempt durations and bounded detail counts for the current read", async t => {
  await withDatabase(async ({database,clock}) => {
    const running = await startServer(database,clock);
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const view = await createCase(running.baseUrl,cookie,"timing-case");
      const store = new PostgresPilotStore(database);
      const quota = new PilotReadQuota(store,()=>clock.now());
      let tick = 100;
      t.mock.method(performance,"now",()=>tick);
      t.mock.method(Date,"now",()=>tick);
      const sensitive = "fixture-person@example.invalid https://example.invalid/private?token=fixture-secret";
      const scope = {source:"TABLECHECK",stage:"AVAILABILITY" as const,signal:new AbortController().signal};
      const events: BrowserExecutionDiagnostic[] = [];
      const actionLabels = [
        "ACTION_OBSTRUCTED", "ACTION_POST_CLICK_TIMEOUT", "ACTION_NOT_VISIBLE", "ACTION_NOT_ENABLED",
        "ACTION_NOT_STABLE", "ACTION_DETACHED", "ACTION_OUTSIDE_VIEWPORT", "ACTION_TIMEOUT",
      ];
      const limits = {maxAutomaticElapsedMs:90_000,maxModelCallsPerCandidate:4,maxModelCallsTotal:4,maxOperationsPerCandidate:12,
        onDiagnostic(event: BrowserExecutionDiagnostic) { events.push(event); quota.observeSource(event); }};
      const session = timingFixtureSession({
        async navigate() { tick += 8; },
        async snapshot() { tick += 3; return {url:"https://www.tablecheck.com/en/japan",title:"Fixture",text:sensitive,html:""}; },
        async waitForSettled() { tick += 6; return ++waits > 1; },
        async observeControls() {
          if (++observations === 1) { tick += 11; return []; }
          tick += 27;
          throw new BrowserRuntimeError("BROWSER_TIMEOUT",sensitive);
        },
      });
      let observations = 0, waits = 0;
      const executor = new BrowserTaskExecutor(quota.measureBrowser({
        async openSession() { tick += 12; return session; },
      }),limits);
      const failedOpen = new BrowserTaskExecutor({
        async openSession() {
          tick += 19;
          throw new BrowserRuntimeError("BROWSER_TIMEOUT",sensitive);
        },
      },limits);
      try {
        await quota.run("user-a",view.case.caseId,"measure-browser","REFRESH",async () => {
          const active = await executor.acquire(scope.signal,scope.source,scope.stage);
          const input = {...scope,session:active};
          await executor.navigate({...input,allowedOrigins:["https://www.tablecheck.com"],url:"https://www.tablecheck.com/en/japan",observed:true});
          await executor.settledSnapshot(input,{url:"https://www.tablecheck.com/en/japan",title:"Fixture",text:"",html:"",settlement:"PENDING"});
          await executor.observeControls(input);
          await assert.rejects(executor.observeControls(input),{code:"BROWSER_TIMEOUT"});
          await executor.closeAll();
          await assert.rejects(failedOpen.acquire(scope.signal,scope.source,scope.stage),{code:"BROWSER_TIMEOUT"});
          const diagnostic = events[0]!;
          for (const reason of ["CF_429", "PAGE_INIT_FAILED"] as const) {
            quota.observeSource({...diagnostic,event:"SESSION_OPEN_FAILED",openFailure:{engine:"CHROMIUM",reason},
              operationTiming:{name:"SESSION_OPEN",durationMs:7},
              lifecycle:{...diagnostic.lifecycle,outcome:"FAILED",failureCode:"BROWSER_RUNTIME_FAILED"}});
          }
          quota.observeSource({...diagnostic,event:"SESSION_OPEN_CANCELLED",
            operationTiming:{name:"SESSION_OPEN_CANCELLED",durationMs:4},
            lifecycle:{...diagnostic.lifecycle,outcome:"ABANDONED",reason:"PARENT_ABORTED",failureCode:"BROWSER_ABORTED"}});

          quota.observeSource({...diagnostic,event:"REJECTED",detail:`MODEL_WIRE_REJECTED:${sensitive}`,url:sensitive});
          for (const label of actionLabels) quota.observeSource({...diagnostic,event:"REJECTED",detail:`${label}:${sensitive}`});
          const submitTiming={name:"SUBMIT_PUBLIC_QUERY" as const,durationMs:5};
          quota.observeSource({...diagnostic,event:"OPERATION_FINISHED",operationTiming:submitTiming,submitStage:"FORM_EVIDENCE_BLOCKED"});
          quota.observeSource({...diagnostic,event:"OPERATION_FAILED",operationTiming:submitTiming,submitStage:"REDIRECT_WAIT"});
          quota.observeSource({...diagnostic,event:"OPERATION_FAILED",operationTiming:submitTiming,submitStage:sensitive as "REDIRECT_WAIT"});
          for (let i=0;i<24;i++) quota.observeSource({...diagnostic,event:"REJECTED",detail:`${sensitive} ${i}`});
          quota.observeSource({...diagnostic,event:"METHOD_INCOMPLETE",detail:"ADVANCE_NO_PROGRESS"});
          quota.observeSource({...diagnostic,event:"POST_ACTION_VERIFIED",detail:"BOUND_RESULT_STABLE"});
        });
      } finally {
        await executor.closeAll();
        await failedOpen.closeAll();
      }
      await quota.run("user-a",view.case.caseId,"no-browser","QUESTION",async () => {});
      const rows = await database.query<{stage:string; props:{browserOps?:unknown}}>(
        "SELECT stage, props FROM pilot_analytics_events WHERE case_id=$1 AND event_type='READ_FINISHED'",[view.case.caseId]);
      const refreshed = rows.rows.find(row=>row.stage === "REFRESH")?.props;
      assert.deepEqual(refreshed?.browserOps,{
        SESSION_OPEN:{count:4,totalMs:45,maxMs:19,failed:3},
        SESSION_OPEN_CANCELLED:{count:1,totalMs:4,maxMs:4,failed:0},
        SESSION_OPEN_FAILURES:{CHROMIUM:{CF_429:1,PAGE_INIT_FAILED:1}},
        SOURCE_QUEUE:{count:2,totalMs:0,maxMs:0,failed:0},
        NAVIGATE:{count:1,totalMs:8,maxMs:8,failed:0},
        SNAPSHOT:{count:1,totalMs:3,maxMs:3,failed:0},
        OBSERVE_CONTROLS:{count:2,totalMs:38,maxMs:27,failed:1},
        WAIT_FOR_SETTLED:{count:1,totalMs:6,maxMs:6,failed:0},
        ASYNC_WAIT:{count:2,totalMs:12,maxMs:6,unsettled:1},
        SUBMIT_PUBLIC_QUERY:{count:3,totalMs:15,maxMs:5,failed:2},
        POST_CLICK_STAGE:{FORM_EVIDENCE_BLOCKED:1,REDIRECT_WAIT:1,OTHER:1},
        REJECTED:{MODEL_WIRE_REJECTED:1,OTHER:24,...Object.fromEntries(actionLabels.map(label => [label, 1]))},
        METHOD_INCOMPLETE:{ADVANCE_NO_PROGRESS:1},
        POST_ACTION_VERIFIED:{BOUND_RESULT_STABLE:1},
      });
      assert.doesNotMatch(JSON.stringify(refreshed),/fixture-person|https:\/\/|fixture-secret/);
      const question = rows.rows.find(row=>row.stage === "QUESTION");
      assert.ok(question);
      assert.equal(Object.hasOwn(question.props,"browserOps"),false);
      const health = await database.query(
        `SELECT props->>'source' AS source, props->>'failure_code' AS failure,
                props->>'browser_operation' AS operation, props->>'session_open_reason' AS reason, props->'is_429' AS is_429
           FROM pilot_analytics_events WHERE case_id=$1 AND event_type='SOURCE_READ_HEALTH'
            AND props->>'failure_code' IN ('BROWSER_TIMEOUT', 'BROWSER_RUNTIME_FAILED', 'BROWSER_ABORTED')
           ORDER BY failure, operation NULLS FIRST, reason`,
        [view.case.caseId]);
      assert.deepEqual(health.rows,[
        {source:"TABLECHECK",failure:"BROWSER_ABORTED",operation:"SESSION_OPEN_CANCELLED",reason:null,is_429:false},
        {source:"TABLECHECK",failure:"BROWSER_RUNTIME_FAILED",operation:"SESSION_OPEN",reason:"CF_429",is_429:true},
        {source:"TABLECHECK",failure:"BROWSER_RUNTIME_FAILED",operation:"SESSION_OPEN",reason:"PAGE_INIT_FAILED",is_429:false},
        {source:"TABLECHECK",failure:"BROWSER_TIMEOUT",operation:null,reason:null,is_429:false},
        {source:"TABLECHECK",failure:"BROWSER_TIMEOUT",operation:"SESSION_OPEN",reason:null,is_429:false},
      ]);
    } finally { await running.close(); }
  });
});

test("source connectivity probe times each attempted step with no page text or raw error output", async t => {
  let tick = 100, observed = 0, closed = 0;
  t.mock.method(performance,"now",()=>tick);
  const sensitive = "fixture-person@example.invalid https://example.invalid/private?token=fixture-secret";
  const runtime: BrowserRuntime = { async openSession({onResponseHeaders}) {
    tick += 3;
    return timingFixtureSession({
      async prepareNavigation() { tick += 2; },
      async navigate(url) {
        tick += 5;
        onResponseHeaders?.({url,resourceType:"document",status:200,mainDocument:true});
      },
      async snapshot() { tick += 7; return {url:"https://www.tablecheck.com/en/japan",title:sensitive,text:sensitive,html:""}; },
      async observeControls() {
        tick += 11;
        if (++observed === 2) throw new BrowserRuntimeError("BROWSER_TIMEOUT",sensitive);
        return [{id:"fixture:1",stableKey:"fixture:1",kind:"BUTTON",role:"button",label:sensitive,visible:true,disabled:false}];
      },
      async close() { tick += 13; closed++; },
    });
  } };
  const timings = {elapsedMs:41,openMs:3,navigateMs:7,snapshotMs:7,observeControlsMs:11,documentStatus:200,seen403:false,seen429:false};
  assert.deepEqual(await sampleSourceConnectivity(runtime,"TABLECHECK"),{...timings,controlCount:1,success:true});
  assert.deepEqual(await sampleSourceConnectivity(runtime,"TABLECHECK"),{...timings,success:false,error:"observeControls:BROWSER_TIMEOUT"});
  const failedOpen: BrowserRuntime = { async openSession() { tick += 3; throw Object.assign(new Error(sensitive),{code:sensitive}); } };
  assert.deepEqual(await sampleSourceConnectivity(failedOpen,"TABLECHECK"),
    {elapsedMs:3,openMs:3,documentStatus:null,seen403:false,seen429:false,success:false,error:"open:BROWSER_RUNTIME_FAILED"});
  assert.equal(observed,2);
  assert.equal(closed,2);
});

test("3B open signup persists first touch, requires proof, validates telemetry ownership and stores pilot feedback", async () => {
  await withDatabase(async ({database,clock}) => {
    const store = new PostgresPilotStore(database,{appSha:"abc123"});
    const origin = "https://pilot.example.test";
    const mail = new Map<string,string>();
    let authoritative = false;
    const auth = new PilotAuthentication(store,{
      clientId:"fixture",redirectUri:origin+"/api/auth/google/callback",proofSecret:"development-fixture-proof-key",
      async exchange(){return {email:"google@example.test",subject:"google-fixture-open",authoritative};},
      async send(input){mail.set(input.email,input.code);},
    },()=>clock.now());
    const running = await startServer(database,clock,{pilot:{store,auth,origin}});
    const call = (path:string, method="GET", body?:unknown, cookie?:string, headers:Record<string,string>={}) =>
      fetch(running.baseUrl+path,{method,redirect:"manual",headers:{origin,...(cookie?{cookie}:{}),...headers,
        ...(body===undefined?{}:{"content-type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    async function signup(email:string, attr:string) {
      const start = await call("/api/auth/email/start","POST",{email},attr);
      assert.equal(start.status,202);
      const response = await call("/api/auth/email/verify","POST",{code:mail.get(email)},cookieFrom(start)+"; "+attr);
      assert.equal(response.status,201);
      assert.match(response.headers.get("set-cookie") ?? "",/keenway_attr=;[^,]+Max-Age=0; Secure/);
      return {cookie:cookieFrom(response),uid:(await response.json()).user.id as string};
    }
    try {
      const landing = await call("/?utm_source=Newsletter&utm_campaign=fall%20beta&unknown=private","GET",undefined,undefined,
        {referer:"https://www.google.com/search?q=private","user-agent":"Instagram fixture"});
      assert.equal(landing.status,200);
      const html = await landing.text();
      assert.doesNotMatch(html,/Have an invite code\?/);
      assert.match(html,/Open in Safari or Chrome/);
      assert.match(landing.headers.get("set-cookie") ?? "",/HttpOnly; SameSite=Lax; Path=\/; Max-Age=604800; Secure/);
      const attr = cookieFrom(landing);
      assert.equal((await call("/login?utm_source=second","GET",undefined,attr)).headers.get("set-cookie"),null);
      assert.equal((await database.query("SELECT id FROM workspace_users")).rows.length,0);
      const owner = await signup("open@example.test",attr);
      const owned = await database.query("SELECT acquisition_channel,acquisition FROM workspace_users WHERE id=$1",[owner.uid]);
      assert.deepEqual(owned.rows,[{acquisition_channel:"newsletter",acquisition:{channel:"newsletter",utm_source:"newsletter",
        utm_campaign:"fall-beta",referrer_host:"www.google.com"}}]);

      const seo = cookieFrom(await call("/login","GET",undefined,undefined,{referer:"https://www.google.co.jp/search?private=1"}));
      async function google() {
        const start = await call("/api/auth/google/start","POST",{});
        assert.equal(start.status,303);
        const state = new URL(start.headers.get("location")!).searchParams.get("state");
        return call("/api/auth/google/callback?state="+state+"&code=fixture","GET",undefined,cookieFrom(start)+"; "+seo);
      }
      const rejected = await google();
      assert.equal(rejected.status,401);
      assert.match(await rejected.text(),/Use an email sign-in code for this address/);
      authoritative = true;
      const verified = await google();
      assert.equal(verified.status,303);
      const other = cookieFrom(verified);
      assert.deepEqual((await database.query("SELECT acquisition_channel,acquisition FROM workspace_users WHERE email='google@example.test'")).rows,
        [{acquisition_channel:"organic_search",acquisition:{channel:"organic_search",referrer_host:"www.google.co.jp"}}]);
      await database.query("UPDATE workspace_users SET status='DISABLED' WHERE email='google@example.test'");
      assert.equal((await google()).status,401);
      await database.query("UPDATE workspace_users SET status='ACTIVE' WHERE email='google@example.test'");

      const workspace = await call("/","GET",undefined,owner.cookie);
      const workspaceHtml = await workspace.text();
      assert.match(workspaceHtml,/Keenway/);
      assert.doesNotMatch(workspaceHtml,/Praxis/);
      assert.match(workspaceHtml,/data-auth-mode="PILOT"/);
      assert.doesNotMatch(workspaceHtml,/praxis-fixture-a|id="login(?:-form)?"/);
      assert.match(workspaceHtml,/href="\/privacy"/);
      const privacy = await call("/privacy");
      const privacyHtml = await privacy.text();
      assert.match(privacyHtml,/Keenway/);
      assert.doesNotMatch(privacyHtml,/Praxis/);
      assert.match(privacyHtml,/Expired records are deleted on application startup or during administrative cleanup/);
      const guidePath = "/guides/book-restaurants-in-japan";
      const guideUrl = "https://keenway.app" + guidePath;
      const guideTitle = "Why Booking Restaurants in Japan Is So Hard—and How to Skip the Hassle";
      const guideDescription = "Tired of juggling Tabelog, TableCheck, and complicated Japanese reservation rules? Just tell Keenway what you want and get verified restaurant options.";
      const guide = await call(guidePath);
      assert.equal(guide.status,200);
      assert.match(guide.headers.get("content-type") ?? "",/^text\/html; charset=utf-8$/i);
      const article = await guide.text();
      assert.ok(article.includes("<title>"+guideTitle+" | Keenway</title>"));
      assert.ok(article.includes("<h1>"+guideTitle+"</h1>"));
      assert.ok(article.includes('<meta name="description" content="'+guideDescription+'">'));
      assert.ok(article.includes('<link rel="canonical" href="'+guideUrl+'">'));
      for (const [property, value] of [["title",guideTitle+" | Keenway"],["description",guideDescription],["url",guideUrl],["type","article"]]) {
        assert.ok(article.includes('<meta property="og:'+property+'" content="'+value+'">'),property);
      }
      assert.doesNotMatch(article,/<script|SIGN_IN_REQUIRED/);
      assert.ok(html.includes('<a href="/guides">Guides</a>'));
      const directory = await call("/guides");
      assert.equal(directory.status,200);
      const directoryHtml = await directory.text();
      assert.match(directoryHtml,/<h1>Japan Dining Guides<\/h1>/);
      assert.match(directoryHtml,/<link rel="canonical" href="https:\/\/keenway.app\/guides">/);
      const newGuidePaths = [
        "/guides/group-and-kid-friendly-restaurants-japan",
        "/guides/gluten-free-and-vegan-restaurants-japan",
      ];
      for (const path of [guidePath,...newGuidePaths]) {
        assert.ok(directoryHtml.includes('<a href="'+path+'">'),path);
      }
      for (const path of newGuidePaths) {
        const result = await call(path);
        assert.equal(result.status,200,path);
        assert.match(result.headers.get("content-type") ?? "",/^text\/html; charset=utf-8$/i);
        const body = await result.text();
        assert.ok(body.includes('<link rel="canonical" href="https://keenway.app'+path+'">'),path);
        assert.ok(body.includes('<meta property="og:type" content="article">'),path);
        assert.doesNotMatch(body,/<script|SIGN_IN_REQUIRED/);
      }
      const sitemap = await call("/sitemap.xml");
      assert.equal(sitemap.status,200);
      assert.equal(sitemap.headers.get("content-type"),"application/xml; charset=utf-8");
      assert.deepEqual(Array.from((await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g),match=>match[1]),
        ["https://keenway.app/","https://keenway.app/privacy","https://keenway.app/guides",guideUrl,
          ...newGuidePaths.map(path=>"https://keenway.app"+path)]);
      const robots = await call("/robots.txt");
      assert.equal(robots.status,200);
      const policy = await robots.text();
      assert.match(policy,/Allow: \/\$\nAllow: \/privacy\nAllow: \/guides\$\nAllow: \/guides\/\nDisallow: \/api\//);
      assert.ok(policy.endsWith("Sitemap: https://keenway.app/sitemap.xml\n"));
      for (let n=0;n<2;n++) assert.equal((await call("/api/session","GET",undefined,owner.cookie)).status,200);
      const created = await call("/api/cases","POST",{message:COMPLETE_REQUEST,requestId:"telemetry-owned",viewContext:{view:"HOME",comparedCandidateIds:[]}},owner.cookie);
      assert.equal(created.status,201);
      const view = (await created.json()).view as RestaurantCaseView;
      const events = {clientSessionId:"b51fb908-d00a-4027-8a96-125d773584a0",events:[{type:"VIEW_ENTER",seq:1,caseId:view.case.caseId,props:{view:"DETAILS"}}]};
      assert.equal((await call("/api/pilot-events","POST",events,other)).status,403);
      assert.equal((await call("/api/pilot-events","POST",events,owner.cookie,{origin:"https://cross-site.example"})).status,403);
      for (let n=0;n<2;n++) assert.equal((await call("/api/pilot-events","POST",events,owner.cookie)).status,200);
      assert.equal((await call("/api/pilot-events","POST",{...events,events:[{...events.events[0],props:{view:"Private text"}}]},owner.cookie)).status,400);
      assert.deepEqual((await database.query("SELECT uid,case_id,app_sha,seq FROM pilot_analytics_events WHERE event_type='VIEW_ENTER'")).rows,
        [{uid:owner.uid,case_id:view.case.caseId,app_sha:"abc123",seq:1}]);
      assert.equal((await database.query("SELECT uid FROM pilot_analytics_events WHERE event_type='APP_ACTIVE'")).rows.length,1);
      assert.equal((await database.query("SELECT uid FROM pilot_analytics_events WHERE event_type='LOGIN_SUCCEEDED'")).rows.length,2);
      assert.equal((await call("/api/pilot-feedback","POST",{caseId:view.case.caseId,useful:true,comment:"Useful options"},owner.cookie)).status,200);
      assert.equal((await call("/api/pilot-preferences","POST",{channel:"LINE",note:"Notifications"},owner.cookie)).status,200);
      assert.equal((await call("/api/pilot-preferences","POST",{channel:"WEB"},owner.cookie)).status,200);
      const status = await call("/api/session","GET",undefined,owner.cookie);
      assert.equal((await status.json()).preferredChannel,"LINE");
      assert.equal(await store.deleteUser(owner.uid),true);
      for (const table of ["pilot_usefulness_feedback","pilot_analytics_events","pilot_model_invocations","pilot_daily_quota","pilot_read_requests"]) {
        assert.equal((await database.query(`SELECT uid FROM ${table} WHERE uid=$1`,[owner.uid])).rows.length,0,table);
      }
      assert.deepEqual((await database.query(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity`)).rows,[]);
    } finally { await running.close(); }
  });
});

test("3B anonymous archive removes original inputs and still permits reads on the partially archived plan", async () => {
  await withDatabase(async ({database,clock}) => {
    const dir = await mkdtemp(join(tmpdir(),"praxis-pilot-archive-"));
    const calls = {model:0,search:0,facts:0,availability:0};
    const running = await startServer(database,clock,{restaurant:selectionSessionFixture(calls),model:selectionSessionModel(calls,true)});
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const view = await createCase(running.baseUrl,cookie,"archive-case","Recommend restaurants in Shinjuku.");
      const [first,...rest] = await running.application.listAgentTrajectory("user-a",view.case.caseId);
      assert.ok(first && rest.length>0);
      const sentinel = "Private user input alice@example.test";
      const old = new Date(clock.now().valueOf()-86_400_000);
      await database.query("UPDATE restaurant_agent_trajectory_steps SET occurred_at=$2,decision_summary=$3 WHERE id=$1",
        [first.id,old.toISOString(),sentinel]);
      const output = join(dir,"snapshot.jsonl.gz");
      assert.deepEqual(await archivePilotTrajectories(database,{cutoff:clock.now(),output,prune:false}),{exported:1,pruned:0});
      await assert.rejects(archivePilotTrajectories(database,{cutoff:clock.now(),output,prune:true}),{code:"EEXIST"});
      assert.ok((await running.application.listAgentTrajectory("user-a",view.case.caseId)).some(step=>step.id===first.id));
      const removal = join(dir,"prune.jsonl.gz");
      assert.deepEqual(await archivePilotTrajectories(database,{cutoff:clock.now(),output:removal,prune:true}),{exported:1,pruned:1});
      const raw = gunzipSync(await readFile(removal)).toString();
      for (const sensitive of [sentinel,"alice@example.test","user-a",view.case.caseId,first.id,COMPLETE_REQUEST]) {
        assert.equal(raw.includes(sensitive),false,sensitive);
      }
      const decoded = JSON.parse(raw);
      assert.match(decoded.plan,/^[a-f0-9]{64}$/);
      assert.notEqual(decoded.plan,JSON.parse(gunzipSync(await readFile(output)).toString()).plan,"exports cannot be joined by the pseudonym");
      assert.equal(decoded.step,first.stepNumber);
      const revised = await api(running.baseUrl,cookie,`/api/conversations/${encodeURIComponent(view.conversation.id)}/messages`,{
        method:"POST",body:JSON.stringify({requestId:"after-partial-archive",taskVersion:view.case.taskVersion,message:"Make it four on 2026-09-19."}),
      });
      assert.equal(revised.response.status,200);
      assert.equal(calls.search,1,"a visit-only revision reuses discovery even after trajectory archiving");
      const steps = await running.application.listAgentTrajectory("user-a",view.case.caseId);
      const priorMax = rest.at(-1)!.stepNumber;
      assert.ok(steps.some(step=>step.stepNumber===priorMax+1),"a new reading appends after the last persisted step");
    } finally {
      await running.close();
      await rm(dir,{recursive:true,force:true});
    }
  });
});

for (const liveMeter of [false,true]) test(`3B READ_FINISHED keeps the completed Case view and ${liveMeter ? "metered" : "trajectory"} usage while the same Case refreshes`, {timeout:20_000}, async () => {
  await withDatabase(async ({database,clock}) => {
    const settling = pausePoint(), finishSearch = pausePoint(), searchRecorded = pausePoint(), refreshRecorded = pausePoint();
    const refreshStarted = pausePoint(), finishRefresh = pausePoint();
    let paused = false;
    const meteredDatabase: SqlDatabase = {
      transaction: work => database.transaction(work),
      async query<Row>(sql: string, parameters?: readonly unknown[]) {
        if (!paused && sql.startsWith("UPDATE pilot_read_requests SET finished_at=")) {
          paused = true;
          settling.resume();
          await withinTestTimeout(finishSearch.reached,"release the first settlement");
        }
        const result = await database.query<Row>(sql,parameters);
        if (sql.includes("INSERT INTO pilot_analytics_events") && parameters?.[2] === "READ_FINISHED") {
          if (parameters[3] === "SEARCH") searchRecorded.resume();
          if (parameters[3] === "REFRESH") refreshRecorded.resume();
        }
        return result;
      },
    };
    const calls = {model:0,search:0,facts:0,availability:0};
    const fixture = selectionSessionFixture(calls);
    const firstUsage = {limit:50,total:4,namedPlaceResolution:1,discovery:2,placeDetails:1,reverseAddressObservation:0};
    const usageByRun = new Map<string | undefined, typeof firstUsage>();
    const restaurant = {...fixture,
      ...(liveMeter ? {googleRequestUsage:(readRunId?:string)=>usageByRun.get(readRunId) ?? {
        limit:50,total:0,namedPlaceResolution:0,discovery:0,placeDetails:0,reverseAddressObservation:0,
      }} : {}),
      async search(request: RestaurantSearchRequest, signal: AbortSignal) {
        const result = await fixture.search(request,signal);
        usageByRun.set(request.readRunId,firstUsage);
        return {...result,metadata:{...result.metadata,googleRequests:firstUsage}};
      },
      async inspectFacts(request: RestaurantCandidateFactRequest, signal: AbortSignal) {
        const previous = usageByRun.get(request.readRunId);
        if (previous) usageByRun.set(request.readRunId,{...previous,total:previous.total+1,placeDetails:previous.placeDetails+1});
        refreshStarted.resume();
        await withinTestTimeout(finishRefresh.reached,"release the refresh source");
        return fixture.inspectFacts(request,signal);
      },
    };
    const store = new PostgresPilotStore(meteredDatabase);
    const running = await startServer(meteredDatabase,clock,{
      mode:"LIVE_READ",restaurant,model:selectionSessionModel(calls),readQuota:new PilotReadQuota(store,()=>clock.now()),
    });
    try {
      const cookie = await login(running.baseUrl,"token-a");
      const created = await createCase(running.baseUrl,cookie,"finish-analytics-read","Recommend restaurants in Shinjuku.");
      await withinTestTimeout(settling.reached,"the terminal search to reach accounting");
      const completed = await running.application.getCase("user-a",created.case.caseId);
      assert.equal(completed.case.phase,"PRESENT_RESULTS");
      const path = `/api/cases/${encodeURIComponent(created.case.caseId)}`;
      const refreshed = await api(running.baseUrl,cookie,path+"/refresh",{
        method:"POST",body:JSON.stringify({requestId:"finish-analytics-refresh",taskVersion:completed.case.taskVersion}),
      });
      assert.equal(refreshed.response.status,200);
      await withinTestTimeout(refreshStarted.reached,"the new read to begin");
      const pending = await running.application.getCase("user-a",created.case.caseId);
      assert.equal(pending.case.phase,"SEARCHING");
      finishSearch.resume();
      await withinTestTimeout(searchRecorded.reached,"the previous read event to be saved");
      const find = async (stage:string) => (await database.query<{
        duration_ms: number;
        props:{outcomePhase:string;deliveredCount:number;firstCardMs?:number;googleRequests:{total:number}};
      }>(
        "SELECT duration_ms, props FROM pilot_analytics_events WHERE case_id=$1 AND stage=$2 AND event_type='READ_FINISHED'",
        [created.case.caseId,stage])).rows[0];
      const oldRow = await find("SEARCH");
      const old = oldRow?.props;
      assert.equal(old?.outcomePhase,"PRESENT_RESULTS");
      assert.equal(old?.deliveredCount,3);
      assert.deepEqual(old?.googleRequests,firstUsage);
      assert.ok(typeof old?.firstCardMs === "number" && old.firstCardMs >= 0 && old.firstCardMs <= oldRow!.duration_ms);
      finishRefresh.resume();
      await withinTestTimeout(refreshRecorded.reached,"the refresh event to be saved");
      const refreshRow = await find("REFRESH");
      assert.equal(refreshRow?.props.googleRequests.total,liveMeter ? calls.facts : 0,
        "same-clock refresh cannot reuse the earlier search's Google requests");
      assert.ok(typeof refreshRow?.props.firstCardMs === "number" && refreshRow.props.firstCardMs >= 0 && refreshRow.props.firstCardMs <= refreshRow.duration_ms);
    } finally {
      finishSearch.resume();
      finishRefresh.resume();
      await running.application.stopActiveReads();
      await running.close();
    }
  });
});
