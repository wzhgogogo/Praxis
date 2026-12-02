import { after } from "node:test";
import { chromium, type Browser, type LaunchOptions, type Page } from "playwright-core";

/** One browser per launch profile in a file. Journeys own their contexts and servers. */
export function createFixtureBrowser(options: LaunchOptions = { headless: true }) {
  let browser: Promise<Browser> | undefined;
  after(async () => { await browser?.then(instance => instance.close(), () => {}); });
  return () => browser ??= chromium.launch(options);
}

export async function signInWorkspaceFixture(page: Page, host: { baseUrl: string; clock: { now(): Date } }) {
  await page.clock.install({ time: host.clock.now() });
  await page.goto(host.baseUrl);
  await page.getByLabel("Access token", { exact: true }).fill("workspace-fixture");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator("#home").waitFor();
}

export async function waitForWorkspaceCards(page: Page, count = 3) {
  await page.waitForFunction(counter => document.getElementById("card-counter")?.textContent === counter
    && document.getElementById("progress")?.hidden, "1 of " + count);
}
