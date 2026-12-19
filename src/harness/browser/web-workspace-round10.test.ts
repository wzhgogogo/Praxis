import assert from "node:assert/strict";
import test from "node:test";
import { type Page, type Route } from "playwright-core";
import type { RestaurantCaseView } from "../../application/agent-workspace.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET } from "../../application/live-read-investigation-budget.js";
import { openJourneyHandoff } from "../live-journey-refresh.js";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";
import { createFixtureBrowser, captureWorkspaceScreenshot, collectWorkspacePageErrors, postWorkspaceCase, submitWorkspaceAccessToken, createOriginWorkspaceContext } from "./workspace-browser-fixture.js";

const isolatedNetworkBrowser = createFixtureBrowser({headless:true,args:["--disable-background-networking"]});

type Options = NonNullable<Parameters<typeof startWorkspaceFixture>[0]>;
type Host = Awaited<ReturnType<typeof startWorkspaceFixture>>;
const userId = "workspace-user";
// The browser client owns this state. Locate and close the actual stream after it buffers an event.
declare const state: { stream: EventSource; deferredView?: { view: RestaurantCaseView } };

async function fixtureContext(host: Host, mobile = false) {
  return createOriginWorkspaceContext(await isolatedNetworkBrowser(), host.baseUrl, {
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
}

async function fixture(options: Options, run: (page: Page, host: Host) => Promise<void>, mobile = false) {
  const host = await startWorkspaceFixture(options);
  const context = await fixtureContext(host, mobile);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.clock.install({ time: host.clock.now() });
    await run(page, host);
  } finally {
    host.release();
    await context.close();
    await host.close();
  }
}

async function signin(page: Page) {
  await page.goto("/");
  await submitWorkspaceAccessToken(page);
}

function byCase(page: Page, caseId: string) {
  return page.locator(`#case-list .case-link[data-case-id="${caseId}"]`);
}

function pathFor(view: RestaurantCaseView) {
  return "/api/cases/" + encodeURIComponent(view.case.caseId);
}

async function ready(page: Page) {
  await page.waitForFunction(() => document.querySelector("#card-counter")?.textContent === "1 of 3");
  assert.equal(await page.locator("#progress").isVisible(), false);
}

async function createPlan(page: Page, text: string, settled = true) {
  const response = await postWorkspaceCase(page, text);
  assert.equal(response.status(), 201);
  const body: { view: RestaurantCaseView } = await response.json();
  await page.waitForFunction(id => document.querySelector<HTMLElement>(".case-link.active")?.dataset.caseId === id, body.view.case.caseId);
  if (settled) await ready(page);
  return { view: body.view, requestId: response.request().postDataJSON().requestId };
}

async function createSecondPlan(page: Page) {
  await page.locator("#new-case").click();
  return (await createPlan(page, "Second dinner")).view;
}

async function updateRequirement(page: Page, text: string) {
  const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/messages"));
  await page.locator("#message").fill(text);
  await page.locator("#send").click();
  assert.equal((await response).status(), 200);
}

function latch() {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  return { ready, release };
}

async function frames(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function alertAboveComposer(page: Page) {
  await page.waitForFunction(() => {
    const alert = document.getElementById("error")!;
    const scroll = document.getElementById("case-workspace")!.getBoundingClientRect();
    const composer = document.getElementById("workspace-composer")!.getBoundingClientRect();
    const bounds = alert.getBoundingClientRect();
    return !alert.hidden && bounds.height > 0 && bounds.top >= scroll.top
      && bounds.bottom <= Math.min(composer.top, scroll.bottom);
  });
}

const screenshot = (page: Page, name: string) =>
  captureWorkspaceScreenshot(page, process.env.KEENWAY_ROUND8_VISUAL_OUTPUT, name);

async function expire(page: Page, host: Host, view: RestaurantCaseView, candidateId: string) {
  const expiresAt = view.restaurant.availabilityChecks[candidateId]?.displayExpiresAt;
  assert.ok(expiresAt);
  const duration = Date.parse(expiresAt) - host.clock.now().valueOf() + 100;
  host.clock.advance(duration);
  await page.clock.fastForward(duration);
}

function trackRequests(page: Page, method: string, path: string) {
  const requests: string[] = [];
  page.on("request", r => {
    const requested = new URL(r.url()).pathname;
    if (r.method() === method && requested === path) requests.push(requested);
  });
  return requests;
}

for (const entry of ["handoff", "card", "renewed"] as const) {
  const retainsSlot = entry === "renewed";
  test(`Round10 UI: ${entry} refresh ${retainsSlot ? "retains a verified 19:30" : "requires a new choice when 19:30 is gone"}`, { timeout: 30_000 }, async () => {
    const options = { multiSlot: true, sourceValidityMs: 60_000 };
    await fixture(options, async (page, host) => {
      await signin(page);
      const { view: created } = await createPlan(page, "Dinner with an explicit time choice");
      const before = await host.application.getCase(userId, created.case.caseId);
      const candidateId = before.restaurant.presentedCandidateIds![0]!;
      const refreshes = trackRequests(page, "POST", pathFor(before) + "/refresh");
      const departures = trackRequests(page, "POST", pathFor(before) + "/booking-departures");
      const choose = page.locator("#choose");
      const time = page.getByRole("button", { name: "Time 19:00 on Mon, Nov 2", exact: true });
      assert.equal(await time.getAttribute("aria-pressed"), "true");
      assert.equal(await choose.isEnabled(), true);
      assert.equal(await choose.innerText(), "Let's book");
      await page.getByRole("button", { name: "Time 19:30 on Mon, Nov 2", exact: true }).click();
      const departure = page.locator("#departure");
      if (entry !== "card") {
        await choose.click();
        assert.match(await departure.getAttribute("href") ?? "", /start_time=19%3A30/);
      }
      await expire(page, host, before, candidateId);
      const action = entry === "card" ? choose : departure;
      assert.equal(await action.innerText(), entry === "card" ? "Check availability" : "Check availability again");
      const spinner = action.locator(".recheck-spinner");
      assert.equal(await spinner.isVisible(), false);
      const expiredSize = await action.evaluate(button => {
        const { width, height } = button.getBoundingClientRect();
        return { width, height };
      });
      const output = process.env.KEENWAY_3E_3B_3_VISUAL_OUTPUT;
      if (entry === "card") await captureWorkspaceScreenshot(page, output, "card-expired-390");

      options.multiSlot = retainsSlot;
      host.hold(candidateId);
      const refreshed = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/refresh"));
      try {
        await action.click();
        assert.equal((await refreshed).status(), 200);
        await host.waitForCheck();
        await spinner.waitFor();
        assert.equal(await action.innerText(), "Rechecking");
        assert.equal(await action.getAttribute("aria-busy"), "true");
        const layout = await action.evaluate(button => {
          const label = button.querySelector("span:first-child")!;
          const spinner = button.querySelector<HTMLElement>(".recheck-spinner")!;
          const range = document.createRange();
          range.selectNodeContents(label);
          const labelBox = range.getBoundingClientRect();
          const spinnerBox = spinner.getBoundingClientRect();
          const buttonBox = button.getBoundingClientRect();
          return {
            width: buttonBox.width,
            height: buttonBox.height,
            lines: range.getClientRects().length,
            inBounds: labelBox.left >= buttonBox.left && spinnerBox.right <= buttonBox.right,
            gap: (spinnerBox.left + spinnerBox.right) / 2 - spinner.offsetWidth / 2 - label.getBoundingClientRect().right,
            centerDelta: Math.abs((spinnerBox.top + spinnerBox.bottom) / 2 -
              (label.getBoundingClientRect().top + label.getBoundingClientRect().bottom) / 2),
            textColor: getComputedStyle(label).color,
            spinnerColor: getComputedStyle(spinner).borderTopColor,
            spinnerSize: [spinner.offsetWidth, spinner.offsetHeight],
            animation: getComputedStyle(spinner).animationName,
          };
        });
        assert.ok(Math.abs(layout.width - expiredSize.width) <= 0.5 && Math.abs(layout.height - expiredSize.height) <= 0.5);
        assert.equal(layout.lines, 1);
        assert.equal(layout.inBounds, true);
        assert.ok(Math.abs(layout.gap - 8) <= 0.5 && layout.centerDelta <= 1, JSON.stringify(layout));
        assert.equal(layout.textColor, "rgb(255, 255, 255)");
        assert.equal(layout.spinnerColor, "rgb(255, 255, 255)");
        assert.deepEqual(layout.spinnerSize, [14, 14]);
        assert.equal(layout.animation, "control-spin");
        if (entry === "card") {
          const progress=page.locator("#progress.has-card");
          const currentStage=".stage.current[data-stage=check]:not([hidden])";
          assert.match(await progress.locator(currentStage).innerText(), /^Checking availability · \d+ checked$/);
          assert.equal(await progress.locator("#stop").innerText(), "Stop searching");
          const position=await progress.evaluate(async (row,selector)=>{
            await document.fonts.ready;
            const stage=row.querySelector(selector)!;
            const mark=stage.querySelector(".mark")!;
            const label=stage.lastElementChild!;
            const count=label.querySelector(".stage-count")!;
            const stop=row.querySelector("#stop")!;
            const textBaselines=[label,count,stop].map(node=>{
              const probe=document.createElement("span");
              probe.style.cssText="display:inline-block;width:0;height:0";
              node.append(probe);
              const y=probe.getBoundingClientRect().bottom;
              probe.remove();
              return y;
            });
            const cap=document.createElement("span");
            cap.style.cssText="position:absolute;height:1cap";
            stage.append(cap);
            const capHeight=cap.getBoundingClientRect().height;
            cap.remove();
            const markBox=mark.getBoundingClientRect();
            return {
              baselines:[markBox.bottom,...textBaselines],
              markWidth:markBox.width,markHeight:markBox.height,capHeight,
              underline:getComputedStyle(stop).textUnderlineOffset,
            };
          },currentStage);
          assert.ok(Math.max(...position.baselines)-Math.min(...position.baselines)<=1,JSON.stringify(position));
          assert.equal(position.markWidth,3.5);
          assert.ok(Math.abs(position.markHeight-position.capHeight)<=0.1,JSON.stringify(position));
          assert.equal(position.underline,"3px");
        }
        if (entry !== "renewed") await captureWorkspaceScreenshot(page, output, entry + "-rechecking-390");
      } finally {
        host.release();
      }
      if (retainsSlot) {
        await page.waitForFunction(() => document.getElementById("departure")?.getAttribute("href")?.includes("start_time=19%3A30"));
        assert.equal(await page.locator("#handoff").isVisible(), true);
        const selectedId = await page.locator("#handoff-slot").inputValue();
        const after = await host.application.getCase(userId, before.case.caseId);
        assert.equal(after.restaurant.availability[candidateId]?.find(offer => offer.id === selectedId)?.dateTime.slice(11, 16), "19:30");
        assert.ok(Date.parse(after.restaurant.availabilityChecks[candidateId]!.displayExpiresAt!) > host.clock.now().valueOf());
        assert.notEqual(after.restaurant.availabilityChecks[candidateId]?.displayExpiresAt, before.restaurant.availabilityChecks[candidateId]?.displayExpiresAt);
        assert.equal(await page.locator("#error").isVisible(), false);
        await screenshot(page, "round10-handoff-renewed");
      } else {
        await page.getByText("Availability couldn't be confirmed. Try again.", { exact: true }).waitFor();
        assert.equal(await page.locator("#handoff").isVisible(), false);
        assert.doesNotMatch(await departure.getAttribute("href") ?? "", /start_time=19%3A00/);
        assert.equal(await page.locator("#availability-status").innerText(), "Mon, Nov 2");
        assert.equal(await time.getAttribute("aria-pressed"), "false");
        assert.equal(await choose.isDisabled(), true);
        await choose.dispatchEvent("click");
        assert.equal(await page.locator("#handoff").isVisible(), false);
        await alertAboveComposer(page);
        await screenshot(page, entry === "card" ? "round11-card-reselect" : "round10-handoff-reselect");
        await time.click();
        assert.equal(await time.getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator("#error").isVisible(), false);
        assert.equal(await choose.isEnabled(), true);
        await choose.click();
        assert.match(await departure.getAttribute("href") ?? "", /start_time=19%3A00/);
      }
      assert.equal(refreshes.length, 1);
      assert.equal(departures.length, 0);
    }, true);
  });
}

test("Round10 UI: switching cards preserves only the active outlet's Rechecking feedback", { timeout: 30_000 }, async () => {
  await fixture({multiSlot:true,sourceValidityMs:60_000},async(page,host)=>{
    await signin(page);
    const {view:created}=await createPlan(page,"Dinner with an explicit time choice");
    const before=await host.application.getCase(userId,created.case.caseId);
    const [first,second]=before.restaurant.presentedCandidateIds!;
    assert.ok(first&&second);
    const refreshes=trackRequests(page,"POST",pathFor(before)+"/refresh");
    const card=page.locator("#candidate-card"),choose=page.locator("#choose");
    const spinner=choose.locator(".recheck-spinner");
    const time=page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true});
    await time.click();
    await expire(page,host,before,first);
    host.hold(first);
    try{
      const response=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/refresh"));
      await choose.click();
      const refresh=await response;
      assert.equal(refresh.status(),200);
      await host.waitForCheck();
      await spinner.waitFor();
      assert.equal(await choose.innerText(),"Rechecking");

      await page.locator("#next").click();
      assert.equal(await card.getAttribute("data-candidate-id"),second);
      assert.notEqual(await choose.innerText(),"Rechecking");
      assert.equal(await choose.getAttribute("aria-busy"),"false");
      assert.equal(await spinner.isVisible(),false);

      await page.locator("#previous").click();
      assert.equal(await card.getAttribute("data-candidate-id"),first);
      const during=await host.application.getCase(userId,before.case.caseId);
      assert.equal(during.restaurant.progress.active,true);
      assert.equal(during.restaurant.slotRefreshCandidateId,first);
      assert.equal(await choose.innerText(),"Rechecking");
      assert.equal(await choose.getAttribute("aria-busy"),"true");
      assert.equal(await choose.isDisabled(),true);
      assert.equal(await spinner.isVisible(),true);
    }finally{host.release();}

    await page.locator("#progress").waitFor({state:"hidden"});
    await card.waitFor();
    assert.equal(await card.getAttribute("data-candidate-id"),first);
    assert.equal(await page.locator("#handoff").isVisible(),false);
    assert.equal(await choose.innerText(),"Let's book");
    assert.equal(await choose.getAttribute("aria-busy"),"false");
    assert.equal(await spinner.isVisible(),false);
    await time.click();
    assert.equal(await choose.isEnabled(),true);
    assert.equal(refreshes.length,1);
  },true);
});

for (const action of ["shortlist", "questions"] as const) {
  test(`Round10 UI: a delayed ${action} response stays with the earlier plan`, { timeout: 30_000 }, async () => {
    await fixture({ questions: true }, async (page, host) => {
      await signin(page);
      const { view: a } = await createPlan(page, "First dinner");
      const captured = latch(), deliver = latch();
      let upstreamStatus = 0;
      await page.route("**" + pathFor(a) + "/" + action, async (route: Route) => {
        if (action === "questions") {
          captured.release();
          await deliver.ready;
          await route.continue();
          return;
        }
        const upstream = await route.fetch({ maxRedirects: 0 });
        upstreamStatus = upstream.status();
        captured.release();
        await deliver.ready;
        await route.fulfill({ response: upstream });
      });
      try {
        if (action === "questions") {
          await page.locator("#details-button").click();
          await page.locator("#message").fill("Does this place require a card?");
          await page.locator("#send").click();
        } else await page.locator("#bookmark").click();
        await captured.ready;
        if (action === "shortlist") assert.equal(upstreamStatus, 200);
        else assert.equal(await page.locator("#send").getAttribute("aria-busy"), "true");
        await page.locator("#new-case").click();
        assert.equal(await page.locator("#send").getAttribute("aria-busy"), "false");
        assert.equal(await page.locator("#send").isEnabled(), true);
        const newText = "A separate dinner after the first plan";
        await page.locator("#message").fill(newText);
        const delayed = page.waitForResponse(r => r.url().endsWith("/" + action));
        deliver.release();
        assert.equal((await delayed).status(), 200);
        await frames(page);
        assert.equal(await page.locator("#home").isVisible(), true);
        assert.equal(await page.locator("#message").inputValue(), newText);
        assert.equal(await page.locator("#send").isEnabled(), true);
        assert.equal(await page.locator("#send").getAttribute("aria-busy"), "false");
        assert.equal(await page.locator("#answer-sheet").isVisible(), false);
        assert.equal(await page.locator("#error").isVisible(), false);
        const { view: b } = await createPlan(page, newText);
        assert.notEqual(b.case.caseId, a.case.caseId);
        const readA = await host.application.getCase(userId, a.case.caseId);
        assert.ok(!readA.conversation.messages.some(message => message.content === datedWorkspaceRequest(newText)));
        if (action === "questions") {
          const questionId = (await delayed).request().postDataJSON().requestId;
          await page.waitForFunction(async ({path,questionId}) => {
            const response = await fetch(path);
            return response.ok && (await response.json()).view.restaurant.questionHistory.some((q: {requestId:string}) => q.requestId === questionId);
          },{path:pathFor(a),questionId});
          assert.equal(await page.locator("#answer-sheet").isVisible(),false,"the original answer stays in its plan history");
        }
        assert.ok((await host.application.getCase(userId, b.case.caseId)).conversation.messages.some(message => message.content === datedWorkspaceRequest(newText)));
      } finally {
        deliver.release();
      }
    });
  });
}

for (const {permitted,query,unresolved} of [
  {permitted:true,query:"nearby",unresolved:false},
  {permitted:true,query:" NeAr Me ",unresolved:true},
  {permitted:false,query:"near me",unresolved:false},
]) {
  test(`Round10 UI: ${query.trim()} ${permitted ? "accepts device coordinates" : "recovers from denied location with a typed area"}`, { timeout: 30_000 }, async () => {
    await fixture({semanticProposal:message => {
      const area = message === "Higashi-Ginza" ? {query:"Higashi-Ginza"}
        : message.includes("Use my current position") ? {query,...(unresolved?{unresolvedLandmark:true as const}:{})} : undefined;
      return area ? {schemaVersion:"5",scope:"IN_SCOPE",scopeReason:null,facts:[
        {field:"AREA",operation:"CORRECT",value:{kind:"AREA",...area}},
      ]}:undefined;
    }}, async (page, host) => {
      await page.addInitScript(permitted => {
        Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
          value(success: PositionCallback, error?: PositionErrorCallback) {
            queueMicrotask(() => permitted
              ? success({ coords: { latitude: 35.668, longitude: 139.767, accuracy: 18 } } as GeolocationPosition)
              : error?.({ code: 1, message: "Fixture permission denied" } as GeolocationPositionError));
          },
        });
      }, permitted);
      await signin(page);
      assert.match(await page.evaluate(() => navigator.geolocation.getCurrentPosition.toString()), /Fixture permission denied/);
      const { view } = await createPlan(page, "Dinner in Tokyo");
      const locations = trackRequests(page, "POST", pathFor(view) + "/location");
      await updateRequirement(page, "Use my current position");
      const useLocation = page.getByRole("button", { name: "Use my location", exact: true });
      await useLocation.waitFor();
      const waiting = await host.application.getCase(userId, view.case.caseId);
      assert.equal(waiting.restaurant.intentDraft?.area?.query, query.trim());
      assert.equal(host.searches.length,1,"wait for device permission before searching");
      assert.equal(waiting.restaurant.intentDraft?.area?.coordinates, undefined);
      assert.ok(!(waiting.restaurant.missingRequiredFields as readonly string[]).includes("location"));
      if (permitted) await screenshot(page, "round10-nearby-location");
      if (permitted) {
        const stored = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/location"));
        await useLocation.click();
        const response = await stored;
        assert.equal(response.status(), 200);
        assert.equal(response.request().postDataJSON().taskVersion, waiting.case.taskVersion);
        await useLocation.waitFor({ state: "hidden" });
        const coordinates = (await host.application.getCase(userId, view.case.caseId)).restaurant.intentDraft?.area?.coordinates;
        assert.ok(coordinates);
        assert.deepEqual([coordinates.latitude, coordinates.longitude, coordinates.accuracyMeters, coordinates.source], [35.668, 139.767, 18, "DEVICE"]);
        await ready(page);
        assert.equal(host.searches.length,2);
        assert.equal(host.searches[1]!.intent.area?.coordinates?.source,"DEVICE");
        assert.equal(host.searches[1]!.intent.area?.unresolvedLandmark,undefined);
        assert.equal(locations.length, 1);
        await updateRequirement(page, "Higashi-Ginza");
        await ready(page);
        assert.equal(host.searches.at(-1)?.intent.area?.query,"Higashi-Ginza");
        assert.equal(host.searches.at(-1)?.intent.area?.coordinates,undefined);
      } else {
        await useLocation.click();
        await page.getByText("Type a nearby station, address, or district instead.", { exact: true }).waitFor();
        assert.equal(await useLocation.isEnabled(), true);
        await screenshot(page, "round10-nearby-denied");
        await updateRequirement(page, "Higashi-Ginza");
        await ready(page);
        assert.equal((await host.application.getCase(userId, view.case.caseId)).restaurant.intentDraft?.area?.query, "Higashi-Ginza");
        assert.equal(await useLocation.isVisible(), false);
        assert.equal(locations.length, 0);
      }
    }, true);
  });
}

test("Round10 UI: plan creation has a UUID fallback, and drafts stay with their plans", { timeout: 30_000 }, async () => {
  await fixture({}, async page => {
    const errors = collectWorkspacePageErrors(page);
    await page.addInitScript(() => {
      const descriptor = Object.getOwnPropertyDescriptor(Crypto.prototype, "randomUUID");
      Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, value: undefined });
      if (descriptor) window.addEventListener("restore-native-uuid", () => {
        Object.defineProperty(Crypto.prototype, "randomUUID", descriptor);
      }, { once: true });
    });
    await signin(page);
    assert.equal(await page.evaluate(() => typeof crypto.randomUUID), "undefined");
    assert.equal(await page.evaluate(() => typeof crypto.getRandomValues), "function");
    const { view: a, requestId } = await createPlan(page, "First dinner");
    assert.match(requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.dispatchEvent(new Event("restore-native-uuid")));
    const b = await createSecondPlan(page);
    const switchTo = async (view: RestaurantCaseView) => {
      await byCase(page, view.case.caseId).click();
      await page.waitForFunction(id => document.querySelector<HTMLElement>(".case-link.active")?.dataset.caseId === id, view.case.caseId);
    };
    const message = page.locator("#message");
    await switchTo(a);
    await message.fill("A's unsent draft");
    await switchTo(b);
    assert.equal(await message.inputValue(), "");
    await message.fill("Make it three people");
    await switchTo(a);
    assert.equal(await message.inputValue(), "A's unsent draft");
    await switchTo(b);
    assert.equal(await message.inputValue(), "Make it three people");
    await updateRequirement(page, "Make it three people");
    await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>("#message")?.value === "");
    await switchTo(a);
    assert.equal(await message.inputValue(), "A's unsent draft");
    await switchTo(b);
    assert.equal(await message.inputValue(), "");
  });
});

async function requestNextBatch(page: Page) {
  for (let i = 0; i < 3; i++) await page.locator("#next").click();
  const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/another-batch"));
  await page.locator("#find-more").click();
  assert.equal((await response).status(), 200);
}

async function nextBatch(page: Page) {
  await requestNextBatch(page);
  await ready(page);
}

test("Round10 UI: a saved outlet reserved for a later batch after EDIT has no mismatch label", { timeout: 30_000 }, async () => {
  await fixture({ extraCandidates: true, checkWholePool: true }, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    const before = await host.application.getCase(userId, view.case.caseId);
    const savedId = before.restaurant.presentedCandidateIds![0]!;
    await page.locator("#bookmark").click();
    await page.getByRole("button", { name: "Saved 1", exact: true }).waitFor();
    await nextBatch(page);
    await updateRequirement(page, "Make it three people");
    await ready(page);
    const revised = await host.application.getCase(userId, view.case.caseId);
    assert.equal(revised.restaurant.intentDraft?.partySize, 3);
    assert.ok(revised.restaurant.readyCandidateIds.includes(savedId));
    assert.ok(!revised.restaurant.presentedCandidateIds?.includes(savedId));
    assert.ok(revised.restaurant.availability[savedId]?.some(offer => offer.partySize === 3));
    await page.locator("#saved").click();
    const row = page.locator(`#saved-list .saved-row[data-candidate-id="${savedId}"]`);
    const name = revised.restaurant.candidates.find(c => c.restaurant.id === savedId)!.restaurant.outletName;
    assert.equal(await row.innerText(), name);
    assert.equal(await row.isDisabled(), true);
    assert.equal(revised.restaurant.savedCandidates.find(c => c.candidateId === savedId)?.reasonCode, undefined);
    await screenshot(page, "round10-saved-upcoming");
    await page.locator("#saved-back").click();
    await nextBatch(page);
    assert.equal(await page.locator("#candidate-card").getAttribute("data-candidate-id"), savedId);
  });
});

test("Round10 UI: a background case updates My plans at Home and polling stops when it is ready", { timeout: 30_000 }, async () => {
  await fixture({ staged: true }, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo", false);
    const summary = byCase(page, view.case.caseId).locator("small");
    await host.waitForCheck();
    assert.equal(await summary.innerText(), "In progress");
    const lists = trackRequests(page, "GET", "/api/cases");
    await page.locator("#new-case").click();
    await page.locator("#message").fill("Keep this home draft");
    host.release();
    await page.waitForFunction(id => document.querySelector(`#case-list [data-case-id="${id}"] small`)?.textContent === "Ready", view.case.caseId);
    assert.equal(await page.locator("#home").isVisible(), true);
    assert.equal(await page.locator("#message").inputValue(), "Keep this home draft");
    assert.ok(lists.length > 0);
    const completed = lists.length;
    await page.clock.fastForward(10_000);
    await frames(page);
    assert.equal(lists.length, completed);
    assert.equal(await page.locator("#case-list .active").count(), 0);
    await screenshot(page, "round10-background-ready");
  });
});

for (const bufferSse of [true, false]) {
  test(`Round10 UI: actual 409 recovers ${bufferSse ? "the deferred SSE snapshot" : "the latest Case after an intermediate SSE and disconnect"}`, { timeout: 30_000 }, async () => {
    await fixture({ staged: true }, async (page, host) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Network.enable");
      await signin(page);
      const { view } = await createPlan(page, "Dinner in Tokyo", false);
      await host.waitForCheck();
      await page.locator("#progress.has-card").waitFor();
      assert.equal(await page.locator("#stop").innerText(), "Stop searching");

      const entered = latch(), deliver = latch();
      const gets = trackRequests(page, "GET", pathFor(view));
      await page.route("**/api/conversations/*/messages", async route => {
        entered.release();
        await deliver.ready;
        await route.continue();
      });
      const deliveredVersions: number[] = [];
      cdp.on("Network.eventSourceMessageReceived", event => {
        if (event.eventName !== "case") return;
        const projection: RestaurantCaseView = JSON.parse(event.data);
        if (projection.case.caseId === view.case.caseId) deliveredVersions.push(projection.case.taskVersion);
      });
      let unsubscribe = () => {};
      const terminal = new Promise<RestaurantCaseView>(resolve => {
        unsubscribe = host.application.subscribeCaseUpdates(projection => {
          if (projection.case.caseId === view.case.caseId && projection.case.phase === "PRESENT_RESULTS") resolve(projection);
        });
      });
      try {
        const draft = "Make it three people";
        await page.locator("#message").fill(draft);
        const rejected = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/messages"));
        void rejected.catch(()=>{});
        await page.locator("#send").click();
        await entered.ready;
        const pendingVersion=await page.evaluate(async()=>(await import(String("/assets/workspace/runtime.js"))).state.view.case.taskVersion);
        const active = await host.application.getCase(userId, view.case.caseId);
        const intermediate = await host.application.setShortlist({
          userId, caseId: active.case.caseId, requestId: "concurrent-shortlist", expectedVersion: active.case.taskVersion,
          candidateId: active.restaurant.readyCandidateIds[0]!, shortlisted: true,
        });
        assert.equal(intermediate.case.phase, "SEARCHING");
        await page.waitForFunction(async version => (await import(String("/assets/workspace/runtime.js"))).state.deferredView?.view.case.taskVersion === version, intermediate.case.taskVersion);
        if (!bufferSse) await page.evaluate(async () => (await import(String("/assets/workspace/runtime.js"))).state.stream.close());
        host.release();
        const latest = await terminal;
        assert.ok(latest.case.taskVersion > intermediate.case.taskVersion);
        if (bufferSse) await page.waitForFunction(() => document.querySelector(".case-link.active small")?.textContent === "Ready");
        else assert.ok(!deliveredVersions.includes(latest.case.taskVersion));
        assert.equal(await page.evaluate(async()=>(await import(String("/assets/workspace/runtime.js"))).state.view.case.taskVersion),pendingVersion,"the pending edit keeps the main Case projection frozen");
        assert.equal(await page.locator("#progress").isVisible(),!bufferSse,"progress reflects the authoritative deferred SSE while the Case stays frozen");
        assert.equal(await page.locator("#candidate-panel").isVisible(),false,"the frozen Case must not show the previous result during the edit");
        deliver.release();
        const response = await rejected;
        assert.equal(response.status(), 409);
        const conflict = await response.json();
        assert.equal(conflict.actualVersion, latest.case.taskVersion);
        await page.getByText(conflict.error, { exact: true }).waitFor();
        await ready(page);
        assert.equal(await page.locator("#message").inputValue(), draft);
        assert.equal(gets.length, bufferSse ? 0 : 1);
        const persisted = await host.application.getCase(userId, view.case.caseId);
        assert.ok(!persisted.conversation.messages.some(message => message.content === draft));
        await alertAboveComposer(page);
        if (bufferSse) await screenshot(page, "round10-conflict-recovered");
        else {
          await screenshot(page, "round11-conflict-intermediate");
          await page.unroute("**/api/conversations/*/messages");
          await page.route("**/api/conversations/*/messages", route => route.fulfill({
            status: 503, json: { error: "Fixture unavailable" },
          }));
          await page.locator("#send").click();
          await page.getByText("Fixture unavailable", { exact: true }).waitFor();
          assert.equal(gets.length, 1, "a non-conflict failure does not fetch another Case snapshot");
          assert.equal(await page.locator("#message").inputValue(), draft);
        }
      } finally {
        unsubscribe();
        deliver.release();
      }
    });
  });
}

test("Round11/14 UI: qualified prior outlets return in Find more, then exhaustion hides archived additions", { timeout: 30_000 }, async () => {
  await fixture({ extraCandidates: true, checkWholePool: true, laterBatchFirstOnRevision: true, revisionCuisine: true }, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    const before = await host.application.getCase(userId, view.case.caseId);
    const prior = before.restaurant.presentedCandidateIds!;
    assert.equal(prior.length, 3);
    await updateRequirement(page, "Make it three people and look for tempura");
    await page.getByRole("button", { name: "3 guests", exact: true }).waitFor();
    await ready(page);
    assert.equal(host.searches.at(-1)?.intent.criteria.some(criterion=>criterion.text==="tempura"),true);
    await page.getByText("3 new places", { exact: true }).waitFor();
    const revised = await host.application.getCase(userId, view.case.caseId);
    assert.ok(prior.every(id => revised.restaurant.readyCandidateIds.includes(id)));
    assert.ok(prior.every(id => !revised.restaurant.presentedCandidateIds?.includes(id)));
    assert.deepEqual(revised.restaurant.revisionDiff?.removed, []);
    assert.equal(await page.locator("#removed-count").isVisible(), false);
    assert.doesNotMatch(await page.locator("#case-workspace").innerText(), /places? no longer match/);
    await screenshot(page, "round11-revision-no-removals");
    await nextBatch(page);
    const next = await host.application.getCase(userId, view.case.caseId);
    assert.deepEqual(next.restaurant.presentedCandidateIds, prior);
    await requestNextBatch(page);
    await page.locator("#replenishment-notice").waitFor();
    const exhausted = await host.application.getCase(userId, view.case.caseId);
    assert.equal(exhausted.restaurant.readStatus.replenishmentNotice, "NO_MORE_RESULTS");
    assert.deepEqual(exhausted.restaurant.presentedCandidateIds, prior);
    assert.equal(exhausted.restaurant.revisionDiff?.added.length, 3, "the archived revision difference remains authoritative");
    assert.equal(await page.locator("#added-count").isVisible(), false);
    await page.reload();
    await page.locator("#replenishment-notice").waitFor();
    await page.locator("#candidate-panel").waitFor();
    assert.equal(await page.locator("#revision-changes").isVisible(), false);
    await screenshot(page, "round14-exhausted-revision");
  });
});

for (const futureDraft of ["", "Keep a separate unsent follow-up"]) {
  test(`Round11 UI: a late submission ${futureDraft ? "preserves a replacement draft" : "clears the sent draft from its original plan"}`, { timeout: 30_000 }, async () => {
    await fixture({}, async (page, host) => {
      await signin(page);
      const { view } = await createPlan(page, "Dinner in Tokyo");
      const sent = "Make it three people";
      const composer = page.locator("#message");
      const captured = latch(), deliver = latch();
      await page.route("**/api/conversations/*/messages", async route => {
        const response = await route.fetch({ maxRedirects: 0 });
        captured.release();
        await deliver.ready;
        await route.fulfill({ response });
      });
      const returnToPlan = async () => {
        await byCase(page, view.case.caseId).click();
        await page.waitForFunction(id => document.querySelector<HTMLElement>(".case-link.active")?.dataset.caseId === id && (document.getElementById("send") as HTMLButtonElement).disabled === false, view.case.caseId);
      };
      try {
        await composer.fill(sent);
        const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/messages"));
        await page.locator("#send").click();
        await captured.ready;
        await page.locator("#new-case").click();
        if (futureDraft) {
          await returnToPlan();
          assert.equal(await composer.inputValue(), "", "A submitted edit stays clear when returning to the plan");
          await composer.fill(futureDraft);
        }
        deliver.release();
        assert.equal((await response).status(), 200);
        await frames(page);
        if (!futureDraft) await returnToPlan();
        assert.equal(await composer.inputValue(), futureDraft);
        await page.locator("#new-case").click();
        await returnToPlan();
        assert.equal(await composer.inputValue(), futureDraft);
        const persisted = await host.application.getCase(userId, view.case.caseId);
        assert.equal(persisted.conversation.messages.filter(message => message.content === sent).length, 1);
      } finally {
        deliver.release();
      }
    });
  });
}

test("Round11 UI: a persisted departure opens its own source tab after the main tab changes plans", { timeout: 30_000 }, async () => {
  await fixture({ multiSlot: true }, async (page, host) => {
    await signin(page);
    const { view: a } = await createPlan(page, "First dinner");
    const b = await createSecondPlan(page);
    await byCase(page, a.case.caseId).click();
    await ready(page);
    await page.getByRole("button", { name: "Time 19:30 on Mon, Nov 2", exact: true }).click();
    await page.locator("#choose").click();

    const captured = latch(), deliver = latch();
    const href = await page.locator("#departure").getAttribute("href");
    assert.match(href ?? "", /^https:\/\/www\.tablecheck\.com\/.+start_time=19%3A30/);
    const intercepted: string[] = [];
    await page.context().route(href!, async route => {
      intercepted.push(route.request().url());
      assert.equal(route.request().isNavigationRequest(), true);
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Offline source tab</title><p>Fixture only</p>" });
    });
    let result: { url: string } | undefined;
    await page.route("**" + pathFor(a) + "/booking-departures", async route => {
      const upstream = await route.fetch({ maxRedirects: 0 });
      assert.equal(upstream.status(), 201);
      result = await upstream.json();
      captured.release();
      await deliver.ready;
      await route.fulfill({ response: upstream });
    });

    try {
      const popup = page.context().waitForEvent("page");
      await page.locator("#departure").click();
      const source = await popup;
      await captured.ready;
      assert.equal(source.url(), "about:blank");
      assert.equal(result?.url, href);
      const rows = await host.database.query<{ conversation_id: string; offer_id: string }>(
        "select conversation_id, offer_id from restaurant_booking_departures",
      );
      assert.equal(rows.rows.length, 1);
      assert.equal(rows.rows[0]?.conversation_id, a.case.conversationId);
      assert.match(rows.rows[0]?.offer_id ?? "", /19:30/);

      await byCase(page, b.case.caseId).click();
      await page.waitForFunction(id => document.querySelector<HTMLElement>(".case-link.active")?.dataset.caseId === id, b.case.caseId);
      const sourceReady = source.waitForURL(href!);
      deliver.release();
      await sourceReady;
      assert.equal(await source.title(), "Offline source tab");
      assert.equal(source.isClosed(), false);
      assert.deepEqual(intercepted, [href]);
      assert.equal(await byCase(page, b.case.caseId).evaluate(row => row.classList.contains("active")), true);
      assert.equal(await page.locator("#feedback").isVisible(), false);
      const returnKey = "praxis:workspace:" + userId + ":" + a.case.caseId + ":return";
      assert.match((await page.evaluate(key => localStorage.getItem(key), returnKey))!, /^departure:/);
      await byCase(page, a.case.caseId).click();
      await page.getByText("Did you get the booking?", { exact: true }).waitFor();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), returnKey), null);
      assert.equal(source.isClosed(), false);
    } finally {
      deliver.release();
    }
  });
});

test("Round12 UI: an exhausted next batch retains the preceding cards across reload and keeps the old Saved row read-only", { timeout: 30_000 }, async () => {
  await fixture({ cachedCrossSourceDuplicate: { newCandidates: 3 } }, async page => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    const read = async (): Promise<RestaurantCaseView> => {
      const response = await page.request.get(pathFor(view));
      assert.equal(response.status(), 200);
      return (await response.json()).view;
    };
    const first = await read();
    const savedId = first.restaurant.presentedCandidateIds![0]!;
    assert.ok(first.restaurant.bookingHandoffs?.some(handoff => handoff.candidateId === savedId));
    await page.locator("#bookmark").click();
    await page.getByRole("button", { name: "Saved 1", exact: true }).waitFor();
    await nextBatch(page);
    const second = await read();
    assert.deepEqual(second.restaurant.presentedCandidateIds, ["fixture-cache-0", "fixture-cache-1", "fixture-cache-2"]);
    await requestNextBatch(page);
    const assertRestored = async () => {
      await page.locator("#replenishment-notice").waitFor();
      const latest = await read();
      assert.equal(latest.case.phase, "PRESENT_RESULTS");
      assert.equal(latest.restaurant.readStatus.kind, "RESULTS");
      assert.equal(latest.restaurant.readStatus.replenishmentNotice, "NO_MORE_RESULTS");
      assert.deepEqual(latest.restaurant.readyCandidateIds, second.restaurant.presentedCandidateIds);
      assert.deepEqual(latest.restaurant.presentedCandidateIds, second.restaurant.presentedCandidateIds);
      const currentIds = second.restaurant.presentedCandidateIds!;
      assert.deepEqual(latest.restaurant.conditionStates,
        Object.fromEntries(currentIds.map(id => [id, second.restaurant.conditionStates?.[id]])));
      assert.deepEqual(latest.restaurant.bookingHandoffs ?? [],
        (second.restaurant.bookingHandoffs ?? []).filter(handoff => currentIds.includes(handoff.candidateId)));
      assert.equal(await page.locator("#empty-state").isVisible(), false);
      assert.equal(await page.locator("#candidate-panel").isVisible(), true);
      assert.equal(await page.locator("#choose").isVisible(), true);
    };
    await assertRestored();
    await page.reload();
    await assertRestored();
    await screenshot(page, "round12-exhausted-batch-reload");
    await page.locator("#saved").click();
    const saved = page.locator(`#saved-list .saved-row[data-candidate-id="${savedId}"]`);
    assert.equal(await saved.isDisabled(), true);
    assert.equal(await saved.innerText(), "Fixture Sushi");
  }, true);
});

test("Round13 UI: optional condition chips can be removed without touching the draft", { timeout: 30_000 }, async () => {
  await fixture({ revisionScenario: "structured", revisionCuisine: true }, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    await updateRequirement(page, "For three people at 20:00 show two options under 10000 JPY");
    const chips = page.locator("#request-conditions");
    const chip = (name: string) => chips.getByRole("button", { name, exact: true });
    for (const label of ["Tokyo", "Mon, Nov 2", "20:00–20:30", "3 guests"]) {
      await chip(label).click();
      assert.equal(await chips.getByRole("button", { name: /^Remove / }).count(), 0, label);
      await chips.getByRole("button", { name: "Cancel condition change" }).click();
    }

    const before = await host.application.getCase(userId, view.case.caseId);
    assert.ok(before.restaurant.intentDraft);
    assert.ok(before.restaurant.intentDraft.criteria.some(item => item.text === "tempura"));
    assert.equal(before.restaurant.intentDraft.budgetPerPerson?.max, 10_000);
    await page.locator("#message").fill("Keep this unsent note");
    for (const label of ["tempura", "¥10,000 per guest"]) {
      await chip(label).click();
      const remove = chips.getByRole("button", { name: "Remove " + label, exact: true });
      if (label === "tempura") await screenshot(page, "round13-optional-chip-remove");
      const semantics = host.requests.filter(request => request.purpose === "restaurant_semantic_interpret").length;
      const posted = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/messages"));
      await remove.click();
      const response = await posted;
      assert.equal(response.status(), 200);
      assert.equal(response.request().postDataJSON().message, "Remove " + label);
      assert.deepEqual(response.request().postDataJSON().removeCondition,
        label === "tempura" ? { text: "tempura", polarity: "POSITIVE" } : "BUDGET_PER_PERSON");
      assert.equal(host.requests.filter(request => request.purpose === "restaurant_semantic_interpret").length, semantics);
      await remove.waitFor({ state: "detached" });
      assert.equal(await chip(label).count(), 0);
      assert.equal(await page.locator("#message").inputValue(), "Keep this unsent note");
      const stored = await host.application.getCase(userId, view.case.caseId);
      assert.ok(stored.restaurant.intentDraft);
      assert.equal(stored.restaurant.intentDraft.criteria.some(item => item.text === "tempura"), false);
      assert.equal(stored.restaurant.intentDraft.budgetPerPerson?.max, label === "tempura" ? 10_000 : undefined);
    }
  });
});

test("Round13 UI: the card keeps short source labels while About omits category excerpts", { timeout: 30_000 }, async () => {
  const sourceText = "Chinese, ＣＨＩＮＥＳＥ, Casual\nlunch, Book a table!, Private dining rooms for your next company celebration, Dumpling, Izakaya, Bistro";
  const matchReasons = [
    "Address explicitly matches requested area: Tokyo",
    "Source coordinates within 1000 m of Tokyo",
    "Fixture match for the requested area",
  ];
  await fixture({ provider: "TABELOG", cuisineDisagreement: sourceText, matchReasons }, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    const persisted = await host.application.getCase(userId, view.case.caseId);
    const id = persisted.restaurant.presentedCandidateIds![0];
    assert.deepEqual(persisted.restaurant.candidates.find(c => c.restaurant.id === id)?.matchReasons, matchReasons);
    assert.equal(await page.locator("#recommendation").innerText(), matchReasons[2]);
    assert.equal(persisted.case.phase, "PRESENT_RESULTS");
    assert.equal(await page.locator("#source-categories").isVisible(), true);
    assert.equal(await page.locator("#source-categories a").count(), 2);
    const labels = page.locator("#source-categories p");
    assert.deepEqual(await labels.allTextContents(), [
      "Google Maps ↗ cantonese restaurant, dim sum restaurant",
      "Tabelog ↗ Chinese, Dumpling, Izakaya",
    ]);
    await labels.last().scrollIntoViewIfNeeded();
    await screenshot(page, "round13-compact-source-categories");

    await page.locator("#details-button").click();
    const about=page.locator("#details-content");
    assert.equal(await about.locator(".about-categories, details, .citation-footer").count(),0);
    assert.ok(!(await about.textContent())?.includes(sourceText));
    assert.ok(persisted.restaurant.currentFactEvidence.some(fact=>fact.sourceFieldQuotes?.some(quote=>quote.quote===sourceText)));
  });
});

test("Round13 UI: selected slot keeps its place in the two-row mobile grid", { timeout: 30_000 }, async () => {
  const slots = ["19:00", "19:05", "19:10", "19:15", "19:20", "19:30"];
  await fixture({ multiSlot: slots }, async (page) => {
    await signin(page);
    await createPlan(page, "Dinner in Tokyo");
    const options = page.locator(".slot-options .slot-time");
    assert.deepEqual(await options.allTextContents(), slots);
    const measure = () => options.evaluateAll(nodes => nodes.map(node => {
      const { x, y, width } = node.getBoundingClientRect();
      return { x, y, width, weight: getComputedStyle(node).fontWeight, align: getComputedStyle(node).textAlign };
    }));
    await options.last().scrollIntoViewIfNeeded();
    const before = await measure();
    assert.equal(new Set(before.map(slot => slot.y)).size, 2);
    assert.ok(before.every(slot => slot.width === 60 && slot.weight === "500" && slot.align === "center"), JSON.stringify(before));
    const secondRow = before.findIndex(slot => slot.y !== before[0]?.y);
    assert.ok(secondRow > 0);
    for (const [column, slot] of before.slice(secondRow).entries()) assert.equal(slot.x, before[column]?.x);
    await options.last().click();
    assert.equal(await options.last().getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(), 1);
    assert.deepEqual(await measure(), before);
    await screenshot(page, "round13-two-row-slot-grid");
  }, true);
});

test("Round13 UI: About shows pending and newest-first answers and keeps rejected questions", { timeout: 30_000 }, async () => {
  const first = "Does this place require a card?";
  const followUp = "What does the page say about card acceptance?";
  const captured = latch(), answer = latch();
  await fixture({
    questions: { async beforeAnswer(input) { if (input.question === followUp) { captured.release(); await answer.ready; } } },
    questionCitations: true,
    cuisineDisagreement: true,
  }, async (page, host) => {
    try {
      await signin(page);
      const { view } = await createPlan(page, "Dinner in Tokyo");
      const current = await host.application.getCase(userId, view.case.caseId);
      await expire(page, host, current, current.restaurant.presentedCandidateIds![0]!);
      await page.locator("#details-button").click();
      const composer = page.locator("#message");
      const send = page.locator("#send");
      const refresh = page.locator("#refresh");
      const submit = async (question: string) => {
        const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/questions"));
        await composer.fill(question);
        await send.click();
        assert.equal((await response).status(), 200);
      };
      await submit(first);
      await page.locator("#answer-sheet").waitFor();
      await page.locator("#answer-dismiss").click();
      assert.equal(await composer.inputValue(), "");

      await submit(followUp);
      await captured.ready;
      const pending = page.locator("#asked-pending");
      await pending.waitFor();
      await page.waitForFunction(() => (document.querySelector("#message") as HTMLTextAreaElement).value === "");
      assert.equal(await pending.locator("p").first().innerText(), followUp);
      assert.equal(await pending.getByRole("status").innerText(), "Checking the page…");
      assert.equal(await send.getAttribute("aria-busy"), "true");
      assert.equal(await send.isDisabled(), true);
      assert.equal(await refresh.isDisabled(), true);
      assert.equal(await refresh.getAttribute("aria-busy"), null);
      assert.equal(await refresh.innerText(), "Refresh availability");
      assert.equal(await page.locator("#asked-question").innerText(), first);
      assert.equal(await page.locator("#asked-history .asked-item:visible").first().getAttribute("id"), "asked-pending");
      await pending.scrollIntoViewIfNeeded();
      await screenshot(page, "round13-question-pending");

      await composer.fill("Keep this unsent follow-up");
      await composer.press("Enter");
      assert.equal(host.questionRequests.length, 2);
      answer.release();
      await page.locator("#answer-sheet").waitFor();
      await page.locator("#answer-dismiss").click();
      await pending.waitFor({ state: "hidden" });
      assert.equal(await composer.inputValue(), "Keep this unsent follow-up");
      assert.equal(await send.isEnabled(), true);
      assert.equal(await refresh.isEnabled(), true);
      const history = page.locator("#asked-history .asked-item:visible");
      assert.deepEqual(await history.locator(":scope > p:first-child").allTextContents(), [followUp, first]);
      assert.equal(await history.locator("details").count(), 2);
      assert.equal(await history.locator("details[open]").count(), 0);
      assert.deepEqual(await history.evaluateAll(items => items.map(item => [
        getComputedStyle(item).backgroundColor,
        getComputedStyle(item).borderRadius,
        getComputedStyle(item.firstElementChild!).fontWeight,
      ])), [["rgb(245, 246, 249)", "14px", "600"], ["rgb(245, 246, 249)", "14px", "600"]]);
      await history.last().scrollIntoViewIfNeeded();
      await screenshot(page, "round13-question-history");
      await history.first().locator("summary").click();
      assert.match(await history.first().innerText(), /Checked Oct 29/);
      const about = page.locator("#details-content");
      assert.equal(await about.locator(".about-categories").count(),0);
      assert.equal(await about.locator("details").count(),0);
      assert.equal(await about.locator(".citation-footer").count(),0,"category-only evidence should not leave an orphan footer");

      await page.route("**" + pathFor(view) + "/questions", route => route.fulfill({
        status: 503, json: { error: "Fixture question unavailable" },
      }));
      await send.click();
      await page.getByText("Fixture question unavailable", { exact: true }).waitFor();
      assert.equal(await composer.inputValue(), "Keep this unsent follow-up");
      assert.equal(await send.isEnabled(), true);
      assert.equal(host.questionRequests.length, 2);
    } finally {
      answer.release();
    }
  });
});

for (const entry of ["About", "Handoff Back", "other tab", "renewal"] as const) {
  const mobile = entry === "Handoff Back" || entry === "About";
  const retains = entry === "renewal";
  test(`Round14 UI: ${entry} refresh ${retains ? "rebinds the same time" : "requires explicit slot reselection"}`, { timeout: 30_000 }, async () => {
    const options: Options = { multiSlot: true, sourceValidityMs: 60_000 };
    await fixture(options, async (page, host) => {
      await signin(page);
      const { view } = await createPlan(page, "Dinner in Tokyo");
      const before = await host.application.getCase(userId, view.case.caseId);
      const id = before.restaurant.presentedCandidateIds![0]!;
      const former = before.restaurant.availability[id]!.find(slot => slot.dateTime.includes("19:30"))!;
      const title = (time: string) => `Time ${time} on Mon, Nov 2`;
      await page.getByRole("button", { name: title("19:30") }).click();

      const tab = entry === "other tab" || retains ? await page.context().newPage() : page;
      if (tab !== page) {
        await tab.clock.install({ time: host.clock.now() });
        await tab.goto("/");
        await ready(tab);
      }
      if (entry === "Handoff Back") {
        await page.locator("#choose").click();
        await expire(page, host, before, id);
        assert.equal(await page.locator("#departure-title").innerText(), "Check availability again");
        host.hold(id);
      } else { await expire(tab, host, before, id); await tab.locator("#details-button").click(); }
      options.multiSlot = retains;
      options.offerRevision = "reissued";
      const response = tab.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/refresh"));
      await tab.locator(entry === "Handoff Back" ? "#departure" : "#refresh").click();
      assert.equal((await response).status(), 200);
      if (entry === "Handoff Back") {
        await host.waitForCheck();
        await page.locator("#handoff-back").click();
        host.release();
      } else if (tab === page) await tab.locator("#details-back").click();
      const activeTime = page.getByRole("button", { name: title(retains ? "19:30" : "19:00") });
      await page.waitForFunction(offerId =>
        document.querySelector(`[data-offer-id="${CSS.escape(offerId)}"]`) !== null
        && document.querySelector("#card-counter")?.textContent === "1 of 3",
      (retains ? former.id : before.restaurant.availability[id]![0]!.id) + ":reissued");
      const summary = await host.application.getCase(userId, view.case.caseId);
      assert.equal(summary.restaurant.requirementRevision, before.restaurant.requirementRevision);
      assert.equal(summary.restaurant.presentedCandidateIds?.[0], id);
      assert.equal(await activeTime.getAttribute("aria-pressed"), String(retains));
      assert.equal(await page.locator("#choose").isEnabled(), retains);
      if (!retains) {
        assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(), 0);
        await page.getByText("Choose a new time to continue.", { exact: true }).waitFor();
        if (tab !== page) await tab.close();
        await page.reload();
        await page.getByText("Choose a new time to continue.", { exact: true }).waitFor();
        assert.equal(await page.locator("#choose").isDisabled(), true);
        if (entry === "About") await screenshot(page, "round14-about-slot-reselect");
        await activeTime.click();
      }
      await page.locator("#choose").click();
      assert.match(await page.locator("#departure").getAttribute("href") ?? "", retains ? /19%3A30/ : /19%3A00/);
      assert.match(await page.locator("#handoff-slot").inputValue(), /:reissued$/);
    }, mobile);
  });
}

for (const replacement of [false, true]) {
  test(`Round14 UI: delayed Stop ${replacement ? "does not stop the replacement read" : "is harmless after delivery"}`, { timeout: 30_000 }, async () => {
    await fixture({ staged: true }, async (page, host) => {
      await signin(page);
      const { view } = await createPlan(page, "Dinner in Tokyo", false);
      await host.waitForCheck();
      const started = await host.application.getCase(userId, view.case.caseId);
      const captured = latch(), releaseStop = latch();
      await page.route("**" + pathFor(view) + "/run", async route => {
        captured.release();
        await releaseStop.ready;
        await route.continue();
      });
      const response = page.waitForResponse(r => r.request().method() === "DELETE" && r.url().endsWith("/run"));
      try {
        await page.locator("#stop").click();
        await captured.ready;
        const finished = latch();
        const unsubscribe = host.application.subscribeCaseUpdates(current => {
          if (current.case.caseId === view.case.caseId && !current.restaurant.progress.active && current.case.phase === "PRESENT_RESULTS") finished.release();
        });
        host.release();
        await finished.ready;
        unsubscribe();
        const delivered = await host.application.getCase(userId, view.case.caseId);
        if (replacement) {
          host.hold();
          const refresh = await page.request.post(pathFor(view) + "/refresh", {
            data: { taskVersion: delivered.case.taskVersion, requestId: "round14-replacement" },
          });
          assert.equal(refresh.status(), 200);
          await host.waitForCheck();
          const active = await host.application.getCase(userId, view.case.caseId);
          assert.equal(active.restaurant.sourceReadContext?.runId, started.restaurant.sourceReadContext?.runId, "refresh reuses the investigation scope");
          assert.equal(active.restaurant.progress.active, true);
          releaseStop.release();
          const stopped = await response;
          assert.equal(stopped.status(), 409);
          const payload = await stopped.json();
          assert.equal(payload.actualVersion, active.case.taskVersion);
          assert.equal(host.providerCalls.at(-1)?.aborted, false);
          host.release();
          await ready(page);
          assert.ok(host.providerCalls.at(-1)?.completed);
        } else {
          releaseStop.release();
          const stopped = await response;
          assert.equal(stopped.status(), 200);
          assert.equal((await stopped.json()).view.case.phase, "PRESENT_RESULTS");
          await ready(page);
          assert.equal(await page.locator("#error").isVisible(), false);
        }
        assert.equal((await response).request().postDataJSON().readRunId, started.restaurant.sourceReadContext?.runId);
      } finally { releaseStop.release();host.release(); }
    });
  });
}

for (const replacement of ["", "A different unsent question"]) {
  test(`Round14 UI: late About acceptance ${replacement ? "preserves a replacement draft" : "clears only the sent draft"}`, { timeout: 30_000 }, async () => {
    await fixture({ questions: true }, async page => {
      await signin(page);
      const { view: a } = await createPlan(page, "First dinner");
      const b = await createSecondPlan(page);
      await byCase(page, a.case.caseId).click();
      await byCase(page, a.case.caseId).and(page.locator(".active")).waitFor();await ready(page);
      await page.locator("#details-button").click();
      const question = "Does this place require a card?";
      const captured = latch(), deliver = latch();
      await page.route("**" + pathFor(a) + "/questions", async route => {
        captured.release();
        await deliver.ready;
        await route.continue();
      });
      const message = page.locator("#message");
      try {
        await message.fill(question);await page.locator("#send").click();await captured.ready;
        if (replacement) await message.fill(replacement);
        await byCase(page, b.case.caseId).click();
        await byCase(page, b.case.caseId).and(page.locator(".active")).waitFor();await ready(page);
        await message.fill("Keep Plan B's independent draft");
        const posted = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/questions"));
        deliver.release();assert.equal((await posted).status(), 200);await frames(page);
        assert.equal(await message.inputValue(), "Keep Plan B's independent draft");
        await byCase(page, a.case.caseId).click();await page.locator("#details").waitFor();
        assert.equal(await message.inputValue(), replacement);
        await page.getByText(question, { exact: true }).and(page.locator("#asked-question")).waitFor();
        assert.equal(await page.locator("#answer-sheet").isVisible(), false);
      } finally { deliver.release(); }
    });
  });
}

test("Round14 UI: a claimed return prompt survives switching plans and is answered once", { timeout: 30_000 }, async () => {
  await fixture({}, async (page, host) => {
    await signin(page);
    const { view: a } = await createPlan(page, "First dinner");
    const b = await createSecondPlan(page);
    await byCase(page, a.case.caseId).click();
    await byCase(page, a.case.caseId).and(page.locator(".active")).waitFor();await ready(page);
    await page.locator("#choose").click();
    const href = await page.locator("#departure").getAttribute("href");
    assert.ok(href);
    await page.context().route(href, route => route.fulfill({ status: 200, body: "Fixture source tab" }));
    const captured = latch(), deliver = latch();
    let claims = 0;
    await page.route("**" + pathFor(a) + "/booking-feedback/claim", async route => {
      claims++;
      const upstream = await route.fetch({ maxRedirects: 0 });
      assert.equal(upstream.status(), 200);
      assert.ok((await upstream.json()).prompt);
      captured.release();await deliver.ready;
      await route.fulfill({ response: upstream });
    });
    try {
      const popup = page.waitForEvent("popup");
      await page.locator("#departure").click();
      const source = await popup;
      await source.waitForURL(href);
      await source.close();
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await captured.ready;
      await byCase(page, b.case.caseId).click();
      await byCase(page, b.case.caseId).and(page.locator(".active")).waitFor();await ready(page);
      const claim = page.waitForResponse(r => r.url().endsWith("/booking-feedback/claim"));
      deliver.release();assert.equal((await claim).status(), 200);await frames(page);
      assert.equal(await page.locator("#feedback").isVisible(), false);
      const returnKey = "praxis:workspace:" + userId + ":" + a.case.caseId + ":return";
      assert.equal(await page.evaluate(key => localStorage.getItem(key), returnKey), null);
      await byCase(page, a.case.caseId).click();await page.locator("#feedback").waitFor();
      await screenshot(page, "round14-feedback-after-return");
      const answered = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/booking-feedback"));
      await page.getByRole("button", { name: "Not yet", exact: true }).click();
      assert.equal((await answered).status(), 200);
      await page.locator("#feedback").waitFor({ state: "hidden" });
      await page.reload();await page.locator("#handoff").waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));await frames(page);
      assert.equal(claims, 1);
      assert.equal(await page.locator("#feedback").isVisible(), false);
      assert.equal((await host.application.getCase(userId, a.case.caseId)).restaurant.bookingFeedbackAvailable, false);
    } finally { deliver.release(); }
  });
});

test("Round15 UI: explicit 19:30 does not revive an expired slot after a failed refresh", { timeout: 30_000 }, async () => {
  const options: Options = { multiSlot: true, sourceValidityMs: 60_000 };
  await fixture(options, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    await page.getByRole("button", { name: "Time 19:30 on Mon, Nov 2", exact: true }).click();
    options.outcome = "all-sources-failed";
    const current = await host.application.getCase(userId, view.case.caseId);
    await expire(page, host, current, current.restaurant.presentedCandidateIds![0]!);
    await page.locator("#details-button").click();
    await page.locator("#refresh").click();
    await page.locator("#empty-state").waitFor();
    host.recoverSources();
    options.multiSlot = false;
    await page.locator("#empty-retry").click();
    await page.waitForFunction(() => document.querySelector("#card-counter")?.textContent === "1 of 3");
    await page.reload();
    await page.locator("#candidate-panel").waitFor();
    assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(), 0);
    assert.equal(await page.locator("#choose").isDisabled(), true);
    assert.equal((await host.application.getCase(userId, view.case.caseId)).case.phase, "PRESENT_RESULTS");
  });
});

test("Round15/17 UI: explicit 19:30 survives both other-tab opening orders", { timeout: 60_000 }, async () => {
  const host = await startWorkspaceFixture({ multiSlot: true, sourceValidityMs: 60_000 });
  const caseIds = new Set<string>();
  try {
    for (const order of ["before Handoff", "after Handoff"] as const) {
      const context = await fixtureContext(host);
      context.setDefaultTimeout(8_000);
      try {
        const page = await context.newPage();
        await page.clock.install({ time: host.clock.now() });
        await signin(page);
        const { view } = await createPlan(page, "Dinner in Tokyo");
        const caseId = view.case.caseId;
        assert.ok(!caseIds.has(caseId), "each opening order uses a separate Case");
        caseIds.add(caseId);
        const current = await host.application.getCase(userId, caseId);
        const candidateId = current.restaurant.presentedCandidateIds![0]!;
        const chosen = current.restaurant.availability[candidateId]!.find(offer => offer.dateTime.includes("19:30"))!;
        const departurePath = pathFor(current) + "/booking-departures";
        const departures: string[] = [];
        context.on("request", request => {
          const path = new URL(request.url()).pathname;
          if (request.method() === "POST" && path === departurePath) departures.push(path);
        });

        const activeCase = (tab: Page) => byCase(tab, caseId).and(tab.locator(".active"));
        const openOther = async () => {
          const other = await context.newPage();
          await other.clock.install({ time: host.clock.now() });
          await other.goto("/");
          await activeCase(other).waitFor();
          await ready(other);
          return other;
        };
        const primarySlot = page.getByRole("button", { name: "Time 19:30 on Mon, Nov 2", exact: true });
        await primarySlot.click();
        if (order === "before Handoff") {
          const backTab = await openOther();
          await backTab.locator("#choose").click();
          await backTab.locator("#handoff-back").click();
          await backTab.close();
          await page.reload();
          await activeCase(page).waitFor();
          await page.locator("#candidate-panel").waitFor();
          assert.equal(await primarySlot.getAttribute("aria-pressed"), "true", "the other tab's Back preserves 19:30");
        }

        let other: Page;
        if (order === "before Handoff") {
          other = await openOther();
          await page.locator("#choose").click();
          await page.locator("#handoff").waitFor();
        } else {
          await page.locator("#choose").click();
          await page.locator("#handoff").waitFor();
          other = await openOther();
        }
        assert.equal(await activeCase(page).count(), 1, order);
        assert.equal(await activeCase(other).count(), 1, order);
        assert.match(await page.locator("#departure").getAttribute("href") ?? "", /start_time=19%3A30/, order);
        const secondarySlot = other.getByRole("button", { name: "Time 19:00 on Mon, Nov 2", exact: true });
        await secondarySlot.click();
        assert.equal(await secondarySlot.getAttribute("aria-pressed"), "true", order);
        await frames(page);
        assert.equal(await page.locator("#handoff").isVisible(), true, order);
        assert.equal(await page.locator("#handoff-slot").inputValue(), chosen.id, order);
        assert.match(await page.locator("#departure").getAttribute("href") ?? "", /start_time=19%3A30/, order);
        await page.reload();
        await activeCase(page).waitFor();
        await page.locator("#handoff").waitFor();
        assert.equal(await page.locator("#handoff-slot").inputValue(), chosen.id, order);
        assert.deepEqual(departures, [], order);
        assert.equal((await host.application.getCase(userId, caseId)).case.phase, "PRESENT_RESULTS");
      } finally {
        await context.close();
      }
    }
  } finally {
    await host.close();
  }
});

for(const action of ["next","Back","Saved","Find more"] as const)test("Round16 UI: other tab "+action+" preserves this tab's missing 19:30 choice",{timeout:30_000},async()=>{
 const options:Options={multiSlot:true,sourceValidityMs:60000};
 await fixture(options,async(page,host)=>{
  const errors:string[]=[];collectWorkspacePageErrors(page, errors);
  await signin(page);const {view}=await createPlan(page,"Dinner in Tokyo");
  const current=await host.application.getCase(userId,view.case.caseId);
  const id=current.restaurant.presentedCandidateIds![0]!;
  await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();
  const other=await page.context().newPage();await other.clock.install({time:host.clock.now()});await other.goto("/");await ready(other);
  options.multiSlot=false;await expire(other, host, current, id);await other.locator("#details-button").click();
  await other.locator("#refresh").click();
  await page.waitForFunction(()=>document.querySelectorAll('.slot-time').length===1&&document.querySelector<HTMLButtonElement>("#choose")?.disabled===true);
  const scope=JSON.stringify([userId,view.case.caseId,current.restaurant.requirementRevision,id]),selectionKey="praxis:slot:"+scope;
  await other.locator("#details-back").click();
  if(action==="next")await other.locator("#next").click();
  if(action==="Back"){await other.locator("#choose").click();await other.locator("#handoff-back").click();}
  if(action==="Saved"){await other.locator("#saved").click();await other.locator("#saved-back").click();}
  if(action==="Find more"){
   await other.locator("#next").click();await other.locator("#next").click();await other.locator("#next").click();
   await other.locator("#find-more").click();await other.locator("#replenishment-notice").waitFor();
  }
  await page.reload();
  if(action==="Find more")await page.locator("#replenishment-notice").waitFor();
  {
   await page.locator("#candidate-panel").waitFor();assert.equal(await page.locator("#choose").isDisabled(),true);
   assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(),0);
   await page.locator("#choose").dispatchEvent("click");assert.equal(await page.locator("#handoff").isVisible(),false);
  }
  assert.match(await page.evaluate(key=>sessionStorage.getItem(key),selectionKey)??"",/19:30/);
  if(action==="next")await screenshot(page,"round16-tab-next-reselect");
  assert.deepEqual(errors,[]);await other.close();
 });
});


for(const [boundary,mobile] of [["SSE",false],["reload",true]] as const)test(`Round17 UI: ${mobile?"mobile":"desktop"} Handoff ${boundary} distinguishes changed conditions from another tab's slot`,{timeout:30_000},async()=>{
 await fixture({multiSlot:true,sourceValidityMs:60_000},async(page,host)=>{
  await signin(page);const {view}=await createPlan(page,"Dinner in Tokyo");
  const initial=await host.application.getCase(userId,view.case.caseId),candidateId=initial.restaurant.presentedCandidateIds![0]!;
  await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();await page.locator("#choose").click();
  await page.locator("#handoff").waitFor();assert.match(await page.locator("#departure").getAttribute("href")??"",/start_time=19%3A30/);
  const departures=trackRequests(page,"POST",pathFor(initial)+"/booking-departures");
  const other=await page.context().newPage();await other.clock.install({time:host.clock.now()});await other.goto("/");await ready(other);
  try{
   if(boundary==="reload")await page.evaluate(async()=>{const {state}=await import(String("/assets/workspace/runtime.js"));state.stream?.close();});
   host.hold();
   await other.getByRole("button",{name:"2 guests",exact:true}).click();
   await other.getByRole("spinbutton",{name:"Edit 2 guests",exact:true}).fill("3");
   const editing=other.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"));
   await other.getByRole("button",{name:"Save",exact:true}).click();assert.equal((await editing).status(),200);
   await host.waitForCheck();
   if(boundary==="SSE"){
    await page.locator("#handoff").waitFor({state:"hidden"});
    assert.equal(await page.locator("#progress").isVisible(),true,"exit is immediate, before the replacement source read completes");
   }else assert.equal(await page.locator("#handoff").isVisible(),true,"the closed stream leaves the old tab unchanged until reload");
   host.release();await ready(other);
   const latest=await host.application.getCase(userId,view.case.caseId);
   assert.ok(latest.restaurant.requirementRevision>initial.restaurant.requirementRevision);
   assert.equal(latest.restaurant.intentDraft?.partySize,3);
   assert.ok(latest.restaurant.availability[candidateId]!.some(o=>o.partySize===3&&o.dateTime.includes("19:30")));
   assert.ok(latest.restaurant.availability[candidateId]!.some(o=>o.partySize===3&&o.dateTime.includes("19:00")));
   if(boundary==="reload")await page.reload();
   await page.locator("#candidate-panel").waitFor();
   assert.equal(await page.locator("#handoff").isVisible(),false);assert.equal(await page.locator("#departure").isVisible(),false);
   assert.equal(await page.locator("#error").isVisible(),false);
   await assertReconfirmation(page);
   assert.equal(departures.length,0);
   const before=await host.database.query<{count:number}>("SELECT count(*)::int AS count FROM restaurant_booking_departures WHERE conversation_id = $1",[view.case.conversationId]);
   assert.equal(before.rows[0]!.count,0);
   await screenshot(page,`round17-${mobile?"mobile":"desktop"}-${boundary.toLowerCase()}-revision-exit`);
   await screenshot(page,`round18-${mobile?"mobile":"desktop"}-${boundary.toLowerCase()}-reconfirm`);
   if(boundary==="SSE"){
    await page.reload();await page.locator("#candidate-panel").waitFor();await assertReconfirmation(page);
    await screenshot(page,`round18-${mobile?"mobile":"desktop"}-reconfirm-after-f5`);
   }
   await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();await page.locator("#choose").click();
   const selected=await page.locator("#handoff-slot").inputValue();
   assert.equal(latest.restaurant.availability[candidateId]!.find(o=>o.id===selected)?.partySize,3);
   assert.match(await page.locator("#departure").getAttribute("href")??"",/start_time=19%3A30/);
   const departing=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/booking-departures"));
   await page.locator("#departure").click();assert.equal((await departing).status(),201);
   const after=await host.database.query<{candidate_id:string;offer_id:string}>("SELECT candidate_id,offer_id FROM restaurant_booking_departures WHERE conversation_id = $1",[view.case.conversationId]);
   assert.deepEqual(after.rows,[{candidate_id:candidateId,offer_id:selected}]);
  }finally{host.release();await other.close();}
 },mobile);
});

test(`Round17 UI: mobile superseded semantic edit returns 409 and keeps its draft`,{timeout:30_000},async()=>{
 const entered=latch(),release=latch();
 await fixture({beforeSemantic:async message=>{if(message==="Change 2 guests to 3"){entered.release();await release.ready;}}},async(page,host)=>{
  try{
   await signin(page);const {view}=await createPlan(page,"Dinner in Tokyo");
   const other=await page.context().newPage();await other.clock.install({time:host.clock.now()});await other.goto("/");await ready(other);
   const expected=(await host.application.getCase(userId,view.case.caseId)).case.taskVersion;
   const rejected=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"));
   await page.locator("#message").fill("Change 2 guests to 3");await page.locator("#send").click();await entered.ready;
   const accepted=other.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"));
   await other.locator("#message").fill("Change 2 guests to 4");await other.locator("#send").click();
   const winner=await accepted;assert.equal(winner.status(),200);assert.equal(winner.request().postDataJSON().taskVersion,expected);
   await ready(other);const latest=await host.application.getCase(userId,view.case.caseId);
   assert.equal(latest.restaurant.intentDraft?.partySize,4);
   release.release();const loser=await rejected;
   assert.equal(loser.request().postDataJSON().taskVersion,expected);
   const conflict=await loser.json();assert.equal(loser.status(),409,JSON.stringify(conflict));assert.equal(conflict.actualVersion,latest.case.taskVersion);
   await page.getByText(conflict.error,{exact:true}).waitFor();await page.getByRole("button",{name:"4 guests",exact:true}).waitFor();
   assert.equal(await page.locator("#message").inputValue(),"Change 2 guests to 3");assert.equal(await page.locator("#send").isEnabled(),true);
   const persisted=await host.application.getCase(userId,view.case.caseId);
   assert.ok(persisted.conversation.messages.some(m=>m.role==="USER"&&m.content==="Change 2 guests to 4"));
   assert.ok(!persisted.conversation.messages.some(m=>m.role==="USER"&&m.content==="Change 2 guests to 3"));
   await alertAboveComposer(page);await screenshot(page,`round17-mobile-concurrent-edit-conflict`);
   await other.close();
  }finally{release.release();}
 },true);
});


async function assertReconfirmation(page:Page){
 await page.locator("#delivery-slots").getByText("Plan conditions changed. Confirm the time again.",{exact:true}).waitFor();
 assert.notEqual(await page.locator("#error").textContent(),"Plan conditions changed. Confirm the time again.","the card is the only copy of the notice");
 assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(),0);
 assert.equal(await page.locator("#choose").isDisabled(),true);
 await page.locator("#choose").dispatchEvent("click");assert.equal(await page.locator("#handoff").isVisible(),false);
}

for(const [navigation,mobile] of [["next",false],["Saved",true],["own edit",true]] as const)test(`Round18 UI: ${mobile?"mobile":"desktop"} explicit ${navigation} restaurant change clears reconfirmation and own card edit stays ordinary`,{timeout:30_000},async()=>{
 await fixture({multiSlot:true},async(page,host)=>{
  await signin(page);const {view}=await createPlan(page,"Dinner in Tokyo");
  if(navigation==="Saved"){
   await page.locator("#next").click();await page.locator("#bookmark").click();await page.locator("#previous").click();
  }
  await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();await page.locator("#choose").click();
  const other=await page.context().newPage();await other.clock.install({time:host.clock.now()});await other.goto("/");await ready(other);
  try{
   await updateRequirement(other,"Change 2 guests to 3");await ready(other);
   await page.locator("#candidate-panel").waitFor();await assertReconfirmation(page);
   if(navigation!=="own edit"){
    if(navigation==="next")await page.locator("#next").click();else{await page.locator("#saved").click();await page.locator("#saved-list .saved-row").click();}
    assert.equal(await page.locator("#choose").isEnabled(),true);assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(),1);
   }
   await updateRequirement(page,"Change 3 guests to 4");await ready(page);
   assert.equal(await page.locator("#choose").isEnabled(),true);assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(),1);
   assert.equal(await page.locator("#delivery-slots").getByText("Plan conditions changed. Confirm the time again.",{exact:true}).isVisible(),false);
   assert.equal((await host.application.getCase(userId,view.case.caseId)).restaurant.intentDraft?.partySize,4);
  }finally{await other.close();}
 },mobile);
});

test(`Round18 UI: mobile delayed version0 Stop cannot cancel a replacement version0 preparation`,{timeout:30_000},async()=>{
 const first=latch(),firstRelease=latch(),replacement=latch(),replacementRelease=latch(),stop=latch(),stopRelease=latch();
 await fixture({beforeSemantic:async text=>{if(text===datedWorkspaceRequest("Dinner in Tokyo")){first.release();await firstRelease.ready;}if(text===datedWorkspaceRequest("Replacement dinner in Tokyo")){replacement.release();await replacementRelease.ready;}}},async(page,host)=>{
  let b:Page|undefined,c:Page|undefined;
  try{
   await signin(page);const initialResponse=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/api/cases",{timeout:25000});void initialResponse.catch(()=>{});
   await page.locator("#message").fill(datedWorkspaceRequest("Dinner in Tokyo"));await page.locator("#send").click();await first.ready;
   const initial=(await host.application.listCases(userId))[0]!;
   b=await page.context().newPage();await b.clock.install({time:host.clock.now()});await b.goto("/");await b.locator("#menu").click();await byCase(b,initial.caseId).click();await b.locator("#stop").waitFor();
   const before=await host.application.getCase(userId,initial.caseId);assert.equal(before.case.taskVersion,0);
   let body:{readRunId:string;taskVersion:number;handleId?:string}|undefined;
   await b.route("**/api/cases/*/run",async route=>{body=route.request().postDataJSON();stop.release();await stopRelease.ready;await route.continue();});
   const cancelled=b.waitForResponse(r=>r.request().method()==="DELETE"&&r.url().endsWith("/run"));await b.locator("#stop").click();await stop.ready;
   c=await page.context().newPage();await c.clock.install({time:host.clock.now()});await c.goto("/");await c.locator("#stop").waitFor();
   const accepted=c.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"),{timeout:25000});void accepted.catch(()=>{});
   await c.locator("#message").fill(datedWorkspaceRequest("Replacement dinner in Tokyo"));await c.locator("#send").click();await replacement.ready;
   const pending=await host.application.getCase(userId,initial.caseId);assert.equal(pending.case.taskVersion,0);assert.equal(pending.restaurant.sourceReadContext!.runId,before.restaurant.sourceReadContext!.runId);
   stopRelease.release();const rejected=await cancelled;assert.equal(rejected.status(),409,JSON.stringify(await rejected.json()));
   const oldHandle=(before.restaurant.sourceReadContext as {handleId?:string}).handleId,newHandle=(pending.restaurant.sourceReadContext as {handleId?:string}).handleId;
   assert.equal(typeof oldHandle,"string");assert.equal(body?.handleId,oldHandle);assert.notEqual(oldHandle,newHandle);
   host.hold();replacementRelease.release();assert.equal((await accepted).status(),200);await host.waitForCheck();
   const running=await host.application.getCase(userId,initial.caseId);
   assert.equal((running.restaurant.sourceReadContext as {handleId?:string}).handleId,newHandle);
   assert.notEqual(running.restaurant.sourceReadContext!.runId,before.restaurant.sourceReadContext!.runId);
   host.release();await ready(c);
   firstRelease.release();assert.equal((await initialResponse).status(),409);
   const final=await host.application.getCase(userId,initial.caseId);assert.equal(final.case.phase,"PRESENT_RESULTS");assert.equal(final.case.stopped,undefined);assert.ok(host.providerCalls.length>0);assert.ok(host.providerCalls.every(call=>!call.aborted));
  }finally{firstRelease.release();replacementRelease.release();stopRelease.release();await b?.close();await c?.close();}
 },true);
});

// A Case lock outlives passive navigation and missed revision events; explicit consumption is final.
async function openPlan(page:Page,caseId:string,mobile:boolean){
 if(mobile&&await page.locator("#menu").getAttribute("aria-expanded")!=="true")await page.locator("#menu").click();
 await byCase(page,caseId).click();await byCase(page,caseId).and(page.locator(".active")).waitFor({state:"attached"});await ready(page);
}
async function confirmDeparture(page:Page,host:Host,view:RestaurantCaseView,partySize:number,explicit:boolean){
 if(explicit)await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();
 await page.locator("#choose").click();await page.locator("#handoff").waitFor();
 const candidateId=view.restaurant.presentedCandidateIds![0]!,offerId=await page.locator("#handoff-slot").inputValue();
 const offer=view.restaurant.availability[candidateId]!.find(o=>o.id===offerId)!;
 assert.equal(offer.partySize,partySize);assert.ok(offer.dateTime.includes(explicit?"19:30":"19:00"));
 const response=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/booking-departures"));
 await page.locator("#departure").click();assert.equal((await response).status(),201);
 const rows=await host.database.query<{candidate_id:string;offer_id:string}>("SELECT candidate_id,offer_id FROM restaurant_booking_departures WHERE conversation_id = $1",[view.case.conversationId]);
 assert.deepEqual(rows.rows,[{candidate_id:candidateId,offer_id:offerId}]);
}
for(const [entry,mobile] of [["candidates",false],["About",false],["Saved",true],["other-plan",true],["resolved-old-lock-after-away-revision",true]] as const)test(`Round19 UI: ${mobile?"mobile":"desktop"} ${entry} restores only unresolved Case reconfirmation`,{timeout:40_000},async()=>{
 await fixture({multiSlot:true,sourceValidityMs:60_000},async(page,host)=>{
  await signin(page);const {view}=await createPlan(page,"Dinner in Tokyo");
  const initial=await host.application.getCase(userId,view.case.caseId);
  await page.locator("#bookmark").click();await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();await page.locator("#choose").click();
  const other=await page.context().newPage();await other.clock.install({time:host.clock.now()});await other.goto("/");await ready(other);
  try{
   await updateRequirement(other,"Change 2 guests to 3");await ready(other);await page.locator("#candidate-panel").waitFor();await assertReconfirmation(page);
   if(entry==="About"){await page.locator("#details-button").click();await page.locator("#details").waitFor();}
   if(entry==="Saved"){await page.locator("#saved").click();await page.locator("#saved-panel").waitFor();}
   if(entry==="other-plan"){
    await page.locator("#new-case").click();await createPlan(page,"Another dinner in Tokyo");
   }else if(entry!=="resolved-old-lock-after-away-revision")await page.evaluate(async()=>{const {state}=await import(String("/assets/workspace/runtime.js"));state.stream?.close();});
   await updateRequirement(other,"Change 3 guests to 4");await ready(other);
   if(entry==="other-plan")await openPlan(page,view.case.caseId,mobile);
   else if(entry==="resolved-old-lock-after-away-revision")await page.getByRole("button",{name:"4 guests",exact:true}).waitFor();
   else{
    await page.reload();
    if(entry==="About"){await page.locator("#details").waitFor();await page.locator("#details-back").click();}
    if(entry==="Saved"){await page.locator("#saved-panel").waitFor();await page.locator("#saved-back").click();}
    await page.locator("#candidate-panel").waitFor();
   }
   if(entry==="resolved-old-lock-after-away-revision"){
    // Consume under revision4; no older key may survive to resurrect the resolved lock.
    await page.getByRole("button",{name:"Time 19:30 on Mon, Nov 2",exact:true}).click();await page.locator("#choose").click();await page.locator("#handoff").waitFor();await page.locator("#handoff-back").click();
    const keys=await page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith('praxis:slot-reconfirm:')));assert.deepEqual(keys,[],"consumption must leave no revision orphan");
    await page.locator("#new-case").click();await createPlan(page,"Another dinner in Tokyo");
    await updateRequirement(other,"Change 4 guests to 5");await ready(other);await openPlan(page,view.case.caseId,mobile);
    assert.equal(await page.locator("#choose").isEnabled(),true);
    assert.equal(await page.locator("#delivery-slots").getByText("Plan conditions changed. Confirm the time again.",{exact:true}).count(),0);
    assert.equal(await page.locator('.slot-time[aria-pressed="true"]').count(),1);
    await screenshot(page,`round19-${mobile?"mobile":"desktop"}-${entry}`);
    await confirmDeparture(page,host,await host.application.getCase(userId,view.case.caseId),5,false);return;
   }
   await assertReconfirmation(page);
   if(entry==="Saved"){
    await page.locator("#saved").click();await page.locator(`#saved-list .saved-row[data-candidate-id="${initial.restaurant.presentedCandidateIds![0]}"]`).click();await assertReconfirmation(page);
   }
   const latest=await host.application.getCase(userId,view.case.caseId);assert.equal(latest.restaurant.intentDraft?.partySize,4);
   const before=await host.database.query<{count:number}>("SELECT count(*)::int AS count FROM restaurant_booking_departures WHERE conversation_id = $1",[view.case.conversationId]);assert.equal(before.rows[0]!.count,0);
   await screenshot(page,`round19-${mobile?"mobile":"desktop"}-${entry}`);
   await confirmDeparture(page,host,latest,4,true);
  }finally{await other.close();}
 },mobile);
});

async function round20Barrier(promise:Promise<void>,label:string){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{await Promise.race([promise,new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error('Round20 barrier not reached: '+label)),8000);})]);}finally{clearTimeout(timer);}
}
test(`Round20 UI: mobile stopped About supports preparation Stop, execution Stop, answer and reload`,{timeout:40_000},async()=>{
 const executing=latch();let holdQuestion=true;
 await fixture({staged:true,questions:{beforeAnswer:async(_input,signal)=>{if(holdQuestion){executing.release();await new Promise<void>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}}}},async(page,host)=>{
  await signin(page);const {view}=await createPlan(page,'Dinner in Tokyo',false);await host.waitForCheck();await page.locator('#progress.has-card').waitFor();
  const beforeStop=await host.application.getCase(userId,view.case.caseId);assert.equal(beforeStop.restaurant.progress.active,true);
  const stopped=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/run'));await page.locator('#stop').click();const stoppedResponse=await stopped;assert.equal(stoppedResponse.status(),200);const stoppedView=(await stoppedResponse.json()).view as RestaurantCaseView;assert.equal(stoppedView.case.stopped,true);assert.equal(stoppedResponse.request().postDataJSON().handleId,beforeStop.restaurant.sourceReadContext!.handleId);await page.locator('#progress').waitFor({state:'hidden'});
  assert.equal(await page.locator('#bookmark').isDisabled(),true);await page.locator('#details-button').click();assert.equal(await page.locator('#refresh').isVisible(),false);assert.equal(await page.locator('#send').isEnabled(),true);
  const append=host.application.store.appendMessage.bind(host.application.store),prepared=latch(),release=latch();
  host.application.store.appendMessage=async input=>{if(input.content==='Question during preparation?'){prepared.release();await release.ready;}return append(input);};
  const prepResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/questions'));
  await page.locator('#message').fill('Question during preparation?');await page.locator('#send').click();await round20Barrier(prepared.ready,'prepared');
  try{
   await page.locator('#question-stop').waitFor();assert.equal(await page.locator('#send').isDisabled(),true);assert.equal(await page.locator('#send').getAttribute('aria-busy'),'true');
   const preparing=await host.application.getCase(userId,view.case.caseId);assert.equal(preparing.restaurant.progress.active,true);assert.equal(preparing.restaurant.progress.stage,'CHECKING');assert.equal(preparing.case.status,'ACTIVE');
   const handleId=preparing.restaurant.sourceReadContext!.handleId;
   await screenshot(page,`round20-mobile-stopped-question-preparing`);
   const stop=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/run'));await page.locator('#question-stop').click();const receipt=await stop;assert.equal(receipt.status(),200);assert.equal(receipt.request().postDataJSON().handleId,handleId);
   assert.equal(host.questionRequests.length,0);
  }finally{release.release();host.application.store.appendMessage=append;}
  assert.equal((await prepResponse).status(),200);await page.waitForFunction(()=>!document.querySelector('#send')?.hasAttribute('disabled'));await page.locator('#answer-sheet').waitFor();await page.locator('#answer-dismiss').click();
  const execResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/questions'));
  await page.locator('#message').fill('Question during execution?');await page.locator('#send').click();assert.equal((await execResponse).status(),200);await round20Barrier(executing.ready,'executing');await page.locator('#question-stop').waitFor();
  await screenshot(page,`round20-mobile-stopped-question-executing`);
  const cancel=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/run'));await page.locator('#question-stop').click();assert.equal((await cancel).status(),200);
  await page.waitForFunction(()=>!document.querySelector('#send')?.hasAttribute('disabled'));await page.locator('#answer-sheet').waitFor();await page.locator('#answer-dismiss').click();holdQuestion=false;
  const answer=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/questions'));await page.locator('#message').fill('Does the page require a card?');await page.locator('#send').click();assert.equal((await answer).status(),200);
  await page.locator('#answer-sheet').waitFor();assert.match(await page.locator('#question-result').innerText(),/card/i);await page.locator('#answer-dismiss').click();
  const answered=await host.application.getCase(userId,view.case.caseId);assert.equal(answered.case.stopped,true);assert.equal(answered.restaurant.progress.active,false);assert.equal(answered.restaurant.questionHistory.length,3);assert.equal(answered.restaurant.questionHistory[0]!.result!.status,'ANSWERED');
  assert.ok(answered.restaurant.questionHistory.slice(1).every(q=>q.result?.status==='UNVERIFIED'&&q.result.reason==='CANCELLED'));
  await page.reload();await page.locator('#details').waitFor();assert.equal(await page.locator('#asked-question').innerText(),'Does the page require a card?');assert.equal(await page.locator('#send').isEnabled(),true);assert.equal(await page.locator('#refresh').isVisible(),false);
  await screenshot(page,`round20-mobile-stopped-question-reloaded`);
 },true);
});
test(`Round20 UI: mobile semantic and discovery barriers project real progress through reconnect and Stop`,{timeout:35_000},async()=>{
 const semantic=latch(),semRelease=latch(),search=latch();let holdSearch=false;
 await fixture({beforeSemantic:async text=>{if(text==='Change Tokyo to Shibuya'){semantic.release();await semRelease.ready;}},beforeSearch:async signal=>{if(holdSearch){search.release();await new Promise<void>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}},semanticFailureMessage:'Fail progress'},async(page,host)=>{
  try{
   await signin(page);const {view}=await createPlan(page,'Dinner in Tokyo');holdSearch=true;
   const updating=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/messages'),{timeout:25000});void updating.catch(()=>{});await page.locator('#message').fill('Change Tokyo to Shibuya');await page.locator('#send').click();await round20Barrier(semantic.ready,'semantic');
   await page.locator('#stages').getByText('Updating your request',{exact:true}).waitFor();assert.equal((await host.application.getCase(userId,view.case.caseId)).restaurant.progress.stage,'UNDERSTANDING');
   await screenshot(page,`round20-mobile-semantic-progress`);semRelease.release();assert.equal((await updating).status(),200);await round20Barrier(search.ready,'search');
   await page.locator('#stages').getByText('Finding places',{exact:true}).waitFor();await page.locator('#stages .done').getByText('Request understood',{exact:true}).waitFor();
   assert.equal((await host.application.getCase(userId,view.case.caseId)).restaurant.progress.stage,'FINDING');
   await page.reload();await page.locator('#stages').getByText('Finding places',{exact:true}).waitFor();await screenshot(page,`round20-mobile-finding-reconnected`);
   const stop=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/run'));await page.locator('#stop').click();assert.equal((await stop).status(),200);await page.locator('#progress').waitFor({state:'hidden'});holdSearch=false;
   await updateRequirement(page,'Change Shibuya to nearby');await page.locator('#use-location').waitFor();assert.equal(await page.locator('#progress').isVisible(),false);
   await updateRequirement(page,'Fail progress');await page.locator('#understanding-error').waitFor();assert.equal(await page.locator('#progress').isVisible(),false);
  }finally{semRelease.release();}
 },true);
});

for (const outcome of ["answer","preparation-stop","execution-stop","interrupted"] as const) {
  test(`Round21 UI: expired stopped inventory preserves accepted question ${outcome}`, {timeout:40_000}, async () => {
    const executing = latch();
    await fixture({staged:true, sourceValidityMs:60_000, questions:{beforeAnswer:async (_input, signal) => {
      if (outcome !== "execution-stop") return;
      executing.release();
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), {once:true}));
    }}}, async (page, host) => {
      await signin(page);
      const {view} = await createPlan(page,"Dinner in Tokyo",false);
      await host.waitForCheck();
      await page.locator("#progress.has-card").waitFor();
      const stopSearch = page.waitForResponse(r => r.request().method() === "DELETE" && r.url().endsWith("/run"));
      await page.locator("#stop").click();
      assert.equal((await stopSearch).status(),200);
      await page.locator("#progress").waitFor({state:"hidden"});
      const path = pathFor(view);
      const read = async () => {
        const response = await page.request.get(path);
        assert.equal(response.status(),200);
        const payload: {view:RestaurantCaseView} = await response.json();
        return payload.view;
      };
      const stopped = await read();
      const candidateId = stopped.restaurant.readyCandidateIds[0]!;
      const expiresAt = Date.parse(stopped.restaurant.availability[candidateId]![0]!.displayExpiresAt!);
      const nearExpiry = expiresAt - host.clock.now().valueOf() - 1000;
      assert.ok(nearExpiry > 0,"the stopped card initially has fresh inventory");
      host.clock.advance(nearExpiry);
      await page.locator("#details-button").click();
      const append = host.application.store.appendMessage.bind(host.application.store);
      const prepared = latch(), release = latch();
      const question = "Does this place require a card?";
      let requestId = "interrupted-round21";
      try {
        if (outcome === "interrupted") {
          // Persist the exact post-admission snapshot a stopped process leaves behind.
          type Runtime = Host["application"]["runtime"];
          const runtime = (host.application as unknown as {runtime:Runtime}).runtime;
          const snapshot = await runtime.snapshot(view.case.caseId);
          const now = host.clock.now();
          await runtime.dispatch({
            id: requestId, taskId: snapshot.id, occurredAt: now.toISOString(),
            trace: {schemaVersion:"1",runId:snapshot.runId,correlationId:requestId,actor:"USER"},
            event: {type:"PAGE_QUESTION_REQUESTED",question:{requestId,question,candidateId,
              readRunId:stopped.restaurant.sourceReadContext!.runId,readStartedAt:snapshot.createdAt,
              deadlineAt:new Date(now.valueOf()+30_000).toISOString(),requestedAt:now.toISOString()}},
          },snapshot.version);
          host.clock.advance(2000);
        } else {
          if (outcome !== "execution-stop") {
            host.application.store.appendMessage = async input => {
              if (input.content === question) { prepared.release(); await release.ready; }
              return append(input);
            };
          }
          const submitted = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/questions"));
          void submitted.catch(() => {});
          await page.locator("#message").fill(question);
          await page.locator("#send").click();
          await round20Barrier(outcome === "execution-stop" ? executing.ready : prepared.ready,outcome);
          await page.locator("#asked-pending").waitFor();
          const accepted = await read();
          requestId = accepted.restaurant.pageQuestion!.requestId;
          assert.equal(accepted.restaurant.pageQuestion!.result,undefined);
          if (outcome !== "execution-stop") assert.equal(host.questionRequests.length,0);
          host.clock.advance(2000);
          if (outcome !== "answer") {
            const stopping = page.waitForResponse(r => r.request().method() === "DELETE" && r.url().endsWith("/run"));
            await page.locator("#question-stop").click();
            assert.equal((await stopping).status(),200);
          }
          release.release();
          assert.equal((await submitted).status(),200);
          await page.locator("#answer-sheet").waitFor();
          assert.equal(await page.locator("#details").isVisible(),true);
          if (outcome === "answer") assert.match(await page.locator("#question-result").innerText(),/card/i);
          else assert.match(await page.locator("#question-result").innerText(),/could not be verified/i);
          await page.locator("#answer-close").click();
        }
        const verify = async () => {
          const final = await read();
          assert.equal(final.case.stopped,true);
          assert.equal(final.restaurant.readyCandidateIds.length,0);
          assert.equal(final.restaurant.bookingHandoffs?.length ?? 0,0);
          const questionHistory = final.restaurant.questionHistory.filter(q => q.requestId === requestId);
          assert.equal(questionHistory.length,1);
          const result = questionHistory[0]!.result!;
          if (outcome === "answer") assert.equal(result.status,"ANSWERED");
          else {
            assert.equal(result.status,"UNVERIFIED");
            assert.equal(result.reason,"CANCELLED");
          }
        };
        await verify();
        assert.equal(host.questionRequests.length,outcome === "answer" || outcome === "execution-stop" ? 1 : 0);
        await page.reload();
        await page.locator("#details").waitFor();
        assert.equal(await page.locator("#asked-question").innerText(),question);
        assert.equal(await page.locator("#send").isDisabled(),true,"expired inventory cannot admit a new stopped question");
        assert.equal(await page.locator("#refresh").isVisible(),false);
        assert.equal(await page.locator("#choose").isVisible(),false);
        await verify();
      } finally {
        release.release();
        host.application.store.appendMessage = append;
      }
    });
  });
}

test('Desktop search transport retains unedited clauses after inline edits',{timeout:60_000},async()=>{
 const cases=[
  {query:"Find me a restaurant that serves beer",criterion:"serves beer",area:"Shibuya",remove:true,kept:["Find me a restaurant","Shibuya"],removed:"beer"},
  {query:"café with outdoor seating and serving beer in Ginza",criterion:"serves beer",area:"Ginza",remove:true,kept:["café","outdoor seating","Ginza"],removed:"beer"},
  {query:"Restaurants with beer",criterion:"serves beer",area:"Ginza",remove:true,kept:["Restaurants","Ginza"],removed:"beer"},
  {query:"restaurant that has beer",criterion:"serves beer",area:"Ginza",remove:true,kept:["restaurant","Ginza"],removed:"beer"},
  {query:"café with outdoor seating and beer in Ginza",criterion:"serves beer",area:"Ginza",remove:true,kept:["café","outdoor seating","Ginza"],removed:"beer"},
  {query:"café with beer and outdoor seating in Ginza",criterion:"serves beer",area:"Ginza",remove:true,kept:["café","outdoor seating","Ginza"],removed:"beer"},
  {query:"sushi bar for lunch with beer in Ginza",criterion:"serves beer",area:"Ginza",remove:true,kept:["sushi bar","for lunch","Ginza"],removed:"beer"},
  {query:"銀座の寿司店",criterion:"寿司",area:"銀座",remove:false,kept:["渋谷","寿司店"],removed:"銀座"},
  {query:"銀座の寿司店",criterion:"寿司",area:"銀座",remove:true,kept:["銀座"],removed:"寿司"},
 ];
 for(const row of cases)await fixture({beerDiscoveryQuery:row.query,discoveryCriterion:row.criterion},async(page,host)=>{
  await signin(page);await createPlan(page,row.query,false);
  await page.locator("#messages").waitFor();assert.equal(host.searches.length,0);
  await updateRequirement(page,row.area);await ready(page);
  if(row.criterion==="serves beer") assert.match(host.searches.at(-1)!.intent.target!.query,/beer/i);
  const prior=host.searches.length;
  await page.locator("#request-conditions").getByRole("button",{name:row.remove?row.criterion:row.area,exact:true}).click();
  if(row.remove){
   const receipt=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"));
   await page.getByRole("button",{name:"Remove "+row.criterion,exact:true}).click();assert.equal((await receipt).status(),200);
  }else{
   await page.getByRole("textbox",{name:"Edit "+row.area,exact:true}).fill("渋谷");
   const receipt=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"));
   await page.getByRole("button",{name:"Save",exact:true}).click();assert.equal((await receipt).status(),200);
  }
  await ready(page);
  assert.ok(host.searches.length>prior,"new search was actually dispatched");
  const request=host.searches[prior]!,query=request.intent.target!.query;
  for(const kept of row.kept)assert.ok(query.includes(kept),JSON.stringify({query,kept}));
  assert.ok(!query.includes(row.removed),JSON.stringify({query,removed:row.removed}));
  if (row.query==="Find me a restaurant that serves beer") assert.equal(query,"Find me a restaurant in Shibuya");
  if (row.query==="café with outdoor seating and serving beer in Ginza") assert.equal(query,"café with outdoor seating in Ginza");
  if (row.query==="sushi bar for lunch with beer in Ginza") assert.equal(query,"sushi bar for lunch in Ginza");
  if(!row.remove){
   const {GooglePlacesClient}=await import("../../integrations/google/google-places-client.js");
   const {GooglePlacesRestaurantSearch}=await import("../../integrations/google/google-places-restaurant-search.js");
   const transported:string[]=[];
   const adapter=new GooglePlacesRestaurantSearch(new GooglePlacesClient({apiKey:"fixture",fetchImplementation:async(_url,init)=>{
    if(init?.method==="POST")transported.push(JSON.parse(String(init.body)).textQuery);
    const text=init?.method==="POST"?JSON.parse(String(init.body)).textQuery:"";
    return new Response(JSON.stringify({places:text==="渋谷"?[{id:"fixture-shibuya",displayName:{text:"渋谷"},formattedAddress:"東京都渋谷区",types:["locality"],location:{latitude:35.66,longitude:139.7}}]:[]}));
   }}),()=>host.clock.now().toISOString());
   await adapter.search(request,new AbortController().signal);
   assert.ok(transported.length>0);
   const query=transported.find(q=>q.includes("寿司店"));
   assert.ok(query?.includes("渋谷"));assert.ok(!query!.includes("銀座の"));
  }
 });
});


test("the journey opens the refreshed offer from a fresh browser context", { timeout: 30_000 }, async () => {
  await fixture({ multiSlot: true, sourceValidityMs: 60_000 }, async (page, host) => {
    await signin(page);
    const { view } = await createPlan(page, "Dinner in Tokyo");
    const before = await host.application.getCase(userId, view.case.caseId);
    const id = before.restaurant.presentedCandidateIds![0]!;
    await expire(page, host, before, id);
    await page.locator("#choose").click();
    await page.locator("#handoff-confirmation").waitFor();
    const refreshed: RestaurantCaseView = (await (await page.request.get(pathFor(view))).json()).view;
    assert.equal(refreshed.restaurant.availabilityChecks[id]?.slotRefresh, true);
    const choices = refreshed.restaurant.bookingHandoffs!.filter(item => item.candidateId === id);
    assert.equal(choices.length, 2);
    const selected = choices[1]!;
    const context = await createOriginWorkspaceContext(page.context().browser()!, host.baseUrl, {
      storageState: await page.context().storageState(), viewport: { width: 390, height: 844 },
    });
    try {
      const fresh = await context.newPage();
      fresh.setDefaultTimeout(3000);
      await fresh.clock.install({ time: host.clock.now() });
      await fresh.goto("/");
      await ready(fresh);
      assert.equal(await fresh.locator("#choose").isDisabled(), true);
      await openJourneyHandoff(fresh, selected);
      assert.equal(await fresh.locator("#handoff-slot").inputValue(), selected.offerId);
      assert.equal(await fresh.locator("#departure").getAttribute("href"), selected.url);
    } finally { await context.close(); }
  });
});

test("3e-3a a refreshed card expiring in a new tab still requires an explicit slot choice", { timeout: 30_000 }, async () => {
  await fixture({ multiSlot: true, sourceValidityMs: 60_000 }, async (page, host) => {
    await signin(page);
    const { view: created } = await createPlan(page, "Dinner in Tokyo");
    const before = await host.application.getCase(userId, created.case.caseId);
    const candidateId = before.restaurant.presentedCandidateIds![0]!;
    const initialChecks = host.providerCalls.length;
    await expire(page, host, before, candidateId);
    const firstRefresh = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/refresh"));
    await page.locator("#choose").click();
    assert.equal((await firstRefresh).status(), 200);
    await page.locator("#handoff").waitFor();
    const renewed = await host.application.getCase(userId, created.case.caseId);
    assert.equal(renewed.restaurant.availabilityChecks[candidateId]?.slotRefresh, true);
    assert.equal(renewed.restaurant.availability[candidateId]?.length, 2);

    const second = await page.context().newPage();
    try {
      await second.clock.install({ time: host.clock.now() });
      await second.goto("/");
      await ready(second);
      await second.getByText("Choose a new time to continue.", { exact: true }).waitFor();
      await expire(second, host, renewed, candidateId);
      const secondRefresh = second.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/refresh"));
      await second.locator("#choose").click();
      const response = await secondRefresh;
      assert.equal(response.status(), 200);
      assert.equal(response.request().postDataJSON().candidateId, candidateId);
      await second.waitForFunction(() => !document.querySelector("#progress")?.getClientRects().length
        && (document.querySelectorAll(".slot-time").length > 0 || !!document.querySelector("#handoff")?.getClientRects().length));
      assert.equal(await second.locator("#handoff").isVisible(), false);
      assert.equal(await second.locator(".slot-time[aria-pressed=true]").count(), 0);
      assert.equal(await second.locator("#choose").isDisabled(), true);
      await second.locator(".slot-time").last().click();
      await second.locator("#choose").click();
      await second.locator("#handoff").waitFor();
      assert.match(await second.locator("#departure").getAttribute("href") ?? "", /start_time=19%3A30/);
      assert.deepEqual(host.providerCalls.slice(initialChecks).map(call => call.candidateId), [candidateId, candidateId]);
    } finally { await second.close(); }
  });
});

for (const outcome of ["failed", "cancelled", "empty", "unsupported"] as const) {
  test("3e-3a Let's book after targeted refresh " + outcome, {timeout:30_000}, async()=>{
    const options:Options={multiSlot:true,sourceValidityMs:60_000,
      ...(outcome==="cancelled"?{}:{refreshOutcome:outcome})};
    await fixture(options,async(page,host)=>{
      await signin(page);
      const {view:created}=await createPlan(page,"Dinner in Tokyo");
      const before=await host.application.getCase(userId,created.case.caseId);
      const presented=before.restaurant.presentedCandidateIds!;
      const target=presented[0]!;
      const callCount=host.providerCalls.length;
      await expire(page,host,before,target);
      if(outcome==="cancelled")host.hold(target);
      try {
        const response=page.waitForResponse(item=>item.request().method()==="POST"&&item.url().endsWith("/refresh"));
        await page.locator("#choose").click();
        const sent=await response;
        assert.equal(sent.status(),200);
        assert.equal(sent.request().postDataJSON().candidateId,target);
        if(outcome==="cancelled") {
          await host.waitForCheck();
          const stopped=page.waitForResponse(item=>item.request().method()==="DELETE"&&item.url().endsWith("/run"));
          await page.locator("#stop").click();
          assert.equal((await stopped).status(),200);
          host.release();
        }
        await page.locator("#progress").waitFor({state:"hidden"});
        assert.equal(await page.locator("#handoff").isVisible(),false);
        const after=await host.application.getCase(userId,created.case.caseId);
        assert.deepEqual(after.restaurant.presentedCandidateIds,presented);
        assert.equal(after.restaurant.availability[target]?.length??0,0);
        const expectedStatus=outcome==="empty"?"UNAVAILABLE":outcome==="unsupported"?"SOURCE_UNSUPPORTED":"UNKNOWN";
        assert.equal(after.restaurant.availabilityChecks[target]?.status,expectedStatus);
        assert.deepEqual(host.providerCalls.slice(callCount).map(call=>call.candidateId),[target]);
        for (const id of presented.slice(1)) assert.deepEqual(after.restaurant.availabilityChecks[id],before.restaurant.availabilityChecks[id]);
        assert.equal(await page.locator("#choose").isEnabled(),outcome!=="empty");
        if(outcome==="empty")assert.equal(await page.locator("#availability-status").innerText(),"No availability");
        if(outcome==="failed") {
          const sameTab=page.waitForResponse(item=>item.request().method()==="POST"&&item.url().endsWith("/refresh"));
          await page.locator("#choose").click();
          assert.equal((await sameTab).request().postDataJSON().candidateId,target);
          await page.getByText("Availability couldn't be confirmed. Try again.",{exact:true}).waitFor();
          assert.equal(await page.locator("#choose").isEnabled(),true);
        }

        const second=await page.context().newPage();
        try {
          await second.clock.install({time:host.clock.now()});
          await second.goto("/");
          await ready(second);
          assert.equal(await second.locator("#candidate-card").getAttribute("data-candidate-id"),target);
          assert.equal(await second.locator("#choose").isEnabled(),outcome!=="empty");
          if(outcome!=="empty") {
            delete options.refreshOutcome;
            const retry=second.waitForResponse(item=>item.request().method()==="POST"&&item.url().endsWith("/refresh"),{timeout:2500});
            await second.locator("#choose").click();
            const sent=await retry;
            assert.equal(sent.status(),200);
            assert.equal(sent.request().postDataJSON().candidateId,target);
            await second.getByText("Choose a new time to continue.",{exact:true}).waitFor();
            assert.equal(await second.locator("#handoff").isVisible(),false);
            assert.equal(await second.locator("#choose").isEnabled(),false);
            assert.deepEqual(host.providerCalls.slice(callCount).map(call=>call.candidateId),
              outcome==="failed"?[target,target,target]:[target,target]);
            await second.locator(".slot-time").first().click();
            await second.locator("#choose").click();
            await second.locator("#handoff").waitFor();
          }
        } finally { await second.close(); }
      } finally { host.release(); }
    });
  });
}

for(const width of [390,375]) test(`3e-3b.1 mobile ${width}: an uncommitted edit clears and locks the composer, then restores the draft on failure`, {timeout:30_000}, async()=>{
  const message="Change 2 guests to 5";
  const semantic=latch();
  await fixture({semanticFailureMessage:message,beforeSemantic:async text=>{if(text===message)await semantic.ready;}},async page=>{
    await page.setViewportSize({width,height:width===390?844:812});
    await signin(page);
    await createPlan(page,"Dinner in Tokyo");
    const composer=page.locator("#message"),send=page.locator("#send");
    await composer.fill(message);
    const reply=page.waitForResponse(item=>item.request().method()==="POST"&&item.url().endsWith("/messages"));
    try{
      await send.click();
      await page.getByText("Updating your request",{exact:true}).waitFor();
      assert.equal(await send.getAttribute("aria-busy"),"true");
      assert.equal(await composer.inputValue(),"");
      assert.equal(await composer.isEditable(),false);
      assert.equal(await composer.getAttribute("placeholder"),"Updating your plan…");
      assert.equal(await page.locator("#composer").getAttribute("data-busy"),"true");
      await captureWorkspaceScreenshot(page,process.env.KEENWAY_ROUND8_VISUAL_OUTPUT,`edit-busy-${width}`);
    }finally{semantic.release();}
    assert.equal((await reply).status(),200);
    await page.locator("#understanding-error").waitFor();
    assert.equal(await composer.inputValue(),message);
    assert.equal(await composer.isEditable(),true);
    assert.equal(await page.locator("#composer").getAttribute("data-busy"),"false");
  },true);
});

test("3e-3a.1 EDIT delivers the previous verified result while the old slow outlet is held", {timeout:25_000}, async()=>{
  await fixture({visitPriority:"single"},async(page,host)=>{
    await signin(page);
    const {view}=await createPlan(page,"Dinner in Tokyo",false);
    await page.waitForFunction(()=>document.querySelector("#card-counter")?.textContent==="1 of 1"
      && document.querySelector<HTMLElement>("#progress")?.hidden);
    const before=await host.application.getCase(userId,view.case.caseId);
    const [a,b,c]=before.restaurant.candidates.map(item=>item.restaurant.id);
    assert.deepEqual(before.restaurant.presentedCandidateIds,[c]);
    assert.equal(before.restaurant.availabilityChecks[a!]?.status,"UNKNOWN");
    assert.equal(before.restaurant.availabilityChecks[a!]?.reasonCode,"BROWSER_TIMEOUT");
    assert.equal(before.restaurant.availabilityChecks[b!],undefined);
    host.hold(a);
    await updateRequirement(page,"Change 2 guests to 5");
    await page.waitForFunction(() => {
      const card=document.querySelector<HTMLElement>("#candidate-panel");
      return !card?.hidden && document.querySelector("#card-counter")?.textContent==="1 of 1"
        && document.querySelector("#request-conditions")?.textContent?.includes("5");
    },undefined,{timeout:5000});
    const after=await host.application.getCase(userId,view.case.caseId);
    assert.deepEqual(after.restaurant.candidates.map(item=>item.restaurant.id),[a,b,c]);
    assert.deepEqual(after.restaurant.presentedCandidateIds,[c]);
    assert.equal(after.restaurant.availability[c!]?.[0]?.partySize,5);
    assert.deepEqual(host.providerCalls.filter(call=>call.partySize===5).map(call=>call.candidateId),[c]);
    assert.equal(host.searches.length,1);
  });
});

test("3e-3a.1 EDIT runs two prior verified results concurrently", {timeout:25_000}, async()=>{
  await fixture({visitPriority:"pair"},async(page,host)=>{
    await signin(page);
    const {view}=await createPlan(page,"Dinner in Tokyo",false);
    await page.waitForFunction(()=>document.querySelector("#card-counter")?.textContent==="1 of 2"
      && document.querySelector<HTMLElement>("#progress")?.hidden);
    const before=await host.application.getCase(userId,view.case.caseId);
    const [a,b,c]=before.restaurant.candidates.map(item=>item.restaurant.id);
    assert.deepEqual(new Set(before.restaurant.presentedCandidateIds),new Set([b,c]));
    host.hold(b);
    await updateRequirement(page,"Change 2 guests to 5");
    await round20Barrier(host.waitForCheck(),"first prior result");
    assert.deepEqual(host.providerCalls.filter(call=>call.partySize===5).map(call=>call.candidateId).sort(),[b,c].sort());
    assert.equal(host.providerCalls.find(call=>call.partySize===5&&call.candidateId===b)?.completed,false);
    assert.ok(!host.providerCalls.some(call=>call.partySize===5&&call.candidateId===a));
    host.release();
    await page.waitForFunction(()=>document.querySelector("#request-conditions")?.textContent?.includes("5")
      && document.querySelector("#card-counter")?.textContent==="1 of 2");
    assert.equal(host.searches.length,1);
  });
});

for (const from of ["card","clarification","batch end"] as const) test("3e-3a.1 hides the previous "+from+" before semantic interpretation returns", {timeout:25_000}, async()=>{
  const entered=latch(),resume=latch();
  const clarification=from==="clarification";
  const firstMessage=clarification?"Find me a restaurant that serves beer":"Dinner in Tokyo";
  const reply=clarification?"Ginza":"Change 2 guests to 5";
  await fixture({outcome:"partial",...(clarification?{beerDiscoveryQuery:firstMessage}:{}),beforeSemantic:async message=>{
    if(message===reply){entered.release();await resume.ready;}
  }},async(page)=>{
    try{
      await signin(page);await createPlan(page,firstMessage,false);
      if(clarification){
        await page.locator("#messages").getByText("Which area works for you?").waitFor();
      }else{
        await page.waitForFunction(()=>document.querySelector("#card-counter")?.textContent==="1 of 2");
        if(from==="batch end"){
          await page.locator("#next").click();await page.locator("#next").click();
          await page.locator("#batch-end").waitFor();
          await page.locator("#partial-source-note").waitFor();
        }else{
          await page.locator("#candidate-panel").waitFor();
        }
      }
      await page.locator("#message").fill(reply);
      await page.locator("#send").click();
      await round20Barrier(entered.ready,"held semantic interpretation");
      await page.locator("#stages").getByText("Updating your request",{exact:true}).waitFor();
      for(const id of ["candidate-panel","batch-end","partial-source-note","messages"]){
        assert.equal(await page.locator("#"+id).isVisible(),false,id);
      }
    }finally{resume.release();}
  },true);
});

async function assertRefundSingleLine(page: Page) {
  const fee = page.locator("#handoff-fee-refund");
  assert.equal(await fee.innerText(), "Refunded only if the restaurant cancels.");
  assert.equal(await fee.evaluate(el => {
    const range = document.createRange(); range.selectNodeContents(el);
    const lines = [...range.getClientRects()], box = el.getBoundingClientRect();
    return lines.length === 1 && lines.every(line => line.left >= box.left && line.right <= box.right);
  }), true);
}

for(const width of [1440,390,375]) test(`Phase 3e-3b-2 r3 Chromium ${width}: single-slot labels and values share both axes`,{timeout:30_000},async()=>{
  const output=process.env.KEENWAY_3E_3B_2_R3_VISUAL_OUTPUT;
  await fixture({provider:"TABELOG",cancellationConflict:true,visualHandoffPrices:true},async page=>{
    await page.setViewportSize({width,height:width===1440?900:width===390?844:812});
    await signin(page);await createPlan(page,"Dinner in Tokyo");
    await page.locator("#choose").click();
    const box=page.locator("#handoff-confirmation");
    await box.waitFor();
    assert.equal(await box.evaluate(el=>getComputedStyle(el).borderRadius),"14px");
    assert.equal(await box.locator(":scope > .handoff-section").count(),3);
    assert.equal(await box.locator("#handoff-slot").isDisabled(),true);
    assert.equal(await box.locator("#handoff-slot").evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");
    assert.equal(await box.locator(".handoff-chevron").isVisible(),false);
    const geometry=await box.evaluate(el=>{
      const labels=[...el.querySelectorAll(".handoff-summary-label")].filter(node=>node.getClientRects().length);
      const values=[...el.querySelectorAll("#handoff-slot, .handoff-summary-value:not(.handoff-slot-control)")].filter(node=>node.getClientRects().length);
      const left=labels.map(node=>node.getBoundingClientRect().left);
      const right=values.map(node=>node.getBoundingClientRect().right);
      return {
        labels: labels.map(node=>node.textContent?.trim()),
        left: Math.max(...left)-Math.min(...left),
        right: Math.max(...right)-Math.min(...right),
        values:values.length,
        fits:el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth,
      };
    });
    assert.deepEqual(geometry.labels,["Reservation","Plan","Card","Cancellation","System fee"]);
    assert.equal(geometry.values,5);
    assert.ok(geometry.left<=1,JSON.stringify(geometry));
    assert.ok(geometry.right<=2,JSON.stringify(geometry));
    assert.equal(geometry.fits,true);
    const source=page.locator("#handoff-source summary");
    const sourceLayout=()=>source.evaluate(async summary=>{
      await document.fonts.ready;
      const label=document.querySelector("#handoff-slot-label")!;
      const amount=document.querySelector("#handoff-slot")!;
      const note=document.querySelector(".handoff-plan-note")!;
      const warning=document.querySelector(".handoff-cancellation .handoff-summary-value")!;
      const labelStyle=getComputedStyle(label),sourceStyle=getComputedStyle(summary);
      const warningStyle=getComputedStyle(warning),amountStyle=getComputedStyle(amount);
      const sourceLeft=summary.getBoundingClientRect().left;
      return {
        x:sourceLeft,
        inset:sourceLeft-document.querySelector("#handoff-confirmation")!.getBoundingClientRect().left,
        offset:sourceLeft-label.getBoundingClientRect().left,
        warningStyle:{color:warningStyle.color,weight:warningStyle.fontWeight},
        amountStyle:{color:amountStyle.color,weight:amountStyle.fontWeight},
        family:sourceStyle.fontFamily,
        sameFamily:[label,amount,note,warning].every(node=>getComputedStyle(node).fontFamily===sourceStyle.fontFamily),
        dmSansLoaded:[...document.fonts].some(font=>font.family==="DM Sans"&&font.status==="loaded"),
        sizes:[summary,label,note,warning].map(node=>getComputedStyle(node).fontSize),
        sameLineHeight:sourceStyle.lineHeight===labelStyle.lineHeight,
        fits:document.documentElement.scrollWidth<=innerWidth,
      };
    });
    const collapsed=await sourceLayout();
    assert.ok(Math.abs(collapsed.offset)<=1,JSON.stringify(collapsed));
    assert.equal(collapsed.inset,16);
    assert.deepEqual(collapsed.warningStyle,collapsed.amountStyle);
    assert.deepEqual(collapsed.warningStyle,{color:"rgb(21, 23, 43)",weight:"600"});
    assert.match(collapsed.family,/^"DM Sans",/);
    assert.equal(collapsed.sameFamily,true);
    assert.equal(collapsed.dmSansLoaded,true);
    assert.deepEqual(collapsed.sizes,["13px","13px","13px","13px"]);
    assert.equal(collapsed.sameLineHeight,true);
    await source.click();
    const expanded=await sourceLayout();
    assert.ok(Math.abs(expanded.x-collapsed.x)<=1,JSON.stringify(expanded));
    assert.equal(expanded.fits,true);
    await source.click();
    await assertRefundSingleLine(page);
    await captureWorkspaceScreenshot(page,output,`handoff-single-${width}`);
    if (width===390) await captureWorkspaceScreenshot(page,process.env.KEENWAY_3E_3B_3_VISUAL_OUTPUT,"handoff-single-390");
  },width!==1440);
});

for(const width of [1440,390,375]) test(`Phase 3e-3b-2 Chromium ${width}: confirmation, price switching and composer states`,{timeout:30_000},async()=>{
  const message="Change 2 guests to 3", semantic=latch();
  const output=process.env.KEENWAY_3E_3B_2_R3_VISUAL_OUTPUT;
  await fixture({provider:"TABELOG",multiSlot:true,cancellationConflict:true,visualHandoffPrices:true,
    beforeSemantic:async value=>{if(value===message)await semantic.ready;}},async page=>{
    await page.setViewportSize({width,height:width===1440?900:width===390?844:812});
    await signin(page);await createPlan(page,"Dinner in Tokyo");
    await page.locator("#choose").click();
    await page.locator("#handoff-confirmation").waitFor();
    assert.equal(await page.locator("#handoff-slot-label").evaluate(el=>el.firstChild?.textContent?.trim()),"Reservation");
    const price=page.locator("#handoff-price-row"),note=page.locator(".handoff-plan-note");
    assert.equal(await price.isVisible(),false);
    assert.equal(await note.innerText(),"Per guest · Select on Tabelog");
    await page.locator("#handoff-slot").selectOption({index:1});
    assert.equal(await price.isVisible(),false);
    assert.equal(await note.innerText(),"¥22,000 total · Select on Tabelog");
    await page.locator("#handoff-slot").selectOption({index:0});
    assert.equal(await note.innerText(),"Per guest · Select on Tabelog");
    assert.equal(await page.getByText("Omakase Nigiri ¥9,800",{exact:true}).count(),1);
    assert.ok(await page.locator("#handoff-source summary").isVisible());
    await assertRefundSingleLine(page);
    assert.equal(await page.locator("#handoff-slot").isEnabled(),true);
    assert.equal(await page.locator("#handoff-slot").evaluate(el=>getComputedStyle(el).borderRadius),"999px");
    assert.equal(await page.locator(".handoff-chevron").isVisible(),true);
    assert.equal(await page.locator("#handoff-slot").evaluate(el=>{
      const select=el as HTMLSelectElement,style=getComputedStyle(el);
      const width=select.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      const canvas=document.createElement("canvas").getContext("2d")!;
      canvas.font=[style.fontWeight,style.fontSize,style.fontFamily].join(" ");
      return [...select.options].every(option=>canvas.measureText(option.text).width<=width+1);
    }),true,"the selected option fits inside the dropdown at every requested width");
    const offset=await page.locator("#departure").evaluate(button=>{
      const range=document.createRange();range.selectNodeContents(button.querySelector("#departure-title")!);
      const text=range.getBoundingClientRect(),box=button.getBoundingClientRect();
      return Math.abs((text.top+text.bottom-box.top-box.bottom)/2);
    });
    assert.ok(offset<=1,`Departure text is vertically offset by ${offset}px`);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth
      && document.querySelector("#handoff")!.scrollWidth<=document.querySelector("#handoff")!.clientWidth),true);
    await captureWorkspaceScreenshot(page,output,`handoff-multi-${width}`);
    await page.locator("#handoff-back").click();
    await page.locator("#next").click();
    await page.locator("#choose").click();
    await page.locator("#handoff-confirmation").waitFor();
    assert.equal(await page.locator(".handoff-plan-note").count(),0);
    assert.equal(await page.locator(".handoff-cancellation").count(),0);
    assert.equal(await price.isVisible(),false);
    assert.equal(await page.locator("#handoff-terms").count(),0);
    assert.equal(await page.locator("#handoff-source").textContent(),"");
    assert.equal(await page.locator("#handoff-source").isVisible(),false);
    await assertRefundSingleLine(page);
    await captureWorkspaceScreenshot(page,output,`handoff-compact-${width}`);
    await page.locator("#handoff-back").click();
    const messageBox=page.locator("#message"),composer=page.locator("#composer"),send=page.locator("#send");
    const appearance=()=>composer.evaluate(el=>{
      const box=el.getBoundingClientRect(),style=getComputedStyle(el);
      return {
        width:box.width,height:box.height,background:style.backgroundColor,
        gradient:style.backgroundImage,animation:style.animationName,duration:style.animationDuration,
        borderColor:style.borderTopColor,
      };
    });
    const idle=await appearance();
    const assertStable=(current:typeof idle)=>{
      assert.ok(Math.abs(current.width-idle.width)<=0.5 && Math.abs(current.height-idle.height)<=0.5,
        JSON.stringify({idle,current}));
    };
    assert.equal(idle.animation,"none");
    assert.equal(idle.background,"rgb(255, 255, 255)");
    await page.emulateMedia({reducedMotion:"no-preference"});
    await messageBox.focus();
    const focused=await appearance();
    assertStable(focused);
    assert.equal(focused.animation,"composer-shimmer");
    assert.equal(focused.duration,"5.5s");
    assert.match(focused.gradient,/linear-gradient\(rgb\(255, 255, 255\).*conic-gradient/);
    if (width!==375) await captureWorkspaceScreenshot(page,process.env.KEENWAY_3E_3B_3_VISUAL_OUTPUT,"composer-focus-"+width);
    await page.emulateMedia({reducedMotion:"reduce"});
    const reduced=await appearance();
    assertStable(reduced);
    assert.equal(reduced.animation,"none");
    assert.equal(reduced.gradient,"none");
    assert.equal(reduced.borderColor,"rgb(170, 182, 253)");
    await page.emulateMedia({reducedMotion:"no-preference"});
    await messageBox.fill(message);
    try{
      await messageBox.press("Enter");
      await page.locator('#composer[data-busy="true"]').waitFor();
      assert.equal(await messageBox.getAttribute("placeholder"),"Updating your plan…");
      assert.equal(await messageBox.inputValue(),"");
      await page.waitForFunction(()=>getComputedStyle(document.querySelector("#composer")!).backgroundColor==="rgb(245, 246, 249)");
      const busy=await appearance();
      assertStable(busy);
      assert.equal(busy.animation,"none");
      assert.equal(busy.gradient,"none");
      assert.equal(busy.background,"rgb(245, 246, 249)");
      const iconSpinner=await send.evaluate(el=>{
        const style=getComputedStyle(el,"::after");
        return { color:style.borderTopColor,position:style.position,hiddenText:getComputedStyle(el).color };
      });
      assert.deepEqual(iconSpinner,{color:"rgb(255, 255, 255)",position:"absolute",hiddenText:"rgba(0, 0, 0, 0)"});
    }finally{semantic.release();}
  },width!==1440);
});

test("3e-3a.1 EDIT first checks only the displayed next batch after A and B were delivered", {timeout:25_000}, async()=>{
  await fixture({visitPriority:"history",retryCheckedOnFindMore:true},async(page,host)=>{
    await signin(page);
    const {view}=await createPlan(page,"Dinner in Tokyo",false);
    await page.waitForFunction(()=>document.querySelector("#card-counter")?.textContent==="1 of 2"
      && document.querySelector<HTMLElement>("#progress")?.hidden);
    const first=await host.application.getCase(userId,view.case.caseId);
    const [a,b,c]=first.restaurant.candidates.map(item=>item.restaurant.id);
    assert.deepEqual(first.restaurant.presentedCandidateIds,[a,b]);
    await page.locator("#next").click();
    await page.locator("#next").click();
    host.hold(c);
    const checkedBeforeMore=host.providerCalls.length;
    const next=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/another-batch"));
    try {
      await page.locator("#find-more").click();
      assert.equal((await next).status(),200);
      await round20Barrier(host.waitForCheck(),"next batch availability");
      assert.deepEqual(host.providerCalls.slice(checkedBeforeMore).map(call=>call.candidateId),[c]);
      const attempts=host.requests.filter(request=>request.purpose==="restaurant_agent_decide")
        .map(request=>JSON.parse(request.messages[1]!.content))
        .filter(wire=>wire.context.resultBatchTarget?.excludeCandidateIds.length);
      assert.deepEqual(attempts[0]?.context.resultBatchTarget.excludeCandidateIds,[a,b]);
      assert.equal(attempts[1]?.lastRejection?.code,"AVAILABILITY_ALREADY_CHECKED");
      assert.ok(attempts[1]?.lastRejection?.reason.includes("Legal candidates: "+c+"."));
      // Leave the conclusion reserve so the real policy can deliver a short next batch.
      host.clock.advance(LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxAutomaticBrowserMs-19_000);
    } finally { host.release(); }
    await page.waitForFunction(()=>document.querySelector("#card-counter")?.textContent==="1 of 1"
      && document.querySelector<HTMLElement>("#progress")?.hidden);
    const second=await host.application.getCase(userId,view.case.caseId);
    assert.deepEqual(second.restaurant.presentedCandidateIds,[c]);
    host.hold(c);
    await updateRequirement(page,"Change 2 guests to 5");
    try {
      await round20Barrier(host.waitForCheck(),"current batch alone");
      assert.deepEqual(host.providerCalls.filter(call=>call.partySize===5).map(call=>call.candidateId),[c]);
    } finally { host.release(); }
  });
});


test("Phase 3e-3b-2 Chromium: ordinary cancellation and price without a plan",{timeout:30_000},async()=>{
  await fixture({provider:"TABELOG",photoLongAddress:true,visualHandoffPrices:true},async page=>{
    await page.setViewportSize({width:390,height:844});
    await signin(page);await createPlan(page,"Dinner in Tokyo");
    await page.locator("#choose").click();
    const cancellation=page.locator(".handoff-cancellation"),price=page.locator("#handoff-price");
    await cancellation.waitFor();
    assert.deepEqual(await cancellation.locator("p").allTextContents(),["Same-day cancellation costs 100%."]);
    assert.equal(await cancellation.getAttribute("data-kind"),null);
    assert.equal(await price.isVisible(),false);
    await captureWorkspaceScreenshot(page,process.env.KEENWAY_3E_3B_2_R3_VISUAL_OUTPUT,"handoff-monolingual-390");
    await page.locator("#handoff-back").click();
    await page.locator("#next").click();
    await page.locator("#choose").click();
    await price.waitFor();
    assert.match(await price.innerText(),/^¥[\d,]+ \/ guest$/);
    assert.equal(await page.locator(".handoff-plan-note").count(),0);
  },true);
});

for (const [width, height] of [[1440, 900], [390, 844], [375, 812]] as const) {
  test(`Phase 3e-4 Chromium ${width}: first card and Handoff show the safety warning while the second check is pending`,
    { timeout: 30_000 }, async () => {
    const output = process.env.KEENWAY_3E_5A_VISUAL_OUTPUT ?? process.env.KEENWAY_3E_4_VISUAL_OUTPUT;
    const safetyCriterion = process.env.KEENWAY_3E_5A_VISUAL_OUTPUT ? "shellfish allergy" : "celiac";
    await fixture({ staged: true, safetyCriterion }, async (page, host) => {
      await page.setViewportSize({ width, height });
      await signin(page);
      const { view } = await createPlan(page, "Dinner in Tokyo with " + safetyCriterion, false);
      await host.waitForCheck();
      const projected = await host.application.getCase(userId, view.case.caseId);
      const [id] = projected.restaurant.readyCandidateIds;
      assert.ok(id);
      assert.equal(projected.restaurant.presentedCandidateIds, undefined);
      assert.equal(projected.restaurant.conditionStates?.[id]?.[0]?.requiresRestaurantConfirmation, true);
      const assertWarning = async (section: string, left: string, right: string, axis: string, inset = 0) => {
        const warning = page.locator(section + " .safety-notice");
        await warning.waitFor();
        assert.equal(await warning.textContent(), "Limited info online — please check with the restaurant before booking.");
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const layout = await page.locator(section).evaluate((root, selectors) => {
          const notice = root.querySelector(".safety-notice")!;
          const range = document.createRange();
          range.selectNodeContents(notice);
          const lines = [...range.getClientRects()];
          const bounds = document.querySelector(selectors.axis)!.getBoundingClientRect();
          const label = root.querySelector(selectors.left)!.getBoundingClientRect();
          const status = root.querySelector(selectors.right)!;
          const value = status.getBoundingClientRect();
          return { lines: lines.length, color: getComputedStyle(notice).color, font: getComputedStyle(notice).fontSize,
            valueColor: getComputedStyle(status).color, valueWeight: getComputedStyle(status).fontWeight, text: status.textContent,
            left: label.left - bounds.left, right: bounds.right - value.right,
            noteLeft: notice.getBoundingClientRect().left - label.left,
            overflow: document.documentElement.scrollWidth > innerWidth || lines.some(line => line.left < 0 || line.right > innerWidth) };
        }, { left, right, axis });
        assert.equal(layout.text, "Not verified");
        assert.equal(layout.color, "rgb(180, 83, 9)");
        assert.equal(layout.valueColor, layout.color);
        assert.equal(layout.valueWeight, "600");
        assert.equal(layout.font, "13px");
        assert.ok(layout.lines >= 1 && layout.lines <= (width === 1440 ? 1 : 2), JSON.stringify(layout));
        assert.equal(layout.overflow, false);
        assert.ok(Math.abs(layout.left - inset) <= 1 && Math.abs(layout.right - inset) <= 1 && Math.abs(layout.noteLeft) <= 1, JSON.stringify(layout));
      };
      await assertWarning("#delivery-conditions", ".condition-name", ".condition-status", "#delivery-conditions");
      await captureWorkspaceScreenshot(page, output, "safety-first-card-" + width);
      await page.locator("#details-button").click();
      await page.locator("#details .safety-notice").waitFor();
      await page.locator("#details-back").click();
      const caseResponse = await page.request.get(pathFor(view));
      const visible: RestaurantCaseView = (await caseResponse.json()).view;
      assert.ok(visible.restaurant.bookingHandoffs?.some(handoff => handoff.candidateId === id),
        JSON.stringify({ phase: visible.case.phase, check: visible.restaurant.availabilityChecks[id], handoffs: visible.restaurant.bookingHandoffs }));
      await page.locator("#choose").click();
      assert.equal(await page.locator("#handoff").isVisible(), true, await page.locator("#error").textContent() ?? "");
      await assertWarning("#handoff-safety", ".handoff-summary-label", ".handoff-summary-value", "#handoff-confirmation", 16);
      assert.equal(await page.locator("#handoff-safety .safety-notice").count(), 1);
      assert.ok(host.providerCalls.some(call => !call.completed), "second candidate remains pending through Handoff");
      await captureWorkspaceScreenshot(page, output, "safety-handoff-" + width);
    }, width < 820);
  });
}

for (const mobile of [false, true]) {
  const size = mobile ? "390" : "1440";
  test("3e-5a Chromium " + size + " searches a permitted alternative from the empty state", { timeout: 30_000 }, async () => {
    let advance: (() => void) | undefined;
    await fixture({ emptyArea: "Ueno", beforeSearch: async () => { advance?.(); advance = undefined; },
      semanticProposal: message => ({ schemaVersion: "5", scope: "IN_SCOPE", scopeReason: null, facts: [
        { field: "TARGET", operation: "ASSERT", value: { kind: "TARGET", goal: "AVAILABILITY", query: "dinner", selectionScope: "OPEN_ENDED",
          goalBasis: { type: "SPECIFIC_TIME_MEAL", reason: "Fixed two-area request", quotes: [message] } } },
        { field: "AREA", operation: "ASSERT", value: { kind: "AREA", query: "Ueno", alternatives: ["Akihabara"] } },
        { field: "DATE", operation: "ASSERT", value: { kind: "DATE", value: "2026-11-02", raw: "November 2" } },
        { field: "TIME_WINDOW", operation: "ASSERT", value: { kind: "TIME_WINDOW", earliest: "19:00", latest: "19:30", raw: "19:00" } },
        { field: "PARTY_SIZE", operation: "ASSERT", value: { kind: "PARTY_SIZE", value: 2 } },
      ] }) }, async (page, host) => {
      advance = () => host.clock.advance(240_000);
      await signin(page);
      const { view } = await createPlan(page, "Dinner for two in Ueno or Akihabara on November 2 at 19:00", false);
      const alternative = page.getByRole("button", { name: "Search Akihabara", exact: true });
      await alternative.waitFor();
      assert.match(await page.locator("#empty-message").innerText(), /Ueno/);
      assert.deepEqual(host.searches.map(request => request.intent.area?.query), ["Ueno"]);
      assert.equal(await alternative.evaluate(button => {
        const bounds = button.getBoundingClientRect();
        return bounds.width > 0 && bounds.left >= 0 && bounds.right <= innerWidth;
      }), true);
      await captureWorkspaceScreenshot(page, process.env.KEENWAY_3E_5A_VISUAL_OUTPUT, "alternative-empty-" + size);
      const semantics = host.requests.filter(request => request.purpose === "restaurant_semantic_interpret").length;
      await alternative.click();
      await page.locator("#candidate-card").waitFor();
      await page.waitForFunction(() => document.getElementById("empty-state")?.hidden);
      const current = await host.application.getCase(userId, view.case.caseId);
      assert.deepEqual(host.searches.map(request => request.intent.area?.query), ["Ueno", "Akihabara"]);
      assert.equal(host.requests.filter(request => request.purpose === "restaurant_semantic_interpret").length, semantics);
      assert.equal(current.restaurant.intentDraft?.partySize, 2);
      assert.equal(current.restaurant.intentDraft?.date, "2026-11-02");
    }, mobile);
  });

  for (const recommendationFixture of ["single", "chain-unknown"] as const) {
    test("3e-5a Chromium " + size + " renders the final recommendation " + recommendationFixture, { timeout: 30_000 }, async () => {
      const firstSettled = latch(), second = latch();
      let factReads = 0;
      await fixture({ recommendationFixture, beforeFixtureFacts: async () => {
        if (++factReads === 2 && recommendationFixture === "single") {
          firstSettled.release();
          await round20Barrier(second.ready, "second recommendation facts");
        }
      }, semanticProposal: message => ({ schemaVersion: "5", scope: "IN_SCOPE", scopeReason: null, facts: [
        { field: "TARGET", operation: "ASSERT", value: { kind: "TARGET", goal: "RECOMMENDATION", query: "dinner", selectionScope: "OPEN_ENDED", requestedResultCount: 1,
          goalBasis: { type: "JUDGMENT", reason: "Fixed recommendation", quotes: [message] } } },
        { field: "AREA", operation: "ASSERT", value: { kind: "AREA", query: "Tokyo" } },
        ...(recommendationFixture === "chain-unknown" ? [{ field: "CRITERION" as const, operation: "ASSERT" as const,
          value: { kind: "CRITERION" as const, text: "chains", polarity: "NEGATIVE" as const, strength: "HARD" as const } }] : []),
      ] }) }, async (page, host) => {
        await signin(page);
        const { view } = await createPlan(page, "Recommend just one restaurant in Tokyo", false);
        try {
          if (recommendationFixture === "single") {
            await round20Barrier(firstSettled.ready, "only the first candidate has been assessed");
            assert.deepEqual((await host.application.getCase(userId, view.case.caseId)).restaurant.readyCandidateIds, []);
            assert.equal(await page.locator("#candidate-card").isVisible(), false);
          }
        } finally {
          second.release();
        }
        await page.waitForFunction(() => document.querySelector("#card-counter")?.textContent === "1 of 1");
        const current = await host.application.getCase(userId, view.case.caseId);
        const id = current.restaurant.presentedCandidateIds?.[0];
        assert.ok(id);
        assert.deepEqual(current.restaurant.readyCandidateIds, [id]);
        assert.notEqual(id, current.restaurant.candidates[0]?.restaurant.id);
        assert.deepEqual(host.providerCalls, []);
        if (recommendationFixture === "chain-unknown") {
          assert.equal(current.restaurant.conditionStates?.[id]?.find(c => c.text === "chains")?.status, "NOT_CHECKED");
          await page.locator("#request-conditions").getByRole("button", { name: "No chains", exact: true }).waitFor();
          const condition = page.locator("#delivery-conditions .condition-row").filter({ hasText: "No chains" });
          await condition.getByText("Unverified", { exact: true }).waitFor();
        }
        await page.reload();
        await page.waitForFunction(() => document.querySelector("#card-counter")?.textContent === "1 of 1");
        await captureWorkspaceScreenshot(page, process.env.KEENWAY_3E_5A_VISUAL_OUTPUT, "recommendation-" + recommendationFixture + "-" + size);
      }, mobile);
    });
  }
}
