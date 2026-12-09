import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import type { ModelResponse } from "../core/model/contracts.js";
import type { RestaurantIntentDraft } from "../domains/restaurant/contracts.js";
import { applyRestaurantIntentPatch } from "../domains/restaurant/intent-state.js";
import { RestaurantSemanticInterpreter } from "../domains/restaurant/semantic-interpreter.js";
import { restaurantEventForMessage } from "./restaurant-message-handler.js";

const archive = new URL("../../.eval-artifacts/3c-unified-20261117/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, archive), "utf8");
const spotcheck = "round-28-deepseek-date-spotcheck/";
const sha256 = (body: string) => createHash("sha256").update(body).digest("hex");

type DateCase = { id: string; message: string; expectedDate: string | null; expectedTime: string };
type Recorded = DateCase & { raw: string[]; model: { attempts: Array<Omit<ModelResponse, "outputText">> } };

test("Round 28 replays all ten frozen DeepSeek responses through the current semantic entry", async t => {
  const inputs = read(spotcheck + "inputs.json");
  const observations = read(spotcheck + "observations.jsonl");
  const { files } = JSON.parse(read(spotcheck + "artifact-sha256.json")) as { files: Record<string, string> };
  assert.equal(sha256(inputs), files["inputs.json"]);
  assert.equal(sha256(observations), files["observations.jsonl"]);
  const { cases, referenceTime, draft } = JSON.parse(inputs) as { cases: DateCase[]; referenceTime: string; draft: RestaurantIntentDraft };
  const recorded = observations.trimEnd().split("\n").map(line => JSON.parse(line) as Recorded);
  assert.equal(cases.length, 10);
  assert.deepEqual(recorded.map(item => item.id), cases.map(item => item.id));

  for (const [index, row] of cases.entries()) await t.test(row.id, async () => {
    const observation = recorded[index]!;
    assert.deepEqual([observation.message, observation.expectedDate, observation.expectedTime], [row.message, row.expectedDate, row.expectedTime]);
    assert.equal(observation.raw.length, 1);
    assert.equal(observation.model.attempts.length, 1);
    const proposal = JSON.parse(observation.raw[0]!);
    assert.equal(proposal.schemaVersion, "4");
    // Only add the current transport envelope. The captured date/time facts
    // are passed byte-for-byte semantically into the current decoder/compiler.
    const outputText = JSON.stringify({ ...proposal, schemaVersion: "5", scope: "IN_SCOPE", scopeReason: null });
    let calls = 0;
    const interpreter = new RestaurantSemanticInterpreter({
      async complete() {
        assert.equal(++calls, 1, "replay must not retry a recorded response");
        return { ...observation.model.attempts[0]!, outputText };
      },
    });
    const event = await restaurantEventForMessage(interpreter, {
      taskId: row.id, message: row.message, referenceTime, timezone: draft.timezone, currentDraft: draft,
    });
    assert.equal(calls, 1);
    if (row.expectedDate === null) {
      // Frozen acceptance permits an omitted date as well as clarification.
      if (event.type === "SEMANTIC_PROPOSAL_COMPILED")
        assert.equal(applyRestaurantIntentPatch(draft, event.patch).date, undefined);
      else assert.equal(event.type, "SEMANTIC_CONFLICT_RECORDED");
      return;
    }
    assert.equal(event.type, "SEMANTIC_PROPOSAL_COMPILED");
    if (event.type !== "SEMANTIC_PROPOSAL_COMPILED") return;
    const result = applyRestaurantIntentPatch(draft, event.patch);
    assert.deepEqual([result.date, result.timeWindow?.earliest, result.timeWindow?.latest],
      [row.expectedDate, row.expectedTime, row.expectedTime]);
    if (row.id === "D04") assert.deepEqual(result.temporalResolution?.date, {
      expression: "下周五", resolvedDate: "2026-12-04", basis: "RELATIVE_OFFSET_DAYS:10",
    });
  });
});
