import type { Offer } from './view-contracts.js';
import { report, requireUser, requireView, state } from "./runtime.js";
import { projectSelection, readSelection, reconfirmationKey, selectionKey } from "./slot-selection.js";
export function freshOffers(id:string|null){
 if(!id)return [];
 const restaurant=requireView().restaurant,now=Date.now();
 const linked=restaurant.intentDraft?.target?.onlineBookingRequired
   ?new Set(handoffs(id,now).map(h=>h.offerId)):undefined;
 return (restaurant.availability[id]||[]).filter(offer=>
   (!offer.displayExpiresAt||Date.parse(offer.displayExpiresAt)>now)&&(!linked||linked.has(offer.id)));
}
export function needsSlotReselection(id:string|null){return state.ui.reselectSlot===true&&state.ui.candidateId===id&&freshOffers(id).length>0;}
export function availabilityExpired(id:string|null){
 if(!id)return false;
 const r=requireView().restaurant,expiry=r.availabilityChecks[id]?.displayExpiresAt;
 return !freshOffers(id).length&&(!!(expiry&&Date.parse(expiry)<=Date.now())||!!r.availability[id]?.length);
}
export function bookingUnavailable(id:string|null){
 return !!id&&requireView().restaurant.availabilityChecks[id]?.status==='UNAVAILABLE';
}
export function bookingNeedsRefresh(id:string|null){
 if(!id||bookingUnavailable(id))return false;
 if(availabilityExpired(id))return true;
 const r=requireView().restaurant,check=r.availabilityChecks[id];
 return !freshOffers(id).length&&(!check||check.status==='UNKNOWN'||check.status==='SOURCE_UNSUPPORTED')
  &&(!!check?.slotRefresh||r.intentDraft?.target?.goal==='AVAILABILITY');
}
export function offerFor(id:string|null){
 const fresh=freshOffers(id);
 return state.ui.selectedSlot||state.ui.reconfirmSlot||needsSlotReselection(id)?fresh.find(o=>o.id===state.ui.offerId):fresh[0];
}
export function clearSlotSelection(){state.ui.offerId=null;state.ui.reselectSlot=false;state.ui.reconfirmSlot=false;delete state.ui.selectedSlot;}
export function caseScope(){return {userId:requireUser().id,caseId:requireView().case.caseId};}
export function requireReconfirmation(){sessionStorage.setItem(reconfirmationKey(caseScope()),JSON.stringify({kind:'RECONFIRM'}));}
export function forgetSlotSelection(){
 if(state.view&&state.user)sessionStorage.removeItem(reconfirmationKey(caseScope()));
 if(state.view&&state.user&&state.ui.candidateId)sessionStorage.removeItem(selectionKey(selectionScope()));
 clearSlotSelection();
}
export function selectionScope(){
 if(!state.ui.candidateId)throw new Error('No selected restaurant');
 return {userId:requireUser().id,caseId:requireView().case.caseId,revision:requireView().restaurant.requirementRevision,candidateId:state.ui.candidateId};
}
export function selectSlot(offer:Offer){
 sessionStorage.setItem(selectionKey(selectionScope()),JSON.stringify({kind:'SELECTED',dateTime:offer.dateTime,partySize:offer.partySize}));
 sessionStorage.removeItem(reconfirmationKey(caseScope()));
 reconcileSlot();
}
export function reconcileSlot(){
 if(!state.view||!state.user)return;
 const selected=readSelection(sessionStorage,{...caseScope(),revision:requireView().restaurant.requirementRevision,candidateId:state.ui.candidateId??''});
 state.ui.reconfirmSlot=selected?.kind==='RECONFIRM';
 if(!state.ui.candidateId)return;
 state.ui.selectedSlot=selected?.kind==='SELECTED'?{dateTime:selected.dateTime,partySize:selected.partySize}:undefined;
 const id=state.ui.candidateId,fresh=freshOffers(id);
 if(requireView().restaurant.progress.active&&!state.ui.reconfirmSlot){
   // An already verified card can open while the remaining candidates are read.
   const current = selected?.kind === 'SELECTED' ? projectSelection(selected, fresh) : undefined;
   if(current?.offerId){state.ui.offerId=current.offerId;state.ui.reselectSlot=false;}
   return;
 }
 const chooseRefreshedTime=!selected&&fresh.length>0&&requireView().restaurant.availabilityChecks[id]?.slotRefresh===true;
 const choice=chooseRefreshedTime?{offerId:undefined,reselect:true}:projectSelection(selected,fresh);
 state.ui.offerId=choice.offerId??null;
 state.ui.reselectSlot=choice.reselect;
 if(choice.reselect&&state.ui.view==='HANDOFF'){
   state.ui.view='CANDIDATES';state.handoffKey='';
   if(choice.reselect)report(new Error("Availability couldn't be confirmed. Try again."));
 }
}
export function handoffs(id=state.ui.candidateId,now=Date.now()){
 return (requireView().restaurant.bookingHandoffs||[]).filter(h=>h.candidateId===id&&Date.parse(h.displayExpiresAt)>now);
}
export function currentHandoff(){
 if(state.ui.reconfirmSlot)return undefined;
 const list=handoffs();
 if(requireView().restaurant.intentDraft?.target?.onlineBookingRequired){
   const offer=offerFor(state.ui.candidateId);
   return list.find(h=>h.offerId===offer?.id);
 }
 return state.ui.selectedSlot?list.find(h=>h.offerId===state.ui.offerId):list[0];
}
