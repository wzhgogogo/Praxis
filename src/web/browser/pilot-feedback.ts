import { isPilot } from "./pilot-telemetry.js";
import { $, report, state } from "./runtime.js";
import { actions } from "./actions.js";

type SaveBooking = (caseId: string, departureId: string, answer: string, note?: string, closePrompt?: boolean) => Promise<boolean>;
type BookingDraft = { departureId: string; answer: string; saving: Promise<boolean> };
const sharedCases = new Set<string>();
const bookingDrafts = new Map<string, BookingDraft>();
let activeCase: string | undefined;
let useful: { answer: boolean; saving: Promise<boolean> } | undefined;

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function renderPilotBookingFeedback(caseId: string | undefined) {
  if (!isPilot) return;
  const draft = caseId ? bookingDrafts.get(caseId) : undefined;
  const prompting = caseId ? state.feedbackPrompts.get(caseId)?.departure.id : undefined;
  const editing = !!draft && draft.departureId === prompting;
  $("feedback").querySelector<HTMLElement>(".answers")!.hidden = editing;
  byId("pilot-booking-feedback").hidden = !editing;
}

export function renderPilotFeedback(caseId: string | undefined, showUseful: boolean) {
  if (!isPilot) return;
  if (activeCase !== caseId) {
    activeCase = caseId;
    useful = undefined;
    byId<HTMLInputElement>("pilot-booking-note").value = "";
    byId<HTMLInputElement>("pilot-usefulness-note").value = "";
  }
  renderPilotBookingFeedback(caseId);
  const shared = !!caseId && sharedCases.has(caseId);
  byId("pilot-usefulness").hidden = !showUseful;
  byId("pilot-usefulness-options").hidden = shared || useful !== undefined;
  byId("pilot-usefulness-form").hidden = shared || useful === undefined;
  byId("pilot-usefulness-thanks").hidden = !shared;
}

export function stagePilotBookingFeedback(caseId: string, departureId: string, answer: string, save: SaveBooking): boolean {
  if (!isPilot) return false;
  const existing = bookingDrafts.get(caseId);
  if (existing?.departureId === departureId) {
    if (answer === "SKIP") {
      bookingDrafts.delete(caseId);
      state.feedbackPrompts.delete(caseId);
      $("feedback").hidden = true;
    }
    return true;
  }
  if (answer === "SKIP") return false;
  bookingDrafts.set(caseId,{departureId,answer,saving:save(caseId,departureId,answer,undefined,false)});
  renderPilotBookingFeedback(caseId);
  const note = byId<HTMLInputElement>("pilot-booking-note");
  note.value = "";
  note.focus();
  return true;
}

async function saveUsefulness(caseId: string, useful: boolean, comment?: string): Promise<boolean> {
  try {
    await actions.api("/api/pilot-feedback",{method:"POST",keepalive:true,body:JSON.stringify({caseId,useful,comment})});
    return true;
  } catch (error) {
    if (state.view?.case.caseId === caseId) report(error);
    return false;
  }
}

export function initializePilotFeedback(preferredChannel: string | null | undefined, saveBooking: SaveBooking) {
  if (!isPilot) return;
  const preferences = byId<HTMLFormElement>("pilot-preferences");
  preferences.hidden = !!preferredChannel;
  preferences.onsubmit = async event => {
    event.preventDefault();
    const channel = byId<HTMLSelectElement>("pilot-channel").value;
    const note = byId<HTMLInputElement>("pilot-channel-note").value;
    try {
      await actions.api("/api/pilot-preferences",{method:"POST",body:JSON.stringify({channel,note})});
      preferences.hidden = true;
    } catch (error) { report(error); }
  };
  for (const [id,value] of [["pilot-useful-yes",true],["pilot-useful-no",false]] as const) byId(id).onclick = () => {
    const caseId = state.view?.case.caseId;
    if (!caseId || useful) return;
    useful = {answer:value,saving:saveUsefulness(caseId,value)};
    renderPilotFeedback(caseId,true);
    byId<HTMLInputElement>("pilot-usefulness-note").focus();
  };
  byId<HTMLFormElement>("pilot-usefulness-form").onsubmit = async event => {
    event.preventDefault();
    const caseId = state.view?.case.caseId;
    const draft = useful;
    if (!caseId || !draft) return;
    const comment = byId<HTMLInputElement>("pilot-usefulness-note").value.trim();
    const answerSaved = await draft.saving;
    if ((!comment && answerSaved) || await saveUsefulness(caseId,draft.answer,comment || undefined)) {
      sharedCases.add(caseId);
      if (state.view?.case.caseId === caseId) renderPilotFeedback(caseId,true);
    }
  };
  byId<HTMLFormElement>("pilot-booking-feedback").onsubmit = async event => {
    event.preventDefault();
    const caseId = state.view?.case.caseId;
    const draft = caseId ? bookingDrafts.get(caseId) : undefined;
    if (!caseId || !draft) return;
    const note = byId<HTMLInputElement>("pilot-booking-note").value.trim();
    await draft.saving;
    if (await saveBooking(caseId,draft.departureId,draft.answer,note || undefined)) {
      if (bookingDrafts.get(caseId) === draft) bookingDrafts.delete(caseId);
      if (state.view?.case.caseId === caseId) renderPilotBookingFeedback(caseId);
    }
  };
}
