import assert from "node:assert/strict";
import test from "node:test";
import { localFixture } from "./browser-read-test-fixtures.js";
import { BrowserTaskExecutor, type BrowserExecutionDiagnostic } from "../../infrastructure/browser/browser-task-executor.js";
import { TabelogBrowserAvailability } from "../../integrations/tabelog/tabelog-browser-availability.js";

const date = "2026-11-03";
const slot = { time: "19:00", url: "/en/booking/form_course/new?rcd=13123456&member=2&visit_date=20261103&visit_time=1900" };
const calendar = { base_date: { year: 2026, month: 11, day: 3 }, members: 2 };

function outlet(id: string, outletName: string, detail: string) {
  return { restaurant: { id, outletName, address: "1-1 Ginza, Tokyo", sourceIds: { tabelog: "tokyo/A1301/A130101/13123456", tabelogNativeDetailUri: detail }, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" as const };
}

async function check(pages: Record<string, string>, candidate: ReturnType<typeof outlet>, diagnostic: { onDiagnostic?: (value: BrowserExecutionDiagnostic) => void } = {}) {
  const executor = new BrowserTaskExecutor(localFixture(pages), { maxAutomaticElapsedMs: 30_000, maxOperationsPerCandidate: 24, maxModelCallsPerCandidate: 6, maxModelCallsTotal: 12, ...diagnostic });
  try {
    const result = await new TabelogBrowserAvailability(executor).check({ candidates: [candidate], candidateIds: [candidate.restaurant.id], date, partySize: 2, timeWindow: { earliest: "19:00", latest: "19:00" }, hardCriteria: [] }, AbortSignal.timeout(30_000));
    assert.ok(result.evidence.some(row => row.kind === "ENTITY_MATCH" && row.entityMatch?.confidence === "HIGH"));
    return result;
  } finally { await executor.close(); }
}

test("G3 real Chromium Japanese outlet needs captured data response rather than a private slot class", async () => {
  const detail = "https://tabelog.com/tokyo/A1301/A130101/13123456/";
  const endpoint = "https://tabelog.com/en/booking/calendar/find_vacancy?rst_id=13123456&svd=20261103&svps=2";
  const candidate = outlet("response-only", "Response Only", detail);
  for (const captured of [false, true]) {
    const html = `<title>Response Only</title><link rel="canonical" href="${detail}"><script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: candidate.restaurant.outletName, address: candidate.restaurant.address })}</script>
      <h1>Response Only</h1><p>予約 人数 Availability</p><select name="party"><option value="2">2</option></select><select name="date"><option value="2026-11-03">2026-11-03</option></select>
      <button class="slot ${captured ? "renamed-319" : "is-available"}" data-time="19:00">19:00</button>${captured ? `<script>fetch(${JSON.stringify(endpoint)}).then(r=>r.json())</script>` : ""}`;
    const result = await check({ [detail]: html, [endpoint]: JSON.stringify({ ...calendar, selection: [slot] }) }, candidate);
    assert.equal(result.availabilityChecks[candidate.restaurant.id]?.status, captured ? "AVAILABLE" : "UNKNOWN", "data response is mandatory; class-only stock must not reach an offer");
    assert.equal(result.offers.length, captured ? 1 : 0);
  }
});

test("G3 real Chromium passive vacancy capture surfaces changed JSON without losing same-outlet identity", async () => {
  // Only HTTP is stubbed. Chromium capture, native identity, the Executor, Adapter and grounding are real.
  // Isolated Guard admission stays covered by the receiver fixtures.
  const sourceUrl = "https://tabelog.com/en/tokyo/A1301/A130101/13123456/";
  const endpoint = "https://tabelog.com/en/booking/calendar/find_vacancy/?rst_id=13123456&svd=20261103&svps=2";
  const candidate = outlet("chromium-response", "Response Fixture", sourceUrl);
  const html = `<title>Response Fixture</title><link rel="canonical" href="${sourceUrl}"><script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: candidate.restaurant.outletName, address: candidate.restaurant.address })}</script>
    <h1>Response Fixture</h1><p>Availability</p><select name="party"><option value="2" selected>2 guests</option></select><select name="date"><option value="2026-11-03" selected>2026-11-03</option></select>
    <div class="p-booking-calendar"><button aria-selected="true" data-year="2026" data-month="11" data-day="3">3</button><fieldset><legend>Guests</legend><button aria-pressed="true">2</button></fieldset></div>
    <script>fetch(${JSON.stringify(endpoint)}).then(r=>r.json()).then(()=>document.body.dataset.loaded='true')</script>`;
  for (const malformed of [false, true]) {
    const body = { ...calendar, selection: malformed ? "changed-layout" : { 0: slot } };
    const diagnostics: BrowserExecutionDiagnostic[] = [];
    const result = await check({ [sourceUrl]: html, [endpoint]: JSON.stringify(body) }, candidate, { onDiagnostic: value => diagnostics.push(value) });
    assert.equal(result.availabilityChecks[candidate.restaurant.id]?.status, malformed ? "UNKNOWN" : "AVAILABLE");
    if (malformed) {
      assert.equal(result.metadata.failureCode, "SOURCE_STRUCTURE_CHANGED", "real captured JSON drift must reach the final result");
      assert.equal(result.offers.length, 0);
      assert.ok(diagnostics.some(row => String(row.event) === "SOURCE_STRUCTURE_CHANGED"));
    } else assert.equal(result.offers[0]?.dateTime, "2026-11-03T19:00:00+09:00");
  }
});
