import { isPilot } from "./pilot-telemetry.js";
import { $, report, state } from "./runtime.js";
import { api } from "./transport.js";

const sharedCases = new Set<string>();
let activeCase: string | undefined;
let useful: boolean | undefined;
let bookingDraft: {caseId: string; departureId: string; answer: string} | undefined;

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function renderPilotFeedback(caseId: string | undefined, showUseful: boolean) {
  if (!isPilot) return;
  if (activeCase !== caseId) {
    activeCase = caseId;
    useful = undefined;
    bookingDraft = undefined;
    byId("pilot-booking-feedback").hidden = true;
    byId<HTMLInputElement>("pilot-usefulness-note").value = "";
  }
  const shared = !!caseId && sharedCases.has(caseId);
  byId("pilot-usefulness").hidden = !showUseful;
  byId("pilot-usefulness-options").hidden = shared || useful !== undefined;
  byId("pilot-usefulness-form").hidden = shared || useful === undefined;
  byId("pilot-usefulness-thanks").hidden = !shared;
}

export function stagePilotBookingFeedback(caseId: string, departureId: string, answer: string): boolean {
  if (!isPilot || answer === "SKIP") return false;
  bookingDraft = {caseId,departureId,answer};
  const note = byId<HTMLInputElement>("pilot-booking-note");
  note.value = "";
  byId("pilot-booking-feedback").hidden = false;
  note.focus();
  return true;
}

export function initializePilotFeedback(preferredChannel: string | null | undefined,
  saveBooking: (caseId: string,departureId: string,answer: string,note?: string)=>Promise<void>) {
  if (!isPilot) return;
  const preferences = byId<HTMLFormElement>("pilot-preferences");
  preferences.hidden = !!preferredChannel;
  preferences.onsubmit = async event => {
    event.preventDefault();
    const channel = byId<HTMLSelectElement>("pilot-channel").value;
    const note = byId<HTMLInputElement>("pilot-channel-note").value;
    try {
      await api("/api/pilot-preferences",{method:"POST",body:JSON.stringify({channel,note})});
      preferences.hidden = true;
    } catch (error) { report(error); }
  };
  for (const [id,value] of [["pilot-useful-yes",true],["pilot-useful-no",false]] as const) byId(id).onclick = () => {
    useful = value;
    byId("pilot-usefulness-options").hidden = true;
    byId("pilot-usefulness-form").hidden = false;
    byId<HTMLInputElement>("pilot-usefulness-note").focus();
  };
  byId<HTMLFormElement>("pilot-usefulness-form").onsubmit = async event => {
    event.preventDefault();
    const caseId = state.view?.case.caseId;
    if (!caseId || useful === undefined) return;
    const comment = byId<HTMLInputElement>("pilot-usefulness-note").value;
    try {
      await api("/api/pilot-feedback",{method:"POST",body:JSON.stringify({caseId,useful,comment})});
      sharedCases.add(caseId);
      if (state.view?.case.caseId === caseId) renderPilotFeedback(caseId,true);
    } catch (error) { report(error); }
  };
  byId<HTMLFormElement>("pilot-booking-feedback").onsubmit = async event => {
    event.preventDefault();
    const draft = bookingDraft;
    if (!draft) return;
    await saveBooking(draft.caseId,draft.departureId,draft.answer,byId<HTMLInputElement>("pilot-booking-note").value);
    if (draft === bookingDraft && $("feedback").hidden) {
      bookingDraft = undefined;
      byId("pilot-booking-feedback").hidden = true;
    }
  };
}
