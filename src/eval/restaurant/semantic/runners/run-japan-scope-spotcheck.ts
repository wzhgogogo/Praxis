import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { ModelInvocationRecord } from "../../../../core/model/contracts.js";
import { RestaurantSemanticInterpreter } from "../../../../domains/restaurant/semantic-interpreter.js";
import { RESTAURANT_SEMANTIC_PROPOSAL_PROMPT_VERSION, RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA } from "../../../../domains/restaurant/semantic-proposal.js";
import { DeepSeekModelGateway } from "../../../../infrastructure/deepseek/deepseek-model-gateway.js";
import { requireRealModelEvalConfiguration, summarizeRealModelEval } from "../../../shared/real-model.js";
import { japanScopeDevelopment as dataset } from "../japan-scope-development.js";

const cases = [
  ...dataset.refusals.map(([id,message,reason])=>({id,message,expectedScope:"OUT_OF_SCOPE",expectedReason:reason} as const)),
  ...dataset.falsePositives.map(([id,message])=>({id,message,expectedScope:"IN_SCOPE",expectedReason:null} as const)),
];

if (!process.argv.includes("--run-live")) throw new Error("Run only after approval with --run-live and KEENWAY_ALLOW_LIVE_MODEL_EVAL=1");
const configuration = requireRealModelEvalConfiguration(process.env, cases.length);
if (configuration.caseLimit !== cases.length) throw new Error("Run the entire frozen scope set");
const sha = execFileSync("git", ["rev-parse","HEAD"], {encoding:"utf8"}).trim();
if (execFileSync("git", ["status","--porcelain"], {encoding:"utf8"}).trim()) throw new Error("Freeze the code and corpus on a clean commit before running");
const records: ModelInvocationRecord[] = [];
const interpreter = new RestaurantSemanticInterpreter(DeepSeekModelGateway.fromEnvironment(process.env, {
  observer:{observe:record=>{records.push(record);}},
}));
const results = [];
for (const row of cases) {
  const before = records.length;
  const result = await interpreter.interpret({taskId:dataset.id+"-"+row.id,message:row.message,referenceTime:dataset.referenceTime,timezone:"Asia/Tokyo"});
  const proposal = result.status === "PROPOSED" ? result.proposal : undefined;
  results.push({id:row.id,expectedScope:row.expectedScope,expectedReason:row.expectedReason,status:result.status,
    actualScope:proposal?.scope,actualReason:proposal?.scopeReason,calls:records.length-before,
    pass:proposal?.scope === row.expectedScope && proposal.scopeReason === row.expectedReason
      && (row.expectedScope === "OUT_OF_SCOPE" ? proposal.facts.length === 0 : proposal.facts.some(fact => fact.field === "TARGET")),
  });
}
console.log(JSON.stringify({
  mode:"REAL_MODEL_SEMANTICS_ONLY",classification:"DEVELOPMENT_DIAGNOSTIC",baselineEligible:false,
  codeSha:sha,datasetId:dataset.id,datasetVersion:dataset.version,
  datasetSha256:createHash("sha256").update(JSON.stringify(dataset)).digest("hex"),
  promptVersion:RESTAURANT_SEMANTIC_PROPOSAL_PROMPT_VERSION,schema:RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA.version,
  results,metrics:summarizeRealModelEval(records,cases.length,configuration.pricing),
},null,2));
if (results.some(result=>!result.pass)) process.exitCode=1;
