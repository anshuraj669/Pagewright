// End-to-end check of the neighbourhood helper in a real browser, with no AI. Start it first:
//   npm run serve:helper &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:helper
// The page's ?now= parameter fixes the clock, so the results do not depend on the day.
// Proves: the shops come from shops-index.json; quick buttons, search, kind and a picked
// day and time filter them; the filters live in the address; the broken shop is shown as
// waiting to join, with its reasons; and the page fits a phone with no errors.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const HELPER = process.env.HELPER_URL || "http://localhost:8200/";
const SAT_11 = "now=2027-01-02T11:00:00Z";

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[console] ${m.text()}`); });

const shops = () => page.$$eval("#results .shop", (cards) => cards.map((c) => c.dataset.shop));
const summary = () => page.textContent("#summary");
const settle = () => page.waitForTimeout(300);
const quick = (id) => page.click(`[data-quick="${id}"]`).then(settle);

// ---------- 1. everything, on a Saturday morning
await page.goto(`${HELPER}?${SAT_11}`);
await page.waitForSelector("#results .shop");
expect((await page.textContent("h1")) === "Shops in Millbrook", "the page is named after the neighbourhood");
expect(!(await page.isVisible("#time")), "the time box is hidden while the helper shows now");
expect((await summary()) === "All 3 shops", `all three shops are listed (${await summary()})`);
expect((await page.textContent('[data-shop="corner-cafe"] .status')).startsWith("Open until 16:00"), "the café's opening is worked out for the shop's own time");
const link = await page.getAttribute('[data-shop="corner-keys"] h2 a', "href");
expect(link === "http://127.0.0.1:8193/", `a card links to the shop's own page (${link})`);
expect(await page.isVisible("#not-listed"), "the broken shop is shown as waiting to join");
await page.click("#not-listed summary");
const waiting = await page.textContent("#not-listed");
expect(/Bob's Bikes/.test(waiting) && /business\.json needs fixing/.test(waiting) && /time zone/.test(waiting), "with the reasons it was refused");

// ---------- 2. quick buttons and the address
await quick("open-late");
expect(JSON.stringify(await shops()) === '["late-pharmacy"]', "\"Open after 10pm\" leaves only the pharmacy");
expect((await page.getAttribute('[data-quick="open-late"]', "aria-pressed")) === "true", "the pressed button says so");
expect(new URL(page.url()).searchParams.get("open") === "late", "the filter is in the address");
await quick("open-late");
await quick("step-free");
const stepFree = await shops();
const answer = await page.textContent('[data-shop="corner-cafe"] .answer').catch(() => "");
expect(stepFree.length === 2 && !stepFree.includes("corner-keys"), `"Step-free" finds the two shops that say so (${stepFree})`);
expect(/Is there step-free access\?/.test(answer) && /accessible toilet/.test(answer), "and quotes the owner's own answer");

// ---------- 3. a search in the resident's words
await page.click("#clear");
await page.fill("#q", "vegan lunch");
await page.waitForTimeout(500);
const items = await page.$$eval('[data-shop="corner-cafe"] .items li', (lis) => lis.map((li) => li.textContent));
expect(JSON.stringify(await shops()) === '["corner-cafe"]', "\"vegan lunch\" finds the café alone");
expect(items.length === 2 && /Soup of the day/.test(items[0]) && /£6\.50/.test(items[0]) && /Falafel wrap/.test(items[1]), "with the matching items and prices");
await page.fill("#q", "car key");
await page.waitForTimeout(500);
const car = await page.textContent('[data-shop="corner-keys"] .items li').catch(() => "");
expect(JSON.stringify(await shops()) === '["corner-keys"]' && /Car key copy/.test(car) && /from £45\.00/.test(car), "\"car key\" finds the car key copy, with its \"from\" price");
await page.fill("#q", "vegan pharmacy");
await page.waitForTimeout(500);
expect(/No shop fits/.test(await page.textContent("#results")), "a search that fits no shop says so");

// ---------- 4. a picked day and time, the kind filter, and a shared link
await page.click("#clear");
await page.selectOption("#day", "2027-01-03");
expect(await page.isVisible("#time"), "picking a day shows the time box");
await page.fill("#time", "12:00");
await page.dispatchEvent("#time", "change");
await quick("open-now");
expect(JSON.stringify(await shops()) === '["corner-cafe","late-pharmacy"]', "on Sunday at 12:00 the key shop is shut");
expect(/Sunday 3 January at 12:00/.test(await summary()), `the summary names the picked time (${await summary()})`);
expect(/^Open then/.test(await page.textContent('[data-shop="corner-cafe"] .status')), "statuses talk about that time, not now");
const shared = page.url();
await page.goto(shared);
await page.waitForSelector("#results .shop");
expect(JSON.stringify(await shops()) === '["corner-cafe","late-pharmacy"]' && (await page.inputValue("#day")) === "2027-01-03", "a shared link opens with the same filters");
await page.goto(`${HELPER}?kind=health&${SAT_11}`);
await page.waitForSelector("#results .shop");
expect(JSON.stringify(await shops()) === '["late-pharmacy"]', "the kind filter works from the address");

// ---------- 5. Christmas Day, and a phone
await page.goto(`${HELPER}?open=now&now=2026-12-25T12:00:00Z`);
await page.waitForTimeout(800);
expect(/No shop fits/.test(await page.textContent("#results")), "on Christmas Day nothing is open now");
await page.goto(`${HELPER}?${SAT_11}`);
await page.waitForSelector("#results .shop");
await page.screenshot({ path: `${OUT}/helper-desktop.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: `${OUT}/helper-mobile.png`, fullPage: true });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
expect(!overflow, "nothing is wider than a phone screen");

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll helper checks passed.");
process.exit(failures.length ? 1 : 0);
