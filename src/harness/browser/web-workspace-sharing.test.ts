import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";
import { captureWorkspaceScreenshot, createFixtureBrowser, createOriginWorkspaceContext, waitForWorkspaceCards } from "./workspace-browser-fixture.js";

const browser = createFixtureBrowser();
const output = process.env.KEENWAY_SHARE_VISUAL_OUTPUT;

for (const viewport of [{width:390,height:844},{width:1280,height:900}]) {
  test(`Share workspace ${viewport.width}px opens a public link dialog and shows the whole anonymous batch`, {timeout:45_000}, async () => {
    const host = await startWorkspaceFixture({pilot:true,requestedResultCount:4,extraCandidates:true,checkWholePool:true,
      sourceNames:["熱烈酒場 ドンちゃん 新宿店","North Counter","South Counter","Fourth Table"]});
    const context = await createOriginWorkspaceContext(await browser(),host.baseUrl,{viewport});
    const anonymous = await createOriginWorkspaceContext(await browser(),host.baseUrl,{viewport});
    const targets: string[] = [];
    await context.route(/^https:\/\/(?:x\.com|www\.reddit\.com)\//, async route => {
      targets.push(route.request().url());
      assert.equal(route.request().headers().referer,undefined);
      await route.fulfill({status:200,contentType:"text/plain",body:"Offline social destination"});
    });
    const page = await context.newPage();
    const visitor = await anonymous.newPage();
    try {
      page.setDefaultTimeout(8_000);
      await page.addInitScript(allowClipboard => {
        Object.defineProperty(navigator, "clipboard", {value:{async writeText(text: string) {
          if (!allowClipboard) throw new Error("Clipboard unavailable");
          document.documentElement.dataset.clipboard = text;
        }}});
      },viewport.width>390);
      await page.clock.install({time:host.clock.now()});
      await page.goto("/");
      await page.getByLabel("Email",{exact:true}).fill("share-fixture@example.test");
      await page.getByRole("button",{name:"Continue with email",exact:true}).click();
      await page.getByLabel("Email code").fill(host.pilotCode()!);
      await page.getByRole("button",{name:"Verify code",exact:true}).click();
      await page.locator("#home").waitFor();
      assert.equal(await page.locator("#share").isVisible(),false);
      await page.locator("#message").fill(datedWorkspaceRequest("Dinner for two in Tokyo"));
      await page.locator("#send").click();
      await waitForWorkspaceCards(page,4);
      const button = page.getByRole("button",{name:"Share",exact:true});
      const menu = page.locator("#share-panel");
      let posts = 0;
      page.on("request",request=>{if(request.method()==="POST" && new URL(request.url()).pathname.endsWith("/share"))posts++;});
      assert.equal(await button.innerText(),"");
      assert.equal(await button.locator("svg").count(),1);
      await captureWorkspaceScreenshot(page,output,`share-trigger-${viewport.width}`);
      await button.click();
      await menu.waitFor();
      assert.equal(await menu.evaluate(node=>node.matches(":modal")),true);
      assert.match(await menu.innerText(),/Shareable public link/);
      assert.match(await menu.innerText(),/Anyone with the link/);
      const link = menu.getByRole("link",{name:/keenway\.app\/s\//});
      await link.waitFor();
      const accessUrl = await link.getAttribute("href");
      assert.match(accessUrl ?? "", /^https:\/\/keenway\.app\/s\/[A-Za-z0-9_-]{22}$/);
      assert.equal(posts,1);
      const geometry = await menu.evaluate(element=>{
        const rect=element.getBoundingClientRect();
        const share=document.querySelector("#share")!.getBoundingClientRect();
        const saved=document.querySelector("#saved")!.getBoundingClientRect();
        const field=element.querySelector("#share-url")!.getBoundingClientRect();
        const copy=element.querySelector("#share-copy")!.getBoundingClientRect();
        const x=element.querySelector("#share-x svg")!.getBoundingClientRect();
        const reddit=element.querySelector("#share-reddit svg")!.getBoundingClientRect();
        return Math.abs(rect.left+rect.width/2-innerWidth/2)<=1 && Math.abs(rect.top+rect.height/2-innerHeight/2)<=1
          && rect.left>=0 && rect.top>=0 && share.right<=saved.left && Math.abs(share.top-saved.top)<=1
          && Math.abs(saved.right-document.querySelector(".workspace-conditions")!.getBoundingClientRect().right)<1
          && field.right<=copy.left && Math.abs(field.top+field.height/2-copy.top-copy.height/2)<=1
          && x.right<reddit.left && Math.abs(x.top-reddit.top)<=1
          && element.scrollWidth<=element.clientWidth && document.documentElement.scrollWidth<=innerWidth;
      });
      assert.ok(geometry);
      await captureWorkspaceScreenshot(page,output,`share-menu-${viewport.width}`);
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
      assert.equal(await button.evaluate(node=>node===document.activeElement),true);
      await button.click();
      await page.mouse.click(8,8);
      await menu.waitFor({state:"hidden"});
      await button.click();
      await menu.getByRole("button",{name:"Close",exact:true}).click();
      await menu.waitFor({state:"hidden"});
      const shares = async () => (await host.database.query<{props:unknown}>(
        "SELECT props FROM pilot_analytics_events WHERE event_type='RESULT_SHARED'")).rows;
      await page.clock.fastForward(5100);
      assert.deepEqual(await shares(),[], "opening and dismissing does not report a share");
      await button.click();
      await menu.getByRole("button",{name:"Copy link"}).click();
      if (viewport.width===390) {
        const manual = page.locator("#share-manual");
        await manual.waitFor();
        assert.equal(await manual.inputValue(), accessUrl);
        assert.equal(await manual.evaluate((input:HTMLInputElement)=>input.selectionEnd!-input.selectionStart!),accessUrl!.length);
      } else {
        await menu.getByRole("button",{name:"Copied"}).waitFor();
        assert.equal(await page.locator("html").getAttribute("data-clipboard"),accessUrl);
      }
      await captureWorkspaceScreenshot(page,output,`share-copy-${viewport.width}`);
      for (const label of ["Share on X","Share on Reddit"]) {
        const popup = context.waitForEvent("page");
        await menu.getByRole("link",{name:label}).click();
        const social = await popup;
        await social.waitForURL(url=>url.hostname==="x.com"||url.hostname==="www.reddit.com");
        assert.equal(await social.evaluate(()=>window.opener),null);
        const url = new URL(social.url());
        assert.equal(url.searchParams.get("url"),accessUrl);
        assert.equal(url.searchParams.get(label.endsWith("X")?"text":"title"),"Restaurants in Tokyo for 2 guests");
        await social.close();
      }
      assert.equal(posts,1,"the same menu reuses the created result");
      assert.equal(targets.length,2);
      const flushed=page.waitForResponse(response=>response.url().endsWith("/api/pilot-events")&&response.ok());
      await page.clock.fastForward(5100);
      await flushed;
      assert.deepEqual(await shares(),[{props:{restaurantCount:4}}]);
      const path = new URL(accessUrl!).pathname;
      const reads = host.requests.length + host.searches.length + host.providerCalls.length;
      await visitor.goto(host.baseUrl+path);
      await visitor.locator(".shared-outlet").first().waitFor();
      assert.equal(await visitor.locator(".shared-outlet").count(),4);
      assert.match(await visitor.locator(".shared-outlet").first().innerText(),/熱烈酒場 ドンちゃん 新宿店/);
      assert.match(await visitor.locator(".shared-outlet").first().innerText(),/JST · live slots may have changed/);
      await visitor.evaluate(()=>document.fonts.ready);
      const lines = await visitor.locator(".shared h1").evaluate(title=>{
        const range = document.createRange();
        const walker = document.createTreeWalker(title,NodeFilter.SHOW_TEXT);
        const rows = new Map<number,string[]>();
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (const word of (node.textContent??"").matchAll(/\S+/g)) {
            range.setStart(node,word.index);
            range.setEnd(node,word.index+word[0].length);
            const y=Math.round(range.getBoundingClientRect().top);
            rows.set(y,[...rows.get(y)??[],word[0]]);
          }
        }
        return [...rows.values()].map(words=>words.join(" "));
      });
      assert.deepEqual(lines,viewport.width===390 ? ["Restaurants in Tokyo","for 2 guests"] : ["Restaurants in Tokyo for 2 guests"]);
      const sources = visitor.getByRole("link",{name:"TableCheck",exact:true});
      assert.equal(await sources.count(),4);
      assert.ok(await sources.evaluateAll(links=>links.every(link=>{
        const card=link.closest("article")!;
        const label=link.querySelector("span")!.getBoundingClientRect();
        const arrow=link.querySelector("svg")!.getBoundingClientRect();
        const check=card.querySelector(".shared-check")!.getBoundingClientRect();
        return Math.abs(label.left-check.left)<=1 && label.right<arrow.left
          && Math.abs(label.top+label.height/2-arrow.top-arrow.height/2)<=1
          && Math.abs(label.top-check.bottom-(card.getBoundingClientRect().bottom-label.bottom))<=1;
      })));
      const cta = visitor.getByRole("link",{name:"Check live availability on Keenway →"});
      assert.equal(await cta.getAttribute("href"),"/?utm_source=share");
      assert.ok(await cta.evaluate(node=>{
        const button=node.getBoundingClientRect(), parent=node.closest(".shared")!.getBoundingClientRect();
        return document.documentElement.scrollWidth<=innerWidth && button.left>=parent.left
          && button.right<=parent.right && Math.abs((button.left+button.right-parent.left-parent.right)/2)<=1;
      }));
      if (output) {
        await visitor.evaluate(() => document.fonts.ready.then(() => undefined));
        await visitor.screenshot({path:join(output,`share-public-${viewport.width}.png`),animations:"disabled",fullPage:true});
      }
      if (output && viewport.width===1280) {
        const fixture = await host.database.query<{snapshot:unknown}>("SELECT snapshot FROM pilot_shared_results");
        assert.equal(fixture.rows.length,1);
        await writeFile(join(output,"og-snapshot.fixture.json"),JSON.stringify(fixture.rows[0]!.snapshot,null,2)+"\n");
      }
      assert.equal(host.requests.length + host.searches.length + host.providerCalls.length,reads);
      await page.keyboard.press("Escape");
      await page.locator("#details-button").click();
      assert.equal(await button.isVisible(),false);
    } finally {
      await anonymous.close();
      await context.close();
      await host.close();
    }
  });
}
