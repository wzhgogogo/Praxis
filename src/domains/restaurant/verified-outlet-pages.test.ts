import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';
import {verifiedOutletPagesForAvailability} from './named-outlet-resolution.js';
import type{RestaurantReadEvidence,RestaurantTaskState}from'./contracts.js';
import {observedCandidateAvailabilityPath} from './candidate-read-observations.js';
const now = "2026-11-10T00:00:00.000Z";
const state=async()=>JSON.parse(await readFile(new URL('./fixtures/d8-direct-outlet-state-20261109.json',import.meta.url),'utf8')) as RestaurantTaskState;
test('availability source page is projected only for HIGH and uniquely resolved identity',async()=>{
 const s=await state(),id=s.selectedCandidateId!;
 assert.equal(verifiedOutletPagesForAvailability(s,[id],now).filter(p=>p.provider==='TABLECHECK').length,1);
 const low=structuredClone(s);for(const e of low.readEvidence)if(e.provider==='TABLECHECK'&&e.entityMatch)e.entityMatch.confidence='LOW';
 assert.equal(verifiedOutletPagesForAvailability(low,[id],now).some(p=>p.provider==='TABLECHECK'),false);
 const ambiguous=structuredClone(s),other=structuredClone(s.candidates.find(c=>c.restaurant.id===id)!);other.restaurant.id='different-peer';ambiguous.candidates.push(other);
 ambiguous.readEvidence.push(...s.readEvidence.filter(e=>e.candidateId===id).map(e=>({...structuredClone(e),evidenceId:e.evidenceId+':peer',candidateId:other.restaurant.id})));
 assert.equal(verifiedOutletPagesForAvailability(ambiguous,[id],now).length,0);
 const conflict=structuredClone(s),original=s.readEvidence.find(e=>e.provider==='TABLECHECK'&&e.entityMatch?.confidence==='HIGH')!;
 conflict.readEvidence.push({...structuredClone(original),evidenceId:'different-entity',sourceEntityId:'different-branch'});
 assert.equal(verifiedOutletPagesForAvailability(conflict,[id],now).some(p=>p.provider==='TABLECHECK'),false);
});

test("The availability route and advisory path agree on current, unique source-owned pages",async()=>{
  const fixture=await state();
  const id=fixture.selectedCandidateId!;
  const identity=fixture.readEvidence.find(item=>item.provider==="TABLECHECK"&&item.kind==="ENTITY_MATCH"&&item.entityMatch?.confidence==="HIGH")!;
  const discovery: RestaurantReadEvidence={...identity,evidenceId:"discovered",kind:"DISCOVERY",provider:"GOOGLE_PLACES",claims:{availabilityPath:"NAME_RESOLUTION"}};
  const future="2026-11-11T00:00:00.000Z";
  const open={...fixture,intentDraft:{...fixture.intentDraft!,target:{...fixture.intentDraft!.target!,selectionScope:"OPEN_ENDED" as const}}};
  const cases: Array<{ label:string; proof:RestaurantReadEvidence[]; direct:boolean }>=[
    {label:"one current page",proof:[identity],direct:true},
    {label:"same page recorded twice",proof:[identity,{...identity,evidenceId:"duplicate"}],direct:true},
    {label:"future page",proof:[{...identity,observedAt:future}],direct:false},
    {label:"future conflict does not erase current page",proof:[identity,{...identity,sourceEntityId:"new",observedAt:future}],direct:true},
    {label:"two conflicting current pages",proof:[identity,{...identity,sourceEntityId:"different-branch"}],direct:false},
    {label:"Google identity only",proof:[{...identity,provider:"GOOGLE_PLACES"}],direct:false},
    {label:"restaurant-owned website",proof:[{...identity,provider:"RESTAURANT_WEBSITE"}],direct:false},
  ];
  for(const {label,proof,direct} of cases){
    const readEvidence=[discovery,...proof];
    assert.equal(verifiedOutletPagesForAvailability({...open,readEvidence},[id],now).length,direct?1:0,label);
    assert.equal(observedCandidateAvailabilityPath(readEvidence,id,now),direct?"DIRECT_SOURCE_PAGE":"NAME_RESOLUTION",label);
  }
});
