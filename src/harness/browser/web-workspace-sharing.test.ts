import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";
import { captureWorkspaceScreenshot, createFixtureBrowser, createOriginWorkspaceContext, signInWorkspaceFixture, waitForWorkspaceCards } from "./workspace-browser-fixture.js";

const browser = createFixtureBrowser();
const output = process.env.KEENWAY_SHARE_VISUAL_OUTPUT;

for (const viewport of [{width:390,height:844},{width:1280,height:900}]) {
  test(`Share workspace ${viewport.width}px creates on selection and shows the whole anonymous batch`, {timeout:45_000}, async () => {
    const host = await startWorkspaceFixture({requestedResultCount:4,extraCandidates:true,checkWholePool:true,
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
      await page.addInitScript(allowClipboard => {
        Object.defineProperty(navigator, "clipboard", {value:{async writeText(text: string) {
          if (!allowClipboard) throw new Error("Clipboard unavailable");
          document.documentElement.dataset.clipboard = text;
        }}});
      },viewport.width>390);
      await signInWorkspaceFixture(page,host);
      assert.equal(await page.locator("#share").isVisible(),false);
      await page.locator("#message").fill(datedWorkspaceRequest("Dinner for two in Tokyo"));
      await page.locator("#send").click();
      await waitForWorkspaceCards(page,4);
      const button = page.getByRole("button",{name:"Share",exact:true});
      const menu = page.locator("#share-panel");
      let posts = 0;
      page.on("request",request=>{if(request.method()==="POST" && new URL(request.url()).pathname.endsWith("/share"))posts++;});
      await button.click();
      await menu.waitFor();
      assert.equal(posts,0);
      assert.match(await menu.innerText(),/Anyone with the link/);
      const geometry = await menu.evaluate(element=>{
        const rect=element.getBoundingClientRect();
        const share=document.querySelector("#share")!.getBoundingClientRect();
        const saved=document.querySelector("#saved")!.getBoundingClientRect();
        return rect.left>=0 && rect.right<=innerWidth && rect.bottom<innerHeight && rect.top>=share.bottom && share.right<=saved.left
          && Math.abs(saved.right-document.querySelector(".workspace-conditions")!.getBoundingClientRect().right)<1
          && document.documentElement.scrollWidth<=innerWidth;
      });
      assert.ok(geometry);
      await captureWorkspaceScreenshot(page,output,`share-menu-${viewport.width}`);
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
      assert.equal(await button.evaluate(node=>node===document.activeElement),true);
      await button.click();
      await page.locator("#case-title").click();
      await menu.waitFor({state:"hidden"});
      assert.equal(posts,0,"dismissing the menu does not create a share");
      await button.click();
      await menu.getByRole("button",{name:"Copy link"}).click();
      const accessUrl = viewport.width===390
        ? await page.locator("#share-manual").waitFor().then(()=>page.locator("#share-manual").inputValue())
        : await menu.getByRole("button",{name:"Copied"}).waitFor().then(()=>page.locator("html").getAttribute("data-clipboard"));
      assert.match(accessUrl ?? "", /^https:\/\/keenway\.app\/s\/[A-Za-z0-9_-]{22}$/);
      assert.equal(posts,1);
      for (const label of ["Share on X","Share on Reddit"]) {
        const popup = context.waitForEvent("page");
        await menu.getByRole("button",{name:label}).click();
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
      const path = new URL(accessUrl!).pathname;
      const reads = host.requests.length + host.searches.length + host.providerCalls.length;
      await visitor.goto(host.baseUrl+path);
      await visitor.locator(".shared-outlet").first().waitFor();
      assert.equal(await visitor.locator(".shared-outlet").count(),4);
      assert.match(await visitor.locator(".shared-outlet").first().innerText(),/熱烈酒場 ドンちゃん 新宿店/);
      assert.match(await visitor.locator(".shared-outlet").first().innerText(),/JST · live slots may have changed/);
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
