import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after } from "node:test";
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type LaunchOptions, type Page } from "playwright-core";
import { datedWorkspaceRequest } from "../workspace-fixture-server.js";

/** One browser per launch profile in a file. Journeys own their contexts and servers. */
export function createFixtureBrowser(options: LaunchOptions = { headless: true }) {
  let browser: Promise<Browser> | undefined;
  after(async () => { await browser?.then(instance => instance.close(), () => {}); });
  return () => browser ??= chromium.launch(options);
}

export async function signInWorkspaceFixture(page: Page, host: { baseUrl: string; clock: { now(): Date } }) {
  await page.clock.install({ time: host.clock.now() });
  await page.goto(host.baseUrl);
  await submitWorkspaceAccessToken(page);
  await page.locator("#home").waitFor();
}

export async function waitForWorkspaceCards(page: Page, count = 3) {
  await page.waitForFunction(counter => document.getElementById("card-counter")?.textContent === counter
    && document.getElementById("progress")?.hidden, "1 of " + count);
}

export async function submitWorkspaceAccessToken(page: Page) {
  await page.getByLabel("Access token", { exact: true }).fill("workspace-fixture");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export function routeWorkspaceOrigin(context: BrowserContext, origin: string) {
  return context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
}

export async function createOriginWorkspaceContext(browser: Browser, baseURL: string, options: BrowserContextOptions) {
  const context = await browser.newContext({ ...options, baseURL });
  await routeWorkspaceOrigin(context, baseURL);
  return context;
}

export function routeWorkspaceLoopback(context: BrowserContext) {
  return context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
}

export function collectWorkspacePageErrors(page: Page, errors: string[] = []) {
  page.on("pageerror", error => errors.push(error.message));
  return errors;
}

export async function postWorkspaceCase(page: Page, message: string) {
  await page.locator("#message").fill(datedWorkspaceRequest(message));
  const response = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/cases");
  await page.locator("#send").click();
  return response;
}

export async function captureWorkspaceScreenshot(page: Page, folder: string | undefined, name: string) {
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(folder, name + ".png"), animations: "disabled" });
}

export async function citationFooterGeometry(page: Page, selector: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page.locator(selector + " .citation-footer").evaluateAll(nodes => nodes.map(node => {
    const box = node.closest("#answer-sheet") ?? node.closest("#details")!;
    const bounds = box.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter(rect => rect.width > 0);
    const lines: number[] = [];
    for (const rect of rects) if (!lines.some(y => Math.abs(y - rect.top) < 2)) lines.push(rect.top);
    return {
      text: node.textContent, lines: lines.length,
      inBounds: rects.every(rect => rect.left >= bounds.left && rect.right <= bounds.right),
      noOverflow: box.scrollWidth <= box.clientWidth && node.scrollWidth <= node.clientWidth,
    };
  }));
}
