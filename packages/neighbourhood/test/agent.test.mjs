// Tests for the helper's agent: the join check (check_partner.mjs's checks, with each shop's
// own _headers), the network and manifest generated from the index, and the page's tools.
// Run: node --test "packages/neighbourhood/test/*.test.mjs"   (after npm run build)
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseHocon } from "../../../vendor/agentify-website/runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../../../vendor/agentify-website/runtime/kernel.js";
import { FRONT_AGENT, MAX_ASKED, helperNetwork, hoconForHelper, manifestForHelper, PARTNER_RULES } from "../agent-files.js";
import { checkPartner, folderFetch, parseHeadersFile } from "../join.js";
import { generatedFiles, joinMember } from "../make-neighbourhood.mjs";
import { argsToFilters, pageTools, readTools } from "../../../sites/neighbourhood/js/helper-tools.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SITE = path.join(ROOT, "sites/neighbourhood");
const index = JSON.parse(await readFile(path.join(SITE, "shops-index.json"), "utf8"));
const HELPER = "http://localhost:8200";
const SAT_11 = () => new Date("2027-01-02T11:00:00Z");

test("join: _headers rules apply as a static host applies them", () => {
  const rules = parseHeadersFile("# c\n/a.json\n  X-One: 1\n/*\n  X-All: yes\n\n/bridge/*\n  X-Frame: ok\n");
  const apply = (p) => Object.fromEntries(rules.filter((r) => r.pattern.test(p)).flatMap((r) => r.headers));
  assert.deepEqual(apply("/a.json"), { "X-One": "1", "X-All": "yes" });
  assert.deepEqual(apply("/bridge/x.html"), { "X-All": "yes", "X-Frame": "ok" });
  assert.deepEqual(apply("/ab.json"), { "X-All": "yes" });
});

test("join: each demo shop passes the partner check with its own _headers", async () => {
  for (const shop of index.shops) {
    const folder = path.join(ROOT, "sites/shops", shop.business.id);
    const result = await checkPartner(shop.network, HELPER, folderFetch(folder, shop.url));
    assert.deepEqual(result.errors, [], shop.business.id);
  }
});

test("join: a shop that forgets CORS in _headers is refused, though serve_site.mjs would hide it", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "nb-join-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(path.join(ROOT, "sites/shops/corner-keys"), dir, { recursive: true });
  const headers = await readFile(path.join(dir, "_headers"), "utf8");
  await writeFile(path.join(dir, "_headers"), headers.replace(/^\/corner_keys\.network\.json\n {2}Access-Control-Allow-Origin: \*\n/m, ""));
  const joined = await joinMember({ site: "keys", folder: dir }, { keys: "https://keys.example" }, HELPER);
  assert.equal(joined.problems.length, 1);
  assert.equal(joined.problems[0].problem, "Its assistant can't be called");
  assert.match(joined.problems[0].reasons[0], /corner_keys\.network\.json sends no Access-Control-Allow-Origin/);
});

test("join: a shop with only an address is checked over HTTP, and a missing one is refused", async () => {
  const cafeDir = path.join(ROOT, "sites/shops/corner-cafe");
  // A stand-in for the web: the café's folder, served at a public address.
  const web = folderFetch(cafeDir, "https://cafe.example/");
  const joined = await joinMember({ url: "https://cafe.example/" }, {}, HELPER, web);
  assert.deepEqual(joined.problems, []);
  assert.equal(joined.network, "https://cafe.example/corner_cafe");
  const gone = await joinMember({ url: "https://gone.example/" }, {}, HELPER, async () => new Response("", { status: 404 }));
  assert.deepEqual(gone.problems.map((p) => p.problem), ["business.json could not be read", "Its assistant can't be called"]);
  const unknown = await joinMember({ site: "nowhere" }, {}, HELPER);
  assert.equal(unknown.problems[0].problem, "No address");
});

test("agent: one partner tool per listed shop, each with a label and an allowed origin", () => {
  const config = parseHocon(hoconForHelper(index));
  const network = new AgentNetwork(config, helperNetwork(index));
  assert.deepEqual(validateNetwork(network).errors, []);
  const front = config.tools.find((t) => t.name === FRONT_AGENT);
  assert.deepEqual(front.tools, index.shops.map((s) => s.network));
  assert.deepEqual(Object.keys(config.link_labels), front.tools);
  assert.equal(config.link_labels["http://127.0.0.1:8190/corner_cafe"], "Corner Café");
  assert.ok(!JSON.stringify(config).includes("8199"), "the broken shop is never called");
  const manifest = manifestForHelper(index);
  assert.deepEqual(manifest.allowed_peers, ["http://127.0.0.1:8190", "http://127.0.0.1:8193", "http://127.0.0.1:8194"]);
  assert.deepEqual(manifest.actions.agentTools, ["find_shops", "get_shop_details", "show_on_page"]);
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
});

test("agent: the template's partner rules, unchanged, plus the helper's own limit", () => {
  const template = readFile(path.join(ROOT, "vendor/agentify-website/templates/network.hocon"), "utf8");
  return template.then((text) => {
    const original = /"partner_rules": """\n([\s\S]*?)\n"""/.exec(text)[1];
    assert.equal(PARTNER_RULES, original.replace("website_<read_action>", "website_find_shops"));
    const instructions = parseHocon(hoconForHelper(index)).tools[0].instructions;
    assert.match(instructions, /\{shop_rules\}/);
    assert.match(instructions, /corner_cafe for Corner Café, corner_keys for Corner Keys, late_pharmacy for Millbrook Late Pharmacy/);
    assert.match(hoconForHelper(index), new RegExp(`Ask at most ${MAX_ASKED} shops`));
  });
});

test("agent: the built files match the index", async () => {
  for (const [file, text] of generatedFiles(index)) {
    assert.equal(await readFile(path.join(SITE, file), "utf8"), text, `${file}: run npm run build`);
  }
  const headers = await readFile(path.join(SITE, "_headers"), "utf8");
  assert.match(headers, /frame-src 'self' http:\/\/127\.0\.0\.1:8190 http:\/\/127\.0\.0\.1:8193 http:\/\/127\.0\.0\.1:8194/);
  assert.match(headers, /\/shops-index\.json\n {2}Access-Control-Allow-Origin: \*/);
});

test("tools: find_shops gives the facts and the tool that asks each shop", () => {
  const [find] = readTools(index, SAT_11);
  const out = find.execute({ query: "vegan lunch", open: "now" });
  assert.equal(out.when, "now, Saturday 2 January at 11:00 (Europe/London)");
  assert.equal(out.count, 1);
  const [cafe] = out.shops;
  assert.deepEqual([cafe.name, cafe.status, cafe.ask_tool, cafe.page], ["Corner Café", "Open until 16:00", "corner_cafe", "http://127.0.0.1:8190/"]);
  assert.deepEqual(cafe.matches.map((m) => `${m.name} ${m.price}`), ["Soup of the day £6.50", "Falafel wrap £7.50"]);
  const none = find.execute({ query: "vegan pharmacy" });
  assert.equal(none.count, 0);
  assert.match(none.tip, /fewer words/);
});

test("tools: get_shop_details reads one shop, and refuses an unknown one", () => {
  const details = readTools(index, SAT_11)[1];
  const out = details.execute({ shop: "late pharmacy" });
  assert.equal(out.name, "Millbrook Late Pharmacy");
  assert.equal(out.open_after_10pm_tonight, true);
  assert.ok(out.week_hours.includes("Friday: 08:00–02:00"));
  assert.equal(out.booking.where, "http://127.0.0.1:8194/#booking");
  const missing = details.execute({ shop: "Bob's Bikes" });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /Listed: Corner Café, Corner Keys, Millbrook Late Pharmacy/);
});

test("tools: two shared reads; show_on_page sets the page's filters and is not shared", () => {
  assert.deepEqual(readTools(index).map((t) => [t.name, t.annotations.readOnlyHint]), [["find_shops", true], ["get_shop_details", true]]);
  const shown = [];
  const tools = pageTools({ index, now: SAT_11, show: (f) => { shown.push(f); return 1; } });
  const show = tools.find((t) => t.name === "show_on_page");
  assert.equal(show.annotations.readOnlyHint, false);
  assert.equal(show.annotations.consequentialHint, false, "a page change, not an irreversible action");
  assert.deepEqual(show.execute({ query: "vegan", open: "now", kind: "castle", day: "soon" }), { ok: true, shown: 1 });
  assert.deepEqual(shown[0], { q: "vegan", open: "now", kind: "", book: false, day: "", time: "" });
  assert.deepEqual(argsToFilters({ can_book: true, day: "2027-01-03", time: "12:00" }), { q: "", open: "", kind: "", book: true, day: "2027-01-03", time: "12:00" });
});
