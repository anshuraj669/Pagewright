// Shops near the visitor: distances, the order of the list, each shop's own time zone, and
// what the assistant is told. The visitor stands at Charing Cross, London.
// Run: node --test "packages/neighbourhood/test/*.test.mjs"   (after npm run build)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { findShops, parseFilters } from "../../../sites/neighbourhood/js/filters.js";
import { readTools } from "../../../sites/neighbourhood/js/helper-tools.js";
import { NEARBY_KM, askPosition, distanceKm, distanceText, distanceTo } from "../../../sites/neighbourhood/js/near.js";

const index = JSON.parse(await readFile(new URL("../../../sites/neighbourhood/shops-index.json", import.meta.url), "utf8"));
const cafe = index.shops[0].business;
const HERE = { lat: 51.5074, lng: -0.1278 };
const SAT_11 = new Date("2027-01-02T11:00:00Z");

/** An owner's published shop. */
function owned(id, location, changes = {}) {
  return { id, link: `http://localhost:8200/s/${id}/`, business: { ...structuredClone(cafe), id, name: id, ...(location ? { location } : {}), ...changes } };
}
const BRIXTON = owned("brixton", { lat: 51.4613, lng: -0.1156 });
const SOHO = owned("soho", { lat: 51.5136, lng: -0.1365 });
const PARIS = owned("paris", { lat: 48.8566, lng: 2.3522 }, { timezone: "Europe/Paris" });
const UNKNOWN = owned("unknown", null);
const all = { ...index, shops: [...index.shops, PARIS, UNKNOWN, BRIXTON, SOHO] };
const ids = ({ results }) => results.map((r) => r.shop.id);
const find = (query, options, at = SAT_11) => findShops(all, parseFilters(query), at, options);

test("distance: known distances, across the date line, and to the same place", () => {
  assert.ok(Math.abs(distanceKm(HERE, PARIS.business.location) - 344) < 2);
  assert.ok(Math.abs(distanceKm({ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 }) - 22.2) < 0.1);
  assert.ok(Math.abs(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 }) - 20015) < 1, "the far side of the world");
  assert.equal(distanceKm(HERE, HERE), 0);
});

test("distance: in words a visitor can use", () => {
  assert.deepEqual([0, 0.349, 0.974, 0.98, 2.44, 9.94, 9.96, 14.4].map(distanceText),
    ["50 m away", "350 m away", "950 m away", "1.0 km away", "2.4 km away", "9.9 km away", "10 km away", "14 km away"]);
});

test("near: nearest first, then shops with no position, then the demos; far ones are counted", () => {
  const found = find("", { near: HERE });
  assert.deepEqual(ids(found).slice(0, 3), ["soho", "brixton", "unknown"]);
  assert.deepEqual(ids(found).slice(3).sort(), ["corner-cafe", "corner-keys", "late-pharmacy"]);
  assert.equal(found.farAway, 1, "Paris");
  assert.ok(found.results[0].km < 1 && found.results[1].km > 5);
  assert.ok(found.results.slice(2).every((r) => r.km === null));
});

test("near: a search still applies, and only fitting shops count as further away", () => {
  assert.deepEqual(ids(find("q=car key", { near: HERE })), ["corner-keys"]);
  assert.equal(find("q=car key", { near: HERE }).farAway, 0);
});

test("near: a shop someone links to is listed however far it is", () => {
  const found = find("", { near: HERE, keep: "paris" });
  assert.ok(ids(found).includes("paris"));
  assert.equal(found.farAway, 0);
});

test("near: without a location every shop is listed, the demos last", () => {
  const found = find("");
  assert.equal(found.results.length, all.shops.length);
  assert.equal(found.farAway, 0);
  assert.ok(ids(found).slice(-3).every((id) => index.shops.some((s) => s.id === id)));
});

test("near: a demo shop never has a distance, even if its file has a position", () => {
  assert.equal(distanceTo({ demo: true, business: { ...cafe, location: HERE } }, HERE), null);
  assert.equal(distanceTo(UNKNOWN, HERE), null);
  assert.equal(distanceTo(SOHO, null), null);
});

test("near: the limit is the limit", () => {
  const north = (km) => owned("edge", { lat: HERE.lat + km / 111.195, lng: HERE.lng });
  const listed = (km) => findShops({ ...index, shops: [north(km)] }, parseFilters(""), SAT_11, { near: HERE }).results.length;
  assert.deepEqual([listed(NEARBY_KM - 0.1), listed(NEARBY_KM + 0.1)], [1, 0]);
});

test("time zones: 'open now' is worked out where each shop is", () => {
  // 03:30 UTC on Saturday: 09:00 in Kolkata, still night in London.
  const at = new Date("2027-01-02T03:30:00Z");
  const kolkata = owned("kolkata", null, { timezone: "Asia/Kolkata" });
  const mixed = { ...index, shops: [kolkata, SOHO] };
  assert.deepEqual(ids(findShops(mixed, parseFilters("open=now"), at)), ["kolkata"]);
  // A picked time is the shop's local time, the same for both.
  assert.equal(findShops(mixed, parseFilters("open=now&day=2027-01-02&time=12:00"), at).results.length, 2);
});

test("assistant: gets distances and demo labels, never the visitor's position", () => {
  const [tool] = readTools(all, () => SAT_11, () => HERE);
  const out = tool.execute({});
  assert.match(out.location, /^shared/);
  assert.equal(out.further_away, 1);
  assert.equal(out.shops[0].name, "soho");
  assert.match(out.shops[0].distance, /m away$/);
  assert.equal(out.shops[0].demo, undefined);
  assert.equal(out.shops.at(-1).demo, true);
  assert.equal(out.shops.at(-1).distance, undefined);
  assert.doesNotMatch(JSON.stringify(out), /51\.5|0\.127/);

  const other = readTools(all, () => SAT_11)[0].execute({});
  assert.match(other.location, /^not shared/, "other sites' assistants get no location");
  assert.ok(other.shops.every((s) => s.distance === undefined));
});

test("asking the browser: allowed, refused, not found and not supported", async () => {
  const fake = (fn) => ({ getCurrentPosition: fn });
  assert.deepEqual(await askPosition(fake((ok) => ok({ coords: { latitude: 1, longitude: 2, accuracy: 9 } }))), { near: { lat: 1, lng: 2 }, accuracy: 9 });
  assert.deepEqual(await askPosition(fake((_, no) => no({ code: 1 }))), { problem: "denied" });
  assert.deepEqual(await askPosition(fake((_, no) => no({ code: 3 }))), { problem: "failed" });
  assert.deepEqual(await askPosition(null), { problem: "unsupported" });
});
