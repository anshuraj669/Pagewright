// A shop's map position: optional, checked, and kept through the owner's form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkBusiness, mapLink } from "../js/business.js";
import { businessToDraft, draftToBusiness } from "../js/draft.js";
import { businessFromDraft } from "../server/api.js";

const cafe = JSON.parse(await readFile(new URL("../../../sites/neighbourhood/shops/corner-cafe/business.json", import.meta.url), "utf8"));
const errorsFor = (location) => (checkBusiness({ ...cafe, location }).errors ?? []).map((e) => e.field);
const typed = (lat, lng) => draftToBusiness({ ...businessToDraft(cafe), location: { lat, lng } }).business.location;

test("position: optional, and anywhere on Earth", () => {
  for (const ok of [undefined, { lat: 0, lng: 0 }, { lat: -90, lng: 180 }, { lat: 51.5, lng: -0.12 }]) assert.deepEqual(errorsFor(ok), [], JSON.stringify(ok));
});

test("position: anything else is explained to the owner", () => {
  for (const bad of [null, "51.5,-0.1", [], {}, { lat: 51.5 }, { lat: 91, lng: 0 }, { lat: 0, lng: -181 }, { lat: "51.5", lng: 0 }, { lat: NaN, lng: 0 }]) {
    assert.deepEqual(errorsFor(bad), ["location"], JSON.stringify(bad));
  }
});

test("position: what the owner types becomes numbers, or a problem to fix", () => {
  assert.deepEqual(typed("51.507351", " -0.127758 "), { lat: 51.50735, lng: -0.12776 });
  assert.deepEqual(typed("51,5", "-0,12"), { lat: 51.5, lng: -0.12 }, "a decimal comma");
  assert.equal(typed("", " "), undefined, "left empty");
  assert.deepEqual(errorsFor(typed("51.5", "")), ["location"], "only half filled in");
  assert.deepEqual(errorsFor(typed("north", "0")), ["location"]);
});

test("position: survives the form, and drafts saved before positions existed still work", () => {
  const placed = { ...cafe, location: { lat: 51.5, lng: 0 } };
  assert.deepEqual(draftToBusiness(businessToDraft(placed)).business, placed);
  const { location, ...old } = businessToDraft(cafe);
  const business = businessFromDraft(old, "corner-cafe");
  assert.equal(business.location, undefined);
  assert.equal(checkBusiness(business).ok, true);
});

test("position: the map link uses it, else the address", () => {
  assert.match(mapLink({ ...cafe, location: { lat: 51.5, lng: -0.12 } }), /mlat=51\.5&mlon=-0\.12#map=17\/51\.5\/-0\.12$/);
  assert.equal(new URL(mapLink(cafe)).searchParams.get("query"), cafe.address);
});
