import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrowserSession, BrowserSnapshot } from "../../infrastructure/browser/browser-runtime.js";
import { BrowserTaskExecutor, type BrowserCompletionAssessment } from "../../infrastructure/browser/browser-task-executor.js";
import { tabelogAvailabilityCompletion, tabelogNameSearchCompletion } from "../tabelog/tabelog-browser-availability.js";
import { tableCheckNameSearchCompletion } from "../tablecheck/tablecheck-browser-availability.js";

import { sourceListingCompletion } from "../restaurant-search/native-restaurant-search.js";
import { tabelogDiscoveryPack, tableCheckDiscoveryPack } from "../restaurant-search/source-packs.js";

const request = { date: "2026-10-21", partySize: 4, timeWindow: { earliest: "18:00", latest: "18:00" } };
const cases: Array<{ name: string; source: "TABELOG" | "TABLECHECK"; url: string; html: string; scope: string; unrelated: string; change: [string,string]; completion(page: BrowserSnapshot): BrowserCompletionAssessment }> = [
  { name: "Tabelog name search", source: "TABELOG", url: "https://tabelog.com/en/tokyo/rstLst/?sw=Sen", scope: "result-list", html: '<a class="list-rst__rst-name-target" href="/en/tokyo/A1303/A130301/13275802/">Sen</a>', unrelated: '<div class="list-rst__calendar-loader"></div><div class="list-rst__image skeleton"></div>', change: ["13275802","13305528"], completion: tabelogNameSearchCompletion },
  { name: "TableCheck name search", source: "TABLECHECK", url: "https://www.tablecheck.com/en/japan/search?search_text=Sen", scope: "search-results", html: '<a href="/en/sen">Sen</a>', unrelated: '<div class="ExploreSidePicSkeletonImage skeleton"></div><div class="AvailabilitySkeleton skeleton"></div>', change: ["/en/sen","/en/teppen"], completion: page => tableCheckNameSearchCompletion(page, "Sen") },
  { name: "Tabelog availability", source: "TABELOG", url: "https://tabelog.com/en/tokyo/A1303/A130301/13275802/", scope: "p-booking-calendar", html: '<button class="is-selected" data-year="2026" data-month="10" data-day="21">21</button><fieldset><legend>Guests</legend><button aria-pressed="true" data-value="4">4</button></fieldset><button class="p-booking-calendar__time-button" data-time="18:00">18:00</button>', unrelated: '<div class="p-booking-calendar__calendar skeleton"></div><div class="recommendation skeleton"></div>', change: ["18:00","19:00"], completion: page => tabelogAvailabilityCompletion(page, request) },
];

for (const item of cases.slice(0, 2)) cases.push({ ...item, name: item.source + " native listing", completion: page => sourceListingCompletion(item.source === "TABELOG" ? tabelogDiscoveryPack : tableCheckDiscoveryPack, page, [], "", undefined) });

async function read(item: typeof cases[number], pages: BrowserSnapshot[]) {
  let index = 0;
  const session: BrowserSession = {
    metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM", engine: "CHROMIUM", sessionId: "fixture:bound-result", startedAt: "2026-10-10T00:00:00Z" },
    navigate: async () => {}, snapshot: async () => structuredClone(pages[index++ % pages.length]!), observeControls: async () => [],
    click: async () => { throw Error("Fixture prohibits actions"); }, fill: async () => { throw Error("Fixture prohibits actions"); }, select: async () => [], waitFor: async () => {}, screenshot: async () => new Uint8Array(), close: async () => {},
  };
  const executor = new BrowserTaskExecutor({ openSession: async () => session }, { maxAutomaticElapsedMs: 300_000,  maxModelCallsPerCandidate: 6, maxModelCallsTotal: 12, maxOperationsPerCandidate: 24 });
  try { return await executor.runSkill({ taskId: item.name, session, signal: new AbortController().signal, source: item.source, stage: item.name.includes("availability") ? "AVAILABILITY" : "DISCOVERY", allowedOrigins: [new URL(item.url).origin], goal: { outlet: { name: "Sen" }, ...request, hardCriteria: [] }, objective: "Read a bound result", completion: item.completion }); }
  finally { await executor.close(); }
}
for (const item of cases) {
  const page = (html: string): BrowserSnapshot => {
    // Source responses vary independently with the fixture's displayed result;
    // no production parser precomputes completion for the executor.
    const time=html.includes('data-time="19:00"')?'19:00':'18:00';
    return { url: item.url, html, title: item.name, text: "Sen 18:00", settlement: "PENDING", settlementDiagnostics: { url: item.url, pendingByType: {}, oldestPendingMs: 0, blockingDataRequests: 0, busySelectors: [".unrelated.skeleton"], visibleTextChanging: true },
      ...(item.name==='Tabelog availability'?{responses:[{url:'https://tabelog.com/en/booking/calendar/find_vacancy',status:200,sequence:1,observedAt:'2026-10-21T00:00:00Z',body:{base_date:{year:2026,month:10,day:21},members:4,selection:{0:{time,url:`/en/booking/form_course/new?rcd=13275802&member=4&visit_date=20261021&visit_time=${time.replace(':','')}`}}}}]}:{}) };
  };
  const publicRegion = item.source === "TABELOG" ? `aria-label="${item.name.includes("availability") ? "Availability" : "Search results"}"` : "";
  const ready = `<div class="${item.scope}" ${publicRegion}>${item.html}${item.unrelated}</div>`;
  test(`${item.name}: displayed bound result completes despite unrelated calendar/image loaders`, async () => {
    assert.equal(item.completion({ ...page(ready), settlement: "SETTLED" }).resultBusy, false);
    const result = await read(item, [page(ready), page(ready)]);
    assert.equal(result.status, "COMPLETED"); assert.equal(result.snapshot.settlement, "SETTLED");
  });
  test(`${item.name}: a result-region skeleton keeps even old parsed results pending`, async () => {
    const loading = `<div class="${item.scope} skeleton" ${publicRegion} ${item.source === "TABELOG" ? 'aria-busy="true"' : ""}>${item.html}</div>`;
    assert.equal(item.completion({ ...page(loading), settlement: "SETTLED" }).resultBusy, true);
    const result = await read(item, [page(loading)]);
    assert.notEqual(result.status, "COMPLETED"); assert.equal(result.snapshot.settlement, "PENDING");
  });
  test(`${item.name}: changed bound results between snapshots stay pending`, async () => {
    const changed = ready.replaceAll(...item.change);
    assert.notEqual(item.completion({ ...page(ready), settlement: "SETTLED" }).resultKey, item.completion({ ...page(changed), settlement: "SETTLED" }).resultKey);
    const result = await read(item, [page(ready), page(changed)]);
    assert.notEqual(result.status, "COMPLETED"); assert.equal(result.snapshot.settlement, "PENDING");
  });
}

// A visible source location is required; a typed input alone is not evidence.
test("the selected listing area overrides same-name cards, search words and alternate area links", () => {
 const page = {url:"https://tabelog.com/en/rstLst/?sw=Ginza",title:"Ginza restaurants",
   text:"Search by area\n\nJapan\nGinza\nSearch by category\nAll\nGinza Hotel",
   html:'<input value="Ginza"><a href="/en/osaka/A2701/A270101/27012345/">Ginza Hotel</a>'};
 const complete = (text:string, label:string, expression="") =>
   sourceListingCompletion(tabelogDiscoveryPack,{...page,text},[],expression,{label}).complete;
 assert.equal(complete(page.text,"Ginza"),false);
 const unscoped={...page,title:"Results",text:"Ginza"};
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,unscoped,[],"",{label:"Ginza"}).complete,false);
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,{...unscoped,text:"Menu\nGinza\nUeno\nGinza Hotel"},[],"",{label:"Ginza"}).complete,false);
 assert.equal(complete("Search by area\nGinza\nGinza Hotel","Ginza"),true);
 const shinjuku={...page,url:"https://tabelog.com/en/rstLst/?sw=Shinjuku+City",title:"Best Restaurants in Shinjuku",text:"Search by area\nShinjuku\nIzakaya"};
 const place={label:"Shinjuku City",queryLabel:"Shinjuku"};
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,shinjuku,[],"",place).complete,true);
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,shinjuku,[],"izakaya",place).complete,false);
 const explicitCity={label:"Shinjuku City",queryLabel:"Shinjuku City",addressComponents:[
   {longText:"Shinjuku City",types:["locality"]},{longText:"Tokyo",types:["administrative_area_level_1"]}]};
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,shinjuku,[],"",explicitCity).complete,true);
 for(const wrong of ["Tokyo","Nishishinjuku","Shibuya","Japan"]) {
   assert.equal(sourceListingCompletion(tabelogDiscoveryPack,{...shinjuku,text:"Search by area\n"+wrong},[],"",explicitCity).complete,false);
 }
});

test("native listing completion rejects unbound location even with restaurant cards",()=>{
 const pack=tabelogDiscoveryPack;
 const page:BrowserSnapshot={url:"https://tabelog.com/en/rstLst/",title:"Results",text:"Restaurants",html:'<a href="/en/tokyo/A1323/A132305/13108466/">Dengana</a>',settlement:"SETTLED"};
 assert.equal(sourceListingCompletion(pack,page,[],"kushikatsu",{label:"Akabane"}).complete,false);
 assert.equal(sourceListingCompletion(pack,{...page,text:"Recommendations near Akabanebashi"},[],"kushikatsu",{label:"Akabane"}).complete,false);
 assert.equal(sourceListingCompletion(pack,{...page,text:"Restaurants in AKABANE"},[],"",{label:"Akabane"}).complete,true);
});

for(const [place,visible] of [['Shimo-Kitazawa','Shimokitazawa'],['Shimokitazawa','Shimo Kitazawa'],['Higashi-Ginza','Higashiginza'],['Kōenji','Koenji']])test(`native source location formatting: ${place} / ${visible}`,()=>{
 const page:BrowserSnapshot={url:'https://tabelog.com/en/rstLst/',title:'Results',text:`Restaurants in ${visible}`,html:'<a href="/en/tokyo/A1323/A132305/13108466/">Dengana</a>',settlement:'SETTLED'};
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,page,[],'',{label:place!}).complete,true);
});

test('source place aliases use the corresponding component, never its parent address name',()=>{
 const page:BrowserSnapshot={url:'https://tabelog.com/en/rstLst/',title:'Results',text:'高円寺',html:'<a href="/en/tokyo/A1323/A132305/13108466/">Dengana</a>'};
 const location={label:'Kōenji',addressComponents:[{longText:'Koenji',shortText:'高円寺'},{longText:'Tokyo',shortText:'東京都'}]};
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,page,[],'',location).complete,true);
 assert.equal(sourceListingCompletion(tabelogDiscoveryPack,{...page,text:'Tokyo 東京都'},[],'',location).complete,false);
});
