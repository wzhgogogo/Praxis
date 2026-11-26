export const isPilot = document.body.dataset.authMode === "PILOT";

let redirecting = false;
export function pilotUnauthorized(status: number): boolean {
  if (!isPilot || status !== 401) return false;
  if (!redirecting) {
    redirecting = true;
    location.replace("/login");
  }
  return true;
}

type Props = Record<string,string | number | boolean>;
type Event = {type: string; seq: number; props: Props; caseId?: string};
const queue: Event[] = [];
let clientSessionId: string | undefined;
let sequence = 0;
let timer: number | undefined;
let uploading = false;
let current: {view: string; caseId?: string; started: number; visibleSince: number | undefined; visible: number} | undefined;

const clickIds = new Set([
  "send","menu","new-case","stop","question-stop","next","previous","details-button","choose","departure","direct-source",
  "saved","bookmark","refresh","find-more","empty-more","empty-retry","use-location","cover-open","detail-photo-open",
  "pilot-useful-yes","pilot-useful-no","pilot-usefulness-save","pilot-preference-save","pilot-booking-save","logout",
]);
const touch = () => matchMedia("(pointer: coarse)").matches;
function body(events: Event[]) {
  return JSON.stringify({clientSessionId,events});
}
function schedule() {
  if (timer === undefined && !redirecting) timer = window.setTimeout(()=>void flush(),5_000);
}
async function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (uploading || !queue.length || redirecting) return;
  uploading = true;
  const events = queue.slice(0,20);
  try {
    const response = await fetch("/api/pilot-events",{method:"POST",headers:{"content-type":"application/json"},
      body:body(events),signal:AbortSignal.timeout(4_000)});
    if (pilotUnauthorized(response.status) || response.ok || response.status < 500) {
      const last = events.at(-1)!.seq;
      while (queue.length && queue[0]!.seq <= last) queue.shift();
    }
  } catch { /* Retain the bounded batch for the next attempt. */ }
  finally {
    uploading = false;
    if (queue.length) schedule();
  }
}
export function pilotEvent(type: string, props: Props, caseId = current?.caseId) {
  if (!clientSessionId || redirecting) return;
  if (queue.length === 60) queue.shift();
  queue.push({type,seq:++sequence,props,...(caseId ? {caseId} : {})});
  if (queue.length >= 20 && timer === undefined && !uploading) void flush();
  else schedule();
}

function leave() {
  if (!current) return;
  const now = performance.now();
  const time = current.visible + (current.visibleSince === undefined ? 0 : now-current.visibleSince);
  pilotEvent("VIEW_LEAVE",{view:current.view,wall_ms:Math.min(86_400_000,Math.round(now-current.started)),
    visible_ms:Math.min(86_400_000,Math.round(time))},current.caseId);
  current = undefined;
}

export function pilotView(view: string, caseId?: string) {
  if (!clientSessionId || current?.view === view && current.caseId === caseId) return;
  leave();
  const started = performance.now();
  current = {view,caseId,started,visibleSince:document.hidden ? undefined : started,visible:0};
  pilotEvent("VIEW_ENTER",{view},caseId);
}

export function initializePilotTelemetry() {
  if (!isPilot || clientSessionId) return;
  clientSessionId = crypto.randomUUID();
  pilotEvent("SESSION_ENV",{size:innerWidth<960 ? "COMPACT" : "WIDE",platform:touch() ? "TOUCH" : "POINTER",
    webview:/Line\/|MicroMessenger|FBAN|FBAV|Instagram/i.test(navigator.userAgent)});
  document.addEventListener("click",event=>{
    const control = event.target instanceof Element ? event.target.closest("button,a") : null;
    if (!control) return;
    const action = control.classList.contains("case-link") ? "case-link" : control.id;
    if (action === "case-link" || clickIds.has(action)) pilotEvent("UI_CLICK",{action});
  },true);
  document.addEventListener("visibilitychange",()=>{
    if (!current) return;
    const now = performance.now();
    if (document.hidden && current.visibleSince !== undefined) {
      current.visible += now-current.visibleSince;
      current.visibleSince = undefined;
    } else if (!document.hidden && current.visibleSince === undefined) {
      current.visibleSince = now;
    }
  });
  let resume: {view: string; caseId?: string} | undefined;
  window.addEventListener("pagehide",()=>{
    if (current) resume = {view:current.view,caseId:current.caseId};
    leave();
    for (let offset=0; offset<queue.length; offset+=20) {
      const payload = body(queue.slice(offset,offset+20));
      if (!navigator.sendBeacon("/api/pilot-events",new Blob([payload],{type:"application/json"}))) break;
    }
  });
  window.addEventListener("pageshow",event=>{
    if (event.persisted && resume) pilotView(resume.view,resume.caseId);
  });
  window.addEventListener("error",()=>pilotEvent("CLIENT_ERROR",{code:"SCRIPT_ERROR"}));
  window.addEventListener("unhandledrejection",()=>pilotEvent("CLIENT_ERROR",{code:"UNHANDLED_REJECTION"}));
}
