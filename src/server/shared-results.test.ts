import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { startWorkspaceFixture } from "../harness/workspace-fixture-server.js";
import { previewSvg } from "./social-preview.js";

test("shared OG shows the dining slot in JST and keeps the availability notice", () => {
  const svg = previewSvg({
    title: "Restaurants in Tokyo for 3 guests", labels: [], sharedAt: "2026-12-16T10:00:00Z",
    restaurants: [{ name: "Sample restaurant", confirmWithRestaurant: false,
      slots: [{dateTime: "2026-12-18T10:30:00Z", guests: 3}] }],
  });
  assert.match(svg, />18 Dec · 19:30 JST<\/text>/);
  assert.doesNotMatch(svg, /Past result/);
  assert.match(svg, />Availability may have changed<\/text>/);
});

test("public preview routes use canonical metadata and serve an anonymous 1200 by 630 brand image", async () => {
  const host = await startWorkspaceFixture({ pilot: true });
  try {
    for (const path of ["/", "/guides", "/guides/book-restaurants-in-japan", "/privacy"]) {
      const response = await fetch(host.baseUrl + path + "?invite=never-share-this", {headers:{host:"spoofed.example"}});
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /name="twitter:card" content="summary_large_image"/);
      assert.match(html, /property="og:site_name" content="Keenway"/);
      assert.match(html, /property="og:image" content="https:\/\/keenway\.app\/assets\/og-default\.png"/);
      assert.equal([...html.matchAll(/property="og:title"/g)].length, 1);
      assert.doesNotMatch(html.match(/<head>[\s\S]*?<\/head>/)?.[0] ?? "", /spoofed\.example|never-share-this/);
    }
    const url = host.baseUrl + "/assets/og-default.png";
    const image = await fetch(url);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("cache-control"), "public, max-age=86400");
    assert.equal(image.headers.get("x-content-type-options"), "nosniff");
    const metadata = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ["png", 1200, 630]);
    const head = await fetch(url, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), "image/png");
    assert.equal(await head.text(), "");
  } finally { await host.close(); }
});

test("unknown shared pages and images have an anonymous, non-indexable 404", async () => {
  const host = await startWorkspaceFixture({ pilot: true });
  try {
    for (const method of ["GET", "HEAD"]) {
      for (const path of ["/s/not-a-token", "/s/AAAAAAAAAAAAAAAAAAAAAA", "/s/AAAAAAAAAAAAAAAAAAAAAA/og.png"]) {
        const response = await fetch(host.baseUrl + path, {method, redirect:"manual"});
        assert.equal(response.status, 404);
        assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
        assert.doesNotMatch(await response.text(), /SIGN_IN_REQUIRED/);
      }
    }
  } finally { await host.close(); }
});

test("sharing records one concurrent result for the exact displayed version and keeps a private immutable snapshot", { timeout: 25_000 }, async () => {
  const host = await startWorkspaceFixture({
    pilot: true, requestedResultCount: 4, extraCandidates: true, checkWholePool: true,
    safetyCriterion: "celiac medical details for Private Person", multiSlot: true,
    sourceNames: ['熱烈酒場 ドンちゃん 新宿店', 'Sushi <&> "North" \'East\'', 'Table Three', 'Table Four'],
  });
  const { createHash } = await import("node:crypto");
  const { datedWorkspaceRequest } = await import("../harness/workspace-fixture-server.js");
  const pause = (await import("node:timers/promises")).setTimeout;
  const session = async (userId: string) => {
    await host.application.store.upsertUser({id:userId, displayName:"Private Person"},host.clock.now().toISOString());
    await host.database.query("UPDATE workspace_users SET email=$2 WHERE id=$1", [userId,userId+"@example.test"]);
    await host.application.store.createSession({
      userId, tokenHash:createHash("sha256").update(userId).digest("hex"),createdAt:host.clock.now().toISOString(),
      expiresAt:new Date(host.clock.now().valueOf()+60_000).toISOString(),
    });
    return `keenway_session=${userId}`;
  };
  try {
    const userId = "share-owner";
    const cookie = await session(userId);
    const other = await session("share-other");
    host.hold();
    const created = await host.application.createCase(userId,
      datedWorkspaceRequest("Dinner for two. Contact private@example.test"),"share-request");
    await host.waitForCheck();
    const caseId = created.case.caseId;
    const sharePath = host.baseUrl+`/api/cases/${caseId}/share`;
    const request = (version: number, cookie?: string, origin=host.baseUrl) => fetch(sharePath,{
      method:"POST",headers:{"content-type":"application/json",origin,...(cookie?{cookie}:{})},
      body:JSON.stringify({taskVersion:version}),
    });
    const current = await host.application.getCase(userId,caseId);
    assert.equal((await request(current.case.taskVersion)).status,401);
    assert.equal((await request(current.case.taskVersion,other)).status,404);
    assert.equal((await request(current.case.taskVersion,cookie,"https://foreign.example")).status,403);
    assert.equal((await request(current.case.taskVersion,cookie)).status,400);
    host.release();
    let view = current;
    for (let tick=0;tick<400 && view.restaurant.progress.active;tick++) {
      await pause(10); view=await host.application.getCase(userId,caseId);
    }
    assert.equal(view.case.phase,"PRESENT_RESULTS");
    assert.equal(view.restaurant.presentedCandidateIds?.length,4);
    assert.match(view.case.title,/private@example\.test/);
    const version = view.case.taskVersion;
    assert.equal((await request(version-1,cookie)).status,409);
    const responses = await Promise.all([request(version,cookie),request(version,cookie)]);
    assert.deepEqual(responses.map(r=>r.status),[200,200]);
    const [share,duplicate] = await Promise.all(responses.map(r=>r.json() as Promise<{token:string;url:string;shareText:string}>));
    assert.deepEqual(share,duplicate);
    assert.match(share!.token,/^[A-Za-z0-9_-]{22}$/);
    assert.equal(new URL(share!.url).origin,"https://keenway.app");
    assert.equal(share!.shareText,"Restaurants in Tokyo for 2 guests");

    const stored = await host.database.query<{snapshot: unknown; token:string}>("SELECT snapshot,token FROM pilot_shared_results");
    assert.equal(stored.rows.length,1);
    const storedText = JSON.stringify(stored.rows[0]?.snapshot);
    assert.doesNotMatch(storedText,/private@example\.test|Private Person|celiac|share-owner|sourceIds|trace|chat|booking\/form/);
    assert.match(storedText,/熱烈酒場 ドンちゃん 新宿店/);
    assert.match(storedText,/checkedAt/);
    assert.match(storedText,/confirmWithRestaurant":true/);

    const path = new URL(share!.url).pathname;
    const page = await fetch(host.baseUrl+path);
    const html = await page.text();
    assert.equal(page.status,200);
    assert.equal(page.headers.get("cache-control"),"private, no-store");
    assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.match(html,/noindex, nofollow/);
    assert.match(html,/property="og:image" content="https:\/\/keenway\.app\/s\/[A-Za-z0-9_-]+\/og\.png"/);
    assert.equal([...html.matchAll(/class="shared-outlet"/g)].length,4);
    assert.match(html,/Sushi &lt;&amp;&gt; &quot;North&quot; &#39;East&#39;/);
    assert.match(html,/Availability checked[^\n]*JST<\/time><\/span>\s*<span>Live slots may have changed\.<\/span><\/p>/);
    assert.match(html,/Not verified.*Confirm with the restaurant/);
    assert.doesNotMatch(html,/<script|private@example\.test|Private Person|celiac|share-owner/);
    const head = await fetch(host.baseUrl+path,{method:"HEAD"});
    assert.equal(head.status,200);
    assert.equal(await head.text(),"");
    const imageUrl = host.baseUrl + path + "/og.png";
    const image = await fetch(imageUrl);
    const png = Buffer.from(await image.arrayBuffer());
    assert.equal(image.status,200);
    assert.equal(image.headers.get("cache-control"),"private, no-store");
    const metadata = await sharp(png).metadata();
    assert.deepEqual([metadata.format,metadata.width,metadata.height],["png",1200,630]);
    assert.equal((await fetch(imageUrl,{method:"HEAD"})).status,200);
    const paidCalls = host.requests.length + host.searches.length + host.providerCalls.length;
    await fetch(host.baseUrl+path);
    await fetch(imageUrl);
    assert.equal(host.requests.length + host.searches.length + host.providerCalls.length,paidCalls);
    const telemetry = await host.database.query<{case_id:string;props:unknown}>(
      "SELECT case_id,props FROM pilot_analytics_events WHERE event_type='RESULT_LINK_CREATED'");
    assert.deepEqual(telemetry.rows,[{case_id:caseId,props:{restaurantCount:4}}]);
    const analytics = await host.database.query<{count:number}>("SELECT count(*)::int AS count FROM pilot_read_requests");
    assert.equal(analytics.rows[0]?.count,0);

    host.clock.advance(2000);
    await host.application.submitMessage({userId,conversationId:view.case.conversationId,
      expectedVersion:version,requestId:"change-shared-draft",message:"Change 2 guests to 3"});
    const refreshed = await fetch(host.baseUrl+path);
    assert.equal(await refreshed.text(),html,"editing leaves the old snapshot byte-for-byte intact");
    const migration = await host.database.query<{enabled:boolean}>(
      "SELECT relrowsecurity AS enabled FROM pg_class WHERE relname='pilot_shared_results'");
    assert.equal(migration.rows[0]?.enabled,true);
    const keys = await host.database.query<{delete_rule:string}>(
      "SELECT delete_rule FROM information_schema.referential_constraints WHERE constraint_name IN ('pilot_shared_results_user_id_fkey','pilot_shared_results_case_id_fkey')");
    assert.deepEqual(keys.rows,[{delete_rule:"CASCADE"},{delete_rule:"CASCADE"}]);
    await host.database.query("DELETE FROM workspace_users WHERE id=$1",[userId]);
    assert.equal((await fetch(host.baseUrl+path)).status,404);
    assert.equal((await fetch(imageUrl)).status,404,"a previously cached preview cannot outlive its snapshot");
  } finally {host.release();await host.close();}
});

test("a pure recommendation keeps the whole batch and withholds Places-only fields, tracking parameters and inventory", async () => {
  const { sharedRestaurantResults } = await import("../application/shared-restaurant-results.js");
  const { fixtureCandidates } = await import("../harness/restaurant-fixtures.js");
  const now = "2026-12-16T09:00:00Z";
  const candidates = Array.from({length:10}, (_,index) => ({
    ...fixtureCandidates[0]!,
    restaurant: {...fixtureCandidates[0]!.restaurant,id:`fixture-${index+1}`,
      outletName:"Google-only confidential name",address:"Google-only apartment address",
      sourceIds:{googlePlaces:"ChIJfixture_"+(index+1),googleWebsiteUri:"https://example.test/private"}},
  }));
  const ids = candidates.map(candidate=>candidate.restaurant.id);
  const native = {kind:"DISCOVERY",provider:"TABELOG",sourceEntityId:"13320527",
    observedAt:now,sourceUrl:"https://tabelog.com/en/tokyo/A1301/A130101/13320527/?token=credential#fragment",
    requestFingerprint:"private-criteria",claims:{outletName:"熱烈酒場 ドンちゃん 新宿店",address:"Tokyo, Shinjuku 1-2-3"}} as const;
  const state: import("../domains/restaurant/contracts.js").RestaurantTaskState = {
    schemaVersion:"25", phase:"PRESENT_RESULTS", candidates, availability:{}, availabilityChecks:{}, searchRevision:1,
    intentDraft:{schemaVersion:"3", timezone:"Asia/Tokyo",target:{goal:"RECOMMENDATION",query:"A plan with Jane"},
      area:{query:"Jane’s apartment 35.6, 139.7",coordinates:{latitude:35.6,longitude:139.7,source:"DEVICE",observedAt:now}},
      criteria:[{strength:"HARD",polarity:"POSITIVE",text:"celiac and user@example.test"}]},
    presentedResults:{candidateIds:ids,evidenceIds:[],presentedAt:now,conditionStates:{}},
    readEvidence:[
      { ...native, candidateId:ids[0]!, evidenceId:"native-a" },
      { ...native, candidateId:ids[1]!, evidenceId:"untrusted-A",
        sourceUrl:"https://user:secret@tabelog.com/en/tokyo/A1301/A130101/13320527/",claims:{outletName:"Untrusted identity"} },
      { ...native, candidateId:ids[2]!, evidenceId:"linked-identity",kind:"ENTITY_MATCH",entityMatch:{confidence:"HIGH",matchedBy:[]},
        claims:{observationKind:"PUBLIC_PAGE",outletName:"Copied Google display name"} },
    ],
  };
  const shared = sharedRestaurantResults(state,now);
  assert.equal(shared.restaurants.length,10);
  assert.equal(shared.title,"Restaurants in Japan");
  assert.equal(shared.restaurants[0]?.name,"熱烈酒場 ドンちゃん 新宿店");
  assert.equal(shared.restaurants[0]?.address,"Tokyo, Shinjuku 1-2-3");
  assert.equal(shared.restaurants[0]?.link?.url,"https://tabelog.com/en/tokyo/A1301/A130101/13320527/");
  assert.equal(shared.restaurants[1]?.name,"Restaurant 2");
  assert.match(shared.restaurants[1]?.link?.url ?? "",/query_place_id=ChIJfixture_2$/);
  assert.equal(shared.restaurants[2]?.name,"Restaurant 3");
  assert.ok(shared.restaurants.every(restaurant=>!restaurant.checkedAt&&!restaurant.slots.length));
  assert.doesNotMatch(JSON.stringify(shared), /Jane|user@example|celiac|Copy.*Google|confidential|apartment|credential|private-criteria|fragment/);
  const injected = {...shared,restaurants:shared.restaurants.map((restaurant,index)=>index===1?{...restaurant,name:'"><svg onload="bad"> & \'text\''}:restaurant)};
  assert.match(previewSvg(injected),/&lt;svg onload=&quot;bad&quot;&gt;/);
  assert.doesNotMatch(previewSvg(injected),/<svg onload|Restaurant 4/);
  assert.match(previewSvg(shared), /熱烈酒場 ドンちゃん 新宿店/);
});
