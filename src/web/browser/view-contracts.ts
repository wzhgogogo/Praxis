/** Data-only subset of the public application workspace DTO. No server implementation imports.
 * Structural assignability is checked against RestaurantCaseView in slot-selection.test.ts. */
export interface WorkspaceUser { id:string; displayName:string }
export interface CaseSummary { caseId:string; conversationId:string; title:string; status:string; phase:string; taskVersion:number; stopped?:boolean; updatedAt:string }
export interface Offer { id:string; dateTime:string; partySize:number; displayExpiresAt?:string; price?:{amount:number;basis:'PER_PERSON'|'TOTAL'} }
export interface Candidate { restaurant:{id:string;outletName:string;address:string;sourceIds:Record<string,string>};matchReasons?:string[];distanceObservation?:{meters:number;centerBasis?:'TASK_LOCATION_RADIUS'|'EVALUATION_LOCATION_RADIUS'|'NAMED_PLACE_RADIUS'} }
export interface SourceQuote {evidenceId?:string;field:string;quote:string;sourceUrl?:string}
interface QuotedBudget {min:number;max:number;quote:string;sourceUrl:string}
export interface Evidence {
 evidenceId:string;candidateId?:string;kind:string;provider:string;sourceUrl?:string;observedAt:string;
 claims:Record<string,string|number|boolean|string[]>;sourceFieldQuotes?:SourceQuote[];
 priceFacts?:{
  dinnerBudgetRangeYen?:QuotedBudget;lunchBudgetRangeYen?:QuotedBudget;
  listedCoursePricesYen?:{amount:number;kind:string;quote:string;sourceUrl:string}[];
 };
}
export interface Condition {text:string;polarity:"POSITIVE"|"NEGATIVE";status:'MET'|'NOT_MET'|'NOT_CHECKED';strength:string;explanation?:string;requiresRestaurantConfirmation?:boolean;evidenceIds:string[];sources:SourceQuote[]}
export interface Citation {text:string;url:string;readAt:string;sourceRow?:{id:string;header:string;value:string}}
export interface Answer {status:'ANSWERED'|'NOT_STATED'|'OUT_OF_SCOPE'|'UNVERIFIED';answer?:string|null;confirmationRequired?:boolean;citations?:Citation[];checkedPages:{url:string;readAt:string}[]}
export interface PageQuestion {requestId:string;question:string;candidateId:string;readRunId?:string;result?:Answer}
export interface Handoff {candidateId:string;offerId:string;provider:string;url:string;continueLabel:string;selectionHint?:string;verificationHint?:string;displayExpiresAt:string;terms:{label:string;citations:Citation[]}[];cancellationNotice?:string;cancellationConfirmation?:string;platformFee?:{amountPerPersonJPY:number}}
export interface FeedbackPrompt {departure:{id:string}}
export interface IntentDraft {area?:{query:string;coordinates?:{latitude:number;longitude:number}};date?:string;timeWindow?:{earliest:string;latest:string};partySize?:number;partySizeSource?:string;budgetPerPerson?:{max:number};criteria:Array<{text:string;polarity:"POSITIVE"|"NEGATIVE"}>;target?:{goal:string;onlineBookingRequired?:true}}
export interface WorkspaceView {
 mode:'FIXTURE'|'LIVE_READ';case:CaseSummary;conversation:{id:string;messages:{role:string;content:string}[]};
 restaurant:{
 requirementRevision:number;searchRevision:number;intentDraft?:IntentDraft;searchLocation?:{label:string}|undefined;
 progress:{stage?:'UNDERSTANDING'|'FINDING'|'CHECKING';active:boolean;stopped:boolean;discoveredCount?:number;checkedCount?:number};
 scopeNotice?:{message:string};
 readStatus:{kind:'PENDING'|'OUT_OF_SCOPE'|'RESULTS'|'NO_QUALIFIED_RESULTS'|'ALL_SOURCES_FAILED'|'MODEL_FAILURE'|'OTHER_FAILURE';emptyReason?:'OUTSIDE_JAPAN'|'LOCATION_UNRESOLVED';replenishmentNotice?:'NO_MORE_RESULTS'|'INCOMPLETE'|'STOPPED';partialSourceFailure:boolean;canContinue:boolean;canRetry:boolean};
 readyCandidateIds:string[];presentedCandidateIds?:string[];slotRefreshCandidateId?:string;candidates:Candidate[];
 availability:Record<string,Offer[]>;availabilityChecks:Record<string,{status:string;displayExpiresAt?:string;evidenceIds:string[];slotRefresh?:true}>;
 readEvidence:Evidence[];currentFactEvidence:Evidence[];conditionStates?:Record<string,Condition[]>;
 savedCandidates:{candidateId:string;outletName:string;current:boolean;reasonCode?:string}[];
 revisionDiff?:{removed:{candidateId:string;outletName:string;reasonCode:string;sourceUrl?:string}[];added:{candidateId:string;outletName:string}[]};
 shortlistCandidateIds?:string[];questionHistory:PageQuestion[];pageQuestion?:PageQuestion;bookingHandoffs?:Handoff[];bookingFeedbackAvailable?:boolean;
 sourceReadContext?:{runId:string;startedAt:string;handleId?:string};clarificationQuestion?:string;searchAlternative?:{area:string;lastArea:string};missingRequiredFields:string[];
 }
}
export interface Photo { id:string;contentUrl:string;provider?:string;sourcePageUrl:string;sourceLabel:string;attribution?:string;authors?:{displayName:string;uri?:string}[] }
export interface PhotoResult {candidateId?:string;photos:Photo[];expiresAt:string;status?:string}

export type ConditionRemoval = { text: string; polarity: "POSITIVE" | "NEGATIVE" } | "BUDGET_PER_PERSON";
