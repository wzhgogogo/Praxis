import assert from 'node:assert/strict';
import test from 'node:test';
import {ModelDiscoveryRetrievalPlanner,DISCOVERY_RETRIEVAL_PROMPT_VERSION} from './discovery-retrieval-planner.js';
import type {ModelRequest} from '../../core/model/contracts.js';
const input={taskId:'fixture',intent:{timezone:'Asia/Tokyo' as const,area:{query:'Fixture District'},criteria:[{text:'local food',polarity:'POSITIVE' as const,strength:'HARD' as const}]},locationName:'Fixture District',attemptedRetrievals:[],rewrites:0,timeoutMs:1234};
test('retrieval model uses a versioned strict proposal and shared budget including failures',async()=>{
 const requests:ModelRequest[]=[];const budget={totalModelCalls:0,maxModelCalls:1};
 const planner=new ModelDiscoveryRetrievalPlanner({complete:async r=>{requests.push(r);throw Object.assign(Error('provider rejected'),{code:'PROVIDER_REJECTED'});}},budget);
 await assert.rejects(planner.decide(input),{code:'PROVIDER_REJECTED'});assert.equal(budget.totalModelCalls,1);
 await assert.rejects(planner.decide(input),{code:'BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED'});assert.equal(requests.length,1);
 assert.equal(requests[0]!.promptVersion,DISCOVERY_RETRIEVAL_PROMPT_VERSION);assert.equal(requests[0]!.outputSchema.version,'3');assert.equal(requests[0]!.timeoutMs,1234);
 await assert.rejects(planner.decide({...input,timeoutMs:0}),{code:'BROWSER_TIMEOUT'});
});
test('an invalid model keyword returns a rejected bounded result; no synthetic synonym repair',async()=>{
 const planner=new ModelDiscoveryRetrievalPlanner({complete:async()=>({invocationId:'fixture',provider:'FIXTURE',model:'script',outputText:JSON.stringify({choice:'KEYWORD',keyword:'Fixture 2',criterionRef:'criterion:0',generalRef:'',categoryUrl:'',reason:'Bad proposal'}),finishReason:'STOP',latencyMs:0})});
 const result=await planner.decide(input);assert.equal(result.accepted,false);assert.equal(result.keyword,undefined);assert.equal(result.rejectionReason,'INVALID_KEYWORD');
});
test('open requests reach the shared planner and permit an explicit general retrieval', async () => {
 const requests: ModelRequest[] = [];
 const planner = new ModelDiscoveryRetrievalPlanner({complete: async request => {
   requests.push(request);
   return { invocationId: 'general', provider: 'FIXTURE', model: 'script', finishReason: 'STOP', latencyMs: 0,
     outputText: JSON.stringify({choice:'GENERAL', keyword:'', criterionRef:'', generalRef:'', categoryUrl:'', reason:'Choose a general list'}) };
 }});
 const topic = 'dinner';
 const criterion = {text:'chain restaurants', polarity:'NEGATIVE' as const, strength:'HARD' as const};
 const result = await planner.decide({...input, intent:{...input.intent, target:{goal:'RECOMMENDATION', query: topic}, criteria:[criterion]}});
 assert.equal(result.accepted, true);
 assert.equal(result.keyword, undefined);
 assert.equal(requests.length, 1);
 const message = JSON.parse(requests[0]!.messages.at(-1)!.content);
 assert.equal(message.topic, topic);
 assert.deepEqual(message.exclusions, [criterion.text]);
});

test('sparse retrieval removes KEEP from schema and rejects it until rewrites are exhausted',async()=>{
 const requests:ModelRequest[]=[];
 const planner=new ModelDiscoveryRetrievalPlanner({complete:async request=>{requests.push(request);return {invocationId:'keep',provider:'FIXTURE',model:'script',outputText:JSON.stringify({choice:'KEEP',keyword:'',generalRef:'',categoryUrl:'',criterionRef:'',reason:'Retain list'}),finishReason:'STOP',latencyMs:0};}});
 const observation={url:'https://directory.test/region/',title:'List',text:'Three results',parsedCount:3,explicitEmpty:false,generalLists:[],categories:[{url:'https://directory.test/region/category/',label:'Observed category'}]};
 const result=await planner.decide({...input,observation});
 assert.equal(result.rejectionReason,'SPARSE_LIST_KEEP_NOT_ALLOWED');
 assert.equal(JSON.stringify(requests[0]!.outputSchema.jsonSchema).includes('"KEEP"'),false);
 for(const patch of [{rewrites:2},{observation:{...observation,categories:[]}},{observation:{...observation,parsedCount:5}}]){
  assert.equal((await planner.decide({...input,observation,...patch})).keep,true);
  assert.equal(JSON.stringify(requests.at(-1)!.outputSchema.jsonSchema).includes('"KEEP"'),true);
 }
});

// Local wire controls, not a saved website response.
test('GENERAL requires a supplied observed reference and old output fields have no compatibility route',async()=>{
 const general={ref:'general:tabelog:1',url:'https://directory.test/region/',label:'Restaurants',observedOn:'https://directory.test/region/?sw=food'};
 const observation={url:general.observedOn,title:'Empty',text:'No results',parsedCount:0,explicitEmpty:true,categories:[],generalLists:[general]};
 let choice={choice:'GENERAL',keyword:'',criterionRef:'',generalRef:general.ref,categoryUrl:'',reason:'Select observed list'};
 const requests:ModelRequest[]=[];
 const planner=new ModelDiscoveryRetrievalPlanner({complete:async r=>{requests.push(r);return {invocationId:'general',provider:'FIXTURE',model:'script',outputText:JSON.stringify(choice),finishReason:'STOP',latencyMs:0};}});
 assert.equal((await planner.decide({...input,observation})).generalRef,general.ref);
 assert.deepEqual((requests[0]!.outputSchema.jsonSchema as any).properties.generalRef.enum,['',general.ref]);
 assert.equal((await planner.decide({...input,observation:{...observation,generalLists:[]}})).rejectionReason,'UNOBSERVED_GENERAL_LIST');
 assert.ok(!(requests.at(-1)!.outputSchema.jsonSchema as any).properties.choice.enum.includes('GENERAL'));
 choice={...choice,generalRef:general.url};
 assert.equal((await planner.decide({...input,observation})).rejectionReason,'UNOBSERVED_GENERAL_LIST');
});

test("planner receives the edited topic and plans an open query even before a topic exists", async () => {
  const requests: ModelRequest[] = [];
  const planner = new ModelDiscoveryRetrievalPlanner({ complete: async request => {
    requests.push(request);
    return { invocationId: "general", provider: "FIXTURE", model: "script", finishReason: "STOP", latencyMs: 0,
      outputText: JSON.stringify({ choice: "GENERAL", keyword: "", criterionRef: "", generalRef: "", categoryUrl: "", reason: "Open search" }) };
  } });
  const { initialDiscoveryRetrieval } = await import("./discovery-retrieval-planner.js");
  const { applyRestaurantIntentPatch, completeRestaurantSearchIntent } = await import("../../domains/restaurant/intent-state.js");
  const legacy = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", area: { query: "Fixture District" },
    target: { goal: "RECOMMENDATION", query: "one memorable meal", selectionScope: "OPEN_ENDED" } });
  await initialDiscoveryRetrieval(planner, { ...input, intent: completeRestaurantSearchIntent(legacy)! });
  assert.equal(JSON.parse(requests.at(-1)!.messages.at(-1)!.content).topic, "one memorable meal");

  const original = { ...legacy, target: { ...legacy.target!, query: "yakiniku", topic: "yakiniku" },
    criteria: [{ text: "yakiniku", polarity: "POSITIVE", strength: "HARD" }] } as const;
  const edited = applyRestaurantIntentPatch({ ...original, criteria: [...original.criteria] }, {
    schemaVersion: "3", removeCriteria: [...original.criteria],
    addCriteria: [{ text: "sushi", polarity: "POSITIVE", strength: "HARD" }],
  });
  await initialDiscoveryRetrieval(planner, { ...input, intent: completeRestaurantSearchIntent(edited)! });
  const actual = JSON.parse(requests.at(-1)!.messages.at(-1)!.content);
  assert.equal(actual.topic, "restaurant");
  assert.deepEqual(actual.positiveCriteria.map((item: { text: string }) => item.text), ["sushi"]);
  assert.doesNotMatch(JSON.stringify(actual), /yakiniku/);
});
