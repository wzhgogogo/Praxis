import { WorkspaceRequestError } from "../application/workspace-request-error.js";
import type { PilotClientEvent } from "../infrastructure/postgres/postgres-pilot-store.js";

const views = ["HOME","CANDIDATES","DETAILS","SAVED","HANDOFF","READING","EMPTY","END","PHOTOS","ANSWER","PLANS"];
const actions = [
  "send","menu","new-case","case-link","stop","question-stop","next","previous","details-button","choose","departure",
  "direct-source","saved","bookmark","refresh","find-more","empty-more","empty-retry","use-location","cover-open",
  "detail-photo-open","pilot-preference-save","pilot-booking-save","logout",
];
const boundedTime = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 86_400_000;
const allowed = (values: readonly string[]) => (value: unknown): boolean => typeof value === "string" && values.includes(value);
const schemas: Record<string,Record<string,(value: unknown)=>boolean>> = {
  VIEW_ENTER:{view:allowed(views)},
  VIEW_LEAVE:{view:allowed(views),wall_ms:boundedTime,visible_ms:boundedTime},
  UI_CLICK:{action:allowed(actions)},
  RESULT_SHARED:{restaurantCount:value=>typeof value==="number" && Number.isInteger(value) && value>=1 && value<=10},
  SESSION_ENV:{size:allowed(["COMPACT","WIDE"]),platform:allowed(["TOUCH","POINTER"]),webview:value=>typeof value==="boolean"},
  SSE_RECONNECTED:{},
  CLIENT_ERROR:{code:allowed(["SCRIPT_ERROR","UNHANDLED_REJECTION","INVALID_STREAM_DATA"])},
};

function object(value: unknown): value is Record<string,unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function invalid(): never {
  throw new WorkspaceRequestError(400,"INVALID_PILOT_EVENTS","Invalid analytics event batch.");
}

export function parsePilotClientEvents(body: Record<string,unknown>): {clientSessionId: string; events: PilotClientEvent[]} {
  const {clientSessionId, events} = body;
  if (Object.keys(body).length !== 2 || typeof clientSessionId !== "string"
    || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(clientSessionId)
    || !Array.isArray(events) || events.length < 1 || events.length > 20) invalid();
  return {clientSessionId,events:events.map((event:unknown):PilotClientEvent=>{
    if (!object(event)) invalid();
    const {type,caseId,seq,props} = event;
    if (typeof type !== "string" || !Object.hasOwn(schemas,type) || !object(props)
      || Object.keys(event).some(key=>!["type","caseId","seq","props"].includes(key))
      || caseId !== undefined && (typeof caseId !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(caseId))
      || typeof seq !== "number" || !Number.isInteger(seq) || seq < 1 || seq > 2_147_483_647) invalid();
    const schema = schemas[type]!;
    if (Object.keys(props).length !== Object.keys(schema).length
      || Object.entries(schema).some(([key,validate])=>!validate(props[key]))
      || type === "RESULT_SHARED" && !caseId
      || type === "VIEW_LEAVE" && Number(props.visible_ms)>Number(props.wall_ms)) invalid();
    return {type,seq,props:props as PilotClientEvent["props"],...(typeof caseId === "string" ? {caseId} : {})};
  })};
}
