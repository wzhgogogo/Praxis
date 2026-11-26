import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { chromium, type Locator } from "playwright-core";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";

test("PILOT workspace redirects on an initial 401, then an email session opens a plan without Fixture controls", {timeout:45_000}, async () => {
  const host = await startWorkspaceFixture({pilot:true});
  const browser = await chromium.launch({headless:true,args:["--disable-background-networking"]});
  const context = await browser.newContext({baseURL:host.baseUrl,reducedMotion:"reduce"});
  const page = await context.newPage();
  await context.route("**/*",route=>new URL(route.request().url()).origin===host.baseUrl ? route.continue() : route.abort());
  await context.route("https://www.tablecheck.com/**",route=>route.fulfill({
    contentType:"text/html",body:"<h1>Offline source destination</h1>",
  }));
  page.setDefaultTimeout(10_000);
  try {
    await page.clock.install({time:host.clock.now()});
    await page.goto("/");
    assert.match(await page.locator("h1").textContent() ?? "",/Just ask/);
    assert.equal(await page.getByText("Have an invite code?").count(),0);
    await page.getByLabel("Email",{exact:true}).fill("browser-pilot@example.test");
    await page.getByRole("button",{name:"Continue with email"}).waitFor();
    await page.getByLabel("Email",{exact:true}).press("Enter");
    await page.waitForURL("**/login?step=code");
    assert.match(host.pilotCode() ?? "",/^\d{8}$/);
    await page.locator('[autocomplete="one-time-code"]').fill(host.pilotCode()!);
    // A valid server-rendered workspace can lose its session before JS boots.
    let bootHtml = "";
    await page.route("**/api/session",async route=>{
      bootHtml = await page.content();
      await route.fulfill({status:401,json:{code:"UNAUTHORIZED"}});
    },{times:1});
    await page.getByRole("button",{name:"Verify code"}).click();
    await page.waitForURL("**/login");
    assert.match(bootHtml,/data-auth-mode="PILOT"/);
    assert.doesNotMatch(bootHtml,/praxis-fixture-a|id="login(?:-form)?"/);
    assert.doesNotMatch(await page.content(),/praxis-fixture-a|Access token/);

    let sessionChecks = 0;
    page.on("request",request=>{if(new URL(request.url()).pathname==="/api/session") sessionChecks++;});
    await page.goto("/");
    await page.locator("#app").waitFor({state:"visible"});
    await page.locator("#message").fill(datedWorkspaceRequest("Find a sushi dinner for two in Tokyo"));
    await page.locator("#send").click();
    await page.getByText("Was this helpful?").waitFor({state:"visible"});
    await page.locator("#pilot-useful-yes").click();
    await page.locator("#pilot-usefulness-note").fill("The source link was useful.");
    await page.locator("#pilot-usefulness-save").click();
    await page.getByText("Thank you for the feedback.").waitFor();
    const useful = (await host.database.query<{case_id:string}>("SELECT case_id FROM pilot_usefulness_feedback")).rows[0]!;
    const post = (path:string,data:unknown) => page.request.post(path,{headers:{origin:host.baseUrl},data});
    assert.equal((await post("/api/pilot-feedback",{caseId:useful.case_id,useful:false,comment:"The links were useful."})).status(),200);
    assert.deepEqual((await host.database.query("SELECT useful FROM pilot_usefulness_feedback")).rows,[{useful:true}]);
    assert.equal((await post("/api/pilot-feedback",{caseId:useful.case_id,useful:true})).status(),200);
    assert.deepEqual((await host.database.query("SELECT useful,comment FROM pilot_usefulness_feedback")).rows,
      [{useful:true,comment:"The links were useful."}]);
    await page.locator("#profile summary").click();
    await page.getByLabel("Where would you prefer to get results?").selectOption("LINE");
    await page.getByLabel("Optional preference note").fill("A link in chat");
    await page.getByRole("button",{name:"Save preference"}).click();
    await page.locator("#pilot-preferences").waitFor({state:"hidden"});
    assert.deepEqual((await host.database.query(
      "SELECT preferred_channel,preferred_channel_note FROM workspace_users WHERE email IS NOT NULL")).rows,
      [{preferred_channel:"LINE",preferred_channel_note:"A link in chat"}]);
    await page.locator("#profile summary").click();
    await page.locator("#choose").click();
    const opening = page.waitForEvent("popup");
    await page.locator("#departure").click();
    const destination = await opening;
    await destination.getByRole("heading",{name:"Offline source destination"}).waitFor();
    await destination.close();
    await page.bringToFront();
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    const savedAnswer = page.waitForResponse(response=>response.url().endsWith("/booking-feedback") && response.ok());
    void savedAnswer.catch(()=>{});
    await page.getByRole("button",{name:"Not yet",exact:true}).click();
    await savedAnswer;
    const bookingNote = page.getByLabel("Which place & how did you book (or what got in the way)?");
    const firstAnswer = (await host.database.query<{id:string;answer:string}>("SELECT id,answer FROM restaurant_booking_departures")).rows[0]!;
    assert.equal(firstAnswer.answer,"NO");
    await bookingNote.fill("I did not finish checking out.");
    await page.getByRole("button",{name:"Save feedback"}).click();
    await page.locator("#feedback").waitFor({state:"hidden"});
    const feedbackPath = "/api/cases/"+encodeURIComponent(useful.case_id)+"/booking-feedback";
    assert.equal((await post(feedbackPath,{departureId:firstAnswer.id,answer:"YES",note:"I stopped before checkout."})).status(),200);
    assert.equal((await post(feedbackPath,{departureId:firstAnswer.id,answer:"NO"})).status(),200);
    assert.deepEqual((await host.database.query("SELECT answer,outcome_note FROM restaurant_booking_departures")).rows,
      [{answer:"NO",outcome_note:"I stopped before checkout."}]);
    await page.locator("#brand").click();
    const opened = page.waitForResponse(response=>response.url().endsWith("/events") && response.status()===200);
    await page.locator(".case-link").first().click();
    await page.locator("#case-workspace").waitFor({state:"visible"});
    await opened;
    assert.equal(await page.locator("#login-form").count(),0);
    assert.equal(sessionChecks,1);

    // Native EventSource treats a dropped 200 stream as CONNECTING.
    const reconnect = page.waitForResponse(response=>response.url().endsWith("/events") && response.status()===200);
    host.disconnectStreams();
    await reconnect;
    assert.equal(sessionChecks,1,"ordinary SSE reconnect does not check the session");
    // Reject only the stream and its session check. Leave background APIs
    // authenticated so a competing 401 cannot trigger the result under test.
    await page.route("**/events",route=>route.fulfill({status:401,json:{code:"UNAUTHORIZED"}}));
    await page.route("**/api/session",route=>route.fulfill({status:401,json:{code:"UNAUTHORIZED"}}));
    const sessionRejected = page.waitForResponse(response=>new URL(response.url()).pathname==="/api/session" && response.status()===401);
    host.disconnectStreams();
    await sessionRejected;
    await page.waitForURL("**/login",{timeout:12_000});
    assert.equal(sessionChecks,2,"a CLOSED SSE connection checks the session once");
  } finally {
    await context.close();
    await browser.close();
    await host.close();
  }
});

test("PILOT home survives a plan-list failure and both feedback answers survive immediate reload", {timeout:45_000}, async () => {
  const host = await startWorkspaceFixture({pilot:true});
  const browser = await chromium.launch({headless:true,args:["--disable-background-networking"]});
  const context = await browser.newContext({baseURL:host.baseUrl,reducedMotion:"reduce"});
  const page = await context.newPage();
  await context.route("**/*",route=>new URL(route.request().url()).origin===host.baseUrl ? route.continue() : route.abort());
  await context.route("https://www.tablecheck.com/**",route=>route.fulfill({
    contentType:"text/html",body:"<h1>Offline source destination</h1>",
  }));
  page.setDefaultTimeout(8_000);
  try {
    await page.clock.install({time:host.clock.now()});
    await page.goto("/");
    await page.getByLabel("Email",{exact:true}).fill("reload-pilot@example.test");
    await page.getByRole("button",{name:"Continue with email"}).click();
    await page.locator('[autocomplete="one-time-code"]').fill(host.pilotCode()!);
    await page.route("**/api/cases",route=>route.fulfill({status:503,json:{error:"Could not load plans."}}),{times:1});
    await page.getByRole("button",{name:"Verify code"}).click();
    await page.getByRole("alert").filter({hasText:"Could not load plans."}).waitFor();
    await page.locator("#message").fill(datedWorkspaceRequest("Find a sushi dinner for two in Tokyo"));
    await page.locator("#send").click();
    await page.getByText("Was this helpful?").waitFor();
    const clickAndReload = async (button:Locator) => {
      const reload = page.waitForEvent("load");
      await button.evaluate(element=>{
        (element as HTMLButtonElement).click();
        location.reload();
      });
      await reload;
    };
    async function feedbackAfterReload(sql:string) {
      const deadline = Date.now()+5_000;
      let rows: unknown[];
      do {
        rows = (await host.database.query(sql)).rows;
        if (rows.length) return rows;
        await wait(40);
      } while (Date.now()<deadline);
      return rows;
    }
    await clickAndReload(page.locator("#pilot-useful-no"));
    assert.deepEqual(await feedbackAfterReload("SELECT useful,comment FROM pilot_usefulness_feedback"),
      [{useful:false,comment:null}]);
    await page.locator("#choose").click();
    const opening = page.waitForEvent("popup");
    await page.locator("#departure").click();
    const destination = await opening;
    await destination.getByRole("heading",{name:"Offline source destination"}).waitFor();
    await destination.close();
    await page.bringToFront();
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await clickAndReload(page.getByRole("button",{name:"Not yet",exact:true}));
    assert.deepEqual(await feedbackAfterReload("SELECT answer,outcome_note FROM restaurant_booking_departures WHERE answer IS NOT NULL"),
      [{answer:"NO",outcome_note:null}]);
  } finally {
    await context.close();
    await browser.close();
    await host.close();
  }
});
