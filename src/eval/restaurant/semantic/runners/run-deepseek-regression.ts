import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import type { ModelInvocationRecord, ModelRequest } from "../../../../core/model/contracts.js";
import { RestaurantSemanticInterpreter, type RestaurantSemanticInterpretInput, type RestaurantSemanticInterpretResult } from "../../../../domains/restaurant/semantic-interpreter.js";
import { DeepSeekModelGateway } from "../../../../infrastructure/deepseek/deepseek-model-gateway.js";
import {
  restaurantSemanticRegressionTurnCount,
  restaurantSemanticRegression,
} from "../dataset.js";
import { runPhase3e4Acceptance } from "./phase-3e-4-acceptance.js";
import { runRestaurantSemanticRegression } from "../regression.js";
import {
  requireRealModelEvalConfiguration,
  summarizeRealModelEval,
} from "../../../shared/real-model.js";

const configuration = requireRealModelEvalConfiguration(
  process.env,
  restaurantSemanticRegressionTurnCount,
);
if (configuration.caseLimit !== restaurantSemanticRegressionTurnCount) {
  throw new Error(
    `Restaurant Semantic Regression requires exactly ${restaurantSemanticRegressionTurnCount} turns. ` +
      `Set KEENWAY_LIVE_MODEL_EVAL_CASE_LIMIT=${restaurantSemanticRegressionTurnCount} or omit it.`,
  );
}

const invocationRecords: ModelInvocationRecord[] = [];
const gateway = DeepSeekModelGateway.fromEnvironment(process.env, {
  observer: {
    observe(record) {
      invocationRecords.push(record);
    },
  },
});
const phase3e4 = process.env.KEENWAY_PHASE_3E_4_EVAL === "1";
const captured = new Map<string, { input: RestaurantSemanticInterpretInput; result: RestaurantSemanticInterpretResult }>();
let pairedRequest: ModelRequest | undefined;
const interpreter = new RestaurantSemanticInterpreter({ complete(request, options) {
  pairedRequest ??= request;
  return gateway.complete(request, options);
} });
const report = await runRestaurantSemanticRegression({
  async interpret(input) {
    const result = await interpreter.interpret(input);
    if (phase3e4) captured.set(input.message, { input, result });
    return result;
  },
},
  {
    mode: "REAL_MODEL_MOCK_WORLD",
    attributionLevel: "DEVELOPMENT_STAGE_ORACLES",
    dataset: restaurantSemanticRegression,
  },
);
const evaluationClassification = {
  cohort: "DEVELOPMENT_DIAGNOSTIC",
  contaminationStatus: "PROMPT_AND_RESULT_EXPOSED",
  baselineEligible: false,
  reason:
    "The static restaurant-semantic-regression@5 labels are used for current architecture and prompt development.",
} as const;
const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const artifactDirectory = phase3e4
  ? resolve(".eval-artifacts/local/phase-3e-4-20261209", "deepseek-" + timestamp)
  : resolve(".eval-artifacts", "restaurant-semantic");
const artifactPath = resolve(
  artifactDirectory,
  `${timestamp}-restaurant-semantic-regression-5.json`,
);
await mkdir(artifactDirectory, { recursive: true });
await writeFile(
  artifactPath,
  JSON.stringify({ evaluationClassification, report }, null, 2),
  "utf8",
);

const formalMetrics = summarizeRealModelEval(invocationRecords, report.summary.modelEvaluatedTurns, configuration.pricing);
if (phase3e4) {
  const acceptance = await runPhase3e4Acceptance({ gateway, interpreter, captured, pairedRequest, invocationRecords, artifactDirectory });
  console.log(JSON.stringify(acceptance, null, 2));
  if (!acceptance.passed) process.exitCode = 1;
}

console.log(
  JSON.stringify(
    {
      evaluationClassification,
      report: {
        evaluatorVersion: report.evaluatorVersion,
        datasetId: report.datasetId,
        datasetVersion: report.datasetVersion,
        mode: report.mode,
        status: report.status,
        summary: report.summary,
      },
      modelMetrics: formalMetrics,
      diagnosticLog: {
        format: "JSON",
        path: artifactPath,
        privacy: "STATIC_RESTAURANT_SEMANTIC_REGRESSION_PROPOSALS_ONLY",
      },
    },
    null,
  ),
);

if (report.summary.passedTurns !== report.summary.totalTurns) process.exitCode = 1;
