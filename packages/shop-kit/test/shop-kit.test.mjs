// Tests for Shop Kit: business.json checks, opening hours, search, booking and the
// page's WebMCP tools. Run: node --test "packages/shop-kit/test/*.test.mjs"
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../../../vendor/agentify-website/runtime/actions.js";
import { ModelContextPolyfill } from "../../webmcp-agentify/src/webmcp-polyfill.js";
import { agentify } from "../../webmcp-agentify/src/webmcp-agentify.js";
import { checkBusiness, priceText } from "../template/js/business.js";
import { openingStatus, statusAt, upcomingClosures, weekHours } from "../template/js/hours.js";
import { findAnswers, searchOfferings } from "../template/js/search.js";
import { bookingMessage, checkBooking } from "../template/js/booking.js";
import { sharedTools } from "../template/js/shared-tools.js";
import { registerPageTools } from "../template/js/page-tools.js";

const SHOPS = new URL("../../../sites/shops/", import.meta.url);
const cafe = JSON.parse(await readFile(new URL("corner-cafe/business.json", SHOPS), "utf8"));
const at = (iso) => new Date(iso);
const copy = (overrides) => ({ ...structuredClone(cafe), ...overrides });
const fieldsOf = (result) => result.errors.map((e) => e.field);

test("business.json: every demo shop is valid", async () => {
  for (const entry of await readdir(SHOPS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const data = JSON.parse(await readFile(new URL(`${entry.name}/business.json`, SHOPS), "utf8"));
    assert.deepEqual(checkBusiness(data), { ok: true }, entry.name);
  }
});

test("business.json: each mistake gets a message for the owner", () => {
  assert.deepEqual(fieldsOf(checkBusiness(copy({ hours: { ...cafe.hours, mon: [["17:00", "09:00"]] } }))), ["hours.mon[0]"]);
  assert.match(checkBusiness(copy({ hours: { ...cafe.hours, mon: [["17:00", "09:00"]] } })).errors[0].message, /end at 24:00/);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ hours: { ...cafe.hours, tue: [["09:00", "13:00"], ["12:00", "17:00"]] } }))), ["hours.tue[1]"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ hours: { ...cafe.hours, monday: [] } }))), ["hours.monday"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ timezone: "Mars/Olympus" }))), ["timezone"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ currency: undefined }))), ["currency"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ contact: {}, booking: undefined }))), ["contact"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ booking: { ...cafe.booking, via: "whatsapp" } }))), ["booking.via"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ contact: { whatsapp: "07700 900123" }, booking: undefined }))), ["contact.whatsapp"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ id: "Corner Café" }))), ["id"]);
  assert.deepEqual(fieldsOf(checkBusiness(copy({ closures: [{ from: "2026-02-30" }] }))), ["closures[0].from"]);
  const badTag = copy({ offerings: [{ name: "Soup", price: 5, tags: ["Vegan Soup"] }] });
  assert.deepEqual(fieldsOf(checkBusiness(badTag)), ["offerings[0].tags"]);
  assert.equal(checkBusiness([]).ok, false);
});

test("hours: open, closing soon, closed, and the next opening (London, winter)", () => {
  // Saturday 12 December 2026; London is on UTC in winter.
  assert.equal(openingStatus(cafe, at("2026-12-12T11:00:00Z")).text, "Open until 16:00");
  assert.equal(openingStatus(cafe, at("2026-12-12T15:45:00Z")).status, "closing-soon");
  const evening = openingStatus(cafe, at("2026-12-12T16:30:00Z"));
  assert.equal(evening.open, false);
  assert.equal(evening.text, "Closed, opens tomorrow at 09:00");
  assert.equal(openingStatus(cafe, at("2026-12-13T08:45:00Z")).status, "opening-soon");
});

test("hours: closures skip days, and summer time is the shop's local time", () => {
  // Thursday 24 December after closing: closed 25 and 26, a Sunday opening on 27.
  assert.equal(openingStatus(cafe, at("2026-12-24T17:30:00Z")).text, "Closed, opens Sunday 27 December at 09:00");
  const christmas = openingStatus(cafe, at("2026-12-25T10:00:00Z"));
  assert.equal(christmas.text, "Closed today: Christmas, opens Sunday 27 December at 09:00");
  assert.equal(christmas.closure_note, "Christmas");
  // Monday 14 June 2027, 07:00 UTC is 08:00 in London (summer time): open since 07:30.
  const summer = openingStatus(cafe, at("2027-06-14T07:00:00Z"));
  assert.equal(summer.local_time, "08:00");
  assert.equal(summer.open, true);
  assert.deepEqual(upcomingClosures(cafe, "2026-12-26").map((c) => c.text), ["Friday 25 December to Saturday 26 December: Christmas", "Friday 1 January: New Year's Day"]);
  assert.equal(weekHours(cafe)[5].text, "08:30–16:00");
});

test("hours: late opening runs past midnight with 24:00 and 00:00", () => {
  const bar = copy({ closures: [], hours: { fri: [["18:00", "24:00"]], sat: [["00:00", "02:00"], ["18:00", "24:00"]], sun: [["00:00", "01:00"]] } });
  assert.equal(checkBusiness(bar).ok, true);
  assert.equal(statusAt(bar, "2026-12-11", 23 * 60).text, "Open until 02:00 tomorrow");
  assert.equal(statusAt(bar, "2026-12-12", 60).text, "Open until 02:00");
  // The 00:00 on Saturday continues Friday night, so it is not "the next opening".
  assert.equal(statusAt(bar, "2026-12-11", 17 * 60).text, "Closed, opens today at 18:00");
  assert.equal(statusAt(bar, "2026-12-12", 3 * 60).text, "Closed, opens today at 18:00");
  assert.equal(statusAt(bar, "2026-12-13", 2 * 60).text, "Closed, opens Friday 18 December at 18:00");
});

test("search: words, tags and prices, in the owner's words", () => {
  const vegan = searchOfferings(cafe, { query: "vegan" });
  assert.deepEqual(vegan.items.map((i) => i.name), ["Oat milk latte", "Pot of tea", "Soup of the day", "Falafel wrap", "Banana bread"]);
  assert.equal(searchOfferings(cafe, { query: "oat milk" }).items[0].name, "Oat milk latte");
  assert.deepEqual(searchOfferings(cafe, { tag: "lunch" }).items.map((i) => i.name), ["Soup of the day", "Cheese and pickle toastie", "Falafel wrap"]);
  assert.deepEqual(searchOfferings(cafe, { maxPrice: 3 }).items.map((i) => i.price), ["£2.80", "£3.00"]);
  assert.equal(searchOfferings(cafe, { query: "pizza" }).count, 0);
  assert.equal(searchOfferings(cafe).count, cafe.offerings.length);
  assert.equal(priceText(cafe, cafe.offerings.at(-1)), "from £32.00");
});

test("answers: best match first, quoted as written", () => {
  assert.equal(findAnswers(cafe, "can I bring my dog?").answers[0].question, "Are dogs allowed?");
  assert.equal(findAnswers(cafe, "is it step-free").answers[0].question, "Is there step-free access?");
  assert.equal(findAnswers(cafe, "do you take cash").answers[0].answer, cafe.faqs[5].a);
  assert.deepEqual(findAnswers(cafe, "parking").answers, []);
  assert.equal(findAnswers(cafe).answers.length, cafe.faqs.length);
});

test("booking: checked against the opening hours, and nothing is sent", () => {
  const now = at("2026-12-10T09:00:00Z");
  const good = { what: "Table", date: "2026-12-12", time: "12:30", people: 4, name: "  Ana   Silva ", note: "A high chair, please" };
  const checked = checkBooking(cafe, good, now);
  assert.equal(checked.ok, true);
  assert.equal(checked.name, "Ana Silva");
  assert.equal(checked.when, "Saturday 12 December at 12:30");
  assert.equal(checkBooking(cafe, { ...good, time: "16:30" }, now).field, "time");
  assert.match(checkBooking(cafe, { ...good, date: "2026-12-25" }, now).reason, /closed then \(Closed that day: Christmas/);
  assert.equal(checkBooking(cafe, { ...good, date: "2026-12-09" }, now).reason, "That time has already passed.");
  assert.equal(checkBooking(cafe, { ...good, date: "2027-06-01" }, now).field, "date");
  assert.equal(checkBooking(cafe, { ...good, people: 9 }, now).field, "people");
  assert.equal(checkBooking(cafe, { ...good, what: "Party room" }, now).field, "what");
  assert.equal(checkBooking(cafe, { ...good, name: "" }, now).field, "name");
  assert.equal(checkBooking(copy({ booking: undefined }), good, now).ok, false);

  const email = bookingMessage(cafe, checked);
  assert.equal(email.via, "email");
  assert.match(email.message, /I'd like to book: Table for 4 people, on Saturday 12 December at 12:30\./);
  assert.ok(email.link.startsWith("mailto:hello@cornercafe.example?subject=Booking%20request%3A%20Table"));
  const whatsapp = bookingMessage(copy({ contact: { whatsapp: "+44 7700 900123" }, booking: { ...cafe.booking, via: "whatsapp" } }), checked);
  assert.ok(whatsapp.link.startsWith("https://wa.me/447700900123?text=Hello%20Corner%20Caf%C3%A9"));
});

test("tools: five WebMCP tools; four reads and one write that only fills the form", async () => {
  const context = new ModelContextPolyfill();
  const prepared = [];
  const app = { booking: { prepare: (args) => { prepared.push(args); return { ok: true, sent: false }; } } };
  const names = await registerPageTools(context, cafe, app, "http://127.0.0.1:8190/", () => at("2026-12-12T11:00:00Z"));
  assert.deepEqual(names, ["get_shop_info", "check_opening", "search_offerings", "get_answers", "prepare_booking"]);
  const registry = new ActionRegistry();
  const report = await agentify({ context })({ register: (d) => registry.register({ base: "http://127.0.0.1:8190", network: "corner_cafe" }, d) });
  assert.deepEqual(report.skipped, []);
  const effects = Object.fromEntries(report.actions.map((a) => [a.name, a.effect]));
  assert.deepEqual(effects, { get_shop_info: "read", check_opening: "read", search_offerings: "read", get_answers: "read", prepare_booking: "write" });

  const info = await context.executeTool("get_shop_info", {});
  assert.equal(info.open_now, "Open until 16:00");
  assert.equal(info.local_time, "2026-12-12 11:00 (Europe/London)");
  assert.deepEqual(info.booking.what, ["Table", "Whole cake"]);
  assert.deepEqual((await context.executeTool("check_opening", { date: "2026-12-25" })).hours, "Closed: Christmas");
  assert.equal((await context.executeTool("check_opening", { date: "2026-12-13" })).hours, "09:00–14:00");
  assert.equal((await context.executeTool("check_opening", { date: "2026-12-13", time: "15:00" })).text, "Closed, opens tomorrow at 07:30");
  assert.equal((await context.executeTool("check_opening", { date: "13/12/2026" })).field, "date");
  await context.executeTool("prepare_booking", { date: "2026-12-12", time: "13:00", name: "Ana" });
  assert.deepEqual(prepared, [{ date: "2026-12-12", time: "13:00", name: "Ana" }]);
});

test("tools: a shop without bookings has no booking tool, and reads repeat exactly", async () => {
  const context = new ModelContextPolyfill();
  const names = await registerPageTools(context, copy({ booking: undefined }), {}, "http://127.0.0.1:8190/");
  assert.equal(names.includes("prepare_booking"), false);
  const shared = new ModelContextPolyfill();
  for (const tool of sharedTools(cafe, "http://127.0.0.1:8190/", () => at("2026-12-12T11:00:00Z"))) await shared.registerTool(tool);
  for (const [name, input] of Object.entries({ get_shop_info: {}, search_offerings: { query: "vegan" }, get_answers: { question: "dogs" }, check_opening: {} })) {
    assert.deepEqual(await shared.executeTool(name, input), await shared.executeTool(name, input));
  }
});
