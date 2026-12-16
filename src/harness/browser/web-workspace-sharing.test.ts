import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "playwright-core";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";
import { captureWorkspaceScreenshot, createFixtureBrowser, createOriginWorkspaceContext, waitForWorkspaceCards } from "./workspace-browser-fixture.js";

const browser = createFixtureBrowser();
const output = process.env.KEENWAY_SHARE_VISUAL_OUTPUT;

async function textLines(locator: Locator) {
  return locator.evaluate(title=>{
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
}

async function assertWorkspaceActions(page: Page, savedCount: number, mobile: boolean) {
  const saved = page.locator("#saved");
  assert.equal(await saved.innerText(), savedCount ? String(savedCount) : "");
  assert.equal(await saved.getAttribute("title"), "Saved");
  assert.equal(await saved.getAttribute("aria-label"), savedCount ? "Saved " + savedCount : "Saved");
  assert.equal(await page.locator("#saved-count").isVisible(), savedCount > 0);
  const layout = await page.locator(".workspace-conditions").evaluate((row, isMobile) => {
    const card = document.querySelector("#candidate-card")!.getBoundingClientRect();
    const share = row.querySelector<HTMLButtonElement>("#share")!;
    const saved = row.querySelector<HTMLButtonElement>("#saved")!;
    const left = share.getBoundingClientRect(), right = saved.getBoundingClientRect();
    const shareIcon = share.querySelector("svg")!.getBoundingClientRect();
    const savedIcon = saved.querySelector("svg")!.getBoundingClientRect();
    const edge = saved.querySelector("#saved-count:not([hidden])")?.getBoundingClientRect().right ?? savedIcon.right;
    const chips = row.querySelector<HTMLElement>("#request-conditions")!;
    const chipBox = chips.getBoundingClientRect();
    const items = [...chips.querySelectorAll("button")].map(button => button.getBoundingClientRect());
    const icons = [share,saved].map(button => {
      const svg = button.querySelector("svg")!;
      const rect = svg.getBoundingClientRect();
      return [svg.getAttribute("viewBox"), rect.width, rect.height, getComputedStyle(svg).strokeWidth];
    });
    const hits = [share,saved].every(button => {
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      const points = [[rect.left + 1,y],[rect.right - 1,y]];
      if (isMobile) points.push([x,rect.top - 5],[x,rect.bottom + 5]);
      return points.every(([px,py]) => document.elementFromPoint(px!,py!)?.closest("button") === button);
    });
    return {
      heights: [left.height, right.height], widths: [left.width, right.width], gap: right.left - left.right,
      centered: Math.abs(left.top - right.top) < 1, rightEdge: Math.abs(edge - card.right),
      iconGap: savedIcon.left - shareIcon.right,
      icons, hits,
      firstThreeVisible: !isMobile || items.slice(0,3).every(item => item.left >= chipBox.left && item.right <= chipBox.right - 12),
    };
  }, mobile);
  assert.deepEqual(layout.heights, [32,32]);
  assert.equal(layout.widths[0],28);
  if (savedCount) assert.ok(layout.widths[1]! > 28);
  else assert.equal(layout.widths[1],28);
  assert.equal(layout.gap,2);
  assert.equal(layout.iconGap,12);
  assert.ok(layout.centered && layout.rightEdge <= 1 && layout.hits && layout.firstThreeVisible, JSON.stringify(layout));
  assert.deepEqual(layout.icons, [["0 0 24 24",18,18,"1.5px"],["0 0 24 24",18,18,"1.5px"]]);
}

async function assertDialogGeometry(menu: Locator) {
  assert.equal(await menu.evaluate(node => node.matches(":modal")),true);
  assert.ok(await menu.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const canvas = document.querySelector("#candidate-card")!.getBoundingClientRect();
    const offset = innerWidth >= 960 && !document.body.classList.contains("sidebar-collapsed") ? 224 : 0;
    const field = element.querySelector("#share-url")!.getBoundingClientRect();
    const copy = element.querySelector("#share-copy")!.getBoundingClientRect();
    const [x, reddit] = [...element.querySelectorAll(".share-destinations svg")].map(svg => svg.getBoundingClientRect());
    const title = getComputedStyle(element.querySelector("#share-title")!);
    return Math.abs(rect.left + rect.width/2 - (innerWidth + offset)/2) <= 1
      && Math.abs(rect.left + rect.width/2 - canvas.left - canvas.width/2) <= 1
      && Math.abs(rect.top + rect.height/2 - innerHeight/2) <= 1
      && rect.left >= 0 && rect.top >= 0 && field.right <= copy.left && copy.height >= 44
      && Math.abs(field.top + field.height/2 - copy.top - copy.height/2) <= 1
      && x!.width === 40 && reddit!.width === 40 && x!.right < reddit!.left && Math.abs(x!.top - reddit!.top) <= 1
      && title.fontSize === "20px" && title.fontWeight === "600"
      && element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth;
  }));
}

async function assertManualLink(page: Page, accessUrl: string) {
  const manual = page.locator("#share-manual");
  await manual.waitFor();
  assert.equal(await manual.inputValue(), accessUrl);
  assert.equal(await manual.evaluate((field: HTMLTextAreaElement) => field.selectionEnd - field.selectionStart), accessUrl.length);
  assert.ok(await manual.evaluate(field => {
    const bounds = field.getBoundingClientRect();
    const copy = document.querySelector("#share-copy")!.getBoundingClientRect();
    return field === document.activeElement && bounds.top > copy.bottom
      && field.scrollWidth <= field.clientWidth && field.scrollHeight <= field.clientHeight
      && bounds.left >= 0 && bounds.right <= innerWidth;
  }));
}

async function setSidebar(page: Page, collapsed: boolean) {
  if (await page.locator("body").evaluate(body => body.classList.contains("sidebar-collapsed")) !== collapsed) {
    await page.locator(collapsed ? "#collapse-plans" : "#menu").click();
  }
  await page.waitForFunction(isCollapsed => {
    const card = document.querySelector("#candidate-card")!.getBoundingClientRect();
    return Math.abs(card.left + card.width/2 - (innerWidth + (isCollapsed ? 0 : 224))/2) <= 1;
  }, collapsed);
}

for (const viewport of [{width:390,height:844},{width:1280,height:900}]) {
  test(`Share workspace ${viewport.width}px opens a public link dialog and shows the whole anonymous batch`, {timeout:45_000}, async () => {
    const host = await startWorkspaceFixture({pilot:true,requestedResultCount:4,extraCandidates:true,checkWholePool:true,
      sourceNames:["熱烈酒場 ドンちゃん 新宿店","North Counter","South Counter","Fourth Table"]});
    const mobile = viewport.width === 390;
    const context = await createOriginWorkspaceContext(await browser(),host.baseUrl,{viewport,hasTouch:mobile});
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
          if (document.documentElement.dataset.clipboardMode === "deny" || !allowClipboard && document.documentElement.dataset.clipboardMode !== "allow") {
            throw new Error("Clipboard unavailable");
          }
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
      for (const selector of ["#saved .saved-icon path","#bookmark svg path"]) {
        assert.equal(await page.locator(selector).getAttribute("d"),"M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z");
      }
      await page.evaluate(() => document.fonts.ready);
      const title = page.locator("#case-title");
      assert.equal(await title.textContent(),datedWorkspaceRequest("Dinner for two in Tokyo"));
      if (mobile) assert.deepEqual(await textLines(title), ["Dinner for two in Tokyo","on 2026-11-02"]);
      await assertWorkspaceActions(page,0,mobile);
      for (const selector of ["#share","#saved"]) {
        const action = page.locator(selector);
        assert.equal(await action.evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");
        if (!mobile) {
          await action.hover();
          await page.waitForFunction(id=>getComputedStyle(document.querySelector(id)!).backgroundColor==="rgb(245, 246, 249)",selector);
        }
      }
      if (mobile) {
        const strip = page.locator("#request-conditions");
        const firstChips = strip.locator("button");
        assert.deepEqual((await firstChips.allTextContents()).slice(0,3),["Tokyo","Mon, Nov 2","19:00–19:30"]);
        assert.ok(await strip.evaluate(chips => {
          chips.scrollLeft = chips.scrollWidth;
          const last = chips.lastElementChild!.getBoundingClientRect(), frame = chips.getBoundingClientRect();
          return last.left >= frame.left && last.right <= frame.right - 11;
        }));
        await strip.evaluate(chips => { chips.scrollLeft = 0; });
        await strip.getByRole("button",{name:"19:00–19:30",exact:true}).click();
        await page.getByRole("button",{name:"Cancel condition change"}).click();
      }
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
      await assertDialogGeometry(menu);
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
      if (mobile) {
        await assertManualLink(page,accessUrl!);
        const manuallySelected = page.locator("#share-manual");
        await manuallySelected.press("ControlOrMeta+A");
        assert.equal(await manuallySelected.evaluate((field: HTMLTextAreaElement) => field.selectionEnd),accessUrl!.length);
      } else {
        await menu.getByRole("button",{name:"Copied"}).waitFor();
        assert.equal(await page.locator("html").getAttribute("data-clipboard"),accessUrl);
      }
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
      const labels = visitor.locator(".share-labels li");
      assert.deepEqual(await labels.allTextContents(),["Tokyo","Mon, Nov 2","19:00–19:30","2 guests"]);
      assert.equal(await visitor.locator(".share-labels time").getAttribute("datetime"),"2026-11-02");
      assert.ok(await visitor.locator(".shared").evaluate((root, narrow) => {
        const box = root.getBoundingClientRect();
        const chips = [...root.querySelectorAll(".share-labels li")].map(chip => chip.getBoundingClientRect());
        const style = getComputedStyle(root), card = getComputedStyle(root.querySelector("article")!);
        const slotStyle = getComputedStyle(root.querySelector(".shared-check ul")!);
        return Math.abs(box.width - (narrow ? 350 : 612)) <= 1 && (!narrow || Math.abs(box.left - 20) <= 1)
          && style.fontSize === "15px" && card.borderRadius === "24px" && card.paddingLeft === "16px" && card.boxShadow !== "none"
          && chips.every(chip => Math.abs(chip.top - chips[0]!.top) <= 1 && chip.right <= box.right)
          && slotStyle.listStyleType === "none" && slotStyle.fontSize === "13px";
      }, mobile));
      await visitor.evaluate(()=>document.fonts.ready);
      assert.deepEqual(await textLines(visitor.locator(".shared h1")), ["Restaurants in Tokyo for 2 guests"]);
      const status = visitor.locator(".shared-history").first();
      const sentences = ["Availability checked Thu, Oct 29, 19:00 JST","Live slots may have changed."];
      assert.deepEqual(await status.locator("span").allTextContents(), sentences);
      assert.deepEqual(await textLines(status), mobile ? sentences : [sentences.join(" ")]);
      const sources = visitor.getByRole("link",{name:"TableCheck",exact:true});
      assert.equal(await sources.count(),4);
      assert.ok(await sources.evaluateAll(links=>links.every(link=>{
        const card=link.closest("article")!;
        const label=link.querySelector("span")!.getBoundingClientRect();
        const arrow=link.querySelector("svg")!.getBoundingClientRect();
        const check=card.querySelector(".shared-check")!.getBoundingClientRect();
        return Math.abs(label.left-check.left)<=1 && label.right<arrow.left
          && Math.abs(label.top+label.height/2-arrow.top-arrow.height/2)<=1
          && Math.abs(label.top-check.bottom-(card.getBoundingClientRect().bottom-label.bottom))<=1
          && getComputedStyle(link).fontSize === "13px" && getComputedStyle(link).fontWeight === "500"
          && link.querySelector("svg")!.getAttribute("viewBox") === "0 0 24 24";
      })));
      const cta = visitor.getByRole("link",{name:"Check live availability on Keenway",exact:true});
      assert.equal(await cta.getAttribute("href"),"/?utm_source=share");
      assert.ok(await cta.evaluate((node,narrow)=>{
        const button=node.getBoundingClientRect(), parent=node.closest(".shared")!.getBoundingClientRect();
        return document.documentElement.scrollWidth<=innerWidth && button.left>=parent.left
          && button.right<=parent.right && Math.abs((button.left+button.right-parent.left-parent.right)/2)<=1
          && (!narrow || Math.abs(button.width - parent.width) <= 1) && getComputedStyle(node).fontSize === "15px";
      },mobile));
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
      await menu.waitFor({state:"hidden"});
      for (const count of [0,1]) {
        if (count) {
          await page.locator("#bookmark").click();
          await page.getByRole("button",{name:"Saved 1",exact:true}).waitFor();
        }
        for (const layout of (mobile ? ["mobile"] : ["expanded","collapsed"])) {
          if (!mobile) await setSidebar(page, layout === "collapsed");
          await assertWorkspaceActions(page,count,mobile);
          const suffix = `${viewport.width}-${layout}-saved-${count}`;
          await captureWorkspaceScreenshot(page,output,`workspace-${suffix}`);
          await button.click();
          const readyLink = menu.getByRole("link",{name:/keenway\.app\/s\//});
          await readyLink.waitFor();
          const url = (await readyLink.getAttribute("href"))!;
          await assertDialogGeometry(menu);
          await captureWorkspaceScreenshot(page,output,`dialog-${suffix}`);
          await page.evaluate(() => { document.documentElement.dataset.clipboardMode = "deny"; });
          await menu.getByRole("button",{name:"Copy link",exact:true}).click();
          await assertManualLink(page,url);
          await captureWorkspaceScreenshot(page,output,`manual-${suffix}`);
          await page.keyboard.press("Escape");
          await menu.waitFor({state:"hidden"});
          if (!mobile) {
            await page.evaluate(() => { document.documentElement.dataset.clipboardMode = "allow"; });
            await button.click();
            await menu.getByRole("button",{name:"Copy link",exact:true}).click();
            await menu.getByRole("button",{name:"Copied",exact:true}).waitFor();
            await captureWorkspaceScreenshot(page,output,`copied-${suffix}`);
            await page.keyboard.press("Escape");
            await menu.waitFor({state:"hidden"});
          }
        }
      }
      await page.locator("#details-button").click();
      assert.equal(await button.isVisible(),false);
    } finally {
      await anonymous.close();
      await context.close();
      await host.close();
    }
  });
}
