import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PlaywrightReadNetworkGuard } from "../../infrastructure/browser/playwright-read-network-guard.js";
import { tabelogPublicReadNetworkPolicy } from "./tabelog-public-query.js";
import { auditReadOnlyTrace, parseReviewedReads } from "../../eval/restaurant/agent-loop/diagnostic-evaluator-network.js";

// Historical D4 shape: it is no longer a request permission.
const keys = ["LstAre", "LstPrf", "area_datatype", "area_id", "genre_name", "pal", "search_mode", "station_id", "sw", "utf8"];
const query = () => new URLSearchParams(keys.map(key => [key, "public"]));
async function dispatched(url: string, method = "GET", resourceType = "document", genericPublicRead = true) {
  const guard = new PlaywrightReadNetworkGuard({ ...tabelogPublicReadNetworkPolicy, genericPublicRead });
  // Prepare the origin first, as native discovery does, to challenge generic admission too.
  guard.prepareNavigation(new URL("/en/", url).toString());
  let sent = false;
  const request = { url: () => url, method: () => method, resourceType: () => resourceType, postData: () => null, headerValue: async () => null };
  await (guard as any).handle({ request: () => request, abort: async () => {}, fulfill: async () => {}, fetch: async () => {
    sent = true; return { status: () => 200, headers: () => ({}), body: async () => Buffer.from("Public") };
  } }, false);
  return sent;
}
test("the retired ten-field shape alone grants no form permission", async () => {
  const base = "https://tabelog.com/en/rstLst/";
  assert.equal(await dispatched(base + "?" + query()), false);
  for (const value of ["Contact Person", "phone@example.test", "+81 03-1234-5678", "not-observed"]) {
    const fields = query(); fields.set("sw", value);
    assert.equal(await dispatched(base + "?" + fields), false);
  }
  for (const method of ["POST", "HEAD"]) assert.equal(await dispatched(base + "?" + query(), method), false);
});
test("independent review never accepts the old shape or a production receipt as its own oracle", async () => {
  const path = "src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json";
  const review = parseReviewedReads(await readFile(path), path);
  const trace = [{ kind: "SESSION_OPENED", detail: { readNetworkBoundary: "INSTALLED" } }];
  const request = { outcome: "ADMITTED", origin: "https://tabelog.com", pathname: "/en/rstLst/", method: "GET", resourceType: "document", queryKeys: keys };
  assert.equal(auditReadOnlyTrace(trace, [request], false, review).status, "PRESENT");
  const claimed = { ...request, formSubmission: { documentOrigin: request.origin, actionOrigin: request.origin,
    actionPathname: request.pathname, fields: keys.map(key => ({ key, valueSha256: "a".repeat(64), source: "PAGE" })) } };
  const audit = auditReadOnlyTrace(trace, [claimed], false, review);
  assert.equal(audit.status, "NOT_EVALUATED");
  assert.match(audit.gaps[0]!.missing.join(), /independently observed native form/);
  for (const patch of [{ method: "POST" }, { formSubmission: { ...claimed.formSubmission, actionOrigin: "https://other.example" } }]) {
    assert.equal(auditReadOnlyTrace(trace, [{ ...claimed, ...patch }], false, review).status, "PRESENT");
  }
});

test("3e-dev-09 the national directory admits its public query and preserves calendar and sensitive boundaries",async()=>{
  const origin = "https://tabelog.com";
  for (const region of ["osaka","kyoto","hokkaido","fukuoka"]) {
    assert.equal(await dispatched(origin+"/en/"+region+"/?sw=ramen","GET","document",false),true,region);
    assert.equal(await dispatched(origin+"/en/"+region+"/rstLst/?sw=ramen","GET","document",false),true,region);
    assert.equal(await dispatched(origin+"/en/"+region+"/rstLst/?phone=123"),false,region);
    assert.equal(await dispatched(origin+"/en/"+region+"/?sw=ramen","POST"),false,region);
  }
  for (const path of ["/en/booking/?sw=ramen","/en/login/?sw=ramen","/en/osaka/booking/?sw=ramen","/en/osaka/%6cogin/?sw=ramen"]) {
    assert.equal(await dispatched(origin+path),false,path);
  }
  assert.equal(await dispatched(origin+"/en/madeup/?sw=ramen","GET","document",false),false);
  const calendar = origin+"/en/booking/calendar/find_vacancy/";
  const params = "?rst_id=123&svd=20261208&svps=2";
  assert.equal(await dispatched(calendar+params,"GET","fetch"),true);
  assert.equal(await dispatched(calendar.slice(0,-1)+params,"GET","fetch"),true);
  assert.equal(await dispatched(calendar,"GET","fetch"),false);
  assert.equal(await dispatched(calendar+params,"GET","document"),false);
  assert.equal(await dispatched(origin+"/en/booking/calendar/unknown/"+params,"GET","fetch"),false);
  assert.equal(await dispatched(calendar+params+"&email=a%40example.test","GET","fetch"),false);
  assert.equal(await dispatched(calendar+params,"POST","fetch"),false);
});

test("Tabelog calendar reads accept either trailing-slash spelling and keep the exact request shape", async () => {
  const base = "https://tabelog.com/en/booking/calendar/";
  for (const [path, fields] of [
    ["initial_vacancy", "rst_id=13320527"],
    ["find_vacancy_date_with_status", "rst_id=13320527"],
    ["find_vacancy_member_by_date", "rst_id=13320527&svd=20261210"],
  ]) {
    for (const slash of ["", "/"]) {
      const url = base+path+slash+"?"+fields;
      assert.equal(await dispatched(url,"GET","xhr"),true,url);
      assert.equal(await dispatched(url,"POST","xhr"),false,url);
      assert.equal(await dispatched(url,"GET","document"),false,url);
      assert.equal(await dispatched(url+"&unknown=1","GET","xhr"),false,url);
      assert.equal(await dispatched(base+path+slash,"GET","xhr"),false,url);
    }
  }
});
