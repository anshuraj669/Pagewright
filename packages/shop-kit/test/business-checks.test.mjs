// Every rule of business.json, and every rule of a booking, one mistake at a time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkBusiness, isRealDate, priceText } from "../js/business.js";
import { bookingMessage, checkBooking } from "../js/booking.js";

const cafe = JSON.parse(await readFile(new URL("../../../sites/neighbourhood/shops/corner-cafe/business.json", import.meta.url), "utf8"));
const errorsOf = (changes) => checkBusiness({ ...structuredClone(cafe), ...changes }).errors ?? [];
const hours = (day) => ({ hours: { ...cafe.hours, mon: day } });
const contact = (changes) => ({ contact: { ...cafe.contact, ...changes } });
const booking = (changes) => ({ booking: { ...cafe.booking, ...changes } });
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

const MISTAKES = [
  ["an unknown version", { version: 2 }, "version"],
  ["a web name over 40 characters", { id: "a".repeat(41) }, "id"],
  ["a missing name", { name: "" }, "name"],
  ["a name that is not text", { name: 42 }, "name"],
  ["a name of only spaces", { name: "   " }, "name"],
  ["a name over 80 characters", { name: "x".repeat(81) }, "name"],
  ["an unknown kind", { kind: "casino" }, "kind"],
  ["a kind every object has", { kind: "constructor" }, "kind"],
  ["a long description", { tagline: "x".repeat(141) }, "tagline"],
  ["a missing address", { address: undefined }, "address"],
  ["a missing time zone", { timezone: undefined }, "timezone"],
  ["a currency that is not a code", { currency: "pounds" }, "currency"],
  ["a lower-case currency", { currency: "gbp" }, "currency"],
  ["a language that is not text", { locale: 5 }, "locale"],
  ["missing hours", { hours: undefined }, "hours"],
  ["hours as a list", { hours: [] }, "hours"],
  ["a day that is not a list", hours("09:00-17:00"), "hours.mon"],
  ["a time without a pair", hours([["09:00"]]), "hours.mon[0]"],
  ["a time that does not exist", hours([["09:00", "25:00"]]), "hours.mon[0]"],
  ["a zero-length opening", hours([["09:00", "09:00"]]), "hours.mon[0]"],
  ["closures that are not a list", { closures: {} }, "closures"],
  ["too many closures", { closures: many(31, () => ({ from: "2027-01-01" })) }, "closures"],
  ["an empty closure", { closures: [null] }, "closures[0].from"],
  ["a closure ending before it starts", { closures: [{ from: "2027-01-02", to: "2027-01-01" }] }, "closures[0].to"],
  ["a long closure note", { closures: [{ from: "2027-01-02", note: "x".repeat(81) }] }, "closures[0].note"],
  ["too many items", { offerings: many(61, (i) => ({ name: `Item ${i}` })) }, "offerings"],
  ["an empty item", { offerings: [null] }, "offerings[0]"],
  ["an item without a name", { offerings: [{ price: 1 }] }, "offerings[0].name"],
  ["a negative price", { offerings: [{ name: "Tea", price: -1 }] }, "offerings[0].price"],
  ["a price as text", { offerings: [{ name: "Tea", price: "3.20" }] }, "offerings[0].price"],
  ["a from-price that is not yes or no", { offerings: [{ name: "Tea", price: 1, priceFrom: "yes" }] }, "offerings[0].priceFrom"],
  ["too many tags", { offerings: [{ name: "Tea", tags: many(7, (i) => `t${i}`) }] }, "offerings[0].tags"],
  ["too many questions", { faqs: many(11, () => ({ q: "Why?", a: "Because" })) }, "faqs"],
  ["a question without an answer", { faqs: [{ q: "Are you open?" }] }, "faqs[0].a"],
  ["an empty question", { faqs: [null] }, "faqs[0].q"],
  ["a bad email", contact({ email: "hello@cafe" }), "contact.email"],
  ["a phone number with letters", contact({ phone: "call me" }), "contact.phone"],
  ["an unknown booking channel", booking({ via: "fax" }), "booking.via"],
  ["an empty booking choice", booking({ options: ["Table", " "] }), "booking.options"],
  ["too many booking choices", booking({ options: many(9, (i) => `Choice ${i}`) }), "booking.options"],
  ["a booking for nobody", booking({ maxPeople: 0 }), "booking.maxPeople"],
  ["a booking for half a person", booking({ maxPeople: 2.5 }), "booking.maxPeople"],
  ["a long booking note", booking({ note: "x".repeat(201) }), "booking.note"],
  ["an empty booking section", { booking: null }, "booking"],
  ["a theme that is not an object", { theme: "blue" }, "theme"],
  ["a colour by name", { theme: { primary: "red" } }, "theme.primary"],
  ["a second colour by name", { theme: { accent: "red" } }, "theme.accent"],
  ["a section listed twice", { theme: { sections: ["about", "about"] } }, "theme.sections"],
  ["hiding the opening hours", { theme: { hide: ["hours"] } }, "theme.hide"],
];

for (const [what, changes, field] of MISTAKES) {
  test(`business.json: refuses ${what}`, () => {
    const errors = errorsOf(changes);
    assert.ok(errors.some((e) => e.field === field), `expected ${field}, got ${JSON.stringify(errors)}`);
    assert.ok(errors.every((e) => e.message.length > 5 && !/undefined|\[object/.test(e.message)), "messages an owner can read");
  });
}

test("business.json: values exactly at the limits are accepted", () => {
  assert.deepEqual(errorsOf({
    id: "a".repeat(40),
    name: "x".repeat(80),
    hours: { mon: [["00:00", "12:00"], ["12:00", "24:00"]] },
    closures: many(30, () => ({ from: "2028-02-29", to: "2028-02-29" })),
    offerings: many(60, (i) => ({ name: `Item ${i}`, price: 0, tags: many(6, (n) => `t${n}`) })),
    faqs: many(10, () => ({ q: "Why", a: "x".repeat(600) })),
    ...booking({ maxPeople: 50, options: many(8, (i) => `Choice ${i}`) }),
  }), []);
});

test("business.json: several mistakes are all reported at once", () => {
  assert.deepEqual(errorsOf({ name: "", kind: "x", address: "" }).map((e) => e.field), ["name", "kind", "address"]);
});

test("dates: only real calendar days", () => {
  for (const day of ["2028-02-29", "2026-12-31"]) assert.equal(isRealDate(day), true, day);
  for (const day of ["2027-02-29", "2026-13-01", "2026-04-31", "2026-1-1", "", null, 20261231]) assert.equal(isRealDate(day), false, String(day));
});

test("prices: free, from, and none", () => {
  assert.equal(priceText(cafe, { price: 0 }), "£0.00");
  assert.equal(priceText(cafe, { price: 12, priceFrom: true }), "from £12.00");
  assert.equal(priceText(cafe, {}), "");
});

// ---------- bookings, checked on Saturday 12 December 2026 at 10:00 in London
const NOW = new Date("2026-12-12T10:00:00Z");
const ask = { what: "Table", date: "2026-12-12", time: "11:00", people: 2, name: "Ana" };
const check = (changes, business = cafe) => checkBooking(business, { ...ask, ...changes }, NOW);

for (const [what, changes, field] of [
  ["something the shop does not offer", { what: "Helicopter" }, "what"],
  ["a date that does not exist", { date: "2027-02-30" }, "date"],
  ["a missing date", { date: undefined }, "date"],
  ["a time in words", { time: "noon" }, "time"],
  ["a time that does not exist", { time: "24:00" }, "time"],
  ["yesterday", { date: "2026-12-11" }, "date"],
  ["this very minute", { time: "10:00" }, "date"],
  ["91 days ahead", { date: "2027-03-13" }, "date"],
  ["closing time", { time: "16:00" }, "time"],
  ["Christmas Day", { date: "2026-12-25" }, "time"],
  ["too many people", { people: 9 }, "people"],
  ["nobody", { people: 0 }, "people"],
  ["half a person", { people: 1.5 }, "people"],
  ["no name", { name: " " }, "name"],
  ["a very long note", { note: "x".repeat(301) }, "note"],
]) {
  test(`booking: refuses ${what}`, () => {
    const result = check(changes);
    assert.equal(result.ok, false);
    assert.equal(result.field, field, result.reason);
    assert.ok(result.reason);
  });
}

test("booking: the first and last possible moments are accepted", () => {
  assert.equal(check({ time: "10:01" }).ok, true);
  assert.equal(check({ time: "15:59" }).ok, true);
  assert.equal(check({ date: "2027-03-12", people: 8 }).ok, true, "90 days ahead, the largest group");
});

test("booking: 'today' is the shop's day, not the visitor's or the server's", () => {
  // 23:30 UTC on Friday is already 08:30 on Saturday in Tokyo.
  const tokyo = { ...cafe, timezone: "Asia/Tokyo" };
  const at = new Date("2026-12-11T23:30:00Z");
  assert.equal(checkBooking(tokyo, { ...ask, date: "2026-12-11", time: "16:00" }, at).field, "date");
  assert.equal(checkBooking(tokyo, { ...ask, date: "2026-12-12", time: "09:00" }, at).ok, true);
});

test("booking: a shop that takes none says so", () => {
  assert.match(check({}, { ...cafe, booking: undefined }).reason, /does not take bookings/);
});

test("booking message: each channel's link carries the request, and odd text cannot add to it", () => {
  const checked = check({ name: "Ana & Bo", note: "Window?&bcc=x@evil.example #1" });
  const email = bookingMessage(cafe, checked);
  const url = new URL(email.link);
  assert.equal(url.pathname, cafe.contact.email);
  assert.deepEqual([...url.searchParams.keys()], ["subject", "body"], "no extra mail fields");
  assert.equal(url.searchParams.get("body"), email.message);
  assert.match(email.message, /Table for 2 people, on Saturday 12 December.* at 11:00/);

  const via = (channel) => bookingMessage({ ...cafe, contact: { phone: "+44 (20) 7946-0123", whatsapp: "+44 7700 900456" }, booking: { via: channel } }, checked);
  const whatsapp = new URL(via("whatsapp").link);
  assert.equal(whatsapp.origin + whatsapp.pathname, "https://wa.me/447700900456");
  assert.equal(whatsapp.searchParams.get("text"), email.message);
  assert.equal(via("phone").link, "tel:+442079460123");
});
