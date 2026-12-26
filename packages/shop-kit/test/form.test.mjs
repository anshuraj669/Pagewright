// Tests for the shop form (maker): the draft <-> business.json conversion, the zip
// writer, and that a site made by the form is the same as one built by make-shop.mjs.
// Run: node --test "packages/shop-kit/test/*.test.mjs"   (after npm run build:shops)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseHocon } from "../../../vendor/agentify-website/runtime/hocon.js";
import { checkBusiness } from "../template/js/business.js";
import { generatedFiles } from "../src/site-files.js";
import { blank, businessToDraft, draftToBusiness, emptyDraft, formField, guessCurrency, parsePrice, parseTags, slugFor } from "../maker/draft.js";
import { crc32, makeZip } from "../maker/zip.js";
import { kitFiles } from "../make-maker.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CAFE_DIR = path.join(ROOT, "sites/shops/corner-cafe");
const cafe = JSON.parse(await readFile(path.join(CAFE_DIR, "business.json"), "utf8"));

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

test("draft: booking and colour are optional", () => {
  const draft = businessToDraft(cafe);
  draft.booking.enabled = false;
  draft.color = "not a colour";
  const { business } = draftToBusiness(draft);
  assert.equal(business.booking, undefined);
  assert.equal(business.theme, undefined);
  assert.equal(checkBusiness(business).ok, true);
});

test("zip: a standard archive that other tools can read", async (t) => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const zip = makeZip([{ path: "index.html", data: "<p>Café</p>" }, { path: "js/app.js", data: new Uint8Array([1, 2, 3]) }]);
  assert.deepEqual(makeZip([{ path: "a", data: "x" }]), makeZip([{ path: "a", data: "x" }]), "the same files give the same bytes");
  assert.throws(() => makeZip([{ path: "../evil", data: "" }]), /Unsafe path/);
  assert.throws(() => makeZip([{ path: "a", data: "" }, { path: "a", data: "" }]), /Repeated path/);
  const python = spawnSync("python3", ["--version"]);
  if (python.status !== 0) return t.skip("python3 is not installed");
  const dir = await mkdtemp(path.join(tmpdir(), "shopkit-zip-"));
  try {
    await writeFile(path.join(dir, "site.zip"), zip);
    const read = spawnSync("python3", ["-I", "-c", "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(z.namelist()); print(z.read('index.html').decode())", path.join(dir, "site.zip")], { encoding: "utf8" });
    assert.equal(read.status, 0, read.stderr);
    assert.equal(read.stdout, "['index.html', 'js/app.js']\n<p>Café</p>\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function walk(dir, prefix = "") {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await walk(path.join(dir, entry.name), rel));
    else found.push(rel);
  }
  return found.sort();
}

/** A maker-site path (kit/...) to its source in the repo. */
function sourceOf(kitPath) {
  const map = [
    ["kit/shop-kit/", "packages/shop-kit/"],
    ["kit/webmcp-agentify/", "packages/webmcp-agentify/"],
    ["kit/runtime/", "vendor/agentify-website/runtime/"],
    ["kit/agentify-templates/", "vendor/agentify-website/templates/bridge/"],
  ];
  const [from, to] = map.find(([prefix]) => kitPath.startsWith(prefix));
  return path.join(ROOT, to, kitPath.slice(from.length));
}

test("a site made by the form is the same as the café built by make-shop.mjs", async () => {
  // What the form's zip holds: the kit files from files.json and the generated files.
  const generated = generatedFiles(cafe, parseHocon);
  const fromForm = new Map();
  for (const [site, kit] of await kitFiles()) fromForm.set(site, await readFile(sourceOf(kit)));
  for (const [site, text] of generated) fromForm.set(site, Buffer.from(text));

  const built = await walk(CAFE_DIR);
  assert.deepEqual([...fromForm.keys()].sort(), built, "the same files");
  for (const file of built) {
    const ours = fromForm.get(file);
    const theirs = await readFile(path.join(CAFE_DIR, file));
    if (file === "business.json") {
      // The owner's own file keeps their formatting; the form writes the same data.
      assert.deepEqual(JSON.parse(ours), JSON.parse(theirs));
    } else {
      assert.ok(ours.equals(theirs), `${file} has the same bytes`);
    }
  }
});
