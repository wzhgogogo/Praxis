import { BrowserRuntimeError } from "../../infrastructure/browser/browser-runtime-errors.js";
import type { ModelGateway } from "../../core/model/contracts.js";
import { readQuotedRestaurantSourceFacts, quotedRestaurantSourceEvidence, type QuotedRestaurantSourceFacts } from "./model-source-facts.js";
import { bindRestaurantFactSourceRoles, createRestaurantFactSourceDocument, type RestaurantFactPageObserver } from "./fact-source-document.js";
import type { BrowserReadLimits } from "../../infrastructure/browser/browser-task-executor.js";
import { createHash } from "node:crypto";
import { load } from "cheerio";
import { sameCompleteOutletAddress } from "../restaurant-availability/outlet-identity.js";
import { reviewStatementIndices } from "./page-review-sections.js";

import type { RestaurantCandidateFactPort } from "../../application/restaurant-execution-router.js";
import {
  groundRestaurantWebsiteFacts,
  type UntrustedRestaurantWebsiteObservation,
} from "../../domains/restaurant/read-grounding.js";
import type {
  RestaurantCandidate,
  RestaurantCandidateFactRead,
  RestaurantCandidateFactRequest,
} from "../../domains/restaurant/contracts.js";
import { BrowserTaskExecutor, type BrowserExecutionBudget, type BrowserExecutionDiagnostic } from "../../infrastructure/browser/browser-task-executor.js";
import type { BrowserReadNetworkPolicy, BrowserRuntime, BrowserSnapshot } from "../../infrastructure/browser/browser-runtime.js";
import type { BrowserReadActionDecisionPort } from "../../infrastructure/browser/browser-action-decision.js";
import type { RestaurantFactJudgmentPort } from "./model-fact-judgment.js";

function normalized(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu, "").trim();
}

/**
 * Website and Google addresses can differ only in punctuation or ordering.
 * A name alone never identifies an outlet through this address path; absent or
 * contradictory address components still fail closed.
 */
function addressMatches(candidateAddress: string, observedAddress: string): boolean {
  const expected = normalized(candidateAddress); const observed = normalized(observedAddress);
  if (!expected || !observed) return false;
  if (expected.includes(observed) || observed.includes(expected)) return true;
  const expectedNumbers = candidateAddress.normalize("NFKC").match(/\d+/gu) ?? [];
  const observedNumbers = observedAddress.normalize("NFKC").match(/\d+/gu) ?? [];
  if (!expectedNumbers.length || expectedNumbers.length !== observedNumbers.length || !expectedNumbers.every((value, index) => value === observedNumbers[index])) return false;
  // A shared street number is never sufficient outlet identity: branches in
  // different cities commonly reuse it.  For reordered/translated addresses,
  // retain at least the available non-numeric locality tokens as well.  This
  // deliberately accepts punctuation/order variation but rejects a visibly
  // different city or district.
  const tokens = (value: string) => [...value.normalize("NFKC").toLocaleLowerCase("en-US").matchAll(/[\p{L}]{2,}/gu)].map((match) => match[0]!);
  const expectedTokens = [...new Set(tokens(candidateAddress))];
  const observedTokens = new Set(tokens(observedAddress));
  const requiredSharedTokens = Math.min(2, expectedTokens.length, observedTokens.size);
  return requiredSharedTokens > 0 && expectedTokens.filter((token) => observedTokens.has(token)).length >= requiredSharedTokens;
}

function safeWebsiteUrl(value: string | undefined): URL | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined;
    url.search = "";
    url.hash = "";
    return url;
  } catch {
    return undefined;
  }
}

/** Only connection/TLS establishment failure permits the authoritative HTTP
 * URL. An HTTP response, Guard rejection, elapsed deadline or partial body does not. */
function secureConnectionError(error:unknown):boolean {
  const seen=new Set<unknown>();
  for(let item=error;item&&typeof item==="object"&&!seen.has(item);){
    seen.add(item);const e=item as {message?:unknown;code?:unknown;cause?:unknown};
    if(typeof e.code==="string"&&/^(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|CERT_HAS_EXPIRED|DEPTH_ZERO_SELF_SIGNED_CERT|ERR_TLS_CERT_ALTNAME_INVALID|ERR_SSL_[A-Z_]+)$/.test(e.code))return true;
    if(typeof e.message==="string"&&/net::ERR_(?:CONNECTION_REFUSED|NAME_NOT_RESOLVED|CERT_[A-Z_]+|SSL_[A-Z_]+)\b/.test(e.message))return true;
    // Playwright route.fetch preserves this OpenSSL handshake failure as text,
    // rather than an Error.code (verified with the local HTTP-only receiver).
    if(typeof e.message==="string"&&/\bEPROTO\b.*:SSL routines:[^:]+:wrong version number:/.test(e.message))return true;
    item=e.cause;
  }
  return false;
}

function secureConnectionFailed(error:unknown,attempted:URL):boolean {
  if(secureConnectionError(error))return true;
  // Node-forwarded TLS failures surface to Chromium as ERR_FAILED. Attribute
  // only the failed main-document GET for this exact attempted origin/path;
  // an unrelated resource failure or Guard denial cannot authorize fallback.
  return error instanceof BrowserRuntimeError&&Boolean(error.networkFailures?.some(row=>row.outcome==="FAILED"&&row.method==="GET"&&row.resourceType==="document"
    &&row.origin===attempted.origin&&row.pathname===attempted.pathname&&secureConnectionError(row.error)));
}

function recordsFromJsonLd(html: string): Record<string, unknown>[] {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const values: unknown[] = [];
  for (const script of scripts) {
    try { values.push(JSON.parse(script[1] ?? "")); } catch { /* malformed source data is unknown */ }
  }
  const flatten = (value: unknown): Record<string, unknown>[] => {
    if (Array.isArray(value)) return value.flatMap(flatten);
    if (!value || typeof value !== "object") return [];
    const record = value as Record<string, unknown>;
    return [record, ...flatten(record["@graph"])];
  };
  return values.flatMap(flatten);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(strings) : typeof value === "string" && value.trim() ? [value.trim()] : [];
}

function typeNames(record: Record<string, unknown>): string[] {
  return strings(record["@type"]).map((value) => value.toLocaleLowerCase("en-US"));
}

function structuredAddress(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const values = ["streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"]
    .flatMap((key) => strings(record[key]));
  return values.length ? values.join(" ") : undefined;
}

function hoursFromSpecification(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap((spec) => {
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) return [];
    const record = spec as Record<string, unknown>;
    // Schema.org permits HH:mm and HH:mm:ss.  Strip seconds only; stripping
    // every final :NN silently turns 09:30 into 09:00.
    const opens = strings(record.opens)[0]?.replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1");
    const closes = strings(record.closes)[0]?.replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1");
    const days = strings(record.dayOfWeek).map((day) => day.replace(/^https?:\/\/schema\.org\//i, ""));
    return opens && closes && days.length ? days.map((day) => `${day}: ${opens} - ${closes}`) : [];
  });
}

export function candidateStructuredObservation(
  candidate: RestaurantCandidate,
  sourceUrl: string,
  observedAt: string,
  html: string,
): UntrustedRestaurantWebsiteObservation | undefined {
  const candidateName = normalized(candidate.restaurant.outletName);
  const candidateAddress = normalized(candidate.restaurant.address);
  const record = recordsFromJsonLd(html).find((item) => {
    const kinds = typeNames(item);
    if (!kinds.some((kind) => kind === "restaurant" || kind === "cafeorcoffeeshop" || kind === "foodestablishment")) return false;
    const name = strings(item.name)[0];
    const address = structuredAddress(item.address);
    return name !== undefined && address !== undefined && normalized(name) === candidateName && addressMatches(candidate.restaurant.address, address);
  });
  if (!record) return undefined;
  return {
    candidateId: candidate.restaurant.id,
    sourceUrl,
    observedAt,
    entityMatch: { confidence: "HIGH", matchedBy: ["STRUCTURED_WEBSITE_NAME_AND_ADDRESS"] },
    restaurantTypeFacts: strings(record.servesCuisine),
    sourceFieldQuotes: strings(record.servesCuisine).map(quote => ({ field: "CATEGORY", quote, sourceUrl })),
    regularOpeningHours: [...strings(record.openingHours), ...hoursFromSpecification(record.openingHoursSpecification)],
  };
}

/**
 * A public page can expose facts without JSON-LD.  This parser remains narrow:
 * it first proves the candidate through visible name/address or one matching
 * public phone on the Google-listed origin, then accepts source-labelled facts.
 * The browser model may navigate observed pages but never supplies these facts.
 */
function normalizePhone(value: string): string {
  return value.replace(/[^0-9]/g, "").replace(/^81/, "0");
}

function sourcePhones(text: string, html: string): Set<string> {
  const telephoneLinks = [...html.matchAll(/<a\b[^>]*\bhref=["']tel:(?:\/\/)?([+0-9()ー\s-]+)["'][^>]*>/giu)].map(match => match[1]!);
  return new Set([...(text.match(/(?:\+81[- ]?|0)\d{1,4}[-ー ]\d{1,4}[-ー ]\d{3,4}\b/g) ?? []), ...telephoneLinks].map(normalizePhone));
}

function exactSourcePhone(candidate: RestaurantCandidate, text: string, html: string): boolean {
  const expected = normalizePhone(candidate.restaurant.sourceIds.phone ?? "");
  const phones = sourcePhones(text, html);
  return expected.length >= 10 && phones.size === 1 && phones.has(expected);
}

/** Multiple numbers invalidate whole-page attribution. Retain a rendered,
 * contiguous outlet block only with its own phone AND complete address.
 * Never deliver a fragment to the whole-page question reader. */
function outletSection(candidate: RestaurantCandidate, snapshot: BrowserSnapshot): BrowserSnapshot | undefined {
  const $ = load(snapshot.visibleHtml ?? snapshot.html);
  $("script,style,template,noscript,header,footer,nav,aside,[hidden],[aria-hidden=true]").remove();
  const compact = (value: string) => value.replace(/\s+/gu, "");
  const lines = snapshot.text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const reviews = reviewStatementIndices(snapshot, true);
  const sections = "article,section,address,li";
  for (const node of $(sections).toArray()) {
    // A sibling outlet need not publish a phone. Never attribute a parent
    // block using identity fields from one of its nested outlet sections.
    if ($(node).find(sections).length) continue;
    const html = $.html(node);
    const blockNode = $(node).clone();
    blockNode.find("br").replaceWith("\n");
    const prose = blockNode.text();
    if (!exactSourcePhone(candidate, prose, html)) continue;
    const block = compact(prose);
    const start = lines.findIndex(line => block.startsWith(compact(line)));
    if (start < 0) continue;
    let offset = 0;
    let end = start;
    while (end < lines.length && !reviews.has(end)) {
      const line = compact(lines[end]!);
      const position = block.indexOf(line, offset);
      if (position < 0) break;
      offset = position + line.length;
      end++;
    }
    if (offset !== block.length) continue;
    const section = lines.slice(start, end);
    const text = section.join("\n");
    if (!exactSourcePhone(candidate, text, "")) continue;
    const addresses = section.flatMap((line, index) => {
      if (sourcePhones(line, "").size || !/\d+\s*(?:丁目|[-−])\s*\d+\s*(?:番|[-−])\s*\d+/u.test(line.normalize("NFKC"))) return [];
      const previous = section[index-1] ?? "";
      return [/^〒?\s*\d{3}-\d{4}$/u.test(previous) ? previous + " " + line : line];
    });
    if (addresses.length !== 1 || !sameCompleteOutletAddress(candidate.restaurant.address, addresses[0])) continue;
    return { url: snapshot.url, title: snapshot.title, text, html, visibleHtml: html };
  }
  return undefined;
}

export function candidateVisibleObservation(
  candidate: RestaurantCandidate,
  sourceUrl: string,
  observedAt: string,
  visibleText: string,
  html = "",
  options: { allowExactSourcePhone?: boolean } = {},
): UntrustedRestaurantWebsiteObservation | undefined {
  const text = visibleText.replace(/\s+/gu, " ").trim();
  const normalizedText = normalized(text);
  const candidateName = normalized(candidate.restaurant.outletName);
  const candidateAddress = normalized(candidate.restaurant.address);
  const matchedPhone = options.allowExactSourcePhone !== false && exactSourcePhone(candidate, visibleText, html);
  if (!matchedPhone && (!candidateName || !candidateAddress || !normalizedText.includes(candidateName) || !addressMatches(candidate.restaurant.address, text))) return undefined;
  const lines = visibleText.split(/\r?\n/).map((line) => line.replace(/\s+/gu, " ").trim()).filter(Boolean);
  const restaurantTypeFacts = [
    ...(/\b(?:cafe|coffee\s*shop|restaurant|bistro|bakery)\b/iu.test(text) ? [text.match(/\b(?:cafe|coffee\s*shop|restaurant|bistro|bakery)\b/iu)?.[0] ?? ""] : []),
    ...lines.filter((line) => /(?:cuisine|料理|cafe|coffee|restaurant)/iu.test(line)).slice(0, 3),
  ].filter(Boolean);
  const sourceDocument = bindRestaurantFactSourceRoles(createRestaurantFactSourceDocument(candidate.restaurant.id, "visible-source-roles", visibleText), { text: visibleText, html }, [candidate.restaurant.outletName]);
  const fieldQuotes = sourceDocument.statements.filter(statement => restaurantTypeFacts.some(type => statement.text.toLowerCase().includes(type.toLowerCase())))
    .map(statement => ({ field: sourceDocument.statementSourceFields![statement.id]!, quote: statement.text, sourceUrl }));
  const regularOpeningHours = lines.filter((line) =>
    /(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/iu.test(line) && /\b\d{1,2}:\d{2}/u.test(line),
  ).slice(0, 7);
  const publicCommercialTerms = labelledPublicCommercialTerms(lines, html, sourceUrl);
  return {
    candidateId: candidate.restaurant.id,
    sourceUrl,
    observedAt,
    entityMatch: { confidence: "HIGH", matchedBy: [matchedPhone ? "GOOGLE_LISTED_WEBSITE_EXACT_PHONE" : "VISIBLE_WEBSITE_NAME_AND_ADDRESS_COMPONENTS"] },
    ...(restaurantTypeFacts.length ? { restaurantTypeFacts } : {}),
    ...(fieldQuotes.length ? { sourceFieldQuotes: fieldQuotes } : {}),
    ...(regularOpeningHours.length ? { regularOpeningHours } : {}),
    ...(publicCommercialTerms ? { publicCommercialTerms } : {}),
  };
}

// Scalar claims require one complete labelled line, with no competing amount or
// package. More complex menus need scoped evidence; they stay unknown here.
function labelledPublicCommercialTerms(lines: string[], html: string, sourceUrl: string): NonNullable<UntrustedRestaurantWebsiteObservation["publicCommercialTerms"]> | undefined {
  const terms: NonNullable<UntrustedRestaurantWebsiteObservation["publicCommercialTerms"]> = {};
  const courseLines = lines.filter(line => /(?:course|package|menu)\s+(?:price|fee)|コース料金/iu.test(line));
  const roomLines = lines.filter(line => /(?:private\s*room|room)\s+minimum|個室.*(?:最低|ミニマム)/iu.test(line));
  const amount = "(?:¥|￥|JPY\\s*)\\s*([0-9][0-9,]*)";
  if (courseLines.length === 1) {
    const match = courseLines[0]!.match(new RegExp("^(?:(?:course|package|menu)\\s+(?:price|fee)|コース料金)\\s*[:：]\\s*" + amount + "(?:\\s*\\((tax included|tax excluded|税込|税別)\\))?\\s*[.]?$", "iu"));
    const price = match ? Number(match[1]!.replaceAll(",", "")) : NaN;
    if (Number.isSafeInteger(price) && price >= 0) {
      terms.coursePriceYen = price;
      terms.coursePriceTax = /^(?:tax included|税込)$/iu.test(match?.[2] ?? "") ? "INCLUDED"
        : /^(?:tax excluded|税別)$/iu.test(match?.[2] ?? "") ? "EXCLUDED" : "UNSPECIFIED";
    }
  }
  if (roomLines.length === 1) {
    const match = roomLines[0]!.match(new RegExp("^(?:(?:private\\s*room|room)\\s+minimum(?:\\s+spend)?|個室最低利用料金)\\s*[:：]\\s*" + amount + "\\s*[.]?$", "iu"));
    const price = match ? Number(match[1]!.replaceAll(",", "")) : NaN;
    if (Number.isSafeInteger(price) && price >= 0) terms.privateRoomMinimumYen = price;
  }
  // Semantic definition lists keep multi-line rules together, rather than
  // assuming every website prints a colon on one line.
  const plain = (value: string) => value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const definitions = [...html.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)]
    .map(match => ({ label: plain(match[1]!), value: plain(match[2]!) }))
    .filter(item => item.value.length > 0 && item.value.length <= 1600 && lines.join(" ").includes(item.value));
  const cancellationDefinitions = definitions.filter(item => /^(?:cancellation(?: policy)?|キャンセル(?:規定|ポリシー)?)$/iu.test(item.label));
  if (cancellationDefinitions.length === 1) terms.cancellationTerms = `${cancellationDefinitions[0]!.label}: ${cancellationDefinitions[0]!.value}`;
  const cancellations = lines.filter(line => /^(?:cancellation(?: policy)?|キャンセル(?:規定|ポリシー)?)\s*[:：]\s*\S/iu.test(line));
  const noShows = lines.filter(line => /^(?:no[ -]?show|無断キャンセル)\s*[:：]\s*\S/iu.test(line));
  if (cancellations.length === 1) terms.cancellationTerms = cancellations[0]!;
  if (noShows.length === 1) terms.noShowTerms = noShows[0]!;
  return Object.keys(terms).length ? terms : undefined;
}

function mergeObservations(
  structured: UntrustedRestaurantWebsiteObservation | undefined,
  visible: UntrustedRestaurantWebsiteObservation | undefined,
): UntrustedRestaurantWebsiteObservation | undefined {
  if (!structured) return visible;
  if (!visible) return structured;
  const publicCommercialTerms = structured.publicCommercialTerms || visible.publicCommercialTerms
    ? { ...structured.publicCommercialTerms, ...visible.publicCommercialTerms }
    : undefined;
  return {
    ...structured,
    restaurantTypeFacts: [...new Set([...(structured.restaurantTypeFacts ?? []), ...(visible.restaurantTypeFacts ?? [])])],
    sourceFieldQuotes: [...structured.sourceFieldQuotes ?? [], ...visible.sourceFieldQuotes ?? []],
    regularOpeningHours: [...new Set([...(structured.regularOpeningHours ?? []), ...(visible.regularOpeningHours ?? [])])],
    ...(publicCommercialTerms ? { publicCommercialTerms } : {}),
  };
}

export function requestedCommercialFields(intent: RestaurantCandidateFactRequest["intent"]): Array<keyof NonNullable<UntrustedRestaurantWebsiteObservation["publicCommercialTerms"]>> {
  const text = [intent.target?.query ?? "", ...intent.criteria.map(criterion => criterion.text)].join("\n");
  const fields: Array<keyof NonNullable<UntrustedRestaurantWebsiteObservation["publicCommercialTerms"]>> = [];
  if (/cancellation|キャンセル|取消/iu.test(text)) fields.push("cancellationTerms");
  if (/no[ -]?show|無断|爽约/iu.test(text)) fields.push("noShowTerms");
  if (/(?:course|package|menu).*(?:price|fee)|套餐.*(?:价|費|费)|コース料金/iu.test(text)) fields.push("coursePriceYen");
  if (/(?:private room|個室|包间).*(?:minimum|最低|低消)/iu.test(text)) fields.push("privateRoomMinimumYen");
  return fields;
}

function normalizedCriterion(value: string): string {
  return value.trim().toLocaleLowerCase("en-US");
}

/** A cited judgment, rather than page keyword extraction, ends a HARD inquiry. */
function hardFactsResolved(
  intent: RestaurantCandidateFactRequest["intent"],
  evidence: readonly RestaurantCandidateFactRead["evidence"][number][],
): boolean {
  const values = (key: string) => evidence.flatMap((item) => Array.isArray(item.claims[key])
    && item.claims[key].every((value) => typeof value === "string") ? item.claims[key] as string[] : []);
  const positive = new Set(values("verifiedHardCriteria").map(normalizedCriterion));
  const verifiedNegative = new Set(values("verifiedNegativeCriteria").map(normalizedCriterion));
  const conflicts = new Set(values("violatedNegativeCriteria").map(normalizedCriterion));
  const categoryUnknown = new Set(values("categoryUnknownNegativeCriteria").map(normalizedCriterion));
  return intent.criteria.filter((criterion) => criterion.strength === "HARD").every((criterion) => criterion.polarity === "POSITIVE"
    ? positive.has(normalizedCriterion(criterion.text))
    : verifiedNegative.has(normalizedCriterion(criterion.text)) || conflicts.has(normalizedCriterion(criterion.text)) || categoryUnknown.has(normalizedCriterion(criterion.text)));
}

function hasConfirmedNegativeConflict(intent: RestaurantCandidateFactRequest["intent"], evidence: readonly RestaurantCandidateFactRead["evidence"][number][]): boolean {
  const excluded = new Set(intent.criteria.filter((criterion) => criterion.strength === "HARD" && criterion.polarity === "NEGATIVE")
    .map((criterion) => normalizedCriterion(criterion.text)));
  return evidence.some((item) => Array.isArray(item.claims.violatedNegativeCriteria)
    && item.claims.violatedNegativeCriteria.some((value) => typeof value === "string" && excluded.has(normalizedCriterion(value))));
}

/** Source fields and cited HARD judgments both have to be current before the reader may finish. */
function requestedFactsResolved(
  request: RestaurantCandidateFactRequest,
  sourceEvidence: readonly RestaurantCandidateFactRead["evidence"][number][],
  judgedEvidence: readonly RestaurantCandidateFactRead["evidence"][number][],
): boolean {
  const facts = sourceEvidence.filter(item => item.kind === "RESTAURANT_FACT");
  const hasClaim = (key: string) => facts.some(item => item.claims[key] !== undefined);
  const needsHours = request.intent.target?.goal === "RECOMMENDATION" && request.intent.date !== undefined && request.intent.timeWindow !== undefined;
  const commercialReady = requestedCommercialFields(request.intent).every(field => hasClaim(field)
    || field === "coursePriceYen" && facts.some(item => Array.isArray(item.claims.listedCourseDetails) && item.claims.listedCourseDetails.length > 0));
  return hardFactsResolved(request.intent, judgedEvidence)
    && commercialReady
    && (!needsHours || facts.some(item => item.claims.openingHoursMatch === true));
}

/**
 * Bounded generic browser investigation of a Google-listed candidate website.
 * JSON-LD is fast-path evidence, while visible, candidate-bound public facts
 * are a second path.  The model can only navigate observed safe controls; it
 * cannot write Task State or invent a fact.
 */
export class GoogleListedWebsiteFactRead implements RestaurantCandidateFactPort {
  readonly executionRoute = "GENERIC_BROWSER" as const;

  constructor(
    private readonly limits: BrowserReadLimits,
    private readonly runtime: BrowserRuntime,
    /** Shared cited judgment for this same browser session; it decides whether another observed page is needed. */
    private readonly judgment: RestaurantFactJudgmentPort,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly modelDecision?: BrowserReadActionDecisionPort,
    private readonly browserBudget?: BrowserExecutionBudget,
    private readonly onBrowserDiagnostic?: (diagnostic: BrowserExecutionDiagnostic) => void,
    private readonly networkPolicy?: BrowserReadNetworkPolicy,
    private readonly onSourcePage?: RestaurantFactPageObserver,
    private readonly sourceFactsModel?: ModelGateway,
  ) {}

  async inspectFacts(request: RestaurantCandidateFactRequest, signal: AbortSignal): Promise<RestaurantCandidateFactRead> {
    const judgment = this.judgment;
    const startedAt = Date.now();
    const evidence: RestaurantCandidateFactRead["evidence"] = [];
    const sourceDocuments: NonNullable<RestaurantCandidateFactRead["sourceDocuments"]> = [];
    const factChecks: RestaurantCandidateFactRead["factChecks"] = {};
    let modelCalls = 0;
    for (const candidate of request.candidates) {
      const authoritative = safeWebsiteUrl(candidate.restaurant.sourceIds.googleWebsiteUri);
      let listed = authoritative ? new URL(authoritative) : undefined;
      if(listed?.protocol==="http:")listed.protocol="https:";
      const checkedAt = this.now();
      if (!listed) {
        factChecks[candidate.restaurant.id] = { status: "UNKNOWN", checkedAt, evidenceIds: [], reasonCode: "GOOGLE_LISTED_WEBSITE_URL_MISSING" };
        continue;
      }
      const executor = new BrowserTaskExecutor(this.runtime, {
        ...this.limits,
        ...(this.modelDecision ? { modelDecision: this.modelDecision } : {}),
        ...(this.browserBudget ? { budget: this.browserBudget } : {}),
        ...(this.onBrowserDiagnostic ? { onDiagnostic: this.onBrowserDiagnostic } : {}),
        // Public terms and courses may live on separate observed pages. The
        // shared run budget still applies; this does not permit form submission.

      });
      const quotations = new Map<string, QuotedRestaurantSourceFacts>();
      const processed = new Set<string>();
      const pages = new Map<string, { observation: UntrustedRestaurantWebsiteObservation; text: string; snapshot: BrowserSnapshot; observedAt: string; scoped: boolean }>();
      const remember = (page: BrowserSnapshot): void => {
        const landed = safeWebsiteUrl(page.url);
        if (!listed || landed?.origin !== listed.origin) return;
        const scoped = sourcePhones(page.text, page.html).size > 1;
        if (scoped && request.capturePagesOnly) return;
        const snapshot = scoped ? outletSection(candidate, page) : page;
        if (!snapshot) return;
        const observation = mergeObservations(
          candidateStructuredObservation(candidate, landed.toString(), checkedAt, snapshot.html),
          candidateVisibleObservation(candidate, landed.toString(), checkedAt, snapshot.text, snapshot.html),
        );
        if (observation) pages.set(landed.toString(), { scoped, observation, text: snapshot.text, snapshot: structuredClone(snapshot), observedAt: this.now() });
      };
      const materialize = (): { evidence: RestaurantCandidateFactRead["evidence"]; documents: NonNullable<RestaurantCandidateFactRead["sourceDocuments"]> } => {
        const pageEvidence: RestaurantCandidateFactRead["evidence"] = [...pages.values()].flatMap(page => groundRestaurantWebsiteFacts(candidate, request.intent, page.observation).evidence.map(item => ({
          ...item, artifactRef: { kind: "DOM_EXCERPT" as const, reference: `website-visible:${websiteFactDocumentFingerprint(page.text)}` },
        })));
        for(const page of pages.values()){
          const identity=pageEvidence.find(item=>item.kind==="ENTITY_MATCH"&&item.sourceUrl===page.observation.sourceUrl);
          const quoted=quotations.get(page.observation.sourceUrl);
          const fact=identity&&quoted?quotedRestaurantSourceEvidence(identity,quoted):undefined;
          if(fact)pageEvidence.push(fact);
        }
        let remainingText = 6_000;
        const documents: NonNullable<RestaurantCandidateFactRead["sourceDocuments"]> = [];
        for (const page of pages.values()) {
          const identity = pageEvidence.find(item => item.kind === "ENTITY_MATCH" && item.sourceUrl === page.observation.sourceUrl);
          if (!identity || remainingText <= 0) continue;
          if (!page.scoped) this.onSourcePage?.(structuredClone({ candidateId: candidate.restaurant.id, readRunId: request.readRunId, requestedSourceUrl: candidate.restaurant.sourceIds.googleWebsiteUri!, identity, snapshot: page.snapshot, observedAt: page.observedAt }));
          const id = `website-document:${websiteFactDocumentFingerprint(`${identity.evidenceId}\n${page.text}`)}`;
          const statements: Array<{ id: string; text: string }> = [];
          for (const line of page.text.split(/\r?\n/u).map(line => line.replace(/\s+/gu, " ").trim()).filter(Boolean)) {
            if (line.length > remainingText) break;
            statements.push({ id: String(statements.length), text: line });
            remainingText -= line.length;
          }
          const quoted=quotations.get(page.observation.sourceUrl);
          if (statements.length) documents.push(bindRestaurantFactSourceRoles({ id, candidateId: candidate.restaurant.id, identityEvidenceId: identity.evidenceId, statements,
            ...(quoted?.sourceFieldQuotes.length?{sourceFieldQuotes:quoted.sourceFieldQuotes}:{}),...(quoted?.priceFacts?{priceFacts:quoted.priceFacts}:{}) }, page.snapshot, typeof identity.claims.outletName === "string" ? [identity.claims.outletName] : []));
        }
        return { evidence: pageEvidence, documents };
      };
      const enrichQuotations = async (): Promise<void> => {
        if(!this.sourceFactsModel||request.capturePagesOnly)return;
        const known=materialize().evidence;
        for(const page of pages.values()){
          const key=websiteFactDocumentFingerprint(page.observation.sourceUrl+page.text);if(processed.has(key))continue;processed.add(key);
          const identity=known.find(item=>item.kind==="ENTITY_MATCH"&&item.sourceUrl===page.observation.sourceUrl);
          if(!identity)continue;
          const criteria=request.intent.criteria.filter(c=>c.strength==="HARD").map(c=>c.text);
          const quoted=await readQuotedRestaurantSourceFacts({complete:input=>executor.readModel(signal,()=>{modelCalls++;return this.sourceFactsModel!.complete(input);})},
            {candidate,identity,page:page.snapshot,readAt:page.observedAt,criteria},this.now,signal);
          if(quoted)quotations.set(quoted.sourceUrl,quoted);
        }
      };
      let failureCode: string | undefined;
      let judgedEvidence: RestaurantCandidateFactRead["evidence"] = [];
      let judgedDocuments: NonNullable<RestaurantCandidateFactRead["sourceDocuments"]> = [];
      let judgmentCalls = 0;
      try {
        executor.beginCandidate(candidate.restaurant.id);
        executor.beginProvider(candidate.restaurant.id, "WEBSITE", "FACTS");
        let session = await executor.acquire(signal, "WEBSITE", "FACTS", this.networkPolicy);
        try {
          await executor.navigate({ source: "WEBSITE", stage: "FACTS", signal, allowedOrigins: [listed.origin], session, url: listed.toString(), observed: true });
        } catch(error) {
          if(authoritative?.protocol!=="http:"||!secureConnectionFailed(error,listed))throw error;
          // Same executor, candidate, operation/model counters and provider clock.
          // Only the original Google-listed HTTP URL is a fallback destination.
          await executor.close("RUNTIME_FAILURE");
          listed=authoritative;
          session=await executor.acquire(signal,"WEBSITE","FACTS",this.networkPolicy,true);
          await executor.navigate({source:"WEBSITE",stage:"FACTS",signal,allowedOrigins:[listed.origin],session,url:listed.toString(),observed:true});
        }
        const generic = await executor.runSkill({
          taskId: request.readRunId ?? candidate.restaurant.id,
          source: "WEBSITE", stage: "FACTS", signal, session, allowedOrigins: [listed.origin],
          goal: {
            outlet: { name: candidate.restaurant.outletName, address: candidate.restaurant.address },
            ...(request.intent.date ? { date: request.intent.date } : {}),
            ...(request.intent.timeWindow ? { timeWindow: request.intent.timeWindow } : {}),
            hardCriteria: request.intent.criteria.map(criterion => criterion.text),
          },
          objective: `Read source-authored public statements relevant to the goal criteria and requested commercial facts (${requestedCommercialFields(request.intent).join(", ") || "none requested"}). Opening hours are required only for a recommendation with a visit window. Once relevant text is visible, use COMPLETE to hand it to source-fact interpretation, even when deterministic extraction has not recognized its wording; COMPLETE never asserts that a criterion is satisfied. If the page only links to relevant content, follow an observed public link. Do not revisit already-read pages to make the parser accept them. Earlier candidate-bound pages are retained with their own source. Never log in or submit.`,
          completion: page => {
            remember(page);
            // With the cited judgment wired, a candidate-bound source page is
            // the first bounded investigation unit.  Its cited result, not a
            // keyword matcher, decides whether the same session follows an
            // observed menu or official link.
            return { complete: pages.size > 0, resultBusy: false, resultKey: JSON.stringify([...pages].map(([url, value]) => [url, value.text])), reason: pages.size
              ? "Candidate-bound source text is retained. Use COMPLETE when relevant statements have been read so fact interpretation can evaluate them; navigate only if relevant content is still missing."
              : "The current page has no confirmed candidate identity. Read an observed outlet-specific public link if available; otherwise hand off the limitation." };
          },
        });
        remember(generic.snapshot);
        if(request.capturePagesOnly){
          const captured=materialize();evidence.push(...captured.evidence);sourceDocuments.push(...captured.documents);
          const high=captured.evidence.some(item=>item.kind==="ENTITY_MATCH"&&item.entityMatch?.confidence==="HIGH");
          factChecks[candidate.restaurant.id]={status:high?"COMPLETED":"UNKNOWN",checkedAt,evidenceIds:captured.evidence.map(item=>item.evidenceId),...(!high?{reasonCode:"WEBSITE_STRUCTURED_IDENTITY_UNVERIFIED"}:{})};
          continue;
        }
        await enrichQuotations();
        const initial = materialize();
        let currentSourceEvidence = initial.evidence;
        judgedDocuments = initial.documents;
        if (initial.evidence.length) {
          const judged = await judgment.judge({ candidate, intent: request.intent, evidence: initial.evidence, sourceDocuments: initial.documents });
          judgmentCalls += judged.modelUsage?.calls ?? 0;
          judgedEvidence = judged.evidence;
          // Follow a new observed public page only while the cited result has
          // a real HARD gap. The executor keeps the same 45/30/4/24 budget.
          for (let followUps = 0; followUps < 2
            && !requestedFactsResolved(request, currentSourceEvidence, judgedEvidence)
            && !hasConfirmedNegativeConflict(request.intent, judgedEvidence)
            && this.modelDecision; followUps += 1) {
            const documentIdsBefore = new Set(currentSourceEvidence
              .filter(item => item.kind === "ENTITY_MATCH")
              .map(item => item.artifactRef?.reference));
            const continued = await executor.runSkill({
              taskId: request.readRunId ?? candidate.restaurant.id, source: "WEBSITE", stage: "FACTS", signal, session, allowedOrigins: [listed.origin],
              goal: { outlet: { name: candidate.restaurant.outletName, address: candidate.restaurant.address }, hardCriteria: request.intent.criteria.filter(criterion => criterion.strength === "HARD").map(criterion => criterion.text) },
              objective: "The prior cited source material leaves a HARD criterion unresolved. Follow one observed public menu, course, or official information link relevant to that gap. Do not log in, submit, revisit a page, or treat navigation itself as evidence.",
              completion: (page) => {
                remember(page);
                const changed = materialize().evidence.some(item => item.kind === "ENTITY_MATCH" && !documentIdsBefore.has(item.artifactRef?.reference));
                return { complete: changed, resultBusy: false, resultKey: JSON.stringify([...pages].map(([url, value]) => [url, value.text])), reason: "A new candidate-bound public source page is required before another cited HARD-fact judgment." };
              },
            });
            remember(continued.snapshot);
            await enrichQuotations();
            const next = materialize();
            if (next.evidence.every(item => item.kind !== "ENTITY_MATCH" || documentIdsBefore.has(item.artifactRef?.reference))) break;
            currentSourceEvidence = next.evidence;
            judgedDocuments = next.documents;
            const judged = await judgment.judge({ candidate, intent: request.intent, evidence: next.evidence, sourceDocuments: next.documents });
            judgmentCalls += judged.modelUsage?.calls ?? 0;
            // A newly cited menu fact supplements a prior cited source page;
            // it must not erase the already-resolved HARD condition.
            judgedEvidence = [...judgedEvidence, ...judged.evidence];
          }
        }
        if (!requestedFactsResolved(request, currentSourceEvidence, judgedEvidence)) failureCode = pages.size ? "WEBSITE_REQUESTED_FACTS_UNCONFIRMED" : "WEBSITE_STRUCTURED_IDENTITY_UNVERIFIED";
      } catch (error) {
        // A runner-owned budget/cancellation is task-global. Do not disguise
        // it as a candidate website gap and let later fact code continue.
        if (error && typeof error === "object" && "code" in error && (error.code === "MODEL_CALL_BUDGET_EXHAUSTED" || error.code === "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED" || error.code === "BROWSER_RUNTIME_UNAVAILABLE" || error.code === "BROWSER_ABORTED")) throw error;
        failureCode = "WEBSITE_FACT_READ_FAILED";
      } finally {
        executor.endProvider();
        await executor.close();
      }
      const materialized = materialize();
      const candidateEvidence = materialized.evidence;
      evidence.push(...candidateEvidence);
      sourceDocuments.push(...materialized.documents);
      evidence.push(...judgedEvidence);
      factChecks[candidate.restaurant.id] = {
        status: requestedFactsResolved(request, candidateEvidence, judgedEvidence) ? "COMPLETED" : "UNKNOWN", checkedAt,
        evidenceIds: [...candidateEvidence, ...judgedEvidence].map(item => item.evidenceId),
        ...(!requestedFactsResolved(request, candidateEvidence, judgedEvidence) ? { reasonCode: failureCode ?? "WEBSITE_REQUESTED_FACTS_UNCONFIRMED" } : {}),
      };
      modelCalls += judgmentCalls;
    }
    return {
      evidence,
      factChecks,
      sourceDocuments,
      metadata: { provider: "RESTAURANT_WEBSITE", route: this.executionRoute, latencyMs: Date.now() - startedAt,
        ...(modelCalls ? { modelUsage: { calls: modelCalls } } : {}) },
    };
  }
}

export function websiteFactDocumentFingerprint(html: string): string {
  return createHash("sha256").update(html).digest("hex");
}
