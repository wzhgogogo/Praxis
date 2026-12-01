import { isPilot } from "./pilot-telemetry.js";
import { $, state } from "./runtime.js";

type SaveBooking = (caseId: string, departureId: string, answer: string, note?: string, closePrompt?: boolean) => Promise<boolean>;
type BookingDraft = { departureId: string; answer: string; saving: Promise<boolean> };
const bookingDrafts = new Map<string, BookingDraft>();
let activeCase: string | undefined;

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function renderPilotBookingFeedback(caseId: string | undefined) {
  if (!isPilot) return;
  if (activeCase !== caseId) {
    activeCase = caseId;
    byId<HTMLInputElement>("pilot-booking-note").value = "";
  }
  const draft = caseId ? bookingDrafts.get(caseId) : undefined;
  const prompting = caseId ? state.feedbackPrompts.get(caseId)?.departure.id : undefined;
  const editing = !!draft && draft.departureId === prompting;
  $("feedback").querySelector<HTMLElement>(".answers")!.hidden = editing;
  byId("pilot-booking-feedback").hidden = !editing;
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

export function initializePilotFeedback(saveBooking: SaveBooking) {
  if (!isPilot) return;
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
