// Tests for the "Add your shop" form's data: the draft <-> business.json conversion.
// Run: node --test "packages/shop-kit/test/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkBusiness } from "../js/business.js";
import { blank, businessToDraft, draftToBusiness, emptyDraft, formField, guessCurrency, parsePrice, parseTags, slugFor } from "../js/draft.js";

const cafe = JSON.parse(await readFile(new URL("../../../sites/neighbourhood/shops/corner-cafe/business.json", import.meta.url), "utf8"));

test("draft: small conversions the owner relies on", () => {
  assert.equal(slugFor("Corner Café"), "corner-cafe");
  assert.equal(slugFor("Smith & Sons — Keys!"), "smith-and-sons-keys");
  assert.deepEqual(parseTags("Vegan, while you wait, vegan,  "), ["vegan", "while-you-wait"]);
  assert.equal(parsePrice("3.20"), 3.2);
  assert.equal(parsePrice("£3.20"), 3.2);
  assert.equal(parsePrice("3,50"), 3.5);
  assert.equal(parsePrice("1,250"), 1250);
  assert.equal(parsePrice(""), undefined);
  assert.equal(parsePrice("3 for 5"), "3 for 5", "not a price: kept, so the check reports it");
  assert.equal(guessCurrency("en-IN"), "INR");
  assert.equal(guessCurrency("fr-FR"), "EUR");
  assert.equal(guessCurrency("xx"), "GBP");
});

test("draft: an existing business.json survives a round trip through the form", () => {
  const { business } = draftToBusiness(businessToDraft(cafe));
  assert.deepEqual(business, cafe);
});

test("draft: an empty form asks for the basics, with messages for the owner", () => {
  const { business } = draftToBusiness(emptyDraft({ timezone: "Asia/Kolkata", locale: "en-IN" }));
  assert.equal(business.currency, "INR");
  assert.equal(business.timezone, "Asia/Kolkata");
  assert.deepEqual(business.hours.sun, []);
  const fields = checkBusiness(business).errors.map((e) => e.field);
  assert.deepEqual(fields.sort(), ["address", "area", "contact", "id", "kind", "name"]);
});

test("draft: blank rows are dropped, and messages point at the row the owner sees", () => {
  const draft = businessToDraft(cafe);
  draft.offerings.splice(1, 0, blank.offering(), blank.offering());
  draft.offerings[4].price = "three pounds"; // the business's offerings[2]
  draft.faqs.unshift(blank.faq());
  draft.faqs[2].a = ""; // the business's faqs[1]
  draft.hours.mon.ranges.unshift(blank.range());
  draft.hours.mon.ranges.push({ open: "18:00", close: "17:00" });
  const { business, rowOf } = draftToBusiness(draft);
  assert.equal(business.offerings.length, cafe.offerings.length);
  const errors = checkBusiness(business).errors.map((e) => formField(e.field, rowOf));
  assert.deepEqual(errors.sort(), ["faqs[2].a", "hours.mon[2]", "offerings[4].price"]);
});

test("draft: booking, colour and design are optional", () => {
  const draft = businessToDraft(cafe);
  draft.booking.enabled = false;
  draft.color = "not a colour";
  const { business } = draftToBusiness(draft);
  assert.equal(business.booking, undefined);
  assert.deepEqual(business.theme, { style: "market" });
  assert.equal(checkBusiness(business).ok, true);
  draft.style = "";
  assert.equal(draftToBusiness(draft).business.theme, undefined);
});

test("draft: the website design round-trips, and an unknown one is refused", () => {
  const draft = businessToDraft({ ...cafe, theme: { primary: "#123456", style: "workshop" } });
  assert.equal(draft.style, "workshop");
  assert.deepEqual(draftToBusiness(draft).business.theme, { primary: "#123456", style: "workshop" });
  const bad = checkBusiness({ ...cafe, theme: { style: "neon" } });
  assert.ok(bad.errors.some((e) => e.field === "theme.style"));
  assert.ok(checkBusiness({ ...cafe, theme: { primary: "red" } }).errors.some((e) => e.field === "theme.primary"));
});
