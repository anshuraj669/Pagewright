// Tests for the Wrenford Renters' Guide: its rules, its WebMCP tools, and that the
// published network, manifest and bridge fit the real runtime.
// Run: node --test "sites/*/tests/*.test.mjs"   (after `npm run build`)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { ModelContextPolyfill } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { agentify } from "../lib/webmcp-agentify/webmcp-agentify.js";
import { SECTIONS } from "../js/guide-data.js";
import { linkFor, planFor } from "../js/planner.js";
import { calculateDeadline } from "../js/deadlines.js";
import { sharedTools } from "../js/shared-tools.js";
import { registerPageTools } from "../js/page-tools.js";
import { HelpCallback } from "../js/widgets.js";
import { Pagewright, describeChanges } from "../js/pagewright.js";
import { registerActions as registerBridge } from "../bridge/bridge-actions.js";

const BASE = "http://127.0.0.1:8180";
const read = async (file) => JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), "utf8"));

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
}

test("planner: a renter with an eviction notice gets the notice first and landlord sections hidden", () => {
  const plan = planFor("renter", "eviction");
  assert.equal(plan.ok, true);
  assert.equal(plan.order[0], "eviction-notice");
  assert.deepEqual(plan.hide.sort(), ["ending-tenancy", "first-rental", "repair-duties"]);
  assert.equal(plan.highlight[0].id, "eviction-notice");
  assert.ok(plan.order.indexOf("free-help") < plan.order.indexOf("start-here"));
  assert.equal(new Set(plan.order).size, SECTIONS.length);
});

test("planner: landlords see landlord sections, unknown input is refused", () => {
  const plan = planFor("landlord", "repairs");
  assert.equal(plan.order[0], "repair-duties");
  assert.ok(plan.hide.includes("repairs") && plan.hide.includes("eviction-notice"));
  assert.equal(planFor("tenant").ok, false);
  assert.equal(planFor("renter", "flood").ok, false);
  assert.deepEqual(planFor("everyone").order, SECTIONS.map((s) => s.id));
  assert.equal(linkFor(`${BASE}/`, "renter", "eviction", true), `${BASE}/?for=renter&situation=eviction&words=plain`);
});

test("deadlines: calendar days, the two-year rule, business days and refusals", () => {
  const today = "2026-12-08";
  const pay = calculateDeadline({ noticeType: "pay-or-quit", receivedOn: "2026-12-07" }, today);
  assert.equal(pay.deadline.iso, "2026-12-21");
  assert.equal(pay.daysLeft, 13);
  assert.equal(calculateDeadline({ noticeType: "no-fault", receivedOn: "2026-12-01", yearsInHome: 2 }, today).deadline.iso, "2027-01-30");
  assert.equal(calculateDeadline({ noticeType: "no-fault", receivedOn: "2026-12-01", yearsInHome: 3 }, today).deadline.iso, "2027-03-01");
  // Friday 2026-12-04 + 10 business days = Friday 2026-12-18.
  assert.equal(calculateDeadline({ noticeType: "court-summons", receivedOn: "2026-12-04" }, today).deadline.iso, "2026-12-18");
  assert.equal(calculateDeadline({ noticeType: "fix-or-quit", receivedOn: "2026-11-01" }, today).status, "passed");
  assert.equal(calculateDeadline({ noticeType: "pay-or-quit", receivedOn: "2026-12-09" }, today).field, "receivedOn");
  assert.equal(calculateDeadline({ noticeType: "pay-or-quit", receivedOn: "2026-02-30" }, today).field, "receivedOn");
  assert.equal(calculateDeadline({ noticeType: "eviction", receivedOn: "2026-12-01" }, today).field, "noticeType");
});

test("pagewright: refuses bad requests without changing anything, and describes changes", () => {
  const page = new Pagewright({});
  assert.match(page.check({ hide: ["nope"] }).reason, /No section/);
  assert.match(page.check({ hide: ["deposits"], show: ["deposits"] }).reason, /both hidden and shown/);
  assert.match(page.check({ highlight: [{ id: "deposits" }, { id: "repairs" }, { id: "moving-out" }, { id: "fair-housing" }] }).reason, /at most 3/);
  assert.match(page.check({ persona: "tenant" }).reason, /Unknown persona/);
  assert.equal(page.check({ goal: "x", order: ["deposits"], allWords: "plain" }), null);
  const before = { order: SECTIONS.map((s) => s.id), hidden: [], highlight: [], words: {} };
  const after = { order: ["deposits", ...before.order.filter((id) => id !== "deposits")], hidden: ["first-rental"], highlight: [{ id: "deposits", reason: "21 days" }], words: Object.fromEntries(SECTIONS.map((s) => [s.id, "plain"])) };
  const changes = describeChanges(before, after);
  assert.ok(changes.includes('Moved "Security deposits" to position 1'));
  assert.ok(changes.includes('Hid "Renting out a home for the first time"'));
  assert.ok(changes.includes(`Switched ${SECTIONS.length} sections to plain words`));
});

test("callback: the read-only check refuses each bad field; submit stores once with a reference", () => {
  const callback = new HelpCallback(null, new MemoryStorage());
  const good = { topic: "eviction", preferredTime: "morning", name: "  Ana Silva ", phone: "+1 (555) 010-2040" };
  assert.equal(callback.check({ ...good, topic: "x" }).field, "topic");
  assert.equal(callback.check({ ...good, preferredTime: "night" }).field, "preferredTime");
  assert.equal(callback.check({ ...good, name: "A" }).field, "name");
  assert.equal(callback.check({ ...good, phone: "12345a7" }).field, "phone");
  const check = callback.check(good);
  assert.equal(check.ok, true);
  assert.equal(check.name, "Ana Silva");
  const receipt = callback.submit(good);
  assert.match(receipt.reference, /^WHD-/);
  assert.equal(callback.list().length, 1);
  assert.equal(callback.submit(good).ok, false, "a duplicate is refused");
  assert.equal(callback.list().length, 1);
});

test("page tools: the manifest's agentTools are exactly the page's WebMCP tools, with the right effects", async () => {
  const manifest = await read("agent-manifest.json");
  const context = new ModelContextPolyfill();
  const stub = { getState: () => ({}), fill: () => ({ ok: true }), submit: () => ({ ok: true }), adapt: () => ({ ok: true }), undo: () => ({ ok: true }), reset: () => ({ ok: true }) };
  const names = await registerPageTools(context, { page: stub, deadlines: stub, letter: stub, callback: stub }, `${BASE}/`);
  assert.deepEqual([...names].sort(), [...manifest.actions.agentTools].sort());
  const registry = new ActionRegistry();
  const report = await agentify({ context })({ register: (d) => registry.register({ base: BASE, network: "wrenford_renters_guide" }, d) });
  assert.deepEqual(report.skipped, []);
  const effects = Object.fromEntries(report.actions.map((a) => [a.name, a.effect]));
  assert.equal(effects.request_help_callback, "irreversible");
  assert.equal(effects.adapt_page, "write");
  assert.equal(effects.get_page_state, "read");
  assert.equal(effects.suggest_layout, "read");
});

test("bridge: shares only the three reads, with every site, and they answer from the guide", async () => {
  const registry = new ActionRegistry();
  await registerBridge({ register: (d) => registry.register({ base: BASE, network: "wrenford_renters_guide" }, d) });
  const entries = [...registry.entries.values()];
  assert.deepEqual(entries.map((e) => e.name).sort(), ["calculate_notice_deadline", "read_section", "suggest_layout"]);
  for (const e of entries) {
    assert.equal(e.effect, "read");
    assert.equal(e.availability, "bridge");
    assert.deepEqual(e.callerOrigins, ["*"]);
  }
  const suggest = entries.find((e) => e.name === "suggest_layout");
  const result = await suggest.execute({ persona: "renter", situation: "eviction" }, {});
  assert.equal(result.sections_in_order[0].id, "eviction-notice");
  assert.match(result.open_adapted_page, /\?for=renter&situation=eviction$/);
  const section = await entries.find((e) => e.name === "read_section").execute({ id: "deposits", words: "plain" }, {});
  assert.match(section.text, /21 days/);
});

test("published network: valid for the runtime, one front agent, partner allowed", async () => {
  const manifest = await read("agent-manifest.json");
  const config = await read("wrenford_renters_guide.network.json");
  const network = new AgentNetwork(config, "wrenford_renters_guide");
  const { errors, externals } = validateNetwork(network);
  assert.deepEqual(errors, []);
  assert.equal(manifest.networks[0].front_man, "living_guide");
  assert.ok(network.getAgentSpec("living_guide"));
  for (const url of externals) assert.ok(manifest.allowed_peers.includes(new URL(url).origin), `${url} is in allowed_peers`);
  assert.ok(Object.keys(config.link_labels).length >= 1);
  assert.doesNotMatch(JSON.stringify(config), /sk-|otk_|api[_-]?key"\s*:/i, "no keys in the published network");
});

test("shared tools only read: running each one twice gives the same answer", async () => {
  const context = new ModelContextPolyfill();
  for (const tool of sharedTools(`${BASE}/`)) await context.registerTool(tool);
  const args = { suggest_layout: { persona: "landlord", situation: "deposit" }, read_section: { id: "rent-increases" }, calculate_notice_deadline: { noticeType: "fix-or-quit", receivedOn: "2026-12-01" } };
  for (const [name, input] of Object.entries(args)) {
    assert.deepEqual(await context.executeTool(name, input), await context.executeTool(name, input));
  }
});
