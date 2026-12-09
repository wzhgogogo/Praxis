import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { type Locator, type Page, type Request, type Response } from "playwright-core";
import { hashPilotToken } from "../../application/pilot-authentication.js";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";
import { captureWorkspaceScreenshot, createFixtureBrowser, collectWorkspacePageErrors, routeWorkspaceOrigin } from "./workspace-browser-fixture.js";

const isolatedNetworkBrowser = createFixtureBrowser({headless:true,args:["--disable-background-networking"]});

async function leaveAndReturnFromFixtureBooking(page: Page) {
  await page.locator("#choose").click();
  const opening = page.waitForEvent("popup");
  await page.locator("#departure").click();
  const destination = await opening;
  await destination.getByRole("heading",{name:"Offline source destination"}).waitFor();
  await destination.close();
  await page.bringToFront();
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
}

function isPilotEvents(request: Request) {
  return request.method()==="POST" && new URL(request.url()).pathname==="/api/pilot-events";
}

for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
  test(`PILOT ${viewport.width}: protected login, sidebar account and centered empty message`, {timeout:35_000}, async () => {
    const token = "fixture-turnstile-response";
    const host = await startWorkspaceFixture({outcome:"empty",pilot:{
      turnstile:{siteKey:"fixture-site-key",verify:async response => response === token ? {ok:true} : {ok:false,reason:"REJECTED"}},
    }});
    const browser = await isolatedNetworkBrowser();
    const mobile = viewport.width < 960;
    const context = await browser.newContext({baseURL:host.baseUrl,viewport,hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce"});
    await routeWorkspaceOrigin(context, host.baseUrl);
    await context.route("https://accounts.google.com/**",route => route.fulfill({contentType:"text/plain",body:"Offline Google redirect"}));
    await context.route("https://challenges.cloudflare.com/turnstile/v0/api.js",route => route.fulfill({
      contentType:"application/javascript",
      body:'const widget = document.querySelector(".cf-turnstile"); widget.dataset.callbacksReady = String(typeof window[widget.dataset.callback] === "function");',
    }));
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const output = process.env.KEENWAY_WORKSPACE_VISUAL_OUTPUT;
    const capture = async (name: string) => {
      if (!output) return;
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({path:join(output,`pilot-turnstile-${viewport.width}-${name}.png`)});
    };
    try {
      await page.clock.install({time:host.clock.now()});
      await page.goto("/");
      const footer = page.locator("footer.site-footer");
      assert.equal(await footer.getByRole("link",{name:"Privacy Policy"}).getAttribute("href"),"/privacy");
      assert.equal(await footer.getByRole("link",{name:"Guides",exact:true}).getAttribute("href"),"/guides");
      const widget = page.locator("form .cf-turnstile");
      assert.equal(await widget.getAttribute("data-sitekey"),"fixture-site-key");
      const email = page.getByLabel("Email",{exact:true});
      const googleSubmit = page.getByRole("button",{name:"Continue with Google",exact:true});
      const emailSubmit = page.getByRole("button",{name:"Continue with email",exact:true});
      const securityStatus = page.locator('[aria-live="polite"]').filter({hasText:/security check/i});
      assert.equal(await googleSubmit.isEnabled(),true);
      assert.equal(await email.isEnabled(),true);
      assert.equal(await emailSubmit.isDisabled(),true);
      assert.equal(await securityStatus.innerText(),"Completing security check…");
      await page.waitForFunction(()=>document.querySelector(".cf-turnstile")?.getAttribute("data-callbacks-ready")==="true");
      const authPosts:string[]=[];
      page.on("request",request=>{
        const path=new URL(request.url()).pathname;
        if(request.method()==="POST"&&["/api/auth/email/start","/api/auth/google/start"].includes(path))authPosts.push(path);
      });
      await email.fill("pending-check@example.test");
      await email.press("Enter");
      assert.equal(await email.inputValue(),"pending-check@example.test");
      assert.deepEqual(authPosts,[]);
      assert.equal(new URL(page.url()).pathname,"/");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      for (const action of ["Continue with Google","Continue with email"]) {
        const hittable = await page.getByRole("button",{name:action,exact:true}).evaluate(button => {
          const box = button.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth &&
            button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
        });
        assert.ok(hittable,`${action} should be hittable on the first screen`);
      }
      const assertLoginLines = async (width: number) => {
        const layout = await page.evaluate(async()=>{
          await document.fonts.ready;
          const heading=document.querySelector<HTMLElement>(".intro h1")!;
          const consent=document.querySelector<HTMLElement>(".consent")!;
          const [headingRows,consentRows]=[heading,consent].map(element=>{
            const text=document.createRange();
            text.selectNodeContents(element);
            const rows=new Map<number,{left:number;right:number}>();
            for(const rect of text.getClientRects()){
              const row=rows.get(rect.top);
              rows.set(rect.top,{left:Math.min(row?.left??rect.left,rect.left),right:Math.max(row?.right??rect.right,rect.right)});
            }
            return Array.from(rows,([top,row])=>({top,width:row.right-row.left}));
          });
          const privacy=consent.querySelector("a")!.getClientRects();
          return {
            headingWidths:headingRows!.map(row=>row.width),
            consentWidths:consentRows!.map(row=>row.width),
            privacyOnFirstLine:privacy.length===1 && privacy[0]!.top===consentRows![0]!.top,
            fits:document.documentElement.scrollWidth<=innerWidth && heading.scrollWidth<=heading.clientWidth,
          };
        });
        assert.equal(layout.headingWidths.length,width<820?2:1,`heading at ${width}px`);
        assert.equal(layout.fits,true,`viewport fit at ${width}px`);
        if(width<820){
          const [first,second]=layout.headingWidths;
          assert.ok(first!>=second!,"First title line must be at least as wide as the second at "+width+"px: "+layout.headingWidths.join(", "));
          assert.equal(layout.consentWidths.length,2,`consent at ${width}px`);
          const [consentFirst,consentSecond]=layout.consentWidths;
          assert.ok(consentFirst!>consentSecond!,"First consent line must be wider than the second at "+width+"px: "+layout.consentWidths.join(", "));
          assert.equal(layout.privacyOnFirstLine,true,`privacy link at ${width}px`);
        }
      };
      await assertLoginLines(viewport.width);
      assert.equal(await page.locator(".intro h1").innerText(),"Just ask — skip juggling restaurant booking sites in Japan.");
      assert.equal(await page.locator(".intro p").innerText(),"Live tables, verified details.");
      assert.equal(await page.locator(".consent").innerText(),"By continuing, you agree to our Privacy Policy and occasional promo emails.");
      assert.equal(await page.locator(".consent a").getAttribute("href"),"/privacy");
      await capture("login");
      if (mobile) {
        await page.setViewportSize({width:375,height:812});
        await assertLoginLines(375);
        await capture("login-375");
        await page.setViewportSize({width:320,height:844});
        await assertLoginLines(320);
        await capture("login-320");
        await page.setViewportSize(viewport);
      }

      const started = page.waitForResponse(response => response.url().endsWith("/api/auth/google/start") && response.request().method() === "POST");
      // The local OAuth response is the fixture's boundary. Chromium's
      // auto-wait for the intercepted foreign navigation can outlive it.
      await googleSubmit.click({noWaitAfter:true});
      const oauth = await started;
      assert.equal(oauth.status(),303);
      assert.equal(new URL(oauth.headers().location!).origin,"https://accounts.google.com");
      assert.equal(new URLSearchParams(oauth.request().postData() ?? "").has("cf-turnstile-response"),false);

      await page.goto("/login");
      const name = "keenway-member-with-a-long-sidebar-name-".repeat(2).slice(0,60);
      await email.fill(name+"@example.test");
      const turnstile = (state:"passed"|"expired"|"error") => widget.evaluate((element,input)=>{
        const form=element.closest("form")!;
        if(input.state==="passed"){
          const response=form.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]')??document.createElement("input");
          response.type="hidden";
          response.name="cf-turnstile-response";
          response.value=input.token;
          form.append(response);
        }
        const attribute=input.state==="passed"?"data-callback":"data-"+input.state+"-callback";
        // Expiry and error deliberately leave the old value in place.
        Reflect.get(window,element.getAttribute(attribute)!)(input.state==="passed"?input.token:undefined);
      },{state,token});
      await turnstile("passed");
      assert.equal(await emailSubmit.isEnabled(),true);
      assert.equal(await securityStatus.isVisible(),false);
      await turnstile("expired");
      assert.equal(await emailSubmit.isDisabled(),true);
      assert.equal(await securityStatus.innerText(),"Security check expired. Complete it again.");
      await email.press("Enter");
      await turnstile("error");
      assert.equal(await emailSubmit.isDisabled(),true);
      assert.equal(await securityStatus.innerText(),"Security check couldn't load. Refresh or continue with Google.");
      await email.press("Enter");
      assert.deepEqual(authPosts,["/api/auth/google/start"]);
      assert.equal(await email.inputValue(),name+"@example.test");
      await capture("check-error");
      await turnstile("passed");
      assert.equal(await emailSubmit.isEnabled(),true);
      await emailSubmit.click();
      await page.waitForURL("**/login?step=code");
      assert.equal(await page.locator(".cf-turnstile").count(),0);
      await page.getByLabel("Email code").fill(host.pilotCode()!);
      await page.getByRole("button",{name:"Verify code"}).click();
      await page.locator("#app").waitFor({state:"visible"});

      if (mobile) await page.locator("#menu").click();
      const profile = page.locator("#profile-label");
      await profile.waitFor();
      assert.equal(await profile.innerText(),name);
      assert.equal(await page.locator("#profile-avatar").innerText(),"K");
      assert.deepEqual(await profile.evaluate(label => {
        const style = getComputedStyle(label);
        return {ellipsis:style.textOverflow,wrap:style.whiteSpace,clipped:label.scrollWidth > label.clientWidth};
      }),{ellipsis:"ellipsis",wrap:"nowrap",clipped:true});
      await page.locator('#profile summary').click();
      await page.locator('#logout').waitFor();
      const assertCenteredProfile = async () => {
        const geometry = await page.locator('#plans').evaluate(drawer => {
          const bounds = drawer.getBoundingClientRect();
          const avatar = drawer.querySelector('#profile-avatar')!.getBoundingClientRect();
          const label = drawer.querySelector('#profile-label')!;
          const note = drawer.querySelector('.pilot-feedback')!;
          const logout = drawer.querySelector('#logout')!.getBoundingClientRect();
          const noteBox = note.getBoundingClientRect();
          return {
            account: (avatar.left + label.getBoundingClientRect().right) / 2,
            note: (noteBox.left + noteBox.right) / 2,
            logout: (logout.left + logout.right) / 2,
            center: (bounds.left + bounds.right) / 2,
            noteAlign: getComputedStyle(note).textAlign,
            labelClipped: label.scrollWidth > label.clientWidth,
            viewportWidths: [document.documentElement.scrollWidth, innerWidth] as const,
            drawerWidths: [drawer.scrollWidth, drawer.clientWidth] as const,
          };
        });
        for (const center of [geometry.account, geometry.note, geometry.logout]) assert.ok(Math.abs(center - geometry.center) < 1, JSON.stringify(geometry));
        assert.equal(geometry.noteAlign,'center');
        assert.equal(geometry.labelClipped,true);
        assert.ok(geometry.viewportWidths[0] <= geometry.viewportWidths[1] && geometry.drawerWidths[0] <= geometry.drawerWidths[1], JSON.stringify(geometry));
      };
      await assertCenteredProfile();
      await capture("profile");
      if (mobile) {
        await page.setViewportSize({width:320,height:844});
        await assertCenteredProfile();
        await capture('profile-320');
        await page.setViewportSize(viewport);
        await page.locator("#collapse-plans").click();
      }

      await page.locator("#message").fill(datedWorkspaceRequest("Find sushi for dinner in Tokyo"));
      await page.locator("#send").click();
      const empty = page.locator("#empty-message");
      await empty.waitFor();
      assert.equal(await empty.evaluate(message => getComputedStyle(message).textAlign),"center");
      await capture("empty");
    } finally {
      await context.close();
      await host.close();
    }
  });
}

test("PILOT workspace redirects on an initial 401, then an email session opens a plan without Fixture controls", {timeout:45_000}, async () => {
  const host = await startWorkspaceFixture({pilot:true});
  const browser = await isolatedNetworkBrowser();
  const context = await browser.newContext({baseURL:host.baseUrl,reducedMotion:"reduce"});
  const page = await context.newPage();
  await routeWorkspaceOrigin(context, host.baseUrl);
  await context.route("https://www.tablecheck.com/**",route=>route.fulfill({
    contentType:"text/html",body:"<h1>Offline source destination</h1>",
  }));
  page.setDefaultTimeout(10_000);
  const telemetryResponses: Response[] = [];
  page.on("response",response=>{if(isPilotEvents(response.request())) telemetryResponses.push(response);});
  try {
    await page.clock.install({time:host.clock.now()});
    await page.goto("/");
    assert.match(await page.locator("h1").textContent() ?? "",/Just ask/);
    assert.equal(await page.getByText("Have an invite code?").count(),0);
    const loginInvariants = await page.evaluate(()=>{
      const doc = document.documentElement;
      const brand = document.querySelector(".site-header .brand")?.getBoundingClientRect();
      const h1 = document.querySelector("h1");
      const h1Style = h1 ? getComputedStyle(h1) : null;
      const h1Rect = h1?.getBoundingClientRect();
      const email = document.querySelector("#email") as HTMLInputElement | null;
      email?.focus();
      const emailStyle = email ? getComputedStyle(email) : null;
      const submit = document.querySelector(".email-submit");
      const submitStyle = submit ? getComputedStyle(submit) : null;
      return {
        hasNoOverflow: doc.scrollWidth <= window.innerWidth,
        brandLeft: brand?.left ?? -1,
        brandTop: brand?.top ?? -1,
        h1Lines: h1 && h1Style && h1Rect ? Math.round(h1Rect.height / parseFloat(h1Style.lineHeight)) : 0,
        novalidate: email?.form?.hasAttribute("novalidate") ?? false,
        emailOutlineStyle: emailStyle?.outlineStyle ?? "",
        emailTextAlign: emailStyle?.textAlign ?? "",
        emailRadius: emailStyle?.borderRadius ?? "",
        submitBg: submitStyle?.backgroundColor ?? "",
        submitRadius: submitStyle?.borderRadius ?? "",
      };
    });
    assert.equal(loginInvariants.hasNoOverflow,true);
    assert.ok(Math.abs(loginInvariants.brandLeft - 28) <= 1);
    assert.ok(Math.abs(loginInvariants.brandTop - 26) <= 1);
    assert.equal(loginInvariants.h1Lines,1);
    assert.equal(loginInvariants.novalidate,true);
    assert.equal(loginInvariants.emailOutlineStyle,"none");
    assert.equal(loginInvariants.emailTextAlign,"center");
    assert.equal(loginInvariants.emailRadius,"999px");
    assert.equal(loginInvariants.submitBg,"rgb(61, 90, 254)");
    assert.equal(loginInvariants.submitRadius,"999px");
    const loginUrl = page.url();
    assert.equal(await page.locator(".email-submit").isEnabled(),true);
    await page.locator(".email-submit").click();
    assert.equal(page.url(),loginUrl);
    assert.equal(await page.locator("#email.shake").count(),1);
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
    assert.equal(await page.locator("#pilot-preferences").count(),0);
    const workspaceVisuals = await page.evaluate(()=>{
      const brand = document.querySelector("#brand")?.getBoundingClientRect();
      return {
        hasNoOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        brandLeft: brand?.left ?? -1,
        brandTop: brand?.top ?? -1,
      };
    });
    assert.equal(workspaceVisuals.hasNoOverflow,true);
    assert.ok(Math.abs(workspaceVisuals.brandLeft - loginInvariants.brandLeft) <= 1);
    assert.ok(Math.abs(workspaceVisuals.brandTop - loginInvariants.brandTop) <= 1);
    await page.locator("#message").fill(datedWorkspaceRequest("Find a sushi dinner for two in Tokyo"));
    await page.locator("#send").click();
    await page.locator("#candidate-card").waitFor({state:"visible"});
    const caseId = await page.locator(".case-link.active").getAttribute("data-case-id");
    assert.ok(caseId);
    const post = (path:string,data:unknown) => page.request.post(path,{headers:{origin:host.baseUrl},data});
    await leaveAndReturnFromFixtureBooking(page);    const savedAnswer = page.waitForResponse(response=>response.url().endsWith("/booking-feedback") && response.ok());
    void savedAnswer.catch(()=>{});
    await page.getByRole("button",{name:"Not yet",exact:true}).click();
    await savedAnswer;
    const bookingNote = page.getByLabel("Which place & how did you book (or what got in the way)?");
    const firstAnswer = (await host.database.query<{id:string;answer:string}>("SELECT id,answer FROM restaurant_booking_departures")).rows[0]!;
    assert.equal(firstAnswer.answer,"NO");
    await bookingNote.fill("I did not finish checking out.");
    await page.getByRole("button",{name:"Save feedback"}).click();
    await page.locator("#feedback").waitFor({state:"hidden"});
    const feedbackPath = "/api/cases/"+encodeURIComponent(caseId)+"/booking-feedback";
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
    let clientSessionId: string | undefined;
    let persistedReconnect = false;
    const deadline = Date.now()+8_000;
    do {
      await page.clock.runFor(5_100);
      for (const response of telemetryResponses) {
        const batch = response.request().postDataJSON() as {
          clientSessionId: string; events: {type: string; caseId?: string}[];
        };
        assert.equal(response.status(),200,`pilot-events rejected ${JSON.stringify(batch.events)}: ${response.status()}`);
        if (batch.events.some(event=>event.type==="SSE_RECONNECTED" && event.caseId===caseId)) {
          clientSessionId = batch.clientSessionId;
        }
      }
      if (clientSessionId) {
        persistedReconnect = (await host.database.query(
          "SELECT 1 FROM pilot_analytics_events WHERE client_session_id=$1 AND case_id=$2 AND event_type='SSE_RECONNECTED'",
          [clientSessionId,caseId])).rows.length > 0;
      }
      if (!persistedReconnect) await wait(40);
    } while (!persistedReconnect && Date.now()<deadline);
    assert.ok(persistedReconnect,`SSE_RECONNECTED was not stored for session ${clientSessionId} and case ${caseId}`);
    const eventTypes = new Set((await host.database.query<{event_type:string}>(
      "SELECT DISTINCT event_type FROM pilot_analytics_events WHERE client_session_id=$1",[clientSessionId])).rows.map(row=>row.event_type));
    for (const type of ["SESSION_ENV","VIEW_ENTER","VIEW_LEAVE","UI_CLICK","SSE_RECONNECTED"]) {
      assert.ok(eventTypes.has(type),`missing ${type} for session ${clientSessionId}`);
    }
    assert.ok(telemetryResponses.length>0);
    assert.deepEqual([...new Set(telemetryResponses.map(response=>response.status()))],[200]);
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
    await host.close();
  }
});

test("PILOT home survives a plan-list failure and booking feedback survives immediate reload", {timeout:45_000}, async () => {
  const host = await startWorkspaceFixture({pilot:true});
  const browser = await isolatedNetworkBrowser();
  const context = await browser.newContext({baseURL:host.baseUrl,reducedMotion:"reduce"});
  const page = await context.newPage();
  await routeWorkspaceOrigin(context, host.baseUrl);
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
    await page.locator("#candidate-card").waitFor();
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
    await leaveAndReturnFromFixtureBooking(page);    await clickAndReload(page.getByRole("button",{name:"Not yet",exact:true}));
    assert.deepEqual(await feedbackAfterReload("SELECT answer,outcome_note FROM restaurant_booking_departures WHERE answer IS NOT NULL"),
      [{answer:"NO",outcome_note:null}]);
  } finally {
    await context.close();
    await host.close();
  }
});

test("PILOT telemetry upload failures leave search and About usable", {timeout:45_000}, async () => {
  const host = await startWorkspaceFixture({pilot:true});
  const browser = await isolatedNetworkBrowser();
  const context = await browser.newContext({baseURL:host.baseUrl,reducedMotion:"reduce"});
  await routeWorkspaceOrigin(context, host.baseUrl);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const pageErrors: string[] = [];
  const workspaceNavigations: string[] = [];
  collectWorkspacePageErrors(page, pageErrors);
  let uploadAttempts = 0;
  await page.route("**/api/pilot-events",route=>{
    if (!isPilotEvents(route.request())) return route.continue();
    if (++uploadAttempts===1) return route.fulfill({status:500,json:{error:"Fixture upload failure"}});
    return route.abort("failed");
  });
  const assertWorkspaceUnaffected = async () => {
    assert.equal(new URL(page.url()).pathname,"/");
    assert.ok(workspaceNavigations.every(path=>path==="/"),JSON.stringify(workspaceNavigations));
    assert.equal(await page.locator("#error").isVisible(),false);
    assert.equal(await page.locator("#error").textContent(),"");
    assert.deepEqual(pageErrors,[]);
  };
  try {
    await page.clock.install({time:host.clock.now()});
    await page.goto("/");
    await page.getByLabel("Email",{exact:true}).fill("telemetry-pilot@example.test");
    await page.getByRole("button",{name:"Continue with email"}).click();
    await page.locator("#code").fill(host.pilotCode()!);
    await page.getByRole("button",{name:"Verify code"}).click();
    await page.waitForURL(host.baseUrl+"/");
    await page.locator("#home").waitFor();
    assert.equal(await page.locator("#landing-atmosphere").getAttribute("data-mode"),"landing");
    page.on("framenavigated",frame=>{
      if (frame===page.mainFrame()) workspaceNavigations.push(new URL(frame.url()).pathname);
    });

    const firstFailure = page.waitForResponse(response=>isPilotEvents(response.request()) && response.status()===500);
    void firstFailure.catch(()=>{});
    await page.locator("#message").fill(datedWorkspaceRequest("Find a sushi dinner for two in Tokyo"));
    await page.locator("#send").click();
    await page.locator("#candidate-panel").waitFor();
    assert.equal(await page.locator("#landing-atmosphere").getAttribute("data-mode"),"off");
    await page.clock.runFor(5_100);
    assert.equal(await (await firstFailure).finished(),null);
    assert.ok(uploadAttempts>=1);
    await assertWorkspaceUnaffected();

    await page.locator("#details-button").click();
    await page.locator("#details").waitFor();
    await page.locator("#details-back").click();
    await page.locator("#candidate-panel").waitFor();
    const [failedRequest] = await Promise.all([
      page.waitForEvent("requestfailed",{predicate:isPilotEvents}),
      page.clock.runFor(5_100),
    ]);
    assert.equal(failedRequest.failure()?.errorText,"net::ERR_FAILED");
    assert.ok(uploadAttempts>=2);
    await assertWorkspaceUnaffected();
    await page.locator("#details-button").click();
    await page.locator("#details").waitFor();
  } finally {
    await context.close();
    await host.close();
  }
});

test("PILOT mobile invite login retries a wrong code and retains the draft at the daily read limit", {timeout:45_000}, async () => {
  const host = await startWorkspaceFixture({pilot:{signupMode:"INVITE_ONLY",dailyReadLimit:1}});
  const browser = await isolatedNetworkBrowser();
  const context = await browser.newContext({baseURL:host.baseUrl,viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  await routeWorkspaceOrigin(context, host.baseUrl);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const email = "invite-pilot@example.test";
  const inviteCode = "mobile-fixture-invite";
  const assertNoHorizontalOverflow = async () => {
    const {scrollWidth,clientWidth} = await page.evaluate(()=>({
      scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,
    }));
    assert.ok(scrollWidth<=clientWidth,`document width ${scrollWidth}, viewport width ${clientWidth}`);
  };
  try {
    const expires = new Date(host.clock.now().valueOf()+7*86_400_000).toISOString();
    await host.database.query("INSERT INTO pilot_invite_codes (code_hash,email,expires_at) VALUES ($1,$2,$3)",
      [hashPilotToken(inviteCode),email,expires]);
    await page.clock.install({time:host.clock.now()});

    await page.goto("/privacy");
    assert.equal(await page.locator("h1").textContent(),"Privacy");
    await assertNoHorizontalOverflow();
    await page.goto("/login?invite="+inviteCode);
    await assertNoHorizontalOverflow();
    assert.equal(await page.locator("details").evaluate(details=>details.hasAttribute("open")),true);
    assert.equal(await page.locator("#invite").inputValue(),inviteCode);
    for (const selector of ["#email","#invite"]) {
      const fontSize = await page.locator(selector).evaluate(input=>getComputedStyle(input).fontSize);
      assert.ok(parseFloat(fontSize)>=16,`${selector} computed font size is ${fontSize}`);
    }
    const submit = page.getByRole("button",{name:"Continue with email"});
    const geometry = await submit.evaluate(button=>{
      const rect = button.getBoundingClientRect(), viewport = window.visualViewport!;
      const hit = document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
      return {rect:rect.toJSON(),viewport:{width:viewport.width,height:viewport.height},
        hittable:hit?.closest("button")===button,hit:hit?.id || hit?.tagName};
    });
    assert.ok(geometry.rect.width>0 && geometry.rect.height>0 && geometry.rect.left>=0 && geometry.rect.top>=0
      && geometry.rect.right<=geometry.viewport.width && geometry.rect.bottom<=geometry.viewport.height
      && geometry.hittable,JSON.stringify(geometry));
    await page.locator("#email").fill(email);
    await submit.tap();
    await page.waitForURL("**/login?step=code");
    const validCode = host.pilotCode()!;
    assert.match(validCode,/^\d{8}$/);
    const wrongCode = String((Number(validCode[0])+1)%10)+validCode.slice(1);
    const code = page.locator("#code");
    const verify = page.getByRole("button",{name:"Verify code"});
    await code.fill(wrongCode);
    await verify.tap();
    const failure = page.getByRole("alert");
    await failure.waitFor({state:"visible"});
    assert.match(await failure.textContent() ?? "",/Sign-in failed/i);
    assert.equal(await code.isVisible(),true);
    assert.equal(await code.isEditable(),true);
    await code.fill(validCode);
    await verify.tap();
    await page.waitForURL(host.baseUrl+"/");

    await page.locator("#message").fill(datedWorkspaceRequest("Find a sushi dinner for two in Tokyo"));
    await page.locator("#send").tap();
    await page.locator("#candidate-card").waitFor();
    await page.locator("#progress").waitFor({state:"hidden"});
    await page.locator("#new-case").tap();
    await page.locator("#home").waitFor();
    const draft = datedWorkspaceRequest("Find a different dinner for two in Tokyo");
    await page.locator("#message").fill(draft);
    const send = page.locator("#send");
    const [denied] = await Promise.all([
      page.waitForResponse(response=>response.request().method()==="POST" && new URL(response.url()).pathname==="/api/cases"),
      send.tap(),
    ]);
    assert.equal(denied.status(),429);
    assert.equal((await denied.json()).code,"GLOBAL_DAILY_QUOTA");
    const error = page.locator("#error");
    await error.waitFor({state:"visible"});
    assert.match(await error.textContent() ?? "",/Today's beta capacity is full\./);
    assert.equal(await page.locator("#message").inputValue(),draft);
    await send.tap({trial:true});
  } finally {
    await context.close();
    await host.close();
  }
});

test("Anonymous PILOT landing opens the Japan dining guides without JavaScript", {timeout:30_000}, async()=>{
  const host=await startWorkspaceFixture({pilot:true});
  const browser=await isolatedNetworkBrowser();
  try {
    for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:375,height:812}]) {
      const context=await browser.newContext({baseURL:host.baseUrl,viewport,javaScriptEnabled:false});
      await routeWorkspaceOrigin(context,host.baseUrl);
      const page=await context.newPage();
      try {
        assert.equal((await page.goto("/"))?.status(),200);
        const primary=page.getByRole("button",{name:"Continue with email"});
        await primary.waitFor();
        const secondary=page.getByRole("button",{name:"Continue with Google"});
        await secondary.waitFor();
        await page.evaluate(()=>document.fonts.ready);
        const assertTextCentered = async (button: typeof primary) => {
          const offset=await button.evaluate(node=>{
            const label=[...node.childNodes].find(child=>child.nodeType===Node.TEXT_NODE&&child.textContent?.trim()) ?? node;
            const range=document.createRange();range.selectNodeContents(label);
            const text=range.getBoundingClientRect(),box=node.getBoundingClientRect();
            return Math.abs((text.top+text.bottom-box.top-box.bottom)/2);
          });
          assert.ok(offset<=1,`Button text is vertically offset by ${offset}px`);
        };
        await assertTextCentered(primary);
        await assertTextCentered(secondary);
        const primaryStyle=await primary.evaluate(node=>{
          const style=getComputedStyle(node);
          return [style.backgroundColor,style.borderRadius,style.minHeight];
        });
        await page.locator("footer").getByRole("link",{name:"Privacy Policy"}).waitFor();
        const entry=page.locator("footer").getByRole("link",{name:"Guides",exact:true});
        assert.equal(await entry.getAttribute("href"),"/guides");
        const lineCount = (heading: Locator) => heading.evaluate(node=>{
          const range=document.createRange();
          range.selectNodeContents(node);
          return new Set([...range.getClientRects()].map(row=>row.top)).size;
        });
        assert.equal(await lineCount(page.locator(".intro h1")),viewport.width===1440?1:2);
        await captureWorkspaceScreenshot(page,process.env.KEENWAY_GUIDE_SCREENSHOTS,"landing-"+viewport.width);
        await entry.click();
        assert.equal(new URL(page.url()).pathname,"/guides");
        await page.getByRole("heading",{name:"Japan Dining Guides",exact:true}).waitFor();
        const originalTitle="Why Booking Restaurants in Japan Is So Hard—and How to Skip the Hassle";
        const newGuides = [
          {
            slug:"group-and-kid-friendly-restaurants-japan",
            title:"Booking Restaurants in Japan for Groups & Kids Without Hitting Dead Ends",
            description:"Counter-only seating, 4-person booking caps, and age minimums make group and family dining tricky in Japan. Here is how to find tables that actually fit.",
            emphasis:["koshitsu"], brandLinks:2,
          },
          {
            slug:"gluten-free-and-vegan-restaurants-japan",
            title:"Gluten-Free & Vegan Dining in Japan: Avoiding Hidden Wheat and Dashi",
            description:"Hidden wheat in soy sauce and fish dashi in vegetable dishes make gluten-free and vegan dining tricky in Japan. Find restaurants with verified dietary options.",
            emphasis:["shoyu","dashi"], brandLinks:1,
          },
        ];
        assert.deepEqual(await page.locator(".guide-list h2 a").allTextContents(),[originalTitle,...newGuides.map(guide=>guide.title)]);
        await captureWorkspaceScreenshot(page,process.env.KEENWAY_GUIDE_SCREENSHOTS,"directory-"+viewport.width);
        const [response]=await Promise.all([
          page.waitForResponse(r=>r.request().isNavigationRequest() && r.url().endsWith("/guides/book-restaurants-in-japan")),
          page.getByRole("link",{name:originalTitle,exact:true}).click(),
        ]);
        assert.equal(response.status(),200);
        await page.getByRole("heading",{name:"Why Booking Restaurants in Japan Is So Hard—and How to Skip the Hassle"}).waitFor();
        assert.deepEqual(await page.locator("article > p").allTextContents(),[
          "Finding and booking a good restaurant in Japan shouldn't feel like a part-time job—yet for most travelers, it does.",
          "Even a simple dinner request quickly turns into twenty open tabs. You check ratings on Google Maps, cross-check Tabelog (whose clunky interface and Japanese-only forms feel built to test your patience), then hunt across TableCheck, OMAKASE, and restaurant websites just to see if a table exists.",
          "Once you finally find a spot, the real friction starts: Japanese phone number walls, strict cancellation policies, hidden course rules, and booking windows that open at odd hours in JST. Add a group or a dietary restriction, and half your trip planning is gone before you even eat.",
          "That's why we built Keenway.",
          "Instead of clicking through five different booking sites and decoding fine print yourself, just tell Keenway what you want in plain English—city, budget, vibe, group size, or dietary needs. You get curated restaurant options across Japan with verified booking details, so you can stop researching and actually enjoy dinner.",
        ]);
        assert.deepEqual(await page.locator("article a").evaluateAll(links=>links.map(link=>[link.textContent,link.getAttribute("href")])),[
          ["Keenway","https://keenway.app/"],["Keenway","https://keenway.app/"],["Try Keenway","https://keenway.app/"],
        ]);
        const checkArticleLayout = async (cta: Locator) => {
          assert.deepEqual(await cta.evaluate(node=>{
            const style=getComputedStyle(node);
            return [style.backgroundColor,style.borderRadius,style.minHeight];
          }),primaryStyle);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
          await page.evaluate(()=>document.fonts.ready);
          await assertTextCentered(cta);
          const articleBounds=await page.locator("article").boundingBox(),ctaBounds=await cta.boundingBox();
          assert.ok(articleBounds && articleBounds.width<=640 && articleBounds.x>=16 && ctaBounds);
          assert.ok(Math.abs(articleBounds.x+articleBounds.width/2-ctaBounds.x-ctaBounds.width/2)<=2);
          if(viewport.width===1440){
            const heading=page.locator("article h1");
            assert.equal(await lineCount(heading),2);
            const lineOffsets=await heading.evaluate(node=>{
              const range=document.createRange();
              range.selectNodeContents(node);
              const article=node.closest("article")!.getBoundingClientRect();
              return Array.from(range.getClientRects(),line=>Math.abs((line.left+line.right-article.left-article.right)/2));
            });
            assert.ok(lineOffsets.every(offset=>offset<=1),`Desktop heading lines are offset by ${lineOffsets.join(", ")}px`);
            assert.ok(Math.abs(articleBounds.x+articleBounds.width/2-viewport.width/2)<=1);
            assert.equal(await page.locator("article > p").first().evaluate(node=>getComputedStyle(node).textAlign),"start");
          }
        };
        await checkArticleLayout(page.getByRole("link",{name:"Try Keenway",exact:true}));
        await captureWorkspaceScreenshot(page,process.env.KEENWAY_GUIDE_SCREENSHOTS,"guide-"+viewport.width);
        for(const guide of newGuides){
          const path="/guides/"+guide.slug;
          await page.locator("footer").getByRole("link",{name:"Guides",exact:true}).click();
          const link=page.getByRole("link",{name:guide.title,exact:true});
          assert.equal(await link.getAttribute("href"),path);
          const [articleResponse]=await Promise.all([
            page.waitForResponse(r=>r.request().isNavigationRequest() && r.url().endsWith(path)),
            link.click(),
          ]);
          assert.equal(articleResponse.status(),200,path);
          assert.equal(await page.title(),guide.title+" | Keenway");
          assert.equal(await page.locator("article h1").innerText(),guide.title);
          assert.equal(await page.locator('meta[name="description"]').getAttribute("content"),guide.description);
          assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"),"https://keenway.app"+path);
          for(const [key,value] of [["title",guide.title+" | Keenway"],["description",guide.description],["url","https://keenway.app"+path],["type","article"]]){
            assert.equal(await page.locator('meta[property="og:'+key+'"]').getAttribute("content"),value);
          }
          assert.equal(await page.locator("article > p").count(),4);
          assert.deepEqual(await page.locator("article em").allTextContents(),guide.emphasis);
          const brandLinks=page.locator("article p").getByRole("link",{name:"Keenway",exact:true});
          assert.deepEqual(await brandLinks.evaluateAll(links=>links.map(link=>link.getAttribute("href"))),
            Array(guide.brandLinks).fill("https://keenway.app/"));
          const cta=page.getByRole("link",{name:"Try Keenway",exact:true});
          assert.equal(await cta.getAttribute("href"),"https://keenway.app/");
          await checkArticleLayout(cta);
          await captureWorkspaceScreenshot(page,process.env.KEENWAY_GUIDE_SCREENSHOTS,guide.slug+"-"+viewport.width);
        }
      } finally { await context.close(); }
    }
  } finally { await host.close(); }
});

test("PILOT handles a Turnstile asset error and detects a response already present at startup", {timeout:20_000}, async()=>{
  const host=await startWorkspaceFixture({pilot:{turnstile:{siteKey:"fixture-site-key",verify:async()=>({ok:true})}}});
  const browser=await isolatedNetworkBrowser();
  const context=await browser.newContext({baseURL:host.baseUrl});
  await routeWorkspaceOrigin(context,host.baseUrl);
  let sdkAvailable=false;
  await context.route("https://challenges.cloudflare.com/turnstile/v0/api.js",route=>sdkAvailable
    ? route.fulfill({contentType:"application/javascript",body:"void 0;"})
    : route.abort("failed"));
  const page=await context.newPage();
  try{
    await page.goto("/login");
    await page.getByText("Security check couldn't load. Refresh or continue with Google.",{exact:true}).waitFor();
    assert.equal(await page.locator(".email-submit").isDisabled(),true);
    assert.equal(await page.locator("#email").isEnabled(),true);
    assert.equal(await page.getByRole("button",{name:"Continue with Google"}).isEnabled(),true);
    sdkAvailable=true;
    // No script error event and no SDK global, as when the error escaped the listener.
    await page.clock.install({time:host.clock.now()});
    await page.goto("/login");
    const status=page.locator(".turnstile-status");
    assert.equal(await status.innerText(),"Completing security check…");
    await page.clock.runFor(10_000);
    assert.equal(await status.innerText(),"Security check couldn't load. Refresh or continue with Google.");
    assert.equal(await page.locator(".email-submit").isDisabled(),true);
    await page.route("**/login?prefilled=1",async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace(
        '<button type="submit" hidden></button>',
        '<button type="submit" hidden></button><input type="hidden" name="cf-turnstile-response" value="prefilled fixture token">',
      );
      await route.fulfill({response,body});
    });
    await page.goto("/login?prefilled=1");
    await page.clock.runFor(10_000);
    assert.equal(await page.locator(".email-submit").isEnabled(),true);
    assert.equal(await page.locator(".turnstile-status").isVisible(),false);
  }finally{await context.close();await host.close();}
});
