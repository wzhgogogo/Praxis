import { renderShare } from "./share.js";
import { pilotView } from "./pilot-telemetry.js";
import { renderPilotBookingFeedback } from "./pilot-feedback.js";
import {citationFooter,renderCitations} from './citations.js';
import {questionCitations,type SourceExcerpt} from './citation-groups.js';
import type { Answer, Candidate, Condition, ConditionRemoval, Evidence, IntentDraft, Offer, WorkspaceView } from './view-contracts.js';
import type { ConditionKind, ConditionValue } from './actions.js';
import { $, clearError, element, requireView, show, state, text } from "./runtime.js";
import { availabilityExpired, bookingNeedsRefresh, bookingUnavailable, clearSlotSelection, currentHandoff, forgetSlotSelection, freshOffers, handoffs, needsSlotReselection, offerFor, reconcileSlot, selectSlot } from "./selected-slot.js";
import { closePhotos, renderPhotos } from "./photos.js";
import { canAskCurrentPlace, canRefresh, canShortlist, candidate, ids, isRecheckingCandidate, questionPending, sourceFor } from "./queries.js";
import { savePosition } from "./position.js";
import { availabilityTime, displayDate, displayTime, displayTitle, link, money, readAt, safeLink, sourceName } from "./format.js";
import { resizeMessage, syncComposerPlaceholder, updateComposerClearance } from "./composer.js";
import { actions } from "./actions.js";
// The isolated workspace bundle uses the same exact structured AREA labels as the server.
const isDeviceNearbyArea = (query: string) => /^(?:nearby|near me)$/i.test(query.trim());
const caseScroller=$("case-workspace");
let titlePlan: string | {title: string} | undefined;

export function syncCaseTitle() {
 const title=$('case-title');
 if(!title.clientWidth)return;
 const wasExpanded=title.classList.contains('expanded');
 title.classList.remove('expanded');
 const canExpand=title.scrollHeight>title.clientHeight+1;
 if(canExpand){
  title.classList.toggle('expanded',wasExpanded);
  title.setAttribute('role','button');title.tabIndex=0;
  title.setAttribute('aria-expanded',String(wasExpanded));
 }else{
  for(const attribute of ['role','tabindex','aria-expanded'])title.removeAttribute(attribute);
 }
}

function renderCaseTitle(value: string, plan?: typeof titlePlan) {
 const title=$('case-title');
 if(plan!==titlePlan)title.classList.remove('expanded');
 titlePlan=plan;
 const label=displayTitle(value);
 if(title.textContent!==label){
  title.replaceChildren();
  let start=0;
  for(const match of label.matchAll(/\b(?:in|on|at|for|to|of|by|near|with) \S{1,12}\b/gi)){
   if(match[0].length>16)continue;
   title.append(label.slice(start,match.index),element('span',match[0],'title-chunk'));
   start=match.index+match[0].length;
  }
  title.append(label.slice(start));
 }
 title.title=value;
 syncCaseTitle();
}

export function renderProgress(){
 const view=state.deferredView?.view??state.view;
 const pending=state.pendingCase,preview=state.preview,r=view?.restaurant,p=r?.progress??{active:false,stopped:false};
 const newerSnapshot=!!state.deferredView&&view!.case.taskVersion>(state.view?.case.taskVersion??-1);
 const updating=!!state.updating&&(p.stage==='UNDERSTANDING'||!newerSnapshot);
 const understanding=p.stage==='UNDERSTANDING'||!p.stage&&view?.case.phase==='UNDERSTANDING';
 const active=updating||!!pending||!!preview||understanding||!!(p.active&&!p.stopped&&!['MODEL_FAILURE','NO_QUALIFIED_RESULTS','ALL_SOURCES_FAILED','OTHER_FAILURE'].includes(r?.readStatus.kind??'PENDING'));
 const hasCard=!state.updating&&p.stage!=='FINDING'&&!understanding&&!pending&&state.ui.view==='CANDIDATES'&&(!preview||preview.phase==='card')&&!!candidate();
 show('progress',active);$('progress').classList.toggle('has-card',hasCard);$('brand').classList.toggle('working',active);show('stop',!pending&&!preview&&!!p.active&&active);$('stop').disabled=state.blocked;
 text('stop',hasCard?'Stop searching':'Stop');
 if(!active)return;
 let rows:Array<[string,string,boolean,number?]>;
 if(updating)rows=[['request','Updating your request',false]];
 else if(hasCard)rows=[['check',r?.slotRefreshCandidateId?'Checking availability':'Looking for more options',false,preview?Math.min(1,p.checkedCount||0):p.checkedCount]];
 else if(pending||understanding||preview&&preview.phase==='understanding')rows=[['request','Understanding your request',false]];
 else if(preview)rows=[['request','Request understood',true],['search',preview.phase==='finding'?'Finding places':'Places found',preview.phase!=='finding']];
 else {
  rows=[['request','Request understood',true]];
  if(p.stage!=='CHECKING'||p.discoveredCount)rows.push(['search',p.discoveredCount?'Places found':'Finding places',!!p.discoveredCount]);
 }
 if(!updating&&!hasCard&&!pending&&!understanding&&(!preview&&(p.stage==='CHECKING'||(p.discoveredCount??0)>0)||preview&&['checking','card'].includes(preview.phase))){
  const label=r?.intentDraft?.target?.goal==='RECOMMENDATION'?'Checking details':'Checking availability';
  rows.push(['check',label,false,preview?(preview.phase==='checking'?0:Math.min(1,p.checkedCount||0)):p.checkedCount]);
 }
 for(const row of rows){
  let node=$('stages').querySelector<HTMLElement>('[data-stage="'+row[0]+'"]');
  if(!node){node=element('div',undefined,'stage');node.dataset.stage=row[0];node.append(element('span',undefined,'mark'),element('span'));$('stages').append(node);}
  node.hidden=false;node.lastElementChild!.replaceChildren(document.createTextNode(row[1]));if(row[3]!==undefined)node.lastElementChild!.append(element('span',(hasCard?' · ':' ')+row[3]+' checked','stage-count'));node.className='stage '+(row[2]?'done':'current');
 }
 for(const node of $('stages').querySelectorAll<HTMLElement>(':scope > *'))node.hidden=!rows.some(row=>row[0]===node.dataset.stage);
}
export function preserveSources(target:HTMLElement,build:(target:HTMLElement)=>void){const open=new Set([...target.querySelectorAll<HTMLDetailsElement>('details[open]')].map(n=>n.dataset.sourceId));target.replaceChildren();build(target);for(const d of target.querySelectorAll('details'))d.open=open.has(d.dataset.sourceId);}
export function renderSourceCategories(id:string){
 const target=$('source-categories'),facts=requireView().restaurant.currentFactEvidence.filter(f=>f.candidateId===id),sources=new Map<string,{url:string;terms:Map<string,string>}>();target.replaceChildren();
 const generic=new Set(['','restaurant','food','point of interest','establishment','store','food store']);
 for(const fact of facts){
  if(!fact.sourceUrl)continue;
  const raw=fact.provider==='GOOGLE_PLACES'&&Array.isArray(fact.claims.restaurantTypeFacts)?fact.claims.restaurantTypeFacts.filter(q=>typeof q==='string'):(fact.sourceFieldQuotes||[]).filter(q=>q.field==='CATEGORY').map(q=>q.quote);
  const label=sourceName(fact.provider,fact.sourceUrl);
  for(const piece of raw.flatMap(q=>q.split(/[,，]/))){
   const quote=piece.trim(),normalized=quote.normalize('NFKC').toLowerCase().replace(/_/g,' ');
   if(!quote||/[\r\n\u2028\u2029]/.test(piece)||/[。.!?]$/.test(normalized)||Array.from(quote).length>40)continue;
   const key=normalized.replace(/\([^)]*\)/g,'').replace(/\b(?:japanese|restaurant|dishes|house)\b/g,' ').replace(/\s+/g,' ').trim();
   if(generic.has(key))continue;
   let source=sources.get(label);if(!source){source={url:fact.sourceUrl,terms:new Map()};sources.set(label,source);}
   if(!source.terms.has(key))source.terms.set(key,quote);
  }
 }
 const rows=[...sources.values()],disagreement=rows.some((row,i)=>rows.slice(i+1).some(other=>![...row.terms.keys()].some(key=>other.terms.has(key))));
 if(disagreement)for(const [label,source]of sources){const row=element('p',undefined,'source-category-row');row.append(link(label+' ↗',source.url),document.createTextNode(' '),element('span',[...source.terms.values()].slice(0,3).join(', ')));target.append(row);}
 target.hidden=!disagreement;
}
const safetyNotice = 'Limited info online — please check with the restaurant before booking.';
const needsRestaurantConfirmation = (condition: Condition) =>
  condition.requiresRestaurantConfirmation === true && condition.status === 'NOT_CHECKED';

function conditionLabel({ text, polarity }: Pick<Condition, 'text' | 'polarity'>) {
  return polarity === 'NEGATIVE' ? 'No ' + text : text;
}

export function conditionRow(item: Condition) {
  const warning = needsRestaurantConfirmation(item);
  const row = element('div', undefined, 'condition-row');
  const status = warning ? 'Not verified' : { MET: 'Confirmed', NOT_MET: 'Not a match', NOT_CHECKED: 'Unverified' }[item.status];
  row.append(element('span', displayTitle(conditionLabel(item)), 'condition-name'), document.createTextNode(' '),
    element('span', status, 'condition-status' + (warning ? ' safety-status' : item.status === 'MET' ? ' confirmed' : '')));
  if (!warning) return row;
  const condition = element('div');
  condition.append(row, element('p', safetyNotice, 'safety-notice'));
  return condition;
}
export function renderDelivery(){
 const r=requireView().restaurant,id=state.ui.candidateId;
 const offers=freshOffers(id);
 const groups=new Map<string,{label:string;partySize:number;offers:Offer[]}>();for(const offer of offers){const label=displayDate(offer.dateTime),key=label+':'+offer.partySize;let group=groups.get(key);if(!group){group={label,partySize:offer.partySize,offers:[]};groups.set(key,group);}group.offers.push(offer);}
 const selected=offerFor(id);$('delivery-slots').replaceChildren(...Array.from(groups.values()).map((group,index)=>{const row=element('div');if(index>0)row.append(element('p','Available '+group.label));const options=element('div',undefined,'slot-options');for(const offer of group.offers){const button=element('button',displayTime(offer.dateTime),'slot-time');button.dataset.offerId=offer.id;button.setAttribute('aria-label','Time '+displayTime(offer.dateTime)+' on '+group.label);button.setAttribute('aria-pressed',String(!!selected&&selected.id===offer.id));button.disabled=state.blocked||!!state.preparing;button.onclick=event=>{selectSlot(offer);clearError();savePosition();renderCard();const current=$('delivery-slots').querySelector<HTMLButtonElement>('[data-offer-id="'+CSS.escape(offer.id)+'"]');if(current&&event.detail===0)current.focus({preventScroll:true});};options.append(button);}row.append(options);return row;}));
 if(state.ui.reconfirmSlot)$('delivery-slots').append(element('p','Plan conditions changed. Confirm the time again.','muted'));
 else if(needsSlotReselection(id))$('delivery-slots').append(element('p','Choose a new time to continue.','muted'));
 $('delivery-conditions').replaceChildren(...(id?r.conditionStates?.[id]||[]:[])
   .filter(item=>item.status!=='NOT_CHECKED'||item.strength==='HARD').map(conditionRow));
}
function distanceLabel(distance: NonNullable<Candidate['distanceObservation']>, restaurant: WorkspaceView['restaurant']): string {
 const {meters,centerBasis}=distance;
 if(centerBasis==='TASK_LOCATION_RADIUS')return `${meters} m from you`;
 if(centerBasis==='NAMED_PLACE_RADIUS'||centerBasis==='EVALUATION_LOCATION_RADIUS'){
  const label=restaurant.searchLocation?.label?.trim();
  if(label)return `${meters} m from ${label}`;
  const area=restaurant.intentDraft?.area?.query.trim().replace(/^(?:near|in)\s+/i,'').trim();
  if(area&&!isDeviceNearbyArea(area))return `${meters} m from ${area}`;
 }
 return `${meters} m away`;
}
export function renderCard(){renderDelivery();const c=candidate();if(!c)return;const id=c.restaurant.id,r=requireView().restaurant,offer=offerFor(id), eligible=ids().includes(id), available=eligible&&freshOffers(id)[0],expired=availabilityExpired(id),unavailable=bookingUnavailable(id);const card=$('candidate-card'),changed=card.dataset.candidateId!==id;card.dataset.candidateId=id;text('restaurant-name',c.restaurant.outletName);text('restaurant-initial',Array.from(c.restaurant.outletName)[0]||'');const facts=[c.restaurant.address.replace(/^Japan,\s*/i,'').replace(/^(?:〒\s*)?\d{3}-?\d{4}\s*/,'')];if(c.distanceObservation)facts.push(distanceLabel(c.distanceObservation,r));if(offer&&offer.price)facts.push(money(offer.price.amount)+(offer.price.basis==='PER_PERSON'?' per guest':''));$('key-facts').replaceChildren(...facts.map((v,i)=>element('span',v,i===0?'address-line':undefined)));$('availability').dataset.status=unavailable?'unavailable':available?'available':'unknown';text('availability-status',unavailable?'No availability':available?displayDate(available.dateTime):expired?'Expired':'Not checked');text('recommendation',(c.matchReasons||[]).find(reason=>!reason.startsWith('Address explicitly matches requested area:')&&!reason.startsWith('Source coordinates within'))||'');renderSourceCategories(id);const saved=(r.shortlistCandidateIds||[]).includes(id);$('bookmark').disabled=!canShortlist();$('bookmark').setAttribute('aria-pressed',String(saved));$('bookmark').setAttribute('aria-label',saved?'Remove from saved':'Save for later');const n=ids().indexOf(id);text('card-counter',n>=0?(n+1)+' of '+ids().length:'');show('card-counter',true);$('card-counter').style.visibility=!r.progress.active&&!state.preview?'visible':'hidden';$('previous').disabled=n<=0;$('next').disabled=n<0||(n>=ids().length-1&&(r.progress.active||requireView().case.phase!=='PRESENT_RESULTS'));
 const choose=$('choose'),needsRefresh=bookingNeedsRefresh(id),refreshable=canRefresh(),rechecking=isRecheckingCandidate(id);
 text('choose-title',rechecking?'Rechecking':needsRefresh&&refreshable?'Check availability':"Let's book");
 choose.disabled=state.blocked||!!state.ui.reconfirmSlot||needsSlotReselection(id)||!!state.preparing||rechecking||!eligible||unavailable||!!state.ui.selectedSlot&&!!available&&!offer||needsRefresh&&!refreshable;
 choose.setAttribute('aria-busy',String(rechecking));
 if(changed&&!matchMedia('(prefers-reduced-motion: reduce)').matches)card.animate([{opacity:0},{opacity:1}],{duration:180,easing:'ease-out'});}
interface AboutReading {
 url:string;
 readAt?:string;
 values:Map<string,string>;
 quotes:Map<string,{text:string;showOriginal:boolean}>;
}
const normalizeAboutText=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();

function renderAboutSources(target:HTMLElement,conditions:Condition[],facts:Evidence[],evidence:Evidence[]){
 const readings=new Map<string,AboutReading>();
 const readingKey=(url:string,at?:string)=>JSON.stringify([url,at??null]);
 function sourceGroup(url:string,at?:string){
  const key=readingKey(url,at);
  let group=readings.get(key);
  if(!group){group={url,readAt:at,values:new Map(),quotes:new Map()};readings.set(key,group);}
  return group;
 }
 function addQuote(group:AboutReading,value:string,differentOriginal=false){
  const key=normalizeAboutText(value);
  if(!key)return;
  const showOriginal=differentOriginal&&Array.from(key).length>=40;
  if(!group.quotes.has(key)||showOriginal)group.quotes.set(key,{text:value,showOriginal});
 }
 for(const item of conditions){
  const row=element('div',undefined,'fact');
  row.append(conditionRow(item));
  for(const q of item.sources||[]){
   if(!q.sourceUrl)continue;
   const times=new Set(evidence.filter(e=>item.evidenceIds?.includes(e.evidenceId)&&e.sourceUrl===q.sourceUrl
    &&(!q.evidenceId||q.evidenceId===e.evidenceId)).map(e=>e.observedAt));
   const at=times.size===1?[...times][0]:undefined;
   addQuote(sourceGroup(q.sourceUrl,at),q.quote,q.field==='SOURCE_TEXT'&&normalizeAboutText(q.quote)!==normalizeAboutText(item.text));
  }
  if(!item.sources?.length&&item.status==='MET'&&item.explanation)row.append(element('p',item.explanation,'muted'));
  target.append(row);
 }
 for(const fact of facts){
  const {sourceUrl,observedAt,claims,priceFacts}=fact;
  const addValue=(value:string,url=sourceUrl)=>{
   if(url)sourceGroup(url,observedAt).values.set(normalizeAboutText(value),value);
   else target.append(element('p',value,'about-term'));
  };
  for(const [label,range] of [['Dinner budget',priceFacts?.dinnerBudgetRangeYen],['Lunch budget',priceFacts?.lunchBudgetRangeYen]] as const){
   if(!range)continue;
   addValue(label+' '+money(range.min)+'–'+money(range.max),range.sourceUrl);
   addQuote(sourceGroup(range.sourceUrl,observedAt),range.quote);
  }
  if(typeof claims.coursePriceYen==='number')addValue('Course '+money(claims.coursePriceYen));
  else for(const price of priceFacts?.listedCoursePricesYen??[]){
   const quoted=normalizeAboutText(price.quote);
   const supportsBudget=conditions.some(item=>item.evidenceIds?.includes(fact.evidenceId)&&item.sources?.some(q=>
    q.field==='PRICE'&&q.sourceUrl===price.sourceUrl&&(!q.evidenceId||q.evidenceId===fact.evidenceId)&&normalizeAboutText(q.quote)===quoted));
   if(price.kind!=='MEAL'||!supportsBudget)continue;
   addValue('Course '+money(price.amount),price.sourceUrl);
   addQuote(sourceGroup(price.sourceUrl,observedAt),price.quote);
  }
  for(const term of [claims.cancellationTerms,claims.noShowTerms])if(typeof term==='string')addValue(term);
 }
 for(const fact of facts){
  const hasPolicy=typeof fact.claims.cancellationTerms==='string'||typeof fact.claims.noShowTerms==='string';
  for(const q of fact.sourceFieldQuotes??[]){
   const url=q.sourceUrl||fact.sourceUrl,group=url&&readings.get(readingKey(url,fact.observedAt));
   if(group)addQuote(group,q.quote,hasPolicy&&q.field==='SOURCE_TEXT'&&!group.values.has(normalizeAboutText(q.quote)));
  }
 }
 // Unbound legacy citations keep their unknown time. Compare the full
 // normalized excerpts and values even when users see only compact footers.
 const distinct=new Map<string,AboutReading>();
 for(const group of readings.values()){
  const key=JSON.stringify([group.url,!!group.readAt,[...group.quotes.keys()].sort(),[...group.values.keys()].sort()]);
  const prior=distinct.get(key);
  if(!prior||group.readAt&&prior.readAt&&Date.parse(group.readAt)>Date.parse(prior.readAt))distinct.set(key,group);
 }
 for(const group of distinct.values()){
  const row=element('section',undefined,group.values.size?'about-commercial':'about-source');
  row.dataset.sourceId=readingKey(group.url,group.readAt);
  for(const value of group.values.values())row.append(element('p',value,'about-term'));
  const originals:SourceExcerpt[]=[];
  for(const [key,quote] of group.quotes)if(quote.showOriginal&&!group.values.has(key)){
   originals.push({url:group.url,readAt:group.readAt,text:quote.text});
  }
  if(originals.length)renderCitations(row,originals,true);
  else row.append(citationFooter(group));
  target.append(row);
 }
}

export function renderDetails(){
 const c=candidate();if(!c)return;const r=requireView().restaurant,id=c.restaurant.id,facts=r.currentFactEvidence.filter(f=>f.candidateId===id),conditions=r.conditionStates?.[id]||[];
 const asking=state.asking||questionPending(),refreshBusy=!asking&&(r.progress.active||state.blocked),refreshSlots=r.readStatus.canRetry||ids().some(cid=>(r.availability[cid]||[]).length||r.availabilityChecks[cid]?.status==='AVAILABLE')||r.intentDraft?.target?.goal==='AVAILABILITY',needsRefresh=r.readStatus.canRetry||!freshOffers(id).length;
 show('refresh',requireView().case.phase==='PRESENT_RESULTS'&&refreshSlots&&needsRefresh);$('refresh').disabled=refreshBusy||asking;if(asking)$('refresh').removeAttribute('aria-busy');else $('refresh').setAttribute('aria-busy',String(refreshBusy));text('refresh',refreshBusy?'Refreshing…':'Refresh availability');show('details-refresh-status',refreshBusy&&requireView().case.phase!=='PRESENT_RESULTS');
 text('details-name',c.restaurant.outletName);const source=sourceFor(id);show('evidence',!!source?.observedAt);if(source)text('evidence',sourceName(source.provider,source.sourceUrl)+' · '+readAt(source.observedAt));
 const signature=JSON.stringify([id,facts,conditions]);if(signature!==state.detailKey){state.detailKey=signature;preserveSources($('details-content'),target=>{
  target.append(element('p',c.restaurant.address,'about-address'));
  renderAboutSources(target,conditions,facts,r.readEvidence.filter(e=>e.candidateId===id));
 });}renderAsked(id);
}
export function renderAnswer(target:HTMLElement,result:Answer){
  target.replaceChildren();
  target.append(element('p',result.status==='ANSWERED'||result.status==='OUT_OF_SCOPE'?result.answer:result.status==='NOT_STATED'?'Not stated on the page':'This answer could not be verified.'));
  const citations=result.citations||[],checkedPages=result.checkedPages||[];
  renderCitations(target,questionCitations(citations.length?citations:checkedPages));
  if(result.confirmationRequired)target.append(element('p','Please confirm with the restaurant.'));
}
export function renderAsked(id:string){
  const r=requireView().restaurant,history=r.questionHistory.filter(q=>q.candidateId===id&&q.result),q=history[0];
  const pending=questionPending()&&r.pageQuestion?.candidateId===id;
  show('asked-history',!!q||pending);show('asked-pending',pending);show('asked-latest',!!q);
  show('question-stop',pending&&r.progress.active&&!!r.sourceReadContext?.handleId);$('question-stop').disabled=state.blocked;
  if(pending)text('asked-pending-question',r.pageQuestion!.question);
  const signature=JSON.stringify([id,history]);if(state.questionKey===signature)return;state.questionKey=signature;
  if(!q){$('asked-question').textContent='';$('asked-result').replaceChildren();$('asked-earlier').replaceChildren();return;}
  text('asked-question',q.question);if(q.result)renderAnswer($('asked-result'),q.result);
  $('asked-earlier').replaceChildren(...history.slice(1).map(item=>{const row=element('article',undefined,'asked-item'),answer=element('div',undefined,'asked-answer');row.append(element('p',item.question),answer);if(item.result)renderAnswer(answer,item.result);return row;}));
}
export function renderConditions(){
  const r=requireView().restaurant,draft:Partial<IntentDraft>=r.intentDraft||{},parts:Array<[string,boolean,ConditionKind,ConditionValue?,ConditionRemoval?]>=[];
  if(draft.area)parts.push([(r.searchLocation&&r.searchLocation.label)||draft.area.query,false,'text']);
  if(draft.date)parts.push([displayDate(draft.date),false,'date',draft.date]);
  if(draft.timeWindow)parts.push([draft.timeWindow.earliest+(draft.timeWindow.latest!==draft.timeWindow.earliest?'–'+draft.timeWindow.latest:''),false,'time',draft.timeWindow]);
  if(draft.partySize)parts.push([draft.partySize+' guests',draft.partySizeSource==='INFERRED_CLOSED_PARTY','guests',draft.partySize]);
  if(draft.budgetPerPerson)parts.push([money(draft.budgetPerPerson.max)+' per guest',false,'text',undefined,'BUDGET_PER_PERSON']);
  for(const criterion of draft.criteria||[])parts.push([conditionLabel(criterion),false,'text',undefined,{text:criterion.text,polarity:criterion.polarity}]);
  if(state.conditionEditor&&state.conditionEditor.caseId===requireView().case.caseId)return;
  const signature=JSON.stringify([requireView().case.caseId,parts]);if($('request-conditions').dataset.signature===signature)return;
  $('request-conditions').dataset.signature=signature;state.conditionEditor=null;
  $('request-conditions').replaceChildren(...parts.map(([label,inferred,kind,value,removable])=>{
    const button=element('button',label+(inferred?'?':''));button.title='Change '+label;button.onclick=()=>actions.editCondition(button,label,kind,value,removable);return button;
  }));
}
export function changeReason(code:string){return (new Map(Object.entries({OVER_BUDGET:'Over budget',NEW_TIME_MISMATCH:"Doesn't match the new time",NO_LONGER_MATCHES:'No longer matches'}))).get(code)||'No longer matches';}
export function renderChanges(){
 const r=requireView().restaurant,diff=r.revisionDiff,added=diff?.added.length&&r.readStatus.kind==='RESULTS'&&ids().length>0?diff.added.length:0;
 const host=$('revision-changes'),changed=!!diff&&(diff.removed.length>0||added>0);show('revision-changes',changed&&state.ui.view==='CANDIDATES'&&!state.ui.atEnd&&!requireView().restaurant.readStatus.replenishmentNotice);
 if(!changed||!diff){for(const id of ['added-count','removed-count','revision-chevron'])text(id,'');$('removed-list').replaceChildren();state.diffKey='';host.open=false;return;}
 const onlyAdded=diff.removed.length===0,summary=host.querySelector('summary')!;show('removed-count',!onlyAdded);show('added-count',added>0);show('revision-chevron',!onlyAdded);show('removed-list',!onlyAdded);host.classList.toggle('only-added',onlyAdded);summary.setAttribute('aria-disabled',String(onlyAdded));summary.tabIndex=onlyAdded?-1:0;summary.onclick=event=>{if(onlyAdded)event.preventDefault();};
 text('added-count',added?added+(onlyAdded?(added===1?' new place':' new places'):' new, '):'');text('removed-count',onlyAdded?'':diff.removed.length+' no longer match');text('revision-chevron',onlyAdded?'':'▾');
 const signature=JSON.stringify([diff,added]);if(signature===state.diffKey)return;state.diffKey=signature;host.open=false;
 $('removed-list').replaceChildren(...diff.removed.map(item=>{const row=element('li');row.dataset.candidateId=item.candidateId;row.append(item.sourceUrl?link(item.outletName+' ↗',item.sourceUrl):element('span',item.outletName));if(item.reasonCode!=='NO_LONGER_MATCHES')row.append(element('p',changeReason(item.reasonCode),'muted'));return row;}));
}
export function renderSaved(){
  const saved=requireView().restaurant.savedCandidates;show('saved-empty',!saved.length);$('saved-list').replaceChildren();
  for(const item of saved){const button=element('button',undefined,'saved-row'),description=element('div');description.append(element('span',item.outletName));
    if(item.reasonCode)description.append(element('p',changeReason(item.reasonCode),'muted'));button.append(description);button.dataset.candidateId=item.candidateId;button.disabled=!item.current;
    if(item.current){button.append(element('span','→'));button.onclick=()=>{state.ui.atEnd=false;if(state.ui.candidateId!==item.candidateId)forgetSlotSelection();state.ui.candidateId=item.candidateId;actions.setView('CANDIDATES');};}
    $('saved-list').append(button);
  }
}
export function renderReadState(end:boolean){
  const view=state.deferredView?.view??requireView(),r=view.restaurant,status=r.readStatus;
  const searching=!!(r.progress.active||['UNDERSTANDING','SEARCHING'].includes(view.case.phase)||state.sending||state.preview||state.researching);
  const failed=status.kind==='OTHER_FAILURE'&&!r.progress.active&&!r.progress.stopped;
  const empty=!searching&&(failed||status.kind==='NO_QUALIFIED_RESULTS'||status.kind==='ALL_SOURCES_FAILED');
  const outsideJapan=empty&&status.emptyReason==='OUTSIDE_JAPAN';
  const showScopeNotice=!!r.scopeNotice&&!searching;
  show('empty-state',empty&&!(outsideJapan&&showScopeNotice));
  show('understanding-error',!searching&&status.kind==='MODEL_FAILURE');
  text('scope-notice',r.scopeNotice?.message??'');
  show('scope-notice',showScopeNotice);
  if(empty){
    const message=outsideJapan
      ? "That location appears to be outside Japan. Keenway currently only supports restaurants in Japan — try a neighborhood, station, or city in Japan."
      : status.emptyReason==='LOCATION_UNRESOLVED' ? "I couldn't verify the location. Enter a neighborhood, station, or address in Japan to continue."
      : failed ? (status.canRetry?"Couldn't complete this search. Try again or adjust your search.":"Couldn't complete this search. Try adjusting your search.")
      : status.kind==='ALL_SOURCES_FAILED' ? "Couldn't reach the sources. Try again?"
      : status.canContinue ? 'Nothing matched yet.'
      : "I couldn't confirm a restaurant matching all of your criteria this time. Other places nearby may still have availability — try adjusting the area, time, or filters to search again.";
    const alternative = r.searchAlternative;
    const alternativeMessage = alternative && !outsideJapan && status.emptyReason!=='LOCATION_UNRESOLVED'
      ? status.kind === 'NO_QUALIFIED_RESULTS' ? "I couldn't confirm a match in " + alternative.lastArea + "."
        : "I couldn't finish checking " + alternative.lastArea + "."
      : undefined;
    text('empty-message',alternativeMessage??message);
    show('empty-alternative',!!alternative&&!outsideJapan);
    text('empty-alternative',alternative?'Search '+alternative.area:'');
    $('empty-alternative').disabled=state.blocked;
    show('empty-adjust',status.kind==='NO_QUALIFIED_RESULTS');
    show('empty-more',status.kind==='NO_QUALIFIED_RESULTS'&&status.canContinue&&!outsideJapan);
    show('empty-retry',!outsideJapan&&(failed||status.kind==='ALL_SOURCES_FAILED')&&status.canRetry);
    $('empty-more').disabled=state.blocked;
    $('empty-retry').disabled=state.blocked;
  }
  const notice=status.kind==='RESULTS'?status.replenishmentNotice:undefined;
  const replenishmentEnded=!!notice;
  if(notice)text('replenishment-notice',{
    NO_MORE_RESULTS:'No more matching restaurants found this time.',
    INCOMPLETE:'Could not finish looking for more restaurants. Your previous results are still here.',
    STOPPED:'Search stopped. Your previous results are still here.',
  }[notice]);
  show('replenishment-notice',replenishmentEnded&&!searching&&state.ui.view==='CANDIDATES');
  show('find-more',!replenishmentEnded||status.canContinue);
  show('partial-source-note',status.partialSourceFailure&&!r.progress.active&&end);
}
export function renderHandoff(){
  const c=candidate();if(!c)return;
  const rechecking=isRecheckingCandidate(c.restaurant.id);
  const h=rechecking?undefined:currentHandoff(),source=sourceFor(c.restaurant.id);
  text('handoff-name',c.restaurant.outletName);
  const slots=handoffs(),selector=$('handoff-slot');show('handoff-confirmation',slots.length>0);selector.disabled=state.blocked||!!state.preparing||!!h&&slots.length<=1;
  selector.replaceChildren(...slots.map(slot=>{const offer=(requireView().restaurant.availability[c.restaurant.id]||[]).find(o=>o.id===slot.offerId);const option=element('option',offer?availabilityTime(offer.dateTime,slots.length===1)+' · '+offer.partySize+(offer.partySize===1?' guest':' guests'):slot.continueLabel);option.value=slot.offerId;return option;}));
  if(h)selector.value=h.offerId;else{const placeholder=element('option','Choose a time');placeholder.value='';placeholder.disabled=true;placeholder.selected=true;selector.prepend(placeholder);}
  const selectedOffer=h&&(requireView().restaurant.availability[c.restaurant.id]||[]).find(o=>o.id===h.offerId),price=selectedOffer&&selectedOffer.price;
  const planName=h?.selectionHint?.replace(/^Pick /,''),amount=price?money(price.amount):'';
  const priceLabel=price?amount+(price.basis==='PER_PERSON'?' / guest':price.basis==='TOTAL'?' total':''):'';
  show('handoff-price-row',!!price&&!planName);text('handoff-price',planName?'':priceLabel);
  selector.onchange=()=>{const offer=freshOffers(c.restaurant.id).find(o=>o.id===selector.value);if(offer){selectSlot(offer);savePosition();renderHandoff();}};
  const refreshable=canRefresh(),refresh=refreshable&&bookingNeedsRefresh(c.restaurant.id);
  const departure=$('departure');
  departure.setAttribute('aria-busy',String(rechecking));
  departure.setAttribute('aria-disabled',String(rechecking));
  show('departure',!!h||refresh||rechecking);show('departure-fields',!!h);show('handoff-unavailable',!h&&!refresh&&!rechecking);
  if(rechecking||!h&&refresh){text('departure-title',rechecking?'Rechecking':'Check availability again');departure.href='#';}
  show('verification-hint',!!h&&!!h.verificationHint&&!['Check date and guests','Check date and guests on the website'].includes(h.verificationHint));
  if(h){
    const parts=h.continueLabel.split(' — ');
    text('departure-title',parts[0]+' ↗');const fields=parts[1]||'';text('departure-fields',fields.charAt(0).toUpperCase()+fields.slice(1));
    $('departure').href=h.url;text('verification-hint',h.verificationHint==='Check date and guests'?'Check date and guests on the website':h.verificationHint||'');
  }
  const safety = (requireView().restaurant.conditionStates?.[c.restaurant.id] ?? [])
    .filter(needsRestaurantConfirmation).map(item => displayTitle(conditionLabel(item)));
  const signature=JSON.stringify([c.restaurant.id,h||null,price||null,safety]);
  if(signature!==state.handoffKey){
    state.handoffKey=signature;
    const confirmation=$('handoff-confirmation'),citations:SourceExcerpt[]=[];
    confirmation.querySelector('#handoff-terms')?.remove();
    confirmation.querySelector('#handoff-safety')?.remove();
    confirmation.querySelector('#handoff-system-fee')?.remove();
    if(h){
      const terms=element('div',undefined,'handoff-section');terms.id='handoff-terms';
      const row=(label:string,value:string)=>{
        const node=element('div',undefined,'handoff-summary-row');
        node.append(element('span',label,'handoff-summary-label'),element('span',value,'handoff-summary-value'));
        return node;
      };
      if(planName){
        const plan=row('Plan',planName);
        const cue=h.provider==='TABELOG'?'Select on Tabelog':'Select on TableCheck';
        const includesAmount=!!amount&&planName.split(amount).slice(1).some(tail=>!/^(?:\d|[,.]\d)/.test(tail));
        const notePrice=includesAmount?(price?.basis==='PER_PERSON'?'Per guest':price?.basis==='TOTAL'?'Total':''):priceLabel;
        plan.append(element('p',[notePrice,cue].filter(Boolean).join(' · '),'handoff-plan-note'));
        terms.append(plan);
      }
      const cancellation=element('div',undefined,'handoff-cancellation');
      const cardLabels=['Card required','No card needed','May require a card'];
      const cancellationTerms:typeof h.terms=[];
      let card:string|undefined;
      for(const term of h.terms){
        if(cardLabels.includes(term.label))card=term.label;
        else cancellationTerms.push(term);
        for(const quote of term.citations)citations.push({...quote,label:term.label});
      }
      if(card)terms.append(row('Card',card==='Card required'?'Required':card==='No card needed'?'Not required':'May be required'));
      if(cancellationTerms.length){
        if(h.cancellationNotice){
          cancellation.dataset.kind='cancellation-conflict';
          cancellation.append(row('Cancellation','Differs by language'));
          for(const language of ['English','Japanese']){
            const prefix=language+' page: ';
            const term=cancellationTerms.find(value=>value.label.startsWith(prefix));
            if(!term)continue;
            cancellation.append(element('p',language+': '+term.label.slice(prefix.length)));
          }
        }else{
          cancellation.append(element('span','Cancellation','handoff-summary-label'));
          for(const term of cancellationTerms)cancellation.append(element('p',term.label));
        }
        terms.append(cancellation);
      }
      if(terms.childElementCount)confirmation.append(terms);
      if (safety.length) {
        const section = element('div', undefined, 'handoff-section');
        section.id = 'handoff-safety';
        for (const label of safety) {
          const status = row(label, 'Not verified');
          status.lastElementChild?.classList.add('safety-status');
          section.append(status);
        }
        section.append(element('p', safetyNotice, 'safety-notice'));
        confirmation.append(section);
      }
      if(h.platformFee){
        const fee=element('div',undefined,'handoff-section');fee.id='handoff-system-fee';
        const note=element('p','Refunded only if the restaurant cancels.','handoff-summary-note');
        note.id='handoff-fee-refund';
        fee.append(row('System fee',money(h.platformFee.amountPerPersonJPY)+' / guest'),note);
        confirmation.append(fee);
      }
    }
    preserveSources($('handoff-source'),target=>renderCitations(target,citations));
  }
  const href=h&&h.url||source&&safeLink(source.sourceUrl);
  show('direct-source',!h&&!!href);if(href)$('direct-source').href=href;
  text('handoff-unavailable',refreshable
    ? 'No current booking handoff is available. You can check the source website or refresh availability.'
    : href?'No current booking handoff is available. You can check the source website.':'No current booking handoff is available.');
}
export function render(){
  const view = state.view;
  const question = view?.restaurant.pageQuestion;
  // An accepted question can retain its About page after booking inventory expires.
  const retainQuestionDetails = state.ui.view === 'DETAILS' && view?.case.stopped
    && question && question.candidateId === state.ui.candidateId
    && !!question.readRunId && question.readRunId === view.restaurant.sourceReadContext?.runId
    && !!candidate();
  if(!retainQuestionDetails&&state.view&&!state.pendingCase&&!requireView().restaurant.progress.active&&['DETAILS','HANDOFF'].includes(state.ui.view)){
   const currentIds=ids();if(requireView().restaurant.readStatus.kind!=='RESULTS'||!currentIds.length||!currentIds.includes(state.ui.candidateId??'')){
    actions.closeAnswer();closePhotos();state.ui.view='CANDIDATES';state.ui.atEnd=false;
   }
  }
  renderShare();
  const real=!!state.view,pending=state.pendingCase,has=real||!!pending,mode=pending?'CANDIDATES':state.ui.view;caseScroller.dataset.view=mode;show('home',!has);show('case-workspace',has);show('workspace-composer',has&&['CANDIDATES','DETAILS'].includes(mode));const conditionRow=document.querySelector<HTMLElement>('.workspace-conditions')!;conditionRow.hidden=mode==='SAVED'||mode==='HANDOFF';
  for(const row of $('case-list').querySelectorAll<HTMLElement>('.case-link'))row.classList.toggle('active',real&&row.dataset.caseId===requireView().case.caseId);
  if(real&&caseScroller.dataset.caseId!==requireView().case.caseId){caseScroller.scrollTop=0;caseScroller.dataset.caseId=requireView().case.caseId;}
  if(!has){caseScroller.scrollTop=0;$('topbar').classList.remove('scrolled');if($('error').parentElement===caseScroller)$('workspace-composer').before($('error'));}else if($('error').parentElement!==caseScroller)$('messages').after($('error'));
  const parent=has?$('workspace-composer'):$('home-composer');if($('composer').parentElement!==parent)parent.append($('composer'));resizeMessage();updateComposerClearance();
  const asking=real&&state.ui.view==='DETAILS';$('message').setAttribute('aria-label',asking?'Restaurant question':'Plan message');
  const waiting=state.asking||questionPending();
  const composerBusy=Boolean(state.sending||waiting);
  $('composer').dataset.busy=String(composerBusy);
  $('message').readOnly=Boolean(state.sending&&state.updating);
  $('send').setAttribute('aria-busy',String(composerBusy));
  $('send').disabled=state.blocked||waiting||(asking&&!canAskCurrentPlace());
  if(!has){renderCaseTitle('');pilotView("HOME");renderPilotBookingFeedback(undefined);$('brand').classList.remove('working');show('progress',false);show('feedback',false);renderPhotos();syncComposerPlaceholder();return;}
  if(pending){
   pilotView("READING");renderPilotBookingFeedback(undefined);
   caseScroller.scrollTop=0;delete caseScroller.dataset.caseId;
   reconcileSlot();
   renderCaseTitle(pending.title,pending);
   for(const id of ['candidate-panel','details','handoff','saved-panel','batch-end','empty-state','understanding-error','scope-notice','revision-changes','partial-source-note','replenishment-notice','clarification-reply','messages','feedback','mode-note','use-location','saved'])show(id,false);
   $('request-conditions').replaceChildren();delete $('request-conditions').dataset.signature;conditionRow.hidden=false;conditionRow.style.visibility='hidden';renderProgress();syncComposerPlaceholder();return;
  }
  const r=requireView().restaurant,candidateIds=ids();
  let currentId=state.ui.candidateId;
  if(!r.progress.active&&!retainQuestionDetails){
    if(r.readStatus.kind!=='RESULTS'||!candidateIds.length)currentId=null;
    else if(!candidateIds.includes(currentId??''))currentId=candidateIds[0];
  }else if(!currentId||!r.candidates.some(c=>c.restaurant.id===currentId)){
    currentId=candidateIds[0]||currentId;
  }
  if(currentId!==state.ui.candidateId){
    state.ui.candidateId=currentId;clearSlotSelection();state.detailKey='';state.handoffKey='';
  }
  reconcileSlot();
  renderCaseTitle(requireView().case.title,requireView().case.caseId);const savedCount=(r.shortlistCandidateIds||[]).length;text('saved-count',savedCount);show('saved-count',savedCount>0);$('saved').setAttribute('aria-label',savedCount>0?'Saved '+savedCount:'Saved');
  const replacingResults=!!state.updating;
  renderConditions();renderChanges();renderProgress();
  if(replacingResults)show('revision-changes',false);
  const end=!replacingResults&&mode==='CANDIDATES'&&state.ui.atEnd&&!r.progress.active&&requireView().case.phase==='PRESENT_RESULTS';
  show('candidate-panel',!replacingResults&&mode==='CANDIDATES'&&!!candidate()&&!end&&(!state.preview||state.preview.phase==='card'));show('batch-end',end);show('details',!replacingResults&&mode==='DETAILS'&&!!candidate());show('saved-panel',mode==='SAVED');show('saved',mode!=='SAVED');conditionRow.hidden=['SAVED','HANDOFF'].includes(mode);conditionRow.style.visibility=mode==='CANDIDATES'&&(state.preview&&state.preview.phase==='understanding'||!candidate()&&!$('request-conditions').childElementCount&&(r.progress.active||requireView().case.phase==='UNDERSTANDING'))?'hidden':'';show('handoff',!replacingResults&&mode==='HANDOFF'&&!!candidate());
  $('find-more').disabled=state.blocked;
  if(!replacingResults){
    if(mode==='CANDIDATES'&&!end)renderCard();if(mode==='DETAILS')renderDetails();if(mode==='SAVED')renderSaved();if(mode==='HANDOFF')renderHandoff();
  }
  renderPhotos();
  renderReadState(!!end);
  const pilotCase = requireView().case;
  pilotView(replacingResults ? "READING" : mode!=="CANDIDATES" ? mode : end ? "END" : r.progress.active ? "READING" : !$("empty-state").hidden ? "EMPTY" : "CANDIDATES",pilotCase.caseId);
  renderPilotBookingFeedback(pilotCase.caseId);
  const busy=!!(pending||state.preview||state.sending||state.researching||state.blocked||r.progress.active||['UNDERSTANDING','SEARCHING'].includes(requireView().case.phase));
  const clarifying=!busy&&mode==='CANDIDATES'&&requireView().case.phase==='NEEDS_INPUT';
  const replies=clarifying?requireView().conversation.messages.filter(message=>message.role==='USER'):[];
  const reply=replies.at(-1)?.content||'';
  text('clarification-reply',reply);show('clarification-reply',!!reply);
  const message=clarifying?r.clarificationQuestion||'':!busy&&mode==='CANDIDATES'&&r.progress.stopped&&!r.readStatus.replenishmentNotice?'Search stopped.':'';
  text('messages',message);show('messages',!!message);
  const area=r.intentDraft?.area,needsLocation=!!area&&isDeviceNearbyArea(area.query)&&!area.coordinates;
  show('use-location',mode==='CANDIDATES'&&!busy&&((r.missingRequiredFields||[]).includes('location')||needsLocation));
  $('use-location').disabled=!!state.locating;
  if(mode!=='CANDIDATES'){
    if(!replacingResults)show('progress',false);
    for(const id of ['empty-state','understanding-error','partial-source-note','messages','use-location'])show(id,false);
  }
  show('mode-note',requireView().mode==='FIXTURE');text('mode-note','Fixture only. No real availability or reservations.');savePosition();clearTimeout(state.expiry);
  const expiry=Object.values(r.availability).flat().map((o)=>Date.parse(o.displayExpiresAt??'')).filter(t=>t>Date.now()).sort((a,b)=>a-b)[0];if(expiry)state.expiry=setTimeout(()=>{reconcileSlot();render();},Math.min(expiry-Date.now()+10,2147483647));show('feedback',state.feedbackPrompts.has(requireView().case.caseId));syncComposerPlaceholder();
}
