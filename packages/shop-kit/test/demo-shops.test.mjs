// Tests for the demo neighbourhood: the three shops in sites/shops/ and the broken shop in
// sites/broken-shop/. The three shops must be ones an owner can make with the form, and
// between them they cover what the helper relies on: every booking channel, a lunch
// break, hours past midnight and holiday closures. The broken shop must fail for the
// reasons its README lists, so the join check (step 6) has something real to refuse.
// Run: node --test "packages/shop-kit/test/*.test.mjs"   (after npm run build:shops)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AgentNetwork, validateNetwork } from "../../../vendor/agentify-website/runtime/kernel.js";
import { checkBusiness, minutesOf as min } from "../template/js/business.js";
import { statusAt, weekHours } from "../template/js/hours.js";
import { hoconForShop } from "../src/agent-files.js";
import { businessToDraft, draftToBusiness } from "../maker/draft.js";

const SITES = new URL("../../../sites/", import.meta.url);
const read = async (file) => JSON.parse(await readFile(new URL(file, SITES), "utf8"));
const SHOPS = ["corner-cafe", "corner-keys", "late-pharmacy"];
const shops = Object.fromEntries(await Promise.all(SHOPS.map(async (id) => [id, await read(`shops/${id}/business.json`)])));

test("demo shops: valid, and each one is exactly what the form makes", () => {
  for (const [id, business] of Object.entries(shops)) {
    assert.deepEqual(checkBusiness(business), { ok: true }, id);
    assert.equal(business.id, id, `${id}: the folder is named after the web name`);
    const { business: fromForm } = draftToBusiness(businessToDraft(business));
    assert.deepEqual(fromForm, business, `${id}: the form gives back the same business.json`);
  }
});

test("demo shops: one neighbourhood, with every booking channel", () => {
  assert.deepEqual(new Set(Object.values(shops).map((b) => b.area)), new Set(["Millbrook"]));
  assert.deepEqual(Object.values(shops).map((b) => b.booking.via).sort(), ["email", "phone", "whatsapp"]);
  assert.deepEqual(Object.values(shops).map((b) => b.kind).sort(), ["cafe", "health", "repair"]);
});

test("demo shops: a lunch break, hours past midnight and holiday closures", () => {
  const keys = shops["corner-keys"];
  // Monday 4 January 2027.
  assert.equal(statusAt(keys, "2027-01-04", min("10:00")).status, "open");
  assert.equal(statusAt(keys, "2027-01-04", min("12:45")).status, "closed", "closed for lunch");
  assert.match(statusAt(keys, "2027-01-04", min("12:45")).text, /13:30/);
  assert.equal(statusAt(keys, "2026-12-28", min("10:00")).status, "closed", "Christmas break");

  const pharmacy = shops["late-pharmacy"];
  // Saturday 2 January 2027 at 01:30 is still Friday night.
  assert.equal(statusAt(pharmacy, "2027-01-02", min("01:30")).status, "closing-soon");
  assert.equal(statusAt(pharmacy, "2027-01-02", min("03:00")).status, "closed");
  assert.equal(statusAt(pharmacy, "2026-12-29", min("23:00")).status, "open", "late on a weekday");
  assert.equal(statusAt(pharmacy, "2026-12-25", min("12:00")).status, "closed", "Christmas Day");
  assert.equal(statusAt(pharmacy, "2026-12-26", min("12:00")).status, "open", "open on Boxing Day");
  // Friday 25 December is closed, so Friday night's 00:00 to 02:00 on Saturday is too.
  assert.equal(statusAt(pharmacy, "2026-12-26", min("01:00")).status, "closed", "no late night after a closed day");
  assert.equal(statusAt(pharmacy, "2026-12-25", min("12:00")).next_opening, "tomorrow at 09:00");
  assert.deepEqual(weekHours(pharmacy).map((d) => d.text), [
    "08:00–24:00", "08:00–24:00", "08:00–24:00", "08:00–24:00", "08:00–02:00", "09:00–02:00", "10:00–24:00",
  ], "late nights read as one stretch");
});

test("demo shops: only the pharmacy's assistant is told not to give medical advice", () => {
  for (const [id, business] of Object.entries(shops)) {
    assert.equal(/Never give medical advice/.test(hoconForShop(business)), business.kind === "health", id);
  }
});

test("broken shop: business.json fails with a message for each mistake", async () => {
  const check = checkBusiness(await read("broken-shop/business.json"));
  assert.equal(check.ok, false);
  assert.deepEqual(check.errors.map((e) => e.field).sort(), [
    "area", "contact", "currency", "hours.monday", "kind", "offerings[0].price", "timezone",
  ]);
});

test("broken shop: its agent files fail the checks a calling site runs", async () => {
  const manifest = await read("broken-shop/agent-manifest.json");
  assert.ok(manifest.actions && !manifest.actions.bridge, "actions with no bridge");
  const config = await read("broken-shop/bobs_bikes.network.json");
  const { errors } = validateNetwork(new AgentNetwork(config, "bobs_bikes"));
  assert.deepEqual(errors, ["Agent 'bike_assistant' references missing tool 'repair_desk'."]);
});

test("search: short words match whole, so \"car\" finds car keys and not \"card\"", async () => {
  const { searchOfferings } = await import("../template/js/search.js");
  assert.deepEqual(searchOfferings(shops["corner-keys"], { query: "car" }).items.map((i) => i.name), ["Car key copy"]);
  assert.deepEqual(searchOfferings(shops["corner-keys"], { query: "keys" }).count, 3, "plural finds singular");
  assert.ok(searchOfferings(shops["corner-cafe"], { query: "vega" }).count > 0, "a longer word can be cut short");
});
