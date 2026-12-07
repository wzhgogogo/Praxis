import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {replayHarPages} from "../../../harness/browser/browser-read-test-fixtures.js";
import {discoveryPackNetworkPolicy,tabelogDiscoveryPack,tableCheckDiscoveryPack} from "../../../integrations/restaurant-search/source-packs.js";
import type { BrowserActionOptions, BrowserReadNetworkObservation, BrowserPageControl, BrowserRuntime, BrowserSession, BrowserSnapshot } from "../../../infrastructure/browser/browser-runtime.js";
import { chromium, type BrowserContext, type Route } from "playwright-core";
import { PlaywrightReadNetworkGuard } from "../../../infrastructure/browser/playwright-read-network-guard.js";
import { LocalPlaywrightChromium } from "../../../infrastructure/browser/local-playwright-chromium.js";

export const reference = new Date("2026-08-19T07:20:00.000Z");
export const center = { latitude: 35.6619707, longitude: 139.703795 };
export const date = "2026-08-19";

export type SourceScenario = "F5_PENDING_CORRECTION" | "F5_EDGE_WITH_PRIOR" | "F5_EDGE_NO_ALTERNATE" | "F5_PROVISIONAL_DELIVERS" | "F5_NO_ALTERNATE" | "F5_SECOND_OUTSIDE" | "TABELOG_DELIVERS" | "TABLECHECK_RECOVERS" | "BOTH_BOUNDED_EMPTY" | "OUTSIDE_RADIUS" | "TABELOG_ONE_DETAIL_FAILS" | "EARLY_END_ATTEMPT"
  | "TABELOG_CONTINUES" | "TABLECHECK_CONTINUES" | "NATIVE_PARTIAL" | "NATIVE_TRUE_NO_RESULT" | "TABLECHECK_UNPARSED" | "TABLECHECK_EARLY_ACTIONS" | "TABELOG_BATCH_CAP" | "DYNAMIC_TABELOG_DELIVERS" | "TABLECHECK_DISCOVERY_RECOVERS" | "TABELOG_REGION_PRESERVES_QUERY" | "TABELOG_PENDING_RESTORED"
  | "TABELOG_NONEMPTY_REGION_RECOVERS" | "TABELOG_CURRENT_BATCH_DELIVERS" | "TABLECHECK_CURRENT_BATCH_DELIVERS" | "TABELOG_REOPEN_RETAINS" | "TABLECHECK_QUERY_READY" | "TABELOG_STALE_REJECTS" | "TABLECHECK_STALE_REJECTS" | "NATIVE_FACT_FOLLOWUP_DELIVERS" | "TABLECHECK_SCOPED_MENU_DELIVERS"
  | "TABELOG_RETRIEVAL_CATEGORY_DELIVERS" | "TABELOG_RESULT_PAGES_CONTINUE" | "TABELOG_REGION_REDIRECTS_ROOT" | "TABELOG_CATEGORY_REDIRECTS_ROOT" | "TABELOG_NEUTRAL_REGION_RECOVERS" | "TABELOG_REGION_HOMEPAGE_RECOVERS" | "TABELOG_REGION_HOMEPAGE_DRIFTS_NATIONAL";

function page(url: string, html: string, text: string, title = "Restaurant"): BrowserSnapshot {
  const snapshot: BrowserSnapshot = { url, html, text, title };
  // Static source fixtures retain their own raw calendar observation. This is
  // derived from independently authored source HTML, never the user's request
  // or the production Evidence claims. Dynamic Chromium uses its real response.
  const sourceDate = html.match(/<select name="date"><option value="(\d{4}-\d{2}-\d{2})" selected>/)?.[1];
  const members = html.match(/<select name="party"><option value="(\d+)" selected>/)?.[1];
  const id = new URL(url).pathname.match(/\/(\d+)\/$/)?.[1];
  if (new URL(url).hostname === "tabelog.com" && sourceDate && members && id) {
    const [year, month, day] = sourceDate.split("-").map(Number);
    const slots = [...html.matchAll(/<button class="slot is-available" data-time="(\d{2}:\d{2})"/g)].map(match => match[1]!);
    snapshot.responses = [{ url: "https://tabelog.com/en/booking/calendar/find_vacancy/", status: 200, observedAt: reference.toISOString(), sequence: 1,
      body: { base_date: { year, month, day }, members: Number(members), selection: Object.fromEntries(slots.map((time, index) => [String(index), {
        time, url: `/en/booking/form_course/new?rcd=${id}&member=${members}&visit_date=${sourceDate.replaceAll("-", "")}&visit_time=${time.replace(":", "")}`,
      }])) } }];
  }
  return snapshot;
}

class NativeFixtureSession implements BrowserSession {
  readonly metadata: BrowserSession["metadata"];
  private current?: BrowserSnapshot;
  private navigationUnusable = false;
  constructor(private readonly lookup: (url: string) => BrowserSnapshot, private readonly navigations: string[],
    private readonly sessionId: number, private readonly navigationSessionIds?: number[], private readonly closedSessionIds?: number[],
    private readonly onReadOnlyClick?: (url: string) => void, private readonly onReadOnlyFill?: (value: string) => void,
    private readonly onReadOnlySetChecked?: (url: string, value: string, checked: boolean) => void,
    private readonly onReadOnlyWaitForChange?: (url: string) => boolean,
    private readonly networkGuard?: PlaywrightReadNetworkGuard,
    private readonly admitDocument?: (url: string) => Promise<void>) {
    this.metadata = {
      runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM", engine: "CHROMIUM", startedAt: reference.toISOString(),
      ...(networkGuard ? { readNetworkBoundary: "INSTALLED" } : {}),
    };
  }
  async prepareNavigation(url: string, options: BrowserActionOptions = {}): Promise<void> { this.networkGuard?.prepareNavigation(url, options.timeoutMs); }
  async prepareObservedNavigation(url: string, options: BrowserActionOptions = {}): Promise<void> { this.networkGuard?.prepareObservedNavigation(url, options.timeoutMs); }
  async navigate(url: string): Promise<void> {
    if (this.navigationUnusable) throw Object.assign(new Error("Prior navigation is still unresolved"), { code: "BROWSER_TIMEOUT" });
    this.navigations.push(url);
    this.navigationSessionIds?.push(this.sessionId);
    await this.admitDocument?.(url);
    try { this.current = this.lookup(url); } catch (error) { this.navigationUnusable = true; throw error; }
  }
  async snapshot(): Promise<BrowserSnapshot> {
    // Match the real isolated Chromium page before its first navigation. A
    // current-page check must not make the fixture throw instead of observing blank.
    return this.current ?? {url:"about:blank",title:"",html:"<html><head></head><body></body></html>",text:""};
  }
  async observeControls(): Promise<BrowserPageControl[]> {
    if (!this.current) return [];
    const controls: BrowserPageControl[] = [];
    for (const match of this.current.html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const attrs = match[1] ?? "";
      const href = attrs.match(/\bhref=["']([^"']+)/i)?.[1];
      if (!href) continue;
      const label = (match[2] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      controls.push({ id: `native:${this.sessionId}:link:${controls.length}`, stableKey: `link|${href}|${controls.length}`,
        kind: "LINK", role: "link", label, href: new URL(href.replaceAll("&amp;", "&"), this.current.url).toString(), disabled: /\bdisabled\b|aria-disabled=["']true/i.test(attrs), visible: true });
    }
    for (const match of this.current.html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
      const attrs = match[1] ?? "";
      const label = (match[2] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      const type = attrs.match(/\btype=["']([^"']+)/i)?.[1];
      controls.push({
        id: `native:${this.sessionId}:button:${controls.length}`,
        stableKey: `button|${label}|${controls.length}`,
        kind: "BUTTON", role: "button", label,
        ...(type ? { type } : {}),
        ...([...this.current.html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].find(form=>form[0].includes(match[0]))?{formMethod:(this.current.html.match(/<form[^>]*method=["']([^"']+)/i)?.[1]?.toUpperCase()==='POST'?'POST':'GET') as 'POST'|'GET',formObservation:{owner:'native-fixture-form',visibleLines:[label]}}:{}),
        disabled: /\bdisabled\b|aria-disabled=["']true/i.test(attrs), visible: true,
      });
    }
    for (const match of this.current.html.matchAll(/<input\b([^>]*)>/gi)) {
      const attrs = match[1] ?? "";
      const label = attrs.match(/(?:aria-label|placeholder|name)=["']([^"']+)/i)?.[1] ?? "";
      const type = attrs.match(/\btype=["']([^"']+)/i)?.[1];
      const value = attrs.match(/\bdata-live-value=["']([^"']*)/i)?.[1] ?? attrs.match(/\bvalue=["']([^"']*)/i)?.[1];
      if (type?.toLowerCase() === "radio") {
        const id = attrs.match(/\bid=["']([^"']+)/i)?.[1];
        const radioLabel = id ? this.current.html.match(new RegExp(`<label\\b[^>]*\\bfor=["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>([\\s\\S]*?)<\\/label>`, "i"))?.[1]?.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : undefined;
        const form = [...this.current.html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].find((item) => item[0].includes(match[0]));
        const formAttrs = form?.[1] ?? "";
        const formId = formAttrs.match(/\bid=["']([^"']+)/i)?.[1] ?? "0";
        const name = attrs.match(/\bname=["']([^"']+)/i)?.[1] ?? "";
        controls.push({ id: `native:${this.sessionId}:radio:${controls.length}`, stableKey: `radio|form:${formId}|name:${name}|${value ?? ""}`,
          kind: "RADIO", role: "radio", label: radioLabel ?? label, ...(value !== undefined ? { value } : {}), type: "radio",
          checked: /\bchecked\b/i.test(attrs), disabled: /\bdisabled\b|aria-disabled=["']true/i.test(attrs), visible: true,
          structure: { tag: "INPUT", name, classes: (attrs.match(/\bclass=["']([^"']+)/i)?.[1] ?? "").split(/\s+/).filter(Boolean), dialogLabel: "", formClass: formAttrs.match(/\bclass=["']([^"']+)/i)?.[1] ?? "", sliderCount: 0, radioGroupKey: `form:${formId}|name:${name}` } });
        continue;
      }
      controls.push({ id: `native:${this.sessionId}:input:${controls.length}`, stableKey: `input|${label}|${controls.length}`,
        kind: "INPUT", role: "textbox", label, ...(type ? { type } : {}),
        ...(value !== undefined ? { value } : {}),
        disabled: /\bdisabled\b|aria-disabled=["']true/i.test(attrs), visible: true,
        structure: { tag: "INPUT", name: attrs.match(/\bname=["']([^"']+)/i)?.[1] ?? "", classes: [], dialogLabel: "", formClass: "", sliderCount: 0 } });
    }
    for (const match of this.current.html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
      const attrs = match[1] ?? ""; const optionMarkup = match[2] ?? "";
      const name = attrs.match(/\bname=["']([^"']+)/i)?.[1] ?? "";
      const selected = [...optionMarkup.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map((option) => ({
        value: option[1]?.match(/\bvalue=["']([^"']*)/i)?.[1] ?? "",
        label: (option[2] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
        selected: /\bselected\b/i.test(option[1] ?? ""), disabled: /\bdisabled\b/i.test(option[1] ?? ""),
      }));
      const value = selected.find((option) => option.selected)?.value;
      controls.push({ id: `native:${this.sessionId}:select:${controls.length}`, stableKey: `select|${name}|${controls.length}`,
        kind: "SELECT", role: "combobox", label: name, ...(value !== undefined ? { value } : {}),
        disabled: /\bdisabled\b|aria-disabled=["']true/i.test(attrs), visible: true, options: selected,
        structure: { tag: "SELECT", name, classes: [], dialogLabel: "", formClass: "", sliderCount: 0 } });
    }
    if (/data-testid=["']Venue Availability/i.test(this.current.html)) {
      controls.push({ id: `native:${this.sessionId}:availability-region`, stableKey: "region|venue-availability", kind: "REGION", role: "region", label: "Venue Availability", disabled: false, visible: true });
    }
    return controls;
  }
  async openLink(_target: string, observedHref?: string): Promise<void> {
    if (!observedHref) throw new Error("Observed link URL is required");
    await this.navigate(observedHref);
  }
  async click(): Promise<void> {
    if (!this.onReadOnlyClick || !this.current) throw new Error("No model-controlled click is expected in fixed source pages");
    this.onReadOnlyClick(this.current.url);
    this.current = this.lookup(this.current.url);
  }
  async fill(_target: string, value: string): Promise<void> {
    if (!this.onReadOnlyFill || !this.current) throw new Error("No model-controlled fill is expected in fixed source pages");
    this.onReadOnlyFill(value);
    this.current = this.lookup(this.current.url);
  }
  async setChecked(target: string, checked: boolean): Promise<void> {
    if (!this.current || !this.onReadOnlySetChecked) throw new Error("No source-owned checked query control is configured");
    const control = (await this.observeControls()).find((item) => item.id === target);
    if (control?.kind !== "RADIO" || !control.value) throw new Error("Observed checked query control is unavailable");
    this.onReadOnlySetChecked(this.current.url, control.value, checked);
    this.current = this.lookup(this.current.url);
  }
  async waitForSettled(_previous: Pick<BrowserSnapshot, "url" | "title" | "text" | "interactiveState">): Promise<boolean> {
    if (!this.current || !this.onReadOnlyWaitForChange) return true;
    const changed = this.onReadOnlyWaitForChange(this.current.url);
    if (changed) this.current = this.lookup(this.current.url);
    return true;
  }
  async select(_target: string, value: string): Promise<string[]> { return [value]; }
  async waitFor(): Promise<void> {}
  async screenshot(): Promise<Uint8Array> { return new Uint8Array(); }
  async close(): Promise<void> { this.closedSessionIds?.push(this.sessionId); }
}

export function sourcePages(
  scenario: SourceScenario,
  navigations: string[],
  sessionsOpened?: number[],
  navigationSessionIds?: number[],
  closedSessionIds?: number[],
  options: { availabilityRevealSteps?: number; guardedReadBoundary?: boolean; guardedQuerySubmit?: boolean; networkRequests?: BrowserReadNetworkObservation[]; bareReserveLink?: boolean;
    regionalFixture?: { region: string; city: string; point: typeof center; address: string } } = {},
) {
  let tableCheckDiscoveryRevealed = false;
  let tableCheckDiscoveryInputValue = "stale query";
  let tableCheckDiscoveryExpectedQuery = "omakase";
  const tableCheckAvailabilityRevealed = new Set<string>();
  const availabilityClicks = new Map<string, number>();
  let tableCheckScopedCategory = "";
  let tableCheckScopedResultReady = false;
  let tabelogListingVisits = 0;
  let tabelogSecondPageRevealed = false;
  const tabelogCount = scenario === "TABELOG_DELIVERS" || scenario === "TABELOG_ONE_DETAIL_FAILS" || scenario === "TABELOG_CONTINUES" ? 3
    : scenario === "TABELOG_BATCH_CAP" || scenario === "TABELOG_PENDING_RESTORED" || scenario === "TABELOG_CURRENT_BATCH_DELIVERS" || scenario === "TABELOG_REOPEN_RETAINS" ? 6
    : scenario === "TABELOG_NONEMPTY_REGION_RECOVERS" || scenario === "TABELOG_REGION_PRESERVES_QUERY" ? 1
    : scenario === "NATIVE_PARTIAL" || scenario === "TABLECHECK_CONTINUES" || scenario === "NATIVE_TRUE_NO_RESULT" || scenario === "TABLECHECK_EARLY_ACTIONS" ? 2
    : scenario === "TABLECHECK_RECOVERS" || scenario === "OUTSIDE_RADIUS" || scenario === "NATIVE_FACT_FOLLOWUP_DELIVERS" ? 1 : 0;
  const tablecheckCount = scenario === "F5_PENDING_CORRECTION" ? 2 : scenario === "F5_EDGE_WITH_PRIOR" || scenario === "F5_EDGE_NO_ALTERNATE" ? 1 : scenario === "TABLECHECK_RECOVERS" || scenario === "F5_NO_ALTERNATE" ? 3
    : scenario === "TABLECHECK_CURRENT_BATCH_DELIVERS" ? 6
    : scenario === "TABLECHECK_CONTINUES" || scenario === "TABLECHECK_EARLY_ACTIONS" ? 2 : scenario === "NATIVE_TRUE_NO_RESULT" ? 1
    : scenario === "OUTSIDE_RADIUS" || scenario === "TABLECHECK_DISCOVERY_RECOVERS" || scenario === "TABLECHECK_QUERY_READY" || scenario === "TABLECHECK_SCOPED_MENU_DELIVERS" ? 1 : 0;
  const sourcePoint = scenario === "OUTSIDE_RADIUS" ? { latitude: 35.75, longitude: 139.80 } : center;
  const fixtureLookup = (url: string): BrowserSnapshot => {
    const parsed = new URL(url);
    if(parsed.origin==='https://tabelog.com'&&parsed.pathname==='/en/')return page(url,'<a href="/en/tokyo/rstLst/">Tokyo</a>','Source search home','Tabelog');
    // Local-constructed F5 contract controls, not website Replay. Independent
    // oracle: first two details outside; the alternate has normal H001 venues.
    if (scenario.startsWith("F5_") && parsed.hostname === "tabelog.com") {
      const link = (href: string, label: string) => `<a href="${href}">${label}</a>`;
      const menu = "https://tabelog.com/en/tokyo/";
      const parent = menu + "A1322/", child = parent + "A132201/", alternate = menu + "A1323/";
      const path = parsed.origin + parsed.pathname;
      if (path === menu || path === menu + "rstLst/") return page(url, link(parent,"F5 parent") + ((scenario === "F5_NO_ALTERNATE" || scenario === "F5_EDGE_NO_ALTERNATE") ? "" : link(alternate,"F5 alternate")), "Observed local menu");
      if (path === parent) return page(url, link(child,"F5 child"), "Observed local child menu");
      if (path === child || path === alternate) {
        const ids = path === child ? [990,991,992] : (scenario === "F5_PENDING_CORRECTION" || scenario === "F5_SECOND_OUTSIDE" || scenario === "F5_EDGE_WITH_PRIOR") ? [993,994,995] : [100,101,102];
        return page(url, ids.map(id => `<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/${id}/">Native Tabelog ${id}</a>`).join(""), "Local constructed list in Shibuya", "Omakase restaurants in Shibuya");
      }
      if (/\/99[0-5]\/$/.test(parsed.pathname)) return page(url, `<script type="application/ld+json">${JSON.stringify({"@type":"Restaurant",name:`Native Tabelog ${parsed.pathname.split("/").at(-2)}`,address:"Tokyo",geo:{latitude:35.63,longitude:139.68}})}</script>`, "Outside detail");
    }
    if (parsed.hostname === "tabelog.com" && parsed.pathname.includes("/rstLst/")) {
      const listingRoot = parsed.pathname.slice(0, parsed.pathname.indexOf("/rstLst/") + "/rstLst/".length);
      const categoryUrl = (suffix: string) => `${parsed.origin}${listingRoot}${suffix.replace(/^\//, "")}`;
      if (listingRoot === "/en/tokyo/rstLst/" && scenario !== "TABELOG_NEUTRAL_REGION_RECOVERS") {
        return page(url, '<a href="/en/tokyo/A1303/A130301/rstLst/?sw=omakase">Shibuya</a>', "Tokyo directory. Choose an observed region.", "Tabelog search");
      }
      tabelogListingVisits += 1;
      if (scenario === "TABELOG_RETRIEVAL_CATEGORY_DELIVERS") {
        const category = parsed.pathname.includes("/sushi/");
        const keyword = parsed.searchParams.has("sw");
        const ids = category && !keyword ? [100, 101, 102] : [100];
        return page(url, [
          ...ids.map((id) => `<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/${id}/">Native Tabelog ${id}</a>`),
          category ? `<a href="${categoryUrl("sushi/")}">omakase ×</a>` : `<a href="${categoryUrl("sushi/?sw=omakase")}">Sushi</a>`,
        ].join(""), `${category ? "Sushi" : "Restaurants"} in Shibuya\n1～${ids.length}／${ids.length}`, "Tabelog search");
      }
      if (scenario === "TABELOG_CATEGORY_REDIRECTS_ROOT") {
        if (parsed.pathname.includes("/sushi/")) {
          return page("https://tabelog.com/en/rstLst/", '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/199/">National result</a>', "Restaurants across Japan", "Tabelog search");
        }
        return page(url,
          '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/100/">Native Tabelog 100</a><a href="/en/tokyo/A1303/A130301/rstLst/sushi/?sw=omakase">Sushi</a>',
          "Restaurants in Shibuya\n1～1／1", "Omakase restaurants in Shibuya");
      }
      if (scenario === "TABELOG_NEUTRAL_REGION_RECOVERS") {
        if (listingRoot === "/en/tokyo/rstLst/") {
          return page(url,
            '<a href="/en/tokyo/A1302/A130201/rstLst/">Higashi-Ginza</a>',
            "Tokyo directory. Choose Higashi-Ginza to refine this public list.", "Tabelog search");
        }
        return page(url,
          '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/100/" data-address="Shibuya 100, Tokyo">Native Tabelog 100</a>',
          "Restaurants in Higashi-Ginza\n1～1／1", "Omakase restaurants in Higashi-Ginza");
      }
      if (scenario === "TABELOG_REGION_HOMEPAGE_RECOVERS") {
        if (listingRoot === "/en/tokyo/A1303/A130301/rstLst/" && tabelogListingVisits === 1) {
          return page("https://tabelog.com/en/tokyo/A1303/A130301/", '<a href="/en/tokyo/A1303/A130301/rstLst/sushi/">Subarea sushi</a><a href="/en/tokyo/A1303/A130301/rstLst/">Restaurants in Shibuya</a>', "Shibuya regional directory", "Tabelog search");
        }
        return page(url, '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/100/" data-address="Shibuya 100, Tokyo">Native Tabelog 100</a>', "Restaurants in Shibuya\n1～1／1", "Omakase restaurants in Shibuya");
      }
      if (scenario === "TABELOG_REGION_HOMEPAGE_DRIFTS_NATIONAL" && listingRoot === "/en/tokyo/A1303/A130301/rstLst/") {
        // Both pages lack a listing root only if the production check compares
        // `undefined`. The national home must not inherit Shibuya scope.
        return page("https://tabelog.com/en/", '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/199/">National result</a>', "National directory", "Tabelog search");
      }
      if (scenario === "TABELOG_RESULT_PAGES_CONTINUE") {
        const category = parsed.pathname.includes("/sushi/");
        const keyword = parsed.searchParams.has("sw");
        const second = parsed.pathname.endsWith("/2/");
        const third = parsed.pathname.endsWith("/3/");
        if (second && !tabelogSecondPageRevealed) return page(url,
          '<button type="button">Show public venues</button>', "Reveal the current public venue results", "Tabelog search");
        const ids = !category || keyword ? [100] : third ? [106] : second ? [104, 105] : [100, 101, 102, 103, 104];
        const route = !category ? `<a href="${categoryUrl(scenario === "TABELOG_RESULT_PAGES_CONTINUE" ? "sushi/" : "sushi/?sw=omakase")}">Sushi</a>`
          : keyword ? `<a href="${categoryUrl("sushi/")}">omakase ×</a>`
          : third ? '<input type="search" name="keyword" aria-label="Search restaurants" value="">'
          : second ? `<a rel="next" href="${categoryUrl("sushi/3/")}">Next 20</a>`
          : `<a rel="next" href="${categoryUrl("sushi/2/")}">Next 20</a>`;
        return page(url, ids.map((id) => `<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/${id}/">Native Tabelog ${id}</a>`).join("") + route,
          `Sushi in Shibuya\n${third ? "7～7" : second ? "6～6" : "1～5"}／7`, "Omakase sushi in Shibuya");
      }
      if (scenario === "TABELOG_STALE_REJECTS") return page(url,
        '<input type="search" name="search_text" aria-label="Search restaurants" value="omakase" data-live-value="old-query"><div class="result-list" aria-busy="true">Loading current search</div><a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/100/">Old Tabelog result</a>',
        "Loading current search", "Tabelog search");
      if (scenario === "TABELOG_REGION_PRESERVES_QUERY" && tabelogListingVisits === 1 && listingRoot === "/en/tokyo/rstLst/") {
        return page(url, '<a href="/en/tokyo/A1303/A130301/rstLst/">Shibuya</a>', "Choose Shibuya", "Tabelog search");
      }
      if (scenario === "TABELOG_NONEMPTY_REGION_RECOVERS" && tabelogListingVisits === 1 && listingRoot === "/en/tokyo/rstLst/") {
        return page(url, '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/199/">Outside current area</a><a href="/en/tokyo/A1303/A130301/rstLst/">Shibuya</a>', "Restaurants in Tokyo. Choose Shibuya to refine this search.", "Tabelog search");
      }
      if (scenario === "TABELOG_REGION_REDIRECTS_ROOT" && listingRoot === "/en/tokyo/A1303/A130301/rstLst/") {
        // The request began at the observed Shibuya root, but the source
        // returned a broad listing. Candidate radius filtering cannot repair
        // a missing current source-area result binding.
        return page("https://tabelog.com/en/rstLst/", '<a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/199/">National result</a>', "Restaurants across Japan", "Tabelog search");
      }
      const count = scenario === "TABELOG_PENDING_RESTORED" && tabelogListingVisits > 1 ? 0 : tabelogCount;
      const links = Array.from({ length: count }, (_, index) => {
        const id = 100 + index;
        return `<article><a class="list-rst__rst-name-target" href="/tokyo/A1304/A130401/${id}/" data-address="Shibuya ${id}, Tokyo">Native Tabelog ${id}</a><span class="category">Sushi</span></article>`;
      }).join("");
      return page(url, "<h1>Restaurants in Shibuya</h1>"+links, count ? "Restaurants in Shibuya" : "No restaurants found in Shibuya", "Omakase restaurants in Shibuya");
    }
    const tabelogId = parsed.pathname.match(/^\/tokyo\/A1304\/A130401\/(\d+)\/$/)?.[1];
    if (tabelogId) {
      if ((scenario === "TABELOG_ONE_DETAIL_FAILS" && tabelogId === "101") || (scenario === "TABELOG_REOPEN_RETAINS" && tabelogId === "100")) throw Object.assign(new Error("One detail navigation failed"), { code: "BROWSER_TIMEOUT" });
      const name = `Native Tabelog ${tabelogId}`;
      const address = `Shibuya ${tabelogId}, Tokyo`;
      const available = scenario === "F5_PROVISIONAL_DELIVERS" || scenario === "TABELOG_DELIVERS" || scenario === "TABELOG_ONE_DETAIL_FAILS" || scenario === "TABELOG_REOPEN_RETAINS"
        || (scenario === "TABELOG_RETRIEVAL_CATEGORY_DELIVERS" && tabelogId === "101")
        || (scenario === "TABELOG_RESULT_PAGES_CONTINUE" && tabelogId === "106")
        || (scenario === "TABELOG_CURRENT_BATCH_DELIVERS" && tabelogId === "100")
        || (scenario === "TABELOG_NONEMPTY_REGION_RECOVERS" && tabelogId === "100")
        || (scenario === "TABELOG_CONTINUES" && tabelogId === "102")
        || (scenario === "NATIVE_PARTIAL" && tabelogId === "101");
      const unknown = (scenario === "TABELOG_CONTINUES" && tabelogId === "101")
        || (scenario === "TABLECHECK_CONTINUES" && tabelogId === "101");
      if (scenario === "NATIVE_FACT_FOLLOWUP_DELIVERS" && tabelogId === "100") {
        // The source document is consistently insufficient for HARD facts but
        // always exposes both its observed menu continuation and current
        // read-only availability controls.  Phase behavior must come from the
        // production facts→availability flow, never an nth navigation.
        return page(url, [
          `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name, address, geo: sourcePoint })}</script>`,
          `<h1>${name}</h1><p class="rstinfo-table__address">${address}</p><a href="/tokyo/A1304/A130401/100/menu/">Menu and courses</a>`,
          `<select name="party"><option value="2" selected>2</option></select><select name="date"><option value="${date}" selected>${date}</option></select>`,
          '<button class="slot is-available" data-time="19:00">19:00</button>',
        ].join(""), `${name}\n${address}\nDinner information\n予約\n19:00`);
      }
      return page(url, [
        `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name, address, geo: scenario === "TABELOG_NONEMPTY_REGION_RECOVERS" && tabelogId === "199" ? { latitude: 35.75, longitude: 139.80 } : sourcePoint })}</script>`,
        `<h1>${name}</h1><p class="rstinfo-table__address">${address}</p>`,
        unknown ? "" : `<select name="party"><option value="2" selected>2</option></select><select name="date"><option value="${date}" selected>${date}</option></select>`,
        available ? '<button class="slot is-available" data-time="19:00">19:00</button>' : unknown ? "" : '<button class="slot is-unavailable" data-time="19:00">19:00</button>',
      ].join(""), `${name}\n${address}\n${unknown ? "" : "予約\n"}${["F5_PROVISIONAL_DELIVERS", "TABELOG_RETRIEVAL_CATEGORY_DELIVERS", "TABELOG_RESULT_PAGES_CONTINUE", "TABELOG_DELIVERS", "TABELOG_ONE_DETAIL_FAILS", "TABELOG_REOPEN_RETAINS", "TABELOG_CONTINUES", "TABLECHECK_CONTINUES", "TABLECHECK_EARLY_ACTIONS", "NATIVE_PARTIAL", "NATIVE_TRUE_NO_RESULT", "TABELOG_CURRENT_BATCH_DELIVERS", "TABELOG_NONEMPTY_REGION_RECOVERS", "TABELOG_NEUTRAL_REGION_RECOVERS"].includes(scenario) ? "Omakase course\n" : "Dinner course\n"}2 guests\n${date}\n19:00`);
    }
    if (scenario === "NATIVE_FACT_FOLLOWUP_DELIVERS" && parsed.pathname === "/tokyo/A1304/A130401/100/menu/") {
      return page(url, `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: "Native Tabelog 100", address: "Shibuya 100, Tokyo" })}</script><link rel="canonical" href="/tokyo/A1304/A130401/100/"><h1>Native Tabelog 100</h1><p class="rstinfo-table__address">Shibuya 100, Tokyo</p><main>Omakase course</main>`, "Native Tabelog 100\nShibuya 100, Tokyo\nOmakase course");
    }
    if (parsed.hostname === "www.tablecheck.com" && parsed.pathname === "/en/japan/search") {
      // Mock source entrance now requires an observed model-driven document
      // transition; its homepage recommendations alone cannot certify a query.
      if (!parsed.search) return page(url, '<a href="/en/japan/search?service_mode=dining&amp;sort_by=distance&amp;venue_type=restaurant&amp;geo_latitude=35.6619707&amp;geo_longitude=139.703795&amp;geo_distance=1000&amp;auto_geolocate=false">Restaurants in Shibuya</a>', "Public venue search entrance", "TableCheck search");
      if (scenario === "TABLECHECK_UNPARSED") return page(url, '<a href="/en/search">Search</a>', "Search results loading", "TableCheck search");
      if (scenario === "TABLECHECK_DISCOVERY_RECOVERS") {
        const queryFromSourceUrl = parsed.searchParams.get("search_text")?.trim() ?? "";
        if (queryFromSourceUrl) tableCheckDiscoveryExpectedQuery = queryFromSourceUrl;
        const currentValue = tableCheckDiscoveryExpectedQuery;
        const liveValue = tableCheckDiscoveryInputValue;
        if (tableCheckDiscoveryRevealed) return page(url,
          `<input type="search" name="search_text" aria-label="Search venues" value="${currentValue}" data-live-value="${liveValue}"><article><a href="/en/native-omakase-1">Native TableCheck 1</a><span class="cuisine">Japanese</span></article>`,
          "Shibuya: 1 venue found", "Omakase venues in Shibuya");
        return page(url,
          `<input type="search" name="search_text" aria-label="Search venues" value="${currentValue}" data-live-value="${liveValue}"><a href="/en/stale-result">Stale venue</a>${liveValue === currentValue ? '<div class="result-list" aria-busy="true">Loading current search</div>' : ''}${options.guardedQuerySubmit ? '<form><button type="submit">Show public venues</button></form>' : '<button type="button">Show public venues</button>'}`,
          liveValue === currentValue ? "Loading current search" : "Search filters ready", "TableCheck search");
      }
      if (scenario === "TABLECHECK_QUERY_READY") return page(url,
        '<input type="search" name="search_text" aria-label="Search venues" value="omakase"><script>const loading = false;</script><div class="is-hidden" aria-busy="true">Loading old results</div><a href="/en/native-omakase-1">Native TableCheck 1</a>',
        "Shibuya: 1 venue found", "Omakase venues in Shibuya");
      if (scenario === "TABLECHECK_STALE_REJECTS") return page(url,
        '<input type="search" name="search_text" aria-label="Search venues" value="omakase" data-live-value="old-query"><div class="result-list" aria-busy="true">Loading current search</div><a href="/en/native-omakase-1">Old venue</a><p>No venues found</p>',
        "Loading current search\nNo venues found", "TableCheck search");
      // LOCAL_CONSTRUCTION: result titles declare the controlled query scope; a filled input alone is insufficient.
      const links = Array.from({ length: tablecheckCount }, (_, index) => `<article><a href="/en/native-omakase-${index + 1}">Native TableCheck ${index + 1}</a><span class="cuisine">Japanese</span></article>`).join("");
      return page(url, "<h1>Venues in Shibuya</h1>"+links, tablecheckCount ? `Shibuya: ${tablecheckCount} venues found` : "No venues found in Shibuya", "Omakase venues in Shibuya");
    }
    if (scenario === "TABLECHECK_SCOPED_MENU_DELIVERS" && parsed.pathname === "/en/native-omakase-1") {
      const name = "Native TableCheck 1";
      const address = "Shibuya 1, Tokyo";
      return page(url, [
        `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name, address, geo: sourcePoint, acceptsReservations: "https://www.tablecheck.com/en/shops/native-omakase-1/reserve" })}</script>`,
        `<link rel="canonical" href="/en/native-omakase-1"><h1>${name}</h1><p class="address">${address}</p>`,
        `<main>Introduction only. See the public reservation menu for service-specific courses.</main><a href="/en/shops/native-omakase-1/reserve${options.bareReserveLink ? "" : `?start_date=${date}&amp;pax=2`}">Reserve</a>`,
      ].join(""), `${name}\n${address}\nIntroduction only`);
    }
    if (scenario === "TABLECHECK_SCOPED_MENU_DELIVERS" && parsed.pathname === "/en/shops/native-omakase-1/reserve") {
      const selected = tableCheckScopedCategory === "sushi";
      const result = selected && tableCheckScopedResultReady
        // Synthetic-only result contract: the real source probe observed the
        // request fields and an unclassified response, never this positive slot.
        ? `<div data-testid="Venue Availability"><a href="https://www.tablecheck.com/en/shops/native-omakase-1/reserve?start_date=${date}&amp;num_people=2&amp;start_time=19:00&amp;service_category=sushi">19:00</a></div>`
        : selected ? '<div data-testid="Venue Availability" aria-busy="true">Loading current availability</div>' : '<div data-testid="Venue Availability" data-availability-state="pending">Choose a service category</div>';
      return page(url, [
        `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: "Native TableCheck 1", address: "Shibuya 1, Tokyo", geo: sourcePoint })}</script>`,
        '<h1>Native TableCheck 1</h1><p class="address">Shibuya 1, Tokyo</p>',
        `<form id="reserve" class="simple_form form-horizontal reserveform" method="post"><input name="reservation[start_date]" value="${date}"><select name="reservation[num_people_adult]"><option value="2" selected>2</option></select><input id="service-sushi" class="radio_buttons optional" type="radio" value="sushi" name="reservation[service_category]"${selected ? " checked" : ""}><label for="service-sushi">Sushi</label><input id="service-bar" class="radio_buttons optional" type="radio" value="bar" name="reservation[service_category]"${tableCheckScopedCategory === "bar" ? " checked" : ""}><label for="service-bar">Bar</label>${result}</form>`,
        '<article class="menu-item"><p>Sushi omakase course</p><div class="menu-item-data" data-service-categories="[&quot;sushi&quot;]"></div></article><article class="menu-item"><p>Bar snacks</p><div class="menu-item-data" data-service-categories="[&quot;bar&quot;]"></div></article>',
      ].join(""), `Native TableCheck 1\nShibuya 1, Tokyo\n${selected ? "Sushi selected\n" : ""}Sushi omakase course\nBar snacks\n${selected && !tableCheckScopedResultReady ? "Loading current availability" : result.includes("19:00") ? "19:00" : "Choose a service category"}`);
    }
    const tablecheckId = parsed.pathname.match(/^\/en\/native-omakase-(\d+)$/)?.[1];
    if (tablecheckId) {
      const name = `Native TableCheck ${tablecheckId}`;
      const address = `Shibuya ${tablecheckId}, Tokyo`;
      const available = scenario === "F5_EDGE_WITH_PRIOR" || scenario === "F5_EDGE_NO_ALTERNATE" || scenario === "F5_NO_ALTERNATE" || scenario === "F5_SECOND_OUTSIDE" || scenario === "TABLECHECK_RECOVERS" || scenario === "TABLECHECK_EARLY_ACTIONS" || scenario === "TABLECHECK_DISCOVERY_RECOVERS" || scenario === "TABLECHECK_QUERY_READY" || (scenario === "TABLECHECK_CURRENT_BATCH_DELIVERS" && tablecheckId === "1") || (scenario === "TABLECHECK_CONTINUES" && tablecheckId === "2");
      const availabilityWidget = !available
        ? `<div data-testid="Venue Availability" data-selected-date="${date}" data-pax="2"></div><section data-availability-state="empty" data-date="${date}" data-pax="2"></section>`
        : !tableCheckAvailabilityRevealed.has(tablecheckId)
        ? `<div data-testid="Venue Availability"><button type="button" data-praxis-read-only="true">Show availability${options.availabilityRevealSteps ? ` ${availabilityClicks.get(tablecheckId) ?? 0}` : ""}</button></div>`
        : `<div data-testid="Venue Availability" data-selected-date="${date}" data-pax="2"><form><input name="reservation[start_date]" value="${date}"><select name="reservation[num_people_adult]"><option value="2" selected>2</option></select><a href="https://www.tablecheck.com/en/shops/native-omakase-${tablecheckId}/reserve?start_date=${date}&amp;num_people=2&amp;start_time=19:00">19:00</a></form></div>`;
      return page(url, [
        `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name, address, geo: sourcePoint })}</script>`,
        `<link rel="canonical" href="${url}"><h1>${name}</h1><p class="address">${address}</p>`,
        availabilityWidget,
      ].join(""), `${name}\n${address}\n${scenario.startsWith("F5_EDGE_")?"Dinner course":"Omakase course"}\n2 guests\n${date}\n19:00`);
    }
    throw new Error(`Unconfigured public source page: ${url}`);
  };
  let reopenFailureInjected = false;
  const lookup = (url: string): BrowserSnapshot => {
    const region = options.regionalFixture;
    if (!region) return fixtureLookup(url);
    const snapshot = fixtureLookup(url.replaceAll("/"+region.region+"/","/tokyo/"));
    // Translate only the fixed source transport; the production Guard receives the regional URL.
    const translate = (value:string) => value.replaceAll("/tokyo/","/"+region.region+"/")
      .replaceAll(/Shibuya (\d+), Tokyo/g, (_, id:string)=>region.address+id)
      .replaceAll("Shibuya",region.city).replaceAll("Tokyo",region.city)
      .replaceAll(String(center.latitude),String(region.point.latitude)).replaceAll(String(center.longitude),String(region.point.longitude));
    return {...snapshot,url:translate(snapshot.url),html:translate(snapshot.html),title:translate(snapshot.title),text:translate(snapshot.text)};
  };
  const runtime: BrowserRuntime = { ...(options.guardedReadBoundary ? { readNetworkBoundaryCapability: "ISOLATED_CONTEXT" as const } : {}), openSession: async (input) => {
    const sessionId = (sessionsOpened?.length ?? 0) + 1;
    if (scenario === "TABELOG_REOPEN_RETAINS" && sessionId === 2 && !reopenFailureInjected) {
      reopenFailureInjected = true;
      throw Object.assign(new Error("Replacement session unavailable"), { code: "BROWSER_RUNTIME_FAILED" });
    }
    let networkGuard: PlaywrightReadNetworkGuard | undefined;
    let admitDocument: ((url: string) => Promise<void>) | undefined;
    if (options.guardedReadBoundary) {
      if (!input.networkPolicy) throw new Error("Guarded native Fixture requires the production composition's source-owned network policy");
      networkGuard = new PlaywrightReadNetworkGuard(input.networkPolicy);
      let handle: (route: Route) => Promise<void> = async () => { throw new Error("Guard route not installed"); };
      // Replace transport only: admission uses the identical production Guard.
      // Replay mode falls through to the fixed page lookup, never route.fetch.
      // CDP is a fixed transport port here; only real Chromium fixtures prove
      // redirect interception, not this source-model composition.
      const fixturePage = {};
      await networkGuard.install({ route: async (_pattern: string, handler: typeof handle) => { handle = handler; },
        pages: () => [fixturePage], newCDPSession: async () => ({ on: () => {}, send: async (method: string) => method === "Page.getFrameTree" ? {frameTree:{frame:{id:"fixture-root"}}} : ({}) }),
        routeWebSocket: async () => {} } as unknown as BrowserContext, { replay: true });
      const guard = networkGuard;
      admitDocument = async url => {
        let admitted = false;
        await handle({ request: () => ({ frame: () => ({ page: () => fixturePage }), url: () => url, method: () => "GET", resourceType: () => "document" }),
          abort: async () => {}, fallback: async () => { admitted = true; },
          fetch: async () => { throw new Error("Offline native Fixture cannot access network"); },
        } as unknown as Route);
        options.networkRequests?.push(guard.snapshotRequests().at(-1)!);
        if (!admitted) throw new Error("Document rejected by production read network Guard");
      };
    }
    sessionsOpened?.push(sessionId);
    return new NativeFixtureSession(lookup, navigations, sessionId, navigationSessionIds, closedSessionIds,
      (url) => {
        if (scenario === "TABELOG_RESULT_PAGES_CONTINUE" && new URL(url).pathname.endsWith("/sushi/2/")) {
          tabelogSecondPageRevealed = true;
          return;
        }
        if (scenario === "TABLECHECK_DISCOVERY_RECOVERS" && new URL(url).pathname === "/en/japan/search" && tableCheckDiscoveryExpectedQuery !== "" && tableCheckDiscoveryInputValue === tableCheckDiscoveryExpectedQuery) {
          tableCheckDiscoveryRevealed = true;
          return;
        }
        const id = new URL(url).pathname.match(/^\/en\/native-omakase-(\d+)$/)?.[1];
        if (id) { availabilityClicks.set(id, (availabilityClicks.get(id) ?? 0) + 1);
          if (availabilityClicks.get(id)! >= (id === "1" ? options.availabilityRevealSteps ?? 1 : 1)) tableCheckAvailabilityRevealed.add(id); }
      },
      scenario === "TABLECHECK_DISCOVERY_RECOVERS" ? (value) => { tableCheckDiscoveryInputValue = value; } : undefined,
      scenario === "TABLECHECK_SCOPED_MENU_DELIVERS" ? (url, value, checked) => {
        if (new URL(url).pathname === "/en/shops/native-omakase-1/reserve" && checked) {
          tableCheckScopedCategory = value;
          tableCheckScopedResultReady = false;
        }
      } : undefined,
      scenario === "TABLECHECK_SCOPED_MENU_DELIVERS" ? (url) => {
        if (new URL(url).pathname !== "/en/shops/native-omakase-1/reserve" || tableCheckScopedCategory !== "sushi" || tableCheckScopedResultReady) return false;
        tableCheckScopedResultReady = true;
        return true;
      } : undefined,
      networkGuard, admitDocument);
  } };
  return runtime;
}

/**
 * A wholly intercepted, local Chromium page used only to prove that the
 * Tabelog adapter can operate a native-detail page whose query starts
 * unresolved.  It deliberately has one provider-shaped outlet and exposes no
 * real network path or booking submission.
 */
export function dynamicTabelogSourcePages(options: { result?: "AVAILABLE" | "UNAVAILABLE"; memberLoaderAfterDateMs?: number } = {}): BrowserRuntime {
  const detailUrl = "https://tabelog.com/en/tokyo/A1304/A130401/100/";
  const vacancyPath = "/en/booking/calendar/find_vacancy/";
  const result = options.result ?? "AVAILABLE";
  const memberLoaderAfterDateMs = options.memberLoaderAfterDateMs ?? 0;
  const detailHtml = `<title>Native Dynamic Tabelog 100</title>
    <script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: "Native Dynamic Tabelog 100", address: "Shibuya 100, Tokyo", geo: center })}</script>
    <h1 class="rstinfo-table__name">Native Dynamic Tabelog 100</h1><p class="rstinfo-table__address">Shibuya 100, Tokyo</p>
    <div class="course menu">Omakase course</div><p>Reserve Guests</p>
    <div class="p-booking-calendar"><table class="p-booking-calendar__calendar"><caption><em>Aug 2026</em></caption><tbody><tr>
      <td><p aria-current="date" class="js-calendar-day-target is-selectable is-current" data-year="2026" data-month="8" data-day="18" onclick="pickDate(this)"><span class="p-booking-calendar__day-num">18</span></p></td>
      <td><p class="js-calendar-day-target is-selectable" data-year="2026" data-month="8" data-day="19" onclick="pickDate(this)"><span class="p-booking-calendar__day-num">19</span></p></td>
    </tr></tbody></table>
    <div role="group" aria-label="Guests" class="js-select-member"><button type="button" aria-pressed="true" class="p-booking-calendar__people-button js-people-button is-active" onclick="pickGuests(this)">1</button>
    <button type="button" aria-pressed="false" class="p-booking-calendar__people-button js-people-button" onclick="pickGuests(this)">2</button></div>
    <input class="js-people-hidden-value" type="hidden" value="1"><div id="availability"></div></div>
    <script>
      const fixtureResult='${result}'; let selectedDate='2026-08-18'; let selectedGuests=1;
      function guestButton(value,active){const button=document.createElement('button');button.type='button';button.classList.add('p-booking-calendar__people-button','js-'+'people-button');if(active)button.classList.add('is-'+'active');button.setAttribute('aria-pressed',String(active));button.textContent=String(value);button.onclick=()=>pickGuests(button);return button}
      function renderGuests(active){document.querySelector('.js-select-member').replaceChildren(guestButton(1,active===1),guestButton(2,active===2))}
      function refresh(){ if(selectedDate!=='2026-08-19'||selectedGuests!==2)return;
        fetch('${vacancyPath}?rst_id=100&svd='+selectedDate.replaceAll('-','')+'&svps='+selectedGuests).then(r=>r.json()).then(()=>{
          const button=document.createElement('button');button.classList.add('slot',fixtureResult==='AVAILABLE'?'is-'+'available':'is-'+'unavailable');button.dataset.time='19:00';button.textContent='19:00';document.querySelector('#availability').replaceChildren(button);
        }); }
      function pickDate(node){document.querySelector('.js-calendar-day-target.is-current').removeAttribute('aria-current');document.querySelector('.js-calendar-day-target.is-current').classList.remove('is-current');node.classList.add('is-current');node.setAttribute('aria-current','date');selectedDate='2026-08-'+node.dataset.day;
        if(${memberLoaderAfterDateMs}>0&&selectedDate==='2026-08-19'){selectedGuests=2;document.querySelector('.js-people-hidden-value').value='2';const member=document.querySelector('.js-select-member');const loader=document.createElement('i');loader.className='js-'+'select-loader';member.replaceChildren(loader);setTimeout(()=>{renderGuests(2);refresh()},${memberLoaderAfterDateMs});return}refresh();}
      function pickGuests(node){document.querySelector('.js-people-button.is-active').setAttribute('aria-pressed','false');document.querySelector('.js-people-button.is-active').classList.remove('is-active');node.classList.add('is-active');node.setAttribute('aria-pressed','true');selectedGuests=Number(node.textContent);document.querySelector('.js-people-hidden-value').value=String(selectedGuests);refresh();}
    </script>`;
  const responseBody={base_date:{year:2026,month:8,day:19},members:2,selection:{0:{time:result==="AVAILABLE"?"19:00":"21:00",url:result==="AVAILABLE"?"/en/booking/form_course/new?rcd=100&member=2&visit_date=20260819&visit_time=1900":"/en/booking/form_course/new?rcd=100&member=2&visit_date=20260819&visit_time=2100"}}};
  const sourcePages={
    [detailUrl]:detailHtml,
    "https://tabelog.com/en/":'<a href="https://tabelog.com/en/tokyo/A1303/A130301/rstLst/?sw=omakase">Shibuya</a>',
    "https://tabelog.com/en/tokyo/A1303/A130301/rstLst/?sw=omakase":`<h1>Restaurants in Shibuya</h1><a href="${detailUrl}">Native Dynamic Tabelog 100</a>`,
    "https://www.tablecheck.com/en/japan/search":"<title>TableCheck search</title><main>0 venues found</main>",
    ["https://tabelog.com"+vacancyPath+"?rst_id=100&svd=20260819&svps=2"]:JSON.stringify(responseBody),
  };
  const raw=new LocalPlaywrightChromium();
  return {readNetworkBoundaryCapability:"ISOLATED_CONTEXT",async openSession(input){
    const directory=await mkdtemp(join(tmpdir(),"native-dynamic-")),har=join(directory,"source.har");
    await writeFile(har,replayHarPages(sourcePages));
    try{
      const session=await raw.openSession({...input,networkPolicy:input.networkPolicy??discoveryPackNetworkPolicy([tabelogDiscoveryPack,tableCheckDiscoveryPack]),replayHarPath:har});
      const close=session.close.bind(session);session.close=async()=>{try{await close();}finally{await rm(directory,{recursive:true,force:true});}};
      return session;
    }catch(error){await rm(directory,{recursive:true,force:true});throw error;}
  }};
}
