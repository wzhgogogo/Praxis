import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrowserSnapshot } from "../../infrastructure/browser/browser-runtime.js";
import { hasTabelogSelectedQuery, observedTabelogQuerySelections, tabelogCapturedSlots } from "./tabelog-query-controls.js";
import { tabelogAvailabilityCompletion } from "./tabelog-browser-availability.js";
import { inspectTabelogVacancyResponse } from "./tabelog-vacancy-response.js";
const url = "https://tabelog.com/en/tokyo/A1301/A130101/123/";
const date = "2026-11-03";
const response = { url: "https://tabelog.com/en/booking/calendar/find_vacancy?rst_id=123&svd=20261103&svps=2", status: 200, sequence: 1, observedAt: "2026-10-29T09:00:00Z",
  body: { base_date: { year: 2026, month: 11, day: 3 }, members: 2, selection: [{ time: "19:00", url: "/en/booking/form_course/new?rcd=123&member=2&visit_date=20261103&visit_time=1900" }] } };
const snapshot = (html: string, responses: BrowserSnapshot["responses"] = []): BrowserSnapshot => ({ url, title: "Constructed public selection", text: "Public calendar", html, responses });
const native = '<label for="day">Date</label><input id="day" type="date" value="2026-11-03"><label for="people">Guests</label><select id="people"><option value="2" selected>2 guests</option></select>';
const aria = '<table><caption>Nov 2026</caption><tr><td><span aria-current="date">3</span></td></tr></table><fieldset><legend>Guests</legend><button aria-pressed="true">2</button></fieldset>';

test("Tabelog query confirmation uses public native or ARIA values and rejects public contradictions", () => {
  for (const html of [native, aria, '<label>Date<input type="date" value="2026-11-03"></label><label>Guests<select><option selected value="2">2 guests</option></select></label>']) {
    assert.equal(hasTabelogSelectedQuery(snapshot(html), date, 2), true);
    assert.equal(hasTabelogSelectedQuery(snapshot(html), date, 3), false);
    assert.equal(hasTabelogSelectedQuery(snapshot(html), "2026-11-04", 2), false);
    assert.equal(hasTabelogSelectedQuery(snapshot(html.replace('>2</button>', '>3</button>').replace('value="2"', 'value="3"')), date, 2), false);
  }
  for (const html of [native.replace('2026-11-03', '2026-11-04'), aria.replace('>2</button>', '>3</button>')]) {
    assert.equal(hasTabelogSelectedQuery(snapshot(html, [response]), date, 2), false, "public contradictory state invalidates an earlier matching response");
    assert.equal(tabelogCapturedSlots(snapshot(html, [response]), date, 2), undefined);
  }
});

test("Tabelog class-only state is unknown; a precisely bound response works without private markers", () => {
  const privateHtml = '<div class="p-booking-calendar"><p class="is-current" data-year="2026" data-month="11" data-day="3">3</p><button class="p-booking-calendar__people-button is-active">2</button></div>';
  assert.equal(hasTabelogSelectedQuery(snapshot(privateHtml), date, 2), false);
  for (const html of [privateHtml, '<main>Read calendar response</main>']) {
    assert.equal(hasTabelogSelectedQuery(snapshot(html, [response]), date, 2), true);
    assert.deepEqual(tabelogCapturedSlots(snapshot(html, [response]), date, 2), { availableSlots: ["19:00"], hasExplicitSlotUi: true });
  }
  assert.deepEqual(inspectTabelogVacancyResponse(snapshot("", [response]), date, 2), {
    status: "OBSERVED", availableSlots: ["19:00"], hasExplicitSlotUi: true,
    formCourseLinks: [{ time: "19:00", url: response.body.selection[0]!.url }],
    sourceResponse: { sequence: response.sequence, url: response.url, observedAt: response.observedAt },
  }, "C-facing response output retains the validated original link and response provenance");
  assert.equal(hasTabelogSelectedQuery(snapshot("", [response]), date, 3), false);
});

test("recorded 07 date response remains confirmed while the guest carousel is still below ten",async()=>{
  const {readFile}=await import('node:fs/promises');const {tabelogAvailabilityCompletion}=await import('./tabelog-browser-availability.js');
  const recorded=JSON.parse(await readFile('src/harness/fixtures/seed-readiness/calendar-record.json','utf8')),html=await readFile('src/harness/fixtures/seed-readiness/calendar-before-paging.html','utf8');
  const page:BrowserSnapshot={url:recorded.pageUrl,title:'Recorded calendar',text:'Recorded calendar',html,settlement:'SETTLED',responses:[recorded.response]};
  const assessment=tabelogAvailabilityCompletion(page,{date:'2026-11-18',partySize:10,timeWindow:{earliest:'19:00',latest:'19:00'}});
  assert.equal(assessment.complete,false);assert.deepEqual(assessment.confirmedFields,['DATE']);assert.match(assessment.reason,/10/);
  const groups=recorded.controls.map((row:{detail:{controls:Array<{label:string;value:string}>}})=>row.detail.controls.filter(c=>c.label.startsWith('Guests ')).map(c=>c.value));
  assert.deepEqual(groups[0],['1','2','3','4','5','6']);assert.deepEqual(groups[1],['2','3','4','5','6','7']);
  assert.ok(groups.every((g:string[])=>!g.includes('10')),'recording never reached or selected ten');
});

test("Tabelog aria-labelledby preserves DOM order and duplicate ID matches", () => {
  const observed = (labels: string, references: string) => observedTabelogQuerySelections(snapshot(
    labels + '<button aria-labelledby="' + references + '" aria-pressed="true">2</button>',
  )).people;
  assert.deepEqual(observed('<span id="first">Party</span><span id="last">size</span>', "last first"), [2]);
  assert.deepEqual(observed('<span id="last">size</span><span id="first">Party</span>', "first last"), []);
  assert.deepEqual(observed(
    '<span id="same" hidden>Wrong</span><span id="same">Party</span><span id="same">size</span>',
    "same same",
  ), [2]);
  assert.deepEqual(observed('<span id="same">size</span><span id="same">Party</span>', "same"), []);
});

test("Tabelog keeps public label precedence and selects only visible direct options", () => {
  const samples = [
    '<label hidden for="n">Date</label><label for="n">Party&nbsp;size</label><label for="n">Date</label>'
      + '<select id="n"><option value="3">3</option><option value="2" selected>2&nbsp;guests</option></select>',
    '<label>People<select><option value="3" selected hidden>3</option><option>2 guests</option></select></label>',
    '<section aria-label="Guests"><h2>Date</h2><input type="number" value="2"></section>',
    '<section><h2>Party&#32;size</h2><div><button aria-pressed="true">2</button></div></section>',
    '<fieldset><legend>Members</legend><label aria-label="Date">Guests<input type="number" value="2"></label></fieldset>',
    '<section><span aria-hidden="true">Date</span><p>人数</p><button aria-selected="true">2名</button></section>',
    '<label>Guests<select><optgroup label="Nested"><option selected value="3">3</option></optgroup><option value="2">2</option></select></label>',
  ];
  for (const html of samples) {
    assert.deepEqual(observedTabelogQuerySelections(snapshot(html)), { dates: [], people: [2] }, html);
  }
  const ambiguous = '<section><h2>Guests</h2><span>People</span><button aria-pressed="true">2</button></section>';
  assert.deepEqual(observedTabelogQuerySelections(snapshot(ambiguous)), { dates: [], people: [] });
});

test("Tabelog completion rereads mutated snapshots and binds inventory to the newest response", () => {
  const request = { date, partySize: 2, timeWindow: { earliest: "19:00", latest: "19:00" } };
  const page = snapshot(native, [response]);
  assert.equal(tabelogAvailabilityCompletion(page, request).complete, true);

  Object.assign(page, { html: native.replace('value="2" selected>2', 'value="3" selected>3') });
  assert.deepEqual(tabelogAvailabilityCompletion(page, request).confirmedFields, ["DATE"]);
  assert.equal(tabelogAvailabilityCompletion(page, request).complete, false);
  assert.equal(tabelogCapturedSlots(page, date, 2), undefined);

  Object.assign(page, { html: native.replace('value="2026-11-03"', 'value="2026-11-04"') });
  assert.deepEqual(tabelogAvailabilityCompletion(page, request).confirmedFields, ["DATE", "PARTY_SIZE"]);
  assert.equal(tabelogAvailabilityCompletion(page, request).complete, false);
  assert.equal(tabelogCapturedSlots(page, date, 2), undefined);

  const newer = { ...response, sequence: 2, status: 500 };
  Object.assign(page, { html: native, responses: [newer, response] });
  assert.equal(hasTabelogSelectedQuery(page, date, 2), true, "visible selection is still confirmed");
  assert.deepEqual(tabelogAvailabilityCompletion(page, request).confirmedFields, []);
  assert.equal(tabelogAvailabilityCompletion(page, request).complete, false);
  assert.equal(tabelogCapturedSlots(page, date, 2), undefined);
  Object.assign(page, { responses: [newer, { ...response, sequence: 3 }] });
  assert.deepEqual(tabelogCapturedSlots(page, date, 2), { availableSlots: ["19:00"], hasExplicitSlotUi: true });
  assert.equal(tabelogAvailabilityCompletion(page, request).complete, true);
});
