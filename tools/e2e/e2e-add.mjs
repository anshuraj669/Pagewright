// End-to-end check of the shop form in a real browser. Start the form site and the
// scripted model (the downloaded site's assistant uses it) first:
//   npm run serve:maker & node tools/e2e/scripted-llm.mjs &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:maker
// Proves: an empty form lists what to fix and each message jumps to its field; the live
// preview shows the shop as the owner types; "Download my website" gives a zip that runs
// on its own: served from a fresh folder, the shop page and its assistant load.
import { chromium } from "playwright-core";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const MAKER = process.env.MAKER_URL || "http://127.0.0.1:8191/";
const SERVE = fileURLToPath(new URL("../../vendor/agentify-website/scripts/serve_site.mjs", import.meta.url));
const SITE_PORT = 8192;
const LLM = `http://127.0.0.1:${process.env.SCRIPTED_LLM_PORT || 8297}/v1`;

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[maker pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[maker console] ${m.text()}`); });

const frameText = (selector) => page.frameLocator("#preview").locator(selector).first().textContent({ timeout: 10000 }).catch(() => "");
async function waitPreview(pattern) {
  await page.waitForFunction((source) => new RegExp(source).test(document.querySelector("#preview-state").textContent), pattern.source, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
}

// ---------- 1. an empty form
await page.goto(MAKER);
await waitPreview(/needs fixing|Up to date/);
const empty = await page.textContent("#problems");
expect(/5 things to fix/.test(empty), `an empty form lists what to fix ("${empty.slice(0, 60)}…")`);
expect(/business\.json needs fixing/.test(await frameText("#page h2")), "the preview shows the shop page's own \"needs fixing\" message");
await page.click("#problems .link");
expect(await page.evaluate(() => document.activeElement?.dataset.path) === "name", "a message jumps to its field");

// ---------- 2. the owner fills it in
await page.fill('[data-path="name"]', "Corner Keys");
expect(await page.inputValue('[data-path="id"]') === "corner-keys", "the web name is made from the shop name");
await page.selectOption('[data-path="kind"]', "repair");
await page.fill('[data-path="tagline"]', "Keys cut while you wait");
await page.fill('[data-path="address"]', "3 Station Road, Millbrook");
await page.fill('[data-path="area"]', "Millbrook");
await page.fill('[data-path="currency"]', "GBP").catch(async () => { await page.click(".more summary"); await page.fill('[data-path="currency"]', "GBP"); });
await page.fill('[data-path="offerings.0.name"]', "House key cut");
await page.fill('[data-path="offerings.0.price"]', "£4.50");
await page.fill('[data-path="offerings.0.tags"]', "keys, while you wait");
await page.fill('[data-path="offerings.1.name"]', "Car key with chip");
await page.fill('[data-path="offerings.1.price"]', "45");
await page.check('[data-path="offerings.1.priceFrom"]');
await page.fill('[data-path="offerings.1.tags"]', "car keys");
await page.fill('[data-path="faqs.0.q"]', "Can you copy a key from a photo?");
await page.fill('[data-path="faqs.0.a"]', "No. Please bring the key itself.");
await page.fill('[data-path="contact.phone"]', "+44 20 7946 0456");
await page.check('[data-path="booking.enabled"]');
await page.selectOption('[data-path="booking.via"]', "phone");
await page.fill('[data-path="booking.options"]', "Lock change visit");
await waitPreview(/Up to date/);
expect(/Everything is filled in/.test(await page.textContent("#problems")), "a complete form says it is ready");
expect(await frameText("h1") === "Corner Keys", "the live preview shows the shop's name");
const offers = await page.frameLocator("#preview").locator("#offer-list").textContent();
expect(/Car key with chip\s*from £45\.00/.test(offers), "the preview lists the items with prices");
expect((await frameText("#open-status")).length > 0, "the preview works out whether the shop is open");
await page.screenshot({ path: `${OUT}/maker-filled.png` });

// ---------- 3. download, unzip and serve the site on its own
const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
const dir = mkdtempSync(path.join(tmpdir(), "shopkit-site-"));
const zip = path.join(dir, download.suggestedFilename());
await download.saveAs(zip);
expect(download.suggestedFilename() === "corner-keys-website.zip", `the zip is named after the shop (${download.suggestedFilename()})`);
expect(await page.isVisible("#published"), "the form explains how to put the site online");
const site = path.join(dir, "site");
const unzip = spawnSync("python3", ["-I", "-c", "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); print(len(z.namelist()))", zip, site], { encoding: "utf8" });
expect(unzip.status === 0, `the zip opens with a standard tool (${unzip.stdout.trim()} files)`);
const server = spawn(process.execPath, [SERVE, site, "--port", String(SITE_PORT), "--open-as", "127.0.0.1"], { stdio: "ignore" });
await new Promise((resolve) => setTimeout(resolve, 1000));
try {
  await ctx.addInitScript((llm) => {
    const now = new Date().toISOString();
    localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "t", updatedAt: now, profiles: [{ id: "t", name: "Scripted test model", key: "sk-test-maker", model: "scripted", router: llm, runner: false, updatedAt: now }] }));
  }, LLM);
  const shop = await ctx.newPage();
  shop.on("pageerror", (e) => problems.push(`[downloaded site pageerror] ${e.message}`));
  await shop.goto(`http://127.0.0.1:${SITE_PORT}/`);
  await shop.waitForFunction(() => /connected|needs/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  expect(await shop.textContent("h1") === "Corner Keys", "the downloaded site shows the shop");
  expect(/connected/i.test(await shop.textContent("#assistant-status")), "the downloaded site's assistant loads its generated agent network");
  const greeting = await shop.evaluate(() => document.querySelector("#ns-msgs .ns-msg.bot")?.textContent || "");
  expect(/Corner Keys/.test(greeting) && /help you book/.test(greeting), "its greeting names the shop and offers booking");
  const tools = await shop.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name).sort().join(","));
  expect(tools === "check_opening,get_answers,get_shop_info,prepare_booking,search_offerings", "its five WebMCP tools are registered");
  await shop.screenshot({ path: `${OUT}/maker-downloaded-site.png` });
  await shop.close();
} finally {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}

// ---------- 4. the form on a phone
// Headless Chrome draws only the front tab, so a screenshot of a background tab waits forever.
await page.bringToFront();
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(MAKER);
await page.waitForTimeout(1000);
expect(await page.inputValue('[data-path="name"]') === "Corner Keys", "the draft is still there after a reload");
await page.screenshot({ path: `${OUT}/maker-mobile.png` });

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll form checks passed.");
process.exit(failures.length ? 1 : 0);
