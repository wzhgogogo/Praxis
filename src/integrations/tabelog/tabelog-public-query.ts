import { JAPAN_PREFECTURE_SLUGS } from "../restaurant-search/japan-geography.js";
import type { BrowserReadNetworkPolicy } from "../../infrastructure/browser/browser-runtime.js";

/** Public Tabelog read shapes captured on 2026-10-07; values remain browser-private. */
export const tabelogPublicReadNetworkPolicy: BrowserReadNetworkPolicy = {
  startupDocuments: ["https://tabelog.com/en/"],
  documentOrigins: ["https://tabelog.com"],
  reviewedOnlyPaths: ["booking", "reserve", "reserve_date_status_list"].map(pathSegment => ({ hostname: "tabelog.com", pathSegment })),
  staticResources: [
    {
      origin: "https://tblg.k-img.com",
      pathnamePrefix: "/javascripts/",
      resourceTypes: ["script"],
      queryKeyRules: { required: [], allowedPatterns: ["^rst-v1-[A-Za-z0-9._-]+$"] },
    },
    {
      origin: "https://tblg.k-img.com",
      pathnamePrefix: "/stylesheets/",
      resourceTypes: ["stylesheet"],
      queryKeyRules: { required: [], allowedPatterns: ["^rst-v1-[A-Za-z0-9._-]+$"] },
    },
    {
      origin: "https://tblg.k-img.com",
      pathnamePrefix: "/images/",
      resourceTypes: ["image"],
      queryKeyRules: { required: [], allowedPatterns: ["^[a-f0-9]{64}$"] },
    },
    {
      origin: "https://tblg.k-img.com",
      pathnamePrefix: "/restaurant/images/",
      resourceTypes: ["image"],
      queryKeyRules: { required: [], allowedPatterns: ["^[a-f0-9]{64}$"] },
    },
  ],
  dynamicReads: [
    {
      // Public directory documents use `sw` as the observed search
      // expression.  This Pack-owned grammar lets Recorder preserve a
      // current query URL without admitting arbitrary document fields.
      origin: "https://tabelog.com",
      pathnamePattern: "^/en/(?:" + JAPAN_PREFECTURE_SLUGS.join("|") + ")(?:/A\\d+){0,2}(?:/rstLst(?:/[A-Z][A-Z0-9]+)?|/\\d+)?/?$",
      resourceTypes: ["document"],
      methods: ["GET"],
      queryKeyRules: { required: [], allowed: ["sw", "vac_net", "svd", "svt", "svps"] },
      strictQueryKeys: ["vac_net", "svd", "svt", "svps"],
    },
    {
      // Captured on a public detail page before the calendar controls hydrate.
      // Admission alone establishes no slot. The adapter verifies vacancy binding.
      origin: "https://tabelog.com",
      pathnamePattern: "^/en/booking/calendar/initial_vacancy/?$",
      resourceTypes: ["fetch", "xhr"],
      methods: ["GET"],
      queryKeyRules: { required: ["rst_id"], allowed: ["plan_id", "seat_only", "exclude_unavailable_time"] },
    },
    {
      origin: "https://tabelog.com",
      pathnamePattern: "^/en/booking/calendar/find_vacancy_date_with_status/?$",
      resourceTypes: ["fetch", "xhr"],
      methods: ["GET"],
      queryKeyRules: { required: ["rst_id"], allowed: ["plan_id", "seat_only"] },
    },
    {
      origin: "https://tabelog.com",
      pathnamePattern: "^/en/booking/calendar/find_vacancy_member_by_date/?$",
      resourceTypes: ["fetch", "xhr"],
      methods: ["GET"],
      queryKeyRules: { required: ["rst_id", "svd"], allowed: ["plan_id", "seat_only"] },
    },
    {
      origin: "https://tabelog.com",
      pathnamePattern: "^/en/booking/calendar/find_vacancy/?$",
      resourceTypes: ["fetch", "xhr"],
      methods: ["GET"],
      queryKeyRules: { required: ["rst_id", "svd", "svps"], allowed: ["svt", "plan_id", "seat_only", "exclude_unavailable_time"] },
    },
    {
      origin: "https://tabelog.com",
      pathname: "/contents/reserve_date_status_list",
      resourceTypes: ["fetch", "xhr"],
      queryKeyRules: { required: ["inbound_flag", "rst_id_list[]"], repeatable: ["rst_id_list[]"] },
    },
  ],
};
