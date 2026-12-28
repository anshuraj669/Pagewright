// Tests for the "Add your shop" form's data: the draft <-> business.json conversion.
// Run: node --test "packages/shop-kit/test/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { KINDS, SECTIONS, TEMPLATE_FOR_KIND, THEMES, checkBusiness, designOf } from "../js/business.js";
import { blank, businessToDraft, draftToBusiness, emptyDraft, formField, guessCurrency, parsePrice, parseTags, slugFor, templateDesign } from "../js/draft.js";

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

test("draft: booking is optional, and the template's own choices stay out of business.json", () => {
  const draft = businessToDraft(cafe);
  draft.booking.enabled = false;
  const { business } = draftToBusiness(draft);
  assert.equal(business.booking, undefined);
  assert.deepEqual(business.theme, { primary: "#8a4b2a", style: "market" });
  assert.equal(checkBusiness(business).ok, true);
  draft.color = "not a colour";
  draft.style = "";
  assert.equal(draftToBusiness(draft).business.theme, undefined);
});

test("draft: the template and every change to it round-trip, and unknown choices are refused", () => {
  const theme = { primary: "#123456", style: "workshop", accent: "#00ff88", font: "mono", hero: "banner", offers: "tiles", corners: "round", sections: ["faqs", "about", "offerings", "hours", "booking", "assistant"], hide: ["about"] };
  const draft = businessToDraft({ ...cafe, theme });
  assert.equal(draft.style, "workshop");
  assert.equal(draft.hero, "banner");
  assert.deepEqual(draftToBusiness(draft).business.theme, theme);
  assert.equal(checkBusiness({ ...cafe, theme }).ok, true);
  const refused = (t) => checkBusiness({ ...cafe, theme: t }).errors.map((e) => e.field);
  assert.deepEqual(refused({ style: "neon" }), ["theme.style"]);
  assert.deepEqual(refused({ primary: "red" }), ["theme.primary"]);
  assert.deepEqual(refused({ font: "comic", hero: "side", offers: "list", corners: "wavy", accent: "blue" }), ["theme.accent", "theme.font", "theme.hero", "theme.offers", "theme.corners"]);
  assert.deepEqual(refused({ sections: ["about", "about"] }), ["theme.sections"]);
  assert.deepEqual(refused({ hide: ["hours"] }), ["theme.hide"]);
});

test("templates: every kind of shop has its own, and designOf fills in its defaults", () => {
  assert.deepEqual(Object.keys(TEMPLATE_FOR_KIND).sort(), Object.keys(KINDS).sort());
  assert.equal(new Set(Object.values(TEMPLATE_FOR_KIND)).size, Object.keys(KINDS).length);
  const layouts = new Set(Object.values(THEMES).map((t) => `${t.defaults.hero}/${t.defaults.offers}/${t.defaults.font}`));
  assert.equal(layouts.size, Object.keys(THEMES).length, "no two templates share a layout and fonts");
  for (const t of Object.values(THEMES)) assert.deepEqual([...t.defaults.sections].sort(), Object.keys(SECTIONS).sort());
  const salon = designOf({ kind: "beauty" });
  assert.equal(salon.style, "salon");
  assert.equal(salon.hero, THEMES.salon.defaults.hero);
  const mine = designOf({ kind: "beauty", theme: { style: "bistro", sections: ["faqs"], hide: ["faqs", "hours"] } });
  assert.equal(mine.style, "bistro");
  assert.equal(mine.sections[0], "faqs");
  assert.equal(mine.sections.length, 6);
  assert.deepEqual(mine.hide, ["faqs"]);
  assert.deepEqual(templateDesign("studio").sections, THEMES.studio.defaults.sections);
});
