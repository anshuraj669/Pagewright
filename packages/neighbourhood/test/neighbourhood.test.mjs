// Tests for the neighbourhood page: the index build (who is listed, who is refused and
// why) and the filters behind the page, against the real demo shops at fixed moments.
// Run: node --test "packages/neighbourhood/test/*.test.mjs"   (after npm run build)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { buildIndex, readShop } from "../make-neighbourhood.mjs";
// The built copy, because filters.js imports the Storefront Wright modules from the site's kit/.
import { filtersToQuery, findShops, parseFilters, QUICK, quickIsOn, toggleQuick } from "../../../sites/neighbourhood/js/filters.js";

const SITE = new URL("../../../sites/neighbourhood/", import.meta.url);
const index = JSON.parse(await readFile(new URL("shops-index.json", SITE), "utf8"));
const list = JSON.parse(await readFile(new URL("neighbourhood.members.json", SITE), "utf8"));
const cafe = JSON.parse(await readFile(new URL("shops/corner-cafe/business.json", SITE), "utf8"));

// London is on GMT in winter, so these UTC times are also the shops' local times.
const SAT_11 = new Date("2027-01-02T11:00:00Z");
const SAT_2330 = new Date("2027-01-02T23:30:00Z");
const CHRISTMAS = new Date("2026-12-25T12:00:00Z");
const names = ({ results }) => results.map((r) => r.shop.business.id);
const find = (query, at = SAT_11) => findShops(index, parseFilters(query), at);

test("index: the three demo shops are listed and the broken shop is refused, with reasons", () => {
  assert.deepEqual(index.shops.map((s) => s.id), ["corner-cafe", "corner-keys", "late-pharmacy"]);
  assert.equal(index.page, "http://localhost:8200/");
  assert.equal(index.shops[0].link, "http://localhost:8200/s/corner-cafe/");
  assert.equal(index.shops[0].data, "http://localhost:8200/shops/corner-cafe/business.json");
  assert.equal(index.not_listed.length, 1);
  const [broken] = index.not_listed;
  assert.deepEqual([broken.id, broken.name], ["bobs-bikes", "Bob's Bikes"]);
  assert.deepEqual(broken.problems.map((p) => p.problem), ["business.json needs fixing"]);
  assert.equal(broken.problems[0].reasons.length, 7);
  assert.ok(broken.problems[0].reasons.some((r) => /time zone/.test(r)));
});

test("index: the built site is current", async () => {
  for (const file of ["js/filters.js", "js/helper.js", "js/helper-tools.js", "js/details.js", "js/form.js", "index.html", "styles.css", "site.js", "site-actions.js", "bridge/bridge-actions.js"]) {
    const source = await readFile(new URL(`../site/${file}`, import.meta.url), "utf8");
    assert.equal(await readFile(new URL(file, SITE), "utf8"), source, `${file}: run npm run build`);
  }
  for (const file of ["business.js", "hours.js", "search.js", "booking.js", "shared-tools.js", "draft.js"]) {
    const source = await readFile(new URL(`../../shop-kit/js/${file}`, import.meta.url), "utf8");
    assert.equal(await readFile(new URL(`kit/${file}`, SITE), "utf8"), source, `kit/${file}: run npm run build`);
  }
});

test("index: another time zone, a wrong folder, a missing file and a double listing are refused", async () => {
  const away = { ...structuredClone(cafe), id: "away-cafe", timezone: "Asia/Kolkata" };
  const read = [{ business: cafe, problems: [] }, { business: away, problems: [] }, { business: cafe, problems: [] }];
  const built = buildIndex({ ...list, shops: ["corner-cafe", "away-cafe", "corner-cafe"] }, read, "https://millbrook.example", "public");
  assert.deepEqual(built.shops.map((s) => s.link), ["https://millbrook.example/s/corner-cafe/"]);
  assert.deepEqual(built.not_listed.map((m) => m.problems[0].problem), ["Another time zone", "Listed twice"]);
  assert.deepEqual((await readShop("nowhere")).problems[0].reasons, ["There is no shops/nowhere/business.json."]);
  assert.equal((await readShop("../etc")).problems[0].problem, "Not a shop folder");
});

test("open now: Saturday morning, Saturday night and Christmas Day", () => {
  assert.deepEqual(names(find("open=now", SAT_11)), ["corner-cafe", "corner-keys", "late-pharmacy"]);
  assert.deepEqual(names(find("open=now", SAT_2330)), ["late-pharmacy"]);
  assert.deepEqual(names(find("open=now", CHRISTMAS)), [], "every shop is closed on Christmas Day");
  assert.deepEqual(names(find("open=late")), ["late-pharmacy"]);
  // Without the filter, open shops come first.
  assert.equal(names(find("", SAT_2330))[0], "late-pharmacy");
});

test("search: every word must fit the shop, and its own items and prices come back", () => {
  const vegan = find("q=vegan lunch");
  assert.deepEqual(names(vegan), ["corner-cafe"]);
  assert.deepEqual(vegan.results[0].items.map((i) => `${i.name} ${i.price}`), ["Soup of the day £6.50", "Falafel wrap £7.50"]);

  const car = find("q=car key");
  assert.deepEqual(names(car), ["corner-keys"]);
  assert.equal(car.results[0].items[0].name, "Car key copy");

  assert.deepEqual(names(find("q=while you wait")), ["corner-keys"]);
  assert.deepEqual(names(find("q=pharmacy")), ["late-pharmacy"]);
  assert.deepEqual(names(find("q=vegan pharmacy")), [], "no shop has both");
});

test("search: when no item fits, the owner's own answer does", () => {
  const step = find("q=step-free");
  assert.deepEqual(names(step).sort(), ["corner-cafe", "late-pharmacy"]);
  for (const r of step.results) {
    assert.equal(r.answer.question, "Is there step-free access?");
    assert.deepEqual(r.items, []);
  }
  const dogs = find("q=dogs");
  assert.deepEqual(names(dogs), ["corner-cafe"]);
  assert.match(dogs.results[0].answer.answer, /very welcome/);
});

test("a picked day and time, and the kind and booking filters", () => {
  // Sunday 3 January 2027 at 12:00: the key shop is shut on Sundays.
  assert.deepEqual(names(find("open=now&day=2027-01-03&time=12:00", SAT_11)), ["corner-cafe", "late-pharmacy"]);
  const picked = find("day=2027-01-03&time=12:00", SAT_11);
  assert.equal(picked.moment.now, false);
  assert.equal(picked.results.find((r) => r.shop.business.id === "corner-keys").status.open, false);
  assert.deepEqual(names(find("kind=repair")), ["corner-keys"]);
  assert.equal(find("book=1").results.length, 3);
});

test("filters: from and to the address, ignoring anything malformed", () => {
  const f = parseFilters("q=vegan&open=late&kind=cafe&book=1&day=2027-01-03&time=09:30");
  assert.deepEqual(f, { q: "vegan", open: "late", kind: "cafe", book: true, day: "2027-01-03", time: "09:30" });
  assert.deepEqual(parseFilters(filtersToQuery(f)), f);
  assert.deepEqual(parseFilters("open=always&kind=castle&day=soon&time=25:00&book=yes"), { q: "", open: "", kind: "", book: false, day: "", time: "" });
  assert.equal(filtersToQuery(parseFilters("")), "");
  assert.equal(filtersToQuery(parseFilters("time=09:30")), "", "a time without a day means now");
});

test("quick buttons turn their own filters on and off", () => {
  const vegan = QUICK.find((q) => q.id === "vegan");
  const book = QUICK.find((q) => q.id === "can-book");
  let f = parseFilters("open=now");
  f = toggleQuick(vegan, f);
  assert.equal(f.q, "vegan");
  assert.equal(f.open, "now", "other filters stay");
  assert.ok(quickIsOn(vegan, f));
  f = toggleQuick(book, toggleQuick(vegan, f));
  assert.deepEqual([f.q, f.book], ["", true]);
  // Every quick button finds at least one demo shop on a Saturday morning.
  for (const q of QUICK) {
    const on = toggleQuick(q, parseFilters(""));
    assert.ok(findShops(index, on, SAT_11).results.length > 0, q.id);
  }
});
