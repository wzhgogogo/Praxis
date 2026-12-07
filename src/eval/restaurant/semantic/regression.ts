import type { RuntimeActor } from "../../../core/task-runtime/contracts.js";
import { InMemoryTaskRuntime } from "../../../core/task-runtime/in-memory-task-runtime.js";
import type {
  RestaurantCommand,
  RestaurantEvent,
  RestaurantSemanticExpectedDecision,
  RestaurantIntentDraft,
  RestaurantIntentPatch,
  RestaurantOutcome,
  RestaurantTaskState,
} from "../../../domains/restaurant/contracts.js";
import { compileRestaurantSemanticProposal } from "../../../domains/restaurant/semantic-compiler.js";
import {
  RestaurantSemanticInterpreter,
  type RestaurantSemanticInterpretInput,
  type RestaurantSemanticInterpretResult,
} from "../../../domains/restaurant/semantic-interpreter.js";
import { restaurantBookingTaskDefinition } from "../../../domains/restaurant/task-definition.js";
import { FakeClock } from "../../../harness/fake-clock.js";
import type { RestaurantSemanticRegressionDataset } from "./fixtures.js";
import { restaurantSemanticRegression } from "./dataset.js";
import {
  equalRestaurantIntentPatches,
  equalRestaurantSemanticProposals,
  scoreRestaurantSemanticTurn,
  evaluateRestaurantSemanticGoal,
  type RestaurantGoalBoundaryEvaluation,
} from "./scorer.js";
import type { RestaurantSemanticProposal } from "../../../domains/restaurant/semantic-proposal.js";
import { restaurantSemanticRegressionProposalFor } from "./stage-oracles.js";
import { restaurantSemanticGoalAnnotation } from "./goal-boundary.js";

export type RestaurantSemanticRegressionInterpreter = Pick<
  RestaurantSemanticInterpreter,
  "interpret"
>;

export type RestaurantSemanticRegressionFirstFailure =
  | "INPUT"
  | "MODEL_GATEWAY"
  | "SEMANTIC_PROPOSAL_CONTRACT"
  | "SEMANTIC_INTERPRETER"
  | "COMPILER"
  | "REDUCER"
  | "SEMANTIC_RESULT"
  | "RUNTIME";

export interface RestaurantSemanticRegressionTurnResult {
  sessionId: string;
  turnId: string;
  status: "PASS" | "FAIL" | "BLOCKED_BY_UPSTREAM";
  firstFailureStage?: RestaurantSemanticRegressionFirstFailure;
  errors: string[];
  modelStatus?: RestaurantSemanticInterpretResult["status"];
  actualDraft?: RestaurantIntentDraft;
  actualDecision?: RestaurantSemanticExpectedDecision;
  /** Static regression diagnostics only; ordinary production telemetry never retains this. */
  proposal?: unknown;
  compiledPatch?: unknown;
  goalBoundary?: RestaurantGoalBoundaryEvaluation;
  goldGoal?: "RECOMMENDATION" | "AVAILABILITY" | null;
}

export interface RestaurantSemanticRegressionReport {
  evaluatorVersion: "4";
  datasetId: string;
  datasetVersion: string;
  mode: "REAL_MODEL_MOCK_WORLD" | "FIXTURE";
  attributionLevel: "DEVELOPMENT_STAGE_ORACLES" | "PRODUCT_SEMANTIC_ONLY";
  status: "COMPLETED";
  turns: RestaurantSemanticRegressionTurnResult[];
  summary: {
    totalTurns: number;
    modelEvaluatedTurns: number;
    passedTurns: number;
    blockedTurns: number;
    firstFailureStages: Partial<Record<RestaurantSemanticRegressionFirstFailure, number>>;
  };
}

function result(
  input: Omit<RestaurantSemanticRegressionTurnResult, "errors"> & { errors?: string[] },
): RestaurantSemanticRegressionTurnResult {
  return { ...input, errors: input.errors ?? [] };
}

/**
 * Restaurant semantic regression runner. The DeepSeek call can create only a Semantic Proposal;
 * every state change below is replayable in-memory Runtime code and Fixture Search.
 */
export async function runRestaurantSemanticRegression(
  interpreter: RestaurantSemanticRegressionInterpreter,
  input: {
    mode: RestaurantSemanticRegressionReport["mode"];
    attributionLevel: RestaurantSemanticRegressionReport["attributionLevel"];
    dataset?: RestaurantSemanticRegressionDataset;
    dependencies?: {
      compile?: typeof compileRestaurantSemanticProposal;
    };
  },
): Promise<RestaurantSemanticRegressionReport> {
  const dataset = input.dataset ?? restaurantSemanticRegression;
  const clock = new FakeClock(dataset.referenceTime);
  const compile = input.dependencies?.compile ?? compileRestaurantSemanticProposal;
  const results: RestaurantSemanticRegressionTurnResult[] = [];
  let sequence = 0;

  for (const session of dataset.sessions) {
    const taskId = `semantic-regression:${session.id}`;
    const runtime = new InMemoryTaskRuntime<
      RestaurantTaskState,
      RestaurantEvent,
      RestaurantCommand,
      RestaurantOutcome
    >(
      restaurantBookingTaskDefinition,
      clock,
      (prefix) => `${prefix}:${++sequence}`,
    );
    runtime.createTask(taskId, {}, { runId: `run:${taskId}` });
    let blocked = false;

    const dispatch = (event: RestaurantEvent, actor: RuntimeActor) => {
      const snapshot = runtime.snapshot(taskId);
      const id = `event:${session.id}:${++sequence}`;
      return runtime.dispatch(
        {
          id,
          taskId,
          event,
          occurredAt: clock.now().toISOString(),
          trace: {
            schemaVersion: "1",
            runId: snapshot.runId,
            correlationId: id,
            actor,
          },
        },
        snapshot.version,
      );
    };

    for (const turn of session.turns) {
      if (blocked) {
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "BLOCKED_BY_UPSTREAM",
          }),
        );
        continue;
      }

      const snapshot = runtime.snapshot(taskId);
      const annotation = dataset.id === restaurantSemanticRegression.id
        ? restaurantSemanticGoalAnnotation(turn.message, turn.id, session.id) : undefined;
      const goalBoundary = annotation ? { ...annotation, ...(snapshot.domainState.intentDraft?.target ? { previousGoal: snapshot.domainState.intentDraft.target.goal } : {}) } : undefined;
      const proposalForComparison = (proposal: RestaurantSemanticProposal) => goalBoundary
        ? { ...proposal, facts: proposal.facts.filter(fact => fact.field !== "TARGET") } : proposal;
      const patchForComparison = (patch: RestaurantIntentPatch) => {
        if (!goalBoundary) return patch;
        const { target: _target, ...rest } = patch;
        return rest;
      };
      const interpretInput: RestaurantSemanticInterpretInput = {
        taskId,
        message: turn.message,
        referenceTime: dataset.referenceTime,
        timezone: "Asia/Tokyo",
        ...(snapshot.domainState.intentDraft
          ? { currentDraft: snapshot.domainState.intentDraft }
          : {}),
      };
      const interpreted = await interpreter.interpret(interpretInput);
      if (interpreted.status !== "PROPOSED") {
        const firstFailureStage: RestaurantSemanticRegressionFirstFailure =
          interpreted.status === "INPUT_INVALID"
            ? "INPUT"
            : interpreted.status === "MODEL_FAILURE"
              ? "MODEL_GATEWAY"
              : "SEMANTIC_PROPOSAL_CONTRACT";
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "FAIL",
            firstFailureStage,
            modelStatus: interpreted.status,
            errors:
              "errors" in interpreted
                ? interpreted.errors
                : [`Model gateway ${interpreted.errorCode}`],
          }),
        );
        blocked = true;
        continue;
      }

      const expectedProposal =
        input.attributionLevel === "DEVELOPMENT_STAGE_ORACLES"
          ? restaurantSemanticRegressionProposalFor(turn.message)
          : undefined;
      if (
        input.attributionLevel === "DEVELOPMENT_STAGE_ORACLES" &&
        expectedProposal === undefined
      ) {
        throw new Error(`Missing development-stage Proposal oracle for ${turn.id}`);
      }
      if (expectedProposal && !equalRestaurantSemanticProposals(proposalForComparison(interpreted.proposal), proposalForComparison(expectedProposal))) {
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "FAIL",
            firstFailureStage: "SEMANTIC_INTERPRETER",
            modelStatus: interpreted.status,
            errors: ["Semantic Proposal does not match the development-stage interpretation oracle"],
            proposal: interpreted.proposal,
          }),
        );
        blocked = true;
        continue;
      }
      const compiled = compile(interpreted.proposal);
      const expectedCompilation = expectedProposal
        ? compileRestaurantSemanticProposal(expectedProposal)
        : undefined;
      if (expectedCompilation?.status === "CONFLICT") {
        throw new Error(`Development-stage Proposal oracle conflicts for ${turn.id}`);
      }
      if (compiled.status === "OUT_OF_SCOPE") {
        dispatch({ type: "OUT_OF_SCOPE_REQUEST_REJECTED", reason: compiled.reason }, "MODEL");
        results.push(result({ sessionId: session.id, turnId: turn.id, status: "FAIL", firstFailureStage: "SEMANTIC_INTERPRETER",
          modelStatus: interpreted.status, errors: ["An in-scope regression request was refused"], proposal: interpreted.proposal }));
        blocked = true;
        continue;
      }
      if (compiled.status === "CONFLICT") {
        dispatch({ type: "SEMANTIC_CONFLICT_RECORDED", conflict: compiled.conflict }, "MODEL");
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "FAIL",
            firstFailureStage: "COMPILER",
            modelStatus: interpreted.status,
            errors: [compiled.conflict.message],
            proposal: interpreted.proposal,
          }),
        );
        blocked = true;
        continue;
      }
      if (
        expectedCompilation?.status === "COMPILED" &&
        !equalRestaurantIntentPatches(patchForComparison(compiled.patch), patchForComparison(expectedCompilation.patch))
      ) {
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "FAIL",
            firstFailureStage: "COMPILER",
            modelStatus: interpreted.status,
            errors: ["Compiled patch does not match the deterministic development-stage oracle"],
            proposal: interpreted.proposal,
            compiledPatch: compiled.patch,
          }),
        );
        blocked = true;
        continue;
      }

      let compiledState: RestaurantTaskState;
      try {
        const compiledDispatch = dispatch(
          { type: "SEMANTIC_PROPOSAL_COMPILED", patch: compiled.patch },
          "MODEL",
        );
        compiledState = compiledDispatch.snapshot.domainState;
      } catch (error) {
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "FAIL",
            firstFailureStage: "RUNTIME",
            modelStatus: interpreted.status,
            errors: [error instanceof Error ? error.message : String(error)],
            proposal: interpreted.proposal,
            compiledPatch: compiled.patch,
          }),
        );
        blocked = true;
        continue;
      }

      const score = scoreRestaurantSemanticTurn({
        actualProposal: interpreted.proposal,
        ...(expectedProposal ? { expectedProposal } : {}),
        actualCompiledPatch: compiled.patch,
        ...(expectedCompilation?.status === "COMPILED"
          ? { expectedCompiledPatch: expectedCompilation.patch }
          : {}),
        actualDraft: compiledState.intentDraft,
        expectedDraft: turn.expectedDraft,
        ...(goalBoundary ? { goalBoundary } : {}),
      });
      const goalEvaluation = goalBoundary ? {
        goalBoundary: evaluateRestaurantSemanticGoal({ proposal: interpreted.proposal, ...(compiledState.intentDraft?.target ? { actualGoal: compiledState.intentDraft.target.goal } : {}), expectation: goalBoundary }),
        goldGoal: turn.expectedDraft.target?.goal ?? null,
      } : {};
      if (score.status === "FAIL") {
        results.push(
          result({
            sessionId: session.id,
            turnId: turn.id,
            status: "FAIL",
            firstFailureStage: score.firstFailureStage,
            modelStatus: interpreted.status,
            errors: [score.error],
            ...(compiledState.intentDraft ? { actualDraft: compiledState.intentDraft } : {}),
            proposal: interpreted.proposal,
            compiledPatch: compiled.patch,
            ...goalEvaluation,
          }),
        );
        blocked = true;
        continue;
      }
      results.push(
        result({
          sessionId: session.id,
          turnId: turn.id,
          status: "PASS",
          modelStatus: interpreted.status,
          ...(compiledState.intentDraft ? { actualDraft: compiledState.intentDraft } : {}),
          proposal: interpreted.proposal,
          compiledPatch: compiled.patch,
          ...goalEvaluation,
        }),
      );
    }
  }

  const firstFailureStages: RestaurantSemanticRegressionReport["summary"]["firstFailureStages"] = {};
  for (const item of results) {
    if (item.firstFailureStage) {
      firstFailureStages[item.firstFailureStage] =
        (firstFailureStages[item.firstFailureStage] ?? 0) + 1;
    }
  }
  return {
    evaluatorVersion: "4",
    datasetId: dataset.id,
    datasetVersion: dataset.version,
    mode: input.mode,
    attributionLevel: input.attributionLevel,
    status: "COMPLETED",
    turns: results,
    summary: {
      totalTurns: results.length,
      modelEvaluatedTurns: results.filter((item) => item.status !== "BLOCKED_BY_UPSTREAM").length,
      passedTurns: results.filter((item) => item.status === "PASS").length,
      blockedTurns: results.filter((item) => item.status === "BLOCKED_BY_UPSTREAM").length,
      firstFailureStages,
    },
  };
}
