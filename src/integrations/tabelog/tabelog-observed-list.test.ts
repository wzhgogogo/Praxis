import assert from "node:assert/strict";
import test from "node:test";
import { parseTabelogSearchOutlets } from "./tabelog-page-parser.js";
import { tabelogNameSearchCompletion, tabelogAvailabilityCompletion } from "./tabelog-browser-availability.js";

const url = "https://tabelog.com/en/tokyo/rstLst/?sw=Public";
const detail = "https://tabelog.com/en/tokyo/A1301/A130101/13123456/";
const snapshot = (html: string) => ({ url, title: "Restaurants", html, text: "Public & Co. 1-1 Ginza, Tokyo Other branch 9-9 Ginza, Tokyo" });

test("G3 public list names, addresses and telephone quotes survive private marker changes", () => {
  for (const marker of ["list-rst__rst-name-target", "renamed-319"]) {
    const page = snapshot(`<main><section aria-label="Search results"><article><h2><a class="${marker}" href="${detail}" data-address="wrong hidden address" data-phone="wrong hidden phone">Public &amp; Co.</a></h2>
      <address>1-1 Ginza, Tokyo</address><a href="tel:03-1111-2222">03-1111-2222</a></article>
      <article><h2><a href="/en/tokyo/A1301/A130101/13123457/">Other branch</a></h2><address>9-9 Ginza, Tokyo</address></article></section></main>`);
    const outlets = parseTabelogSearchOutlets(page);
    assert.equal(outlets.length, 2, "public links remain observable after private class rename");
    assert.equal(outlets[0]?.outletName, "Public & Co.");
    assert.equal(outlets[0]?.address, "1-1 Ginza, Tokyo", "address must be a public quote within this outlet card");
    assert.equal(outlets[0]?.phone, "03-1111-2222");
    assert.equal(outlets[1]?.address, "9-9 Ginza, Tokyo", "never borrow another result's address");
    assert.equal(tabelogNameSearchCompletion(page).complete, true);
  }
});

test("G3 hidden attributes, navigation and invisible result copies are not public outlet evidence", () => {
  const page = snapshot(`<nav><a href="${detail}">Photo</a></nav><a class="list-rst__rst-name-target" href="/en/login/">Sign in</a>
    <article hidden><a class="list-rst__rst-name-target" href="${detail}">Hidden branch</a><address>unobserved</address></article>
    <article><a href="${detail}" data-address="invented address" data-phone="invented phone">Public &amp; Co.</a></article>`);
  assert.deepEqual(parseTabelogSearchOutlets(page), [{ sourceEntityId: "en/tokyo/A1301/A130101/13123456", sourceUrl: detail, outletName: "Public & Co." }]);
});

test("G3 busy result regions use public semantic ownership, excluding unrelated and hidden progress", () => {
  const result = `<article><h2><a href="${detail}">Public &amp; Co.</a></h2></article>`;
  assert.equal(tabelogNameSearchCompletion(snapshot(`<section aria-label="Search results" aria-busy="true">${result}</section>`)).resultBusy, true,
    "public aria-busy results must wait without a private result class");
  assert.equal(tabelogNameSearchCompletion(snapshot(`<section><h2>Search results</h2><div role="progressbar" aria-label="Loading restaurants"></div>${result}</section>`)).resultBusy, true);
  for (const progress of ['<aside aria-label="Photos" aria-busy="true">Photos</aside>', '<div hidden role="progressbar">Loading</div>']) {
    assert.equal(tabelogNameSearchCompletion(snapshot(`<section aria-label="Search results">${result}${progress}</section>`)).resultBusy, false);
  }
  const request = { date: "2026-11-03", partySize: 2, timeWindow: { earliest: "19:00", latest: "19:00" } };
  assert.equal(tabelogAvailabilityCompletion({ ...snapshot('<section aria-label="Availability" aria-busy="true">Checking availability</section>'), url: detail }, request).resultBusy, true);
});

test("only an explicit zero count with echoed query can short-circuit a bound name search", () => {
  const text = '0 results／0 results\nNo restaurants match "Source Restaurant".';
  const page = {...snapshot("<main>Search results</main>"), text};
  assert.equal(tabelogNameSearchCompletion(page).explicitEmptyQuery,"Source Restaurant");
  for (const other of [
    {...page, text:"No restaurants match"}, {...page, text:text+" 1 result／1 result"},
    {...page, text:text+' No restaurants match "another query"'},
    {...page,title:"Verify you are human"}, {...page, html:'<section aria-label="Search results" aria-busy="true">Loading</section>'},
    {...page,html:'<article><h2><a href="'+detail+'">Source Restaurant</a></h2></article>', text:text+" Source Restaurant"},
  ]) assert.equal(tabelogNameSearchCompletion(other).explicitEmptyQuery,undefined);
});

test("name list needs a single exact active filter and complete visible ranked results", () => {
  const text="Restaurants in Japan\nPublic More filters\nAbout sorting\n1～1／1\n1\nPublic & Co.";
  const page={...snapshot('<article><h2><a href="'+detail+'">Public &amp; Co.</a></h2></article>'),text};
  assert.equal(tabelogNameSearchCompletion(page).explicitResultQuery,"Public");
  for(const other of [
    {...page,text:text.replace("Public More","Other More")},
    {...page,text:text+'\nSuggested search: "Public"'},
    {...page,text:text.replace('1～1／1','1～2／2')},
    {...page,text:text.replace("Public & Co.","Other")},
    {...page,html:"<main></main>"},
    {...page,url:page.url+"&sw=Public"},
    {...page,url:page.url.replace("rstLst/","")},
    {...page,settlement:"PENDING" as const},
    {...page,title:"Verify you are human"},
    {...page,html:'<section aria-label="Search results" aria-busy="true">'+page.html+'</section>'},
  ]) assert.equal(tabelogNameSearchCompletion(other).explicitResultQuery,undefined);
});
