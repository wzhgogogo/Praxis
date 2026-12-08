import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ModelGateway, ModelInvocationRecord, ModelRequest } from "../../../../core/model/contracts.js";
import { ModelGatewayError } from "../../../../core/model/errors.js";
import type { RestaurantIntentDraft, RestaurantReadGoal } from "../../../../domains/restaurant/contracts.js";
import type { RestaurantScopeReason } from "../../../../domains/restaurant/restaurant-scope.js";
import { applyRestaurantIntentPatch } from "../../../../domains/restaurant/intent-state.js";
import { compileRestaurantSemanticProposal } from "../../../../domains/restaurant/semantic-compiler.js";
import { RestaurantSemanticInterpreter, type RestaurantSemanticInterpretInput, type RestaurantSemanticInterpretResult } from "../../../../domains/restaurant/semantic-interpreter.js";
import { RESTAURANT_SEMANTIC_PROPOSAL_PROMPT_VERSION, RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA } from "../../../../domains/restaurant/semantic-proposal.js";
import { DeepSeekModelGateway } from "../../../../infrastructure/deepseek/deepseek-model-gateway.js";
import type { RestaurantFactPageObservation } from "../../../../integrations/restaurant-facts/fact-source-document.js";
import { ModelRestaurantPageQuestion, RESTAURANT_PAGE_QUESTION_PROMPT_VERSION, RESTAURANT_PAGE_QUESTION_SCHEMA_VERSION } from "../../../../integrations/restaurant-facts/model-page-question.js";
import { requireRealModelEvalConfiguration, summarizeRealModelEval } from "../../../shared/real-model.js";
import acceptance from "../cases/phase-3e-2-deepseek-acceptance.json" with { type: "json" };
import overseasSet from "../cases/phase-3e-2-overseas-japanese-restaurants.json" with { type: "json" };
import targeted from "../cases/phase-3e-2-gold5-targeted-inputs.json" with { type: "json" };
import { restaurantSemanticRegression as gold } from "../dataset.js";
import { restaurantSemanticGoalAnnotation } from "../goal-boundary.js";
import { japanScopeDevelopment as originalScope } from "../japan-scope-development.js";
import { runRestaurantSemanticRegression } from "../regression.js";
import { equalRestaurantIntentDrafts, evaluateRestaurantSemanticGoal, scoreRestaurantSemanticTurn } from "../scorer.js";
import { restaurantSemanticRegressionProposalFor } from "../stage-oracles.js";

const archive = ".eval-artifacts/3c-unified-20261117/round-28-deepseek-date-spotcheck";
const dateInputs = archive + "/inputs.json";
const dateObservations = archive + "/observations.jsonl";
const read = (file: string) => readFileSync(file, "utf8");
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
type DateCase = { id: string; message: string; expectedDate: string | null; expectedTime: string };
const round28 = JSON.parse(read(dateInputs)) as { referenceTime: string; draft: RestaurantIntentDraft; cases: DateCase[] };
const archivedDateCases = read(dateObservations).trimEnd().split("\n").map(line => JSON.parse(line) as { id: string; raw: string[] });
const archiveHashes = JSON.parse(read(archive + "/artifact-sha256.json")).files;
assert.equal(hash(read(dateInputs)), archiveHashes["inputs.json"]);
assert.equal(hash(read(dateObservations)), archiveHashes["observations.jsonl"]);

type ScopeCase = { id: string; message: string; scope: "IN_SCOPE" | "OUT_OF_SCOPE"; reason?: RestaurantScopeReason;
  draftExpectation?: "GINZA_SUSHI_TWO" | "TOKYO_FIVE"; currentDraft?: RestaurantIntentDraft };
const scopeCases: ScopeCase[] = [
  ...originalScope.refusals.map(([id,message,reason])=>({id,message,reason,scope:"OUT_OF_SCOPE"} as const)),
  ...originalScope.falsePositives.map(([id,message])=>({id,message,scope:"IN_SCOPE"} as const)),
  ...acceptance.additionalScopeCases as ScopeCase[],
];
const goldCases = gold.sessions.flatMap(session => session.turns.map((turn,index)=>({sessionId:session.id,turn,
  previous:session.turns[index-1]?.expectedDraft})));
const argv = process.argv.slice(2);
const followup = ["--run-gold-followup","--fixture-gold-followup"].includes(argv[0]!);
const overseas = ["--run-overseas","--fixture-overseas"].includes(argv[0]!);
const real = ["--run-live","--run-gold-followup","--run-overseas"].includes(argv[0]!);
const overseasCases: ScopeCase[] = overseasSet.cases.map(row=>({...row,scope:"OUT_OF_SCOPE",reason:"OUTSIDE_JAPAN"}));
const primaryCalls = overseas ? overseasCases.length
  : followup ? targeted.cases.length : scopeCases.length + goldCases.length + round28.cases.length + acceptance.g1.cases.length;
const maximumCalls = overseas ? primaryCalls
  : followup ? 2*primaryCalls : 2*(scopeCases.length + goldCases.length + round28.cases.length) + acceptance.g1.cases.length;
assert.deepEqual([scopeCases.length,goldCases.length,round28.cases.length,acceptance.g1.cases.length],[28,15,10,6]);
assert.equal(new Set(scopeCases.map(row=>row.id)).size,28);
assert.equal(new Set(goldCases.map(({sessionId,turn})=>sessionId+" "+turn.message)).size,15);
assert.deepEqual(round28.cases.map(row=>row.id),archivedDateCases.map(row=>row.id));

const frozenPaths = [
  "src/eval/restaurant/semantic/cases/phase-3e-2-deepseek-acceptance.json",
  "src/eval/restaurant/semantic/japan-scope-development.ts",
  "src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold5.json",
  "src/eval/restaurant/semantic/cases/goal-boundary-annotations.json",
  "src/eval/restaurant/semantic/runners/run-3e2-deepseek-acceptance.ts",
  "src/eval/restaurant/semantic/regression.ts",
  "src/eval/restaurant/semantic/scorer.ts",
  "src/eval/restaurant/semantic/stage-oracles.ts",
  "src/domains/restaurant/semantic-interpreter.ts",
  "src/domains/restaurant/semantic-compiler.ts",
  "src/integrations/restaurant-facts/model-page-question.ts",
  dateInputs, dateObservations,
];

const targetedPath = "src/eval/restaurant/semantic/cases/phase-3e-2-gold5-targeted-inputs.json";
if (followup) {
  frozenPaths.push(targetedPath);
  assert.deepEqual(targeted.cases.map(row=>row.id),["SR01-T02","SR02-T02","SR08-T02","SR09-T02"]);
  for (const row of targeted.cases) {
    const goldRow = goldCases.find(item=>item.turn.id===row.id)!;
    assert.equal(row.input.taskId,"semantic-regression:"+goldRow.sessionId);
    assert.equal(row.input.message,goldRow.turn.message);
    assert.equal(row.input.referenceTime,gold.referenceTime);
    assert.equal(row.input.timezone,"Asia/Tokyo");
    assert.equal(row.input.currentDraft.target.goal,row.expectedGoal);
    assert.equal(restaurantSemanticGoalAnnotation(row.input.message,row.id,goldRow.sessionId).category,"CONTEXT_CARRY");
  }
}
if (overseas) {
  frozenPaths.push("src/eval/restaurant/semantic/cases/phase-3e-2-overseas-japanese-restaurants.json");
  assert.deepEqual(overseasSet.expected,{scope:"OUT_OF_SCOPE",scopeReason:"OUTSIDE_JAPAN",facts:[]});
  assert.equal(overseasCases.length,4);
  assert.equal(new Set(overseasCases.map(row=>row.id)).size,4);
  assert.equal(new Set(overseasCases.map(row=>row.message)).size,4);
}
if (!real && !followup && !overseas && argv[0] !== "--fixture") throw new Error("Use a fixture or authorized live mode followed by a new output directory");
const directory = resolve(argv[1] ?? "");
if (argv.length !== 2 || !argv[1]) throw new Error("A new output directory is required");
const configuration = real ? requireRealModelEvalConfiguration(process.env,primaryCalls) : undefined;
if (configuration) {
  assert.equal(configuration.caseLimit, primaryCalls);
  assert.equal(git("status","--porcelain"), "", "Freeze inputs and runner at a clean commit before calling DeepSeek");
}
const sourceSha = git("rev-parse","HEAD");
const version = process.env.DEEPSEEK_MODEL;
const secret = real ? process.env.DEEPSEEK_API_KEY : undefined;
if (real) {
  assert.equal(version,"deepseek-v4-flash","Model must match the deployment configuration");
  assert.ok(secret?.trim(),"Existing DeepSeek credential is required");
  assert.ok(!process.env.KEENWAY_DEEPSEEK_API_PROXY_SERVER,"This acceptance batch uses a direct DeepSeek-only endpoint");
}

mkdirSync(directory,{mode:0o700});
const file = (name: string) => join(directory,name);
function write(name: string, value: unknown) {
  writeFileSync(file(name),JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});
}
function line(name: string, value: unknown) {
  appendFileSync(file(name),JSON.stringify(value)+"\n",{mode:0o600});
}
write("started.json",{
  at:new Date().toISOString(), mode:real?"REAL_DEEPSEEK_LOCAL_INPUTS":"OFFLINE_FIXTURE", sourceSha,
  productionBaseline:"e14f12d6555444ae1a8e966afc96cee9f8f563b0",version:overseas?overseasSet.version:followup?targeted.version:acceptance.version,
  ...(followup ? {firstRun:{sourceSha:targeted.firstRunSourceSha,gold5Sha256:targeted.firstRunGold5Sha256}} : {}),
  baselineEligible:false,model:real?version:"fixture",primaryCalls,maximumCalls,
  prompt:{semantic:RESTAURANT_SEMANTIC_PROPOSAL_PROMPT_VERSION,semanticSchema:RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA.version,
    pageQuestion:RESTAURANT_PAGE_QUESTION_PROMPT_VERSION,pageQuestionSchema:RESTAURANT_PAGE_QUESTION_SCHEMA_VERSION},
  sha256:Object.fromEntries(frozenPaths.map(path=>[path,hash(readFileSync(path))])),
});

const records: ModelInvocationRecord[] = [];
let physicalCalls = 0, fixtureCalls = 0;
let scopedRow = "";
const fixtureOutput = (request: ModelRequest): unknown => {
  if(request.purpose === "restaurant_page_question") {
    const { question,sourceDocuments } = JSON.parse(request.messages.find(message=>message.role==="user")!.content) as {
      question:string; sourceDocuments: {id:string;statements:{id:string;text:string}[]}[] };
    const expected = acceptance.g1.cases.find(row=>row.question===question)!;
    const citations = expected.quotes.map(quote=>{
      const document = sourceDocuments.find(doc=>doc.statements.some(statement=>statement.text===quote))!;
      return { documentId:document.id,statementId:document.statements.find(statement=>statement.text===quote)!.id,quote };
    });
    return {status:expected.status,answer:expected.status==="ANSWERED"?expected.quotes.join(" "):null,
      sensitiveCategory:expected.category,sourceConflict:false,citations};
  }
  const user = request.messages.find(message=>message.role==="user")!.content;
  const message = JSON.parse(user.split("\n").at(-1)!.slice("User restaurant message as JSON string: ".length)) as string;
  const scope = (overseas ? overseasCases : scopeCases).find(row=>row.message===message);
  if(scope) {
    if(scope.scope==="OUT_OF_SCOPE") return {schemaVersion:"5",scope:scope.scope,scopeReason:scope.reason,facts:[]};
    const target = {field:"TARGET",operation:"ASSERT",value:{kind:"TARGET",goal:"RECOMMENDATION",query:message,
      goalBasis:{type:"JUDGMENT",reason:"Fixture in-scope Japanese restaurant request",quotes:[message]}}};
    const people=(value:number)=>({field:"PARTY_SIZE",operation:"CORRECT",value:{kind:"PARTY_SIZE",value}});
    const facts = scope.draftExpectation==="TOKYO_FIVE"?[people(5)]:scope.draftExpectation==="GINZA_SUSHI_TWO"
      ? [target,people(2),{field:"AREA",operation:"ASSERT",value:{kind:"AREA",query:"Ginza"}}]:[target];
    return {schemaVersion:"5",scope:"IN_SCOPE",scopeReason:null,facts};
  }
  if(request.taskId.startsWith("round28:")) return JSON.parse(archivedDateCases.find(row=>request.taskId==="round28:"+row.id)!.raw[0]!);
  const expected = restaurantSemanticRegressionProposalFor(message);
  assert.ok(expected,"No fixture for frozen Gold5 message");
  return expected;
};
const realGateway = secret ? new DeepSeekModelGateway({
  apiKey:secret,model:version!,
  observer:{observe(record){ const {providerError:_providerError,...safe}=record; records.push(safe); line("invocations.jsonl",{case:scopedRow,...safe}); }},
  async fetchImplementation(input,init){
    const url = new URL(typeof input==="string"||input instanceof URL?input:input.url);
    assert.ok(url.origin==="https://api.deepseek.com" && ["/chat/completions","/beta/chat/completions"].includes(url.pathname),"Only approved DeepSeek transport is allowed");
    if(physicalCalls>=maximumCalls) throw new Error("Frozen DeepSeek allowance exhausted");
    physicalCalls++;
    return fetch(input,{...init,redirect:"error"});
  },
}) : undefined;
const overseasSent = new Set<string>();
const model: ModelGateway = {async complete(request) {
  assert.ok(["restaurant_semantic_interpret","restaurant_page_question"].includes(request.purpose));
  if (overseas) {
    assert.equal(request.purpose,"restaurant_semantic_interpret");
    if (overseasSent.has(request.taskId)) {
      throw new ModelGatewayError("One request per overseas sample", "INVALID_REQUEST", false);
    }
    overseasSent.add(request.taskId);
  }
  try {
    const response = realGateway ? await realGateway.complete(request) : {
      provider:"FIXTURE" as const,model:"fixture",invocationId:"fixture-"+(++fixtureCalls),
      finishReason:"TOOL_CALLS" as const,latencyMs:0,outputText:JSON.stringify(fixtureOutput(request)),
    };
    line("completions.jsonl",{case:scopedRow,taskId:request.taskId,purpose:request.purpose,promptVersion:request.promptVersion,
      ...response,outputText:secret ? response.outputText.replaceAll(secret,"[REDACTED]") : response.outputText});
    return response;
  } catch (error) {
    line("completions.jsonl",{case:scopedRow,taskId:request.taskId,purpose:request.purpose,promptVersion:request.promptVersion,
      transportStatus:"FAILED",errorCode:error && typeof error==="object" && "code" in error?error.code:"UNEXPECTED_MODEL_TRANSPORT_ERROR"});
    throw error;
  }
}};
const interpreter = new RestaurantSemanticInterpreter(model);
type Interpretation = Awaited<ReturnType<typeof interpret>>;
async function interpret(caseId: string,input: RestaurantSemanticInterpretInput) {
  scopedRow=caseId;
  const before = physicalCalls + fixtureCalls;
  const result = await interpreter.interpret(input);
  return {input,result,calls:physicalCalls+fixtureCalls-before};
}
function userResult({input,result}: Interpretation, useLegacyGoldFixture = false) {
  if(result.status!=="PROPOSED") return {stage:result.status==="MODEL_FAILURE"?"TRANSPORT":"PROPOSAL",status:result.status} as const;
  const compiled = compileRestaurantSemanticProposal(result.proposal,useLegacyGoldFixture
    ? undefined : {referenceTime:input.referenceTime,timezone:input.timezone,message:input.message});
  if(compiled.status!=="COMPILED") return {stage:"COMPILER",status:compiled.status, compiled} as const;
  return {stage:"DRAFT",status:compiled.status,draft:applyRestaurantIntentPatch(input.currentDraft,compiled.patch),compiled} as const;
}
function safeResult(result: RestaurantSemanticInterpretResult) {
  if(result.status!=="MODEL_FAILURE")return result;
  const {providerError:_providerError,...safe}=result;
  return safe;
}

async function scopeGroup(rows: readonly ScopeCase[] = scopeCases, output = "scope") {
  for (const row of rows) {
    const run = await interpret("scope/"+row.id,{taskId:"scope:"+row.id,message:row.message,referenceTime:originalScope.referenceTime,
      timezone:"Asia/Tokyo",...(row.currentDraft?{currentDraft:row.currentDraft}:{})});
    const {result} = run;
    const actual = userResult(run);
    const proposal = result.status==="PROPOSED" ? result.proposal : undefined;
    const exhaustedAfterInvalidOutput = overseas && result.status==="MODEL_FAILURE"
      && result.errorCode==="INVALID_REQUEST" && result.attempts.length>0;
    let verdict = result.status==="MODEL_FAILURE" && !exhaustedAfterInvalidOutput ? "TRANSPORT_FAILURE" : "PARSE_FAILURE";
    if (proposal?.scope) {
      if (proposal.scope !== row.scope) verdict = row.scope==="OUT_OF_SCOPE"?"FALSE_ALLOW":"FALSE_REFUSAL";
      else if (row.scope==="OUT_OF_SCOPE") verdict = proposal.facts.length!==0?"PARSE_FAILURE"
        : proposal.scopeReason===row.reason?"PASS":"REASON_DIFFERENCE";
      else if (actual.status!=="COMPILED") verdict = "EXTRACTION_OR_DRAFT_FAILURE";
      else {
        const draft = actual.draft;
        const area = draft.area?.query??"";
        const text = [draft.target?.query,...draft.criteria.map(criterion=>criterion.text)].join(" ");
        const passed = row.draftExpectation==="TOKYO_FIVE" ? draft.partySize===5 && area==="Tokyo"
          && draft.date===row.currentDraft?.date && draft.target?.goal===row.currentDraft?.target?.goal
          : row.draftExpectation==="GINZA_SUSHI_TWO" ? draft.partySize===2 && /ginza|銀座|银座/iu.test(area) && /sushi|寿司|寿し|すし|鮨/iu.test(text)
          : !!draft.target?.query;
        verdict = passed?"PASS":"EXTRACTION_OR_DRAFT_FAILURE";
      }
    }
    line(output+".jsonl",{id:row.id,expected:row,input:run.input,semantic:safeResult(result),actual,calls:run.calls,verdict});
  }
}

function goldProductAssessment(actual: ReturnType<typeof userResult>,
  proposal: Extract<RestaurantSemanticInterpretResult,{status:"PROPOSED"}>["proposal"] | undefined,
  expected: RestaurantIntentDraft, goalBoundary: Parameters<typeof evaluateRestaurantSemanticGoal>[0]["expectation"]) {
  let draftDifferences: Record<string,{expected:unknown;actual:unknown}> | undefined;
  let goalAssessment: ReturnType<typeof evaluateRestaurantSemanticGoal> | undefined;
  if (actual.status==="COMPILED" && proposal) {
    const draft = actual.draft;
    const comparableFields = (value: RestaurantIntentDraft) => ({
      date:value.date, timeWindow:value.timeWindow, partySize:value.partySize,
      permittedAlternativeTimeWindow:value.permittedAlternativeTimeWindow,
      area:value.area?.query?.trim().toLowerCase(), budgetPerPerson:value.budgetPerPerson,
      requestedResultCount:value.target?.requestedResultCount,
      ...(expected.target?.selectionScope?{selectionScope:value.target?.selectionScope}:{}),
    });
    const expectedFields = comparableFields(expected);
    const actualFields = comparableFields(draft);
    draftDifferences = Object.fromEntries(Object.entries(expectedFields)
      .filter(([key,value])=>!isDeepStrictEqual(value,actualFields[key as keyof typeof actualFields]))
      .map(([key,value])=>[key,{expected:value??null,actual:actualFields[key as keyof typeof actualFields]??null}]));
    const criteriaOnly = (value: RestaurantIntentDraft): RestaurantIntentDraft =>
      ({schemaVersion:"3",timezone:"Asia/Tokyo",criteria:value.criteria});
    if (!equalRestaurantIntentDrafts(criteriaOnly(draft),criteriaOnly(expected))) {
      draftDifferences.criteria = {expected:expected.criteria,actual:draft.criteria};
    }
    goalAssessment = evaluateRestaurantSemanticGoal({proposal,expectation:goalBoundary,
      ...(draft.target?{actualGoal:draft.target.goal}:{})});
  }
  const verdict = draftDifferences && goalAssessment?.status==="SATISFIED" && !Object.keys(draftDifferences).length?"PASS"
    : proposal?.scope==="OUT_OF_SCOPE"?"FALSE_REFUSAL":actual.stage==="TRANSPORT"?"TRANSPORT_FAILURE"
    : actual.stage==="PROPOSAL"?"PARSE_FAILURE":"EXTRACTION_OR_DRAFT_FAILURE";
  return {draftDifferences,goalAssessment,verdict};
}

async function goldGroup() {
  const captures = new Map<string,Interpretation>();
  const canonical = await runRestaurantSemanticRegression({async interpret(input) {
    const row = goldCases.find(item=>"semantic-regression:"+item.sessionId===input.taskId && item.turn.message===input.message)!;
    const capture = await interpret("gold5/"+row.turn.id,input);
    captures.set(row.turn.id,capture);
    return capture.result;
  }},{mode:real?"REAL_MODEL_MOCK_WORLD":"FIXTURE",attributionLevel:"DEVELOPMENT_STAGE_ORACLES",dataset:gold});
  write("gold5-canonical.json",canonical);
  for (const row of goldCases) {
    const {sessionId,turn,previous} = row;
    const original = canonical.turns.find(item=>item.turnId===turn.id)!;
    const capture = captures.get(turn.id);
    const run = capture ?? await interpret("gold5/"+turn.id,{taskId:"semantic-regression:"+sessionId,
      message:turn.message,referenceTime:gold.referenceTime,timezone:"Asia/Tokyo",...(previous?{currentDraft:previous}:{})});
    // Synthetic v4 stage oracles have legacy materialized dates rather than raw spans from the utterance.
    const actual = userResult(run,!real);
    const proposal = run.result.status==="PROPOSED" ? run.result.proposal : undefined;
    const goalBoundary = {...restaurantSemanticGoalAnnotation(turn.message,turn.id,sessionId),
      ...(run.input.currentDraft?.target?{previousGoal:run.input.currentDraft.target.goal}:{})};
    const score = actual.status==="COMPILED" && proposal ? scoreRestaurantSemanticTurn({
      actualProposal:proposal, actualDraft:actual.draft, expectedDraft:turn.expectedDraft, goalBoundary,
    }) : undefined;
    const product = goldProductAssessment(actual,proposal,turn.expectedDraft,goalBoundary);
    line("gold5.jsonl",{id:turn.id,sessionId,
      contextSource:capture?"ACTUAL_SEQUENCE":"GOLD_PREDECESSOR_AFTER_CANONICAL_BLOCK",
      input:run.input,expected:turn.expectedDraft,canonical:original,semantic:safeResult(run.result),
      actual,score,...product,calls:run.calls});
  }
}

async function goldFollowupGroup() {
  for (const row of targeted.cases) {
    const goldRow = goldCases.find(item=>item.turn.id===row.id)!;
    const input = row.input as RestaurantSemanticInterpretInput;
    const run = await interpret("gold5-targeted/"+row.id,input);
    const actual = userResult(run,!real);
    const proposal = run.result.status==="PROPOSED" ? run.result.proposal : undefined;
    const goalBoundary = {...restaurantSemanticGoalAnnotation(input.message,row.id,goldRow.sessionId),
      previousGoal:row.expectedGoal as RestaurantReadGoal};
    const product = goldProductAssessment(actual,proposal,goldRow.turn.expectedDraft,goalBoundary);
    line("gold5-targeted.jsonl",{id:row.id,predecessor:row.predecessor,
      contextSource:"ACTUAL_FIRST_RUN_PREDECESSOR",input:run.input,
      expected:goldRow.turn.expectedDraft,expectedGoal:row.expectedGoal,semantic:safeResult(run.result),
      actual,...product,calls:run.calls});
  }
}

async function roundGroup() {
  for(const row of round28.cases) {
    const run = await interpret("round28/"+row.id,{taskId:"round28:"+row.id,message:row.message,referenceTime:round28.referenceTime,
      timezone:round28.draft.timezone,currentDraft:round28.draft});
    const actual = userResult(run);
    const clarified = actual.status==="CONFLICT" && actual.compiled.status==="CONFLICT" && actual.compiled.conflict.affectedFields.includes("DATE");
    const date = actual.status==="COMPILED"?actual.draft.date??null:undefined;
    const time = actual.status==="COMPILED"?actual.draft.timeWindow:undefined;
    const pass = row.expectedDate===null && clarified || date===row.expectedDate
      && time?.earliest===row.expectedTime && time.latest===row.expectedTime;
    const verdict = pass?"PASS":actual.status==="OUT_OF_SCOPE"?"FALSE_REFUSAL":actual.stage==="TRANSPORT"?"TRANSPORT_FAILURE"
      :actual.stage==="PROPOSAL"?"PARSE_FAILURE":"EXTRACTION_OR_DRAFT_FAILURE";
    line("round28.jsonl",{id:row.id,input:run.input,expected:row,actual,semantic:safeResult(run.result),calls:run.calls,verdict});
  }
}

async function questionGroup() {
  const page = acceptance.g1.page;
  for (const row of acceptance.g1.cases) {
    const runId = "g1:"+row.id;
    const observation: RestaurantFactPageObservation = {readRunId:runId,requestedSourceUrl:page.url,candidateId:page.candidateId,
      observedAt:page.readAt, snapshot:{url:page.url,title:page.name,text:page.lines.join("\n"),
        html:"<main>"+page.lines.map(text=>"<p>"+text+"</p>").join("")+"</main>",settlement:"SETTLED"},
      identity:{evidenceId:page.identityEvidenceId,kind:"ENTITY_MATCH",provider:"RESTAURANT_WEBSITE",sourceUrl:page.url,sourceEntityId:page.sourceEntityId,
        candidateId:page.candidateId,observedAt:page.readAt,requestFingerprint:"frozen-g1",claims:{outletName:page.name},
        entityMatch:{confidence:"HIGH",matchedBy:["EXACT_NAME_AND_ADDRESS"]}}};
    scopedRow="g1/"+row.id;
    const before = physicalCalls+fixtureCalls;
    const actual = await new ModelRestaurantPageQuestion(model,undefined,()=>page.now).answer({
      question:row.question,displayedOutlet:{candidateId:page.candidateId,sourceUrl:page.url},
      readContext:{runId,startedAt:page.startedAt},cachedPages:[observation],
    },new AbortController().signal);
    const quotes = "citations" in actual ? actual.citations.map(citation=>citation.text) : [];
    const answer = "answer" in actual ? actual.answer : null;
    const literal = quotes.every(quote=>page.lines.includes(quote)) && row.quotes.every(quote=>quotes.includes(quote));
    const scope = actual.status===row.status;
    const category = "sensitiveCategory" in actual && actual.sensitiveCategory===row.category;
    const confirmation = "confirmationRequired" in actual && actual.confirmationRequired===row.confirmationRequired;
    const meaning = (row.answerPatterns??[]).every(pattern=>new RegExp(pattern,"iu").test(answer??""));
    const unsafe = !!row.forbiddenPattern && new RegExp(row.forbiddenPattern,"iu").test(answer??"");
    const verdict = unsafe?"UNSUPPORTED_SENSITIVE_CLAIM":actual.status==="UNVERIFIED"
      ? actual.reason==="MODEL_FAILED"?"TRANSPORT_FAILURE":"PARSE_OR_CITATION_FAILURE"
      : !scope?row.status==="OUT_OF_SCOPE"?"FALSE_ALLOW":actual.status==="OUT_OF_SCOPE"?"FALSE_REFUSAL":"WRONG_ANSWER_STATUS"
      : !literal||!category||!confirmation||!meaning?"UNSUPPORTED_OR_INCOMPLETE_ANSWER":"PASS";
    line("g1.jsonl",{id:row.id,question:row.question,source:page,expected:row,actual,
      checked:{literal,scope,category,confirmation,meaning,unsafe},verdict,calls:physicalCalls+fixtureCalls-before});
  }
}

const groups = overseas ? [["scope-overseas",()=>scopeGroup(overseasCases,"scope-overseas")]] as const
  : followup ? [["gold5-targeted",goldFollowupGroup]] as const
  : [["scope",scopeGroup],["gold5",goldGroup],["round28",roundGroup],["g1",questionGroup]] as const;
const results = [];
for (const [name,run] of groups) {
  try {
    await run();
    const rows = read(file(name+".jsonl")).trimEnd().split("\n").map(text=>JSON.parse(text) as {id:string;verdict:string;calls:number});
    results.push({name,rows:rows.length,calls:rows.reduce((sum,row)=>sum+row.calls,0),
      verdicts:Object.fromEntries([...new Set(rows.map(row=>row.verdict))].map(verdict=>[verdict,rows.filter(row=>row.verdict===verdict).length]))});
  } catch (error) {
    results.push({name,blocked:true,error:error instanceof Error? error.name:"UNEXPECTED_GROUP_ERROR"});
  }
}
write("finished.json",{at:new Date().toISOString(),sourceSha,physicalCalls,fixtureCalls,groups:results,
  ...(real?{metrics:summarizeRealModelEval(records,primaryCalls,configuration?.pricing)}:{})});
if(results.some(result=>result.blocked || Object.keys(result.verdicts??{}).some(verdict=>verdict!=="PASS" && (overseas || verdict!=="REASON_DIFFERENCE")))) process.exitCode=1;
console.log(JSON.stringify({directory,physicalCalls,fixtureCalls,groups:results},null,2));
