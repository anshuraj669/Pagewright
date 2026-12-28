// Tests for the page's assistant: the one network and manifest generated from the index,
// and the page's eight WebMCP tools (five shared reads, three page changes).
// Run: node --test "packages/neighbourhood/test/*.test.mjs"   (after npm run build)
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ActionRegistry } from "../../../vendor/agentify-website/runtime/actions.js";
import { parseHocon } from "../../../vendor/agentify-website/runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../../../vendor/agentify-website/runtime/kernel.js";
import { ModelContextPolyfill } from "../../webmcp-agentify/src/webmcp-polyfill.js";
import { agentify } from "../../webmcp-agentify/src/webmcp-agentify.js";
import { FRONT_AGENT, PAGE_TOOLS, READ_TOOLS, helperNetwork, hoconForHelper, manifestForHelper } from "../agent-files.js";
import { generatedFiles, readShop } from "../make-neighbourhood.mjs";
import { argsToFilters, pageTools, readTools, shopByName } from "../../../sites/neighbourhood/js/helper-tools.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SITE = path.join(ROOT, "sites/neighbourhood");
const index = JSON.parse(await readFile(path.join(SITE, "shops-index.json"), "utf8"));
const SAT_9 = () => new Date("2027-01-02T09:00:00Z");

/** A stand-in for the page: records what the write tools ask it to show. */
function fakePage() {
  const page = { index, now: SAT_9, shown: [], opened: [], prepared: [] };
  page.show = (filters) => { page.shown.push(filters); return 1; };
  page.openShop = (id) => {
    page.opened.push(id);
    return { booking: () => ({ prepare: (args) => { page.prepared.push({ id, ...args }); return { ok: true, sent: false }; } }) };
  };
  return page;
}

test("agent: one network, one front agent, no partner sites", () => {
  const config = parseHocon(hoconForHelper(index));
  assert.deepEqual(validateNetwork(new AgentNetwork(config, helperNetwork(index))).errors, []);
  assert.equal(helperNetwork(index), "millbrook_helper");
  assert.deepEqual(config.tools.map((t) => t.name), [FRONT_AGENT]);
  assert.deepEqual(config.tools[0].tools, [], "it calls no other site");
  assert.equal(config.link_labels, undefined);
  const instructions = config.tools[0].instructions;
  assert.match(instructions, /Corner Café, Corner Keys, Millbrook Late Pharmacy/);
  assert.match(instructions, /website_prepare_booking/);
  assert.ok(!/Bob's Bikes/.test(JSON.stringify(config)), "the refused shop is not mentioned");
});

test("agent: no medical advice, because a pharmacy is listed", () => {
  assert.match(hoconForHelper(index), /Never give medical advice/);
  const noHealth = { ...index, shops: index.shops.filter((s) => s.business.kind !== "health") };
  assert.doesNotMatch(hoconForHelper(noHealth), /medical advice/);
});

test("agent: the manifest lists the page's eight tools, with a bridge and no peers", () => {
  const manifest = manifestForHelper(index);
  assert.deepEqual([...manifest.actions.agentTools].sort(), [...PAGE_TOOLS].sort());
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.neighbourhood.shops, "./shops-index.json");
  // The site pays for the model through its own route; a visitor's own key goes to Otari.
  assert.equal(manifest.llm_router.base_url, `${new URL(index.page).origin}/api/llm/v1`);
  assert.equal(manifest.llm_router.publisher_funded, true);
  assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");
});

test("agent: the built files match the index", async () => {
  for (const [file, text] of generatedFiles(index)) {
    assert.equal(await readFile(path.join(SITE, file), "utf8"), text, `${file}: run npm run build`);
  }
  const headers = await readFile(path.join(SITE, "_headers"), "utf8");
  assert.match(headers, /\/shops-index\.json\n {2}Access-Control-Allow-Origin: \*/);
  assert.match(headers, /\/shops\/\*\n {2}Access-Control-Allow-Origin: \*/);
  assert.match(headers, /frame-src 'self';/, "the page frames nothing from other sites");
});

test("tools: effects come from the WebMCP annotations: five reads, three writes, nothing irreversible", async () => {
  const context = new ModelContextPolyfill();
  for (const tool of pageTools(fakePage())) await context.registerTool(tool);
  const registry = new ActionRegistry();
  const report = await agentify({ context })({ register: (d) => registry.register({ base: "http://localhost:8200", network: "millbrook_helper" }, d) });
  assert.deepEqual(report.skipped, []);
  const effects = Object.fromEntries(report.actions.map((a) => [a.name, a.effect]));
  assert.deepEqual(effects, {
    find_shops: "read", get_shop_details: "read", check_opening: "read", search_offerings: "read", get_answers: "read",
    show_on_page: "write", open_shop: "write", prepare_booking: "write",
  });
  assert.deepEqual(readTools(index).map((t) => t.name), READ_TOOLS, "the bridge shares the reads only");
});

test("tools: find_shops gives the facts and each shop's link", () => {
  const [find] = readTools(index, SAT_9);
  const out = find.execute({ query: "vegan lunch", open: "now" });
  assert.equal(out.when, "now, Saturday 2 January at 09:00 (Europe/London)");
  assert.equal(out.count, 1);
  const [cafe] = out.shops;
  assert.deepEqual([cafe.name, cafe.status, cafe.link], ["Corner Café", "Open until 16:00", "http://localhost:8200/s/corner-cafe/"]);
  assert.deepEqual(cafe.matches.map((m) => `${m.name} ${m.price}`), ["Soup of the day £6.50", "Falafel wrap £7.50"]);
  const none = find.execute({ query: "vegan pharmacy" });
  assert.equal(none.count, 0);
  assert.match(none.tip, /fewer words/);
});

test("tools: one shop's details, opening, offerings and answers, by name", () => {
  const tools = Object.fromEntries(readTools(index, SAT_9).map((t) => [t.name, t]));
  const details = tools.get_shop_details.execute({ shop: "late pharmacy" });
  assert.equal(details.name, "Millbrook Late Pharmacy");
  assert.ok(details.week_hours.includes("Friday: 08:00–02:00"));
  assert.equal(details.booking.via, "phone");
  assert.equal(tools.check_opening.execute({ shop: "Corner Keys", date: "2027-01-03" }).hours, "Closed");
  const offers = tools.search_offerings.execute({ shop: "corner-keys", query: "car" });
  assert.deepEqual([offers.shop, offers.items.map((i) => i.name)], ["Corner Keys", ["Car key copy"]]);
  const answers = tools.get_answers.execute({ shop: "Corner Café", question: "dogs" });
  assert.match(answers.answers[0].answer, /very welcome/);
  assert.equal(answers.link, "http://localhost:8200/s/corner-cafe/");
  const missing = tools.get_shop_details.execute({ shop: "Bob's Bikes" });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /Listed: Corner Café, Corner Keys, Millbrook Late Pharmacy/);
  assert.equal(shopByName(index, ""), undefined);
});

test("tools: the writes change only what the page shows", () => {
  const page = fakePage();
  const tools = Object.fromEntries(pageTools(page).map((t) => [t.name, t]));
  assert.deepEqual(tools.show_on_page.execute({ query: "vegan", open: "now", kind: "castle", day: "soon" }), { ok: true, shown: 1 });
  assert.deepEqual(page.shown[0], { q: "vegan", open: "now", kind: "", book: false, day: "", time: "" });
  assert.deepEqual(tools.open_shop.execute({ shop: "Corner Keys" }), { ok: true, opened: "Corner Keys", link: "http://localhost:8200/s/corner-keys/" });
  assert.deepEqual(tools.prepare_booking.execute({ shop: "Corner Café", date: "2027-01-02", time: "11:00", people: 2, name: "Ana" }), { ok: true, sent: false });
  assert.deepEqual(page.prepared, [{ id: "corner-cafe", date: "2027-01-02", time: "11:00", people: 2, name: "Ana" }]);
  assert.deepEqual(argsToFilters({ can_book: true, day: "2027-01-03", time: "12:00" }), { q: "", open: "", kind: "", book: true, day: "2027-01-03", time: "12:00" });
});

test("build: a business.json in the wrong folder is refused", async (t) => {
  const site = await mkdtemp(path.join(tmpdir(), "nb-site-"));
  t.after(() => rm(site, { recursive: true, force: true }));
  await mkdir(path.join(site, "shops", "wrong-name"), { recursive: true });
  await writeFile(path.join(site, "shops", "wrong-name", "business.json"), JSON.stringify(index.shops[0].business));
  const read = await readShop("wrong-name", site);
  assert.equal(read.problems[0].problem, "Wrong folder");
  assert.match(read.problems[0].reasons[0], /belongs in shops\/corner-cafe\//);
});
