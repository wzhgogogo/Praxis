import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { ModelInvocationRecord, ModelRequest, ModelResponse } from "../../../../core/model/contracts.js";
import { ModelGatewayError } from "../../../../core/model/errors.js";
import type { RestaurantIntentDraft } from "../../../../domains/restaurant/contracts.js";
import { RestaurantSemanticInterpreter, type RestaurantSemanticInterpretInput } from "../../../../domains/restaurant/semantic-interpreter.js";
import { DeepSeekModelGateway } from "../../../../infrastructure/deepseek/deepseek-model-gateway.js";
import { requireRealModelEvalConfiguration } from "../../../shared/real-model.js";
import { restaurantSemanticRegression as gold, restaurantSemanticRegressionTurnCount } from "../dataset.js";
import { phase3e4SemanticBaselineSha, phase3e4TokenMetrics, phase3e4V31Request, scorePhase3e4GoldTurn } from "./phase-3e-4-acceptance.js";

const goldLimit = 15;
assert.equal(restaurantSemanticRegressionTurnCount, goldLimit);
assert.equal(requireRealModelEvalConfiguration(process.env, goldLimit).caseLimit, goldLimit);
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const sha = git("rev-parse", "HEAD");
assert.equal(git("status", "--porcelain"), "", "Run against a clean frozen commit");
const directory = resolve(".eval-artifacts/local/phase-3e-4-gold5-followup-20261210");
await mkdir(directory, { recursive: false, mode: 0o700 });
const write = (name: string, value: unknown) =>
  writeFile(join(directory, name), JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
await write("freeze.json", { sha, baselineSha: phase3e4SemanticBaselineSha, dataset: gold.id, version: gold.version,
  datasetSha256: hash(gold), referenceTime: gold.referenceTime, timezone: "Asia/Tokyo", maxV32Calls: goldLimit, maxV31Calls: 1 });

const records: ModelInvocationRecord[] = [];
const gateway = DeepSeekModelGateway.fromEnvironment(process.env, { observer: { observe: record => { records.push(record); } } });
let v32Calls = 0;
let v31Calls = 0;
let pairedRequest: ModelRequest | undefined;
let pairedV32: ModelResponse | undefined;
const turns = [];
for (const session of gold.sessions) {
  let previous: RestaurantIntentDraft | undefined;
  let blockedBy: string | undefined;
  for (const turn of session.turns) {
    if (blockedBy) {
      turns.push({ id: turn.id, session: session.id, status: "BLOCKED_BY_UPSTREAM", blockedBy });
      continue;
    }
    const input: RestaurantSemanticInterpretInput = { taskId: "phase-3e-4:" + turn.id, message: turn.message,
      referenceTime: gold.referenceTime, timezone: "Asia/Tokyo", ...(previous ? { currentDraft: previous } : {}) };
    let sent = false;
    let retrySuppressed = false;
    let response: ModelResponse | undefined;
    const interpreter = new RestaurantSemanticInterpreter({
      async complete(request, options) {
        if (sent) {
          retrySuppressed = true;
          throw new ModelGatewayError("No second provider call is authorized for a Gold5 turn", "INVALID_REQUEST", false);
        }
        assert.equal(request.promptVersion, "v32");
        assert.ok(v32Calls < goldLimit);
        sent = true;
        v32Calls++;
        if (turn.id === "SR01-T01") pairedRequest = request;
        response = await gateway.complete(request, options);
        if (turn.id === "SR01-T01") pairedV32 = response;
        return response;
      },
    });
    const result = await interpreter.interpret(input);
    const scored = scorePhase3e4GoldTurn({ input, result }, turn, session.id);
    const passed = scored.products.passed && scored.requiredFix !== false;
    const status = passed ? "PASS" : "FAIL";
    turns.push({ id: turn.id, session: session.id, status, input, expectedDraft: turn.expectedDraft, result,
      response, retrySuppressed, ...scored });
    if (!passed || !scored.draft) blockedBy = turn.id;
    else previous = scored.draft;
  }
}

let pairedV31: ModelResponse | undefined;
let pairError: string | undefined;
if (pairedRequest) {
  try {
    const request = phase3e4V31Request(pairedRequest);
    v31Calls++;
    pairedV31 = await gateway.complete(request);
  } catch (error) {
    pairError = error instanceof ModelGatewayError ? error.code : error instanceof Error ? error.name : "UNKNOWN";
  }
}
const v31Input = pairedV31?.usage?.inputTokens;
const v32Input = pairedV32?.usage?.inputTokens;
const reduction = v31Input && v32Input ? 1 - v32Input / v31Input : null;
const pairing = { caseId: "SR01-T01", v31: phase3e4TokenMetrics(pairedV31?.usage), v32: phase3e4TokenMetrics(pairedV32?.usage),
  reduction, pairError, requestSha256: pairedRequest ? hash(pairedRequest) : undefined, v31Response: pairedV31 };
const passCount = turns.filter(turn => turn.status === "PASS").length;
const blockedCount = turns.filter(turn => turn.status === "BLOCKED_BY_UPSTREAM").length;
const passed = passCount === goldLimit && reduction !== null && reduction >= 0.30;
assert.ok(v32Calls + v31Calls <= 16 && turns.length === goldLimit);
await write("gold5.json", { sha, model: process.env.DEEPSEEK_MODEL, v32Calls, v31Calls,
  passCount, blockedCount, pairing, turns, records, passed });
console.log(JSON.stringify({ sha, v32Calls, v31Calls, passCount, blockedCount,
  v31Input, v32Input, reduction, turns: turns.map(({ id, status }) => ({ id, status })), passed, directory }, null, 2));
if (!passed) process.exitCode = 1;
