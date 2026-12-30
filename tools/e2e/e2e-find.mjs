// End-to-end check of "Find a shop" on the neighbourhood page, in a real browser, with no
// AI. Start the site first:
//   npm run serve &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:find
// The page's ?now= parameter fixes the clock, so the results do not depend on the day.
// SITE_URL=https://<site>/ runs the same checks against the deployed site.
// Proves: the shops come from shops-index.json; quick buttons, search, kind and a picked
// day and time filter them; each shop links to its own website, and its details and
// booking form also open inside its card; the filters and the open shop live in the address; the broken shop is
// shown as waiting to join, with its reasons; and the page fits a phone with no errors.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const HELPER = process.env.SITE_URL || "http://localhost:8200/";
const SAT_11 = "now=2027-01-02T11:00:00Z";

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "Europe/London" });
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
expect((await page.textContent("h1")) === "Local shops", "without a location, the page lists local shops everywhere");
expect(!(await page.isVisible("#time")), "the time box is hidden while the page shows now");
expect((await summary()) === "All 3 shops", `all three shops are listed (${await summary()})`);
expect((await page.textContent('[data-shop="corner-cafe"] .status')).startsWith("Open until 16:00"), "the café's opening is worked out for the shop's own time");
const link = await page.getAttribute('[data-shop="corner-keys"] h2 a', "href");
expect(new URL(link).pathname === `${new URL(HELPER).pathname}s/corner-keys/`, `a shop's name links to its own website (${link})`);
expect((await page.getAttribute('[data-shop="corner-keys"] [data-site]', "href")) === link, "and so does its Website button");
expect(!(await page.isVisible("#add-view")), "\"Create your website\" stays hidden until asked for");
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

// ---------- 5. a shop's details and booking, inside its card on this page
await page.goto(`${HELPER}?${SAT_11}`);
await page.waitForSelector("#results .shop");
const before = page.url();
await page.click('[data-shop="corner-keys"] .details-toggle');
await page.waitForSelector('[data-shop="corner-keys"] .details');
expect(new URL(page.url()).pathname === new URL(before).pathname, "\"Details\" opens the shop on the same page");
const sections = await page.$$eval('[data-shop="corner-keys"] .details h3', (h) => h.map((x) => x.textContent).join(", "));
expect(sections === "About, Opening hours, Find and contact, What they offer, Questions people ask, Book", `its details open inside its card (${sections})`);
expect(new URL(page.url()).searchParams.get("shop") === "corner-keys", "and the open shop is in the address, to share");
const hours = await page.textContent('[data-shop="corner-keys"] .hours-table');
expect(/Monday08:30–12:30, 13:30–17:30/.test(hours.replace(/\s+/g, "")) || /08:30–12:30, 13:30–17:30/.test(hours), "with the week's hours, lunch break included");
await page.click('[data-shop="corner-cafe"] .details-toggle');
expect(!(await page.isVisible('[data-shop="corner-keys"] .details')), "opening another shop closes the first");
await page.fill('[data-booking="corner-cafe"] input[name=date]', "2027-01-02");
await page.fill('[data-booking="corner-cafe"] input[name=time]', "13:00");
await page.fill('[data-booking="corner-cafe"] input[name=name]', "Ana Silva");
await page.click('[data-booking="corner-cafe"] button[type=submit]');
const out = await page.textContent('[data-shop="corner-cafe"] .booking-out');
const mail = await page.getAttribute('[data-shop="corner-cafe"] .booking-out a', "href").catch(() => "");
expect(/Ready to send: Table for 2, Saturday 2 January at 13:00, under Ana Silva/.test(out) && /Nothing has been sent yet/.test(out), "its booking form prepares a message and sends nothing");
expect(mail.startsWith("mailto:hello@cornercafe.example?"), "the message opens in the resident's own email");
await page.fill('[data-booking="corner-cafe"] input[name=time]', "18:00");
await page.click('[data-booking="corner-cafe"] button[type=submit]');
expect(/closed then/.test(await page.textContent('[data-shop="corner-cafe"] .booking-out')), "a time when the shop is closed is refused");
await page.goto(`${HELPER}?shop=late-pharmacy&${SAT_11}`);
await page.waitForSelector('[data-shop="late-pharmacy"] .details');
expect(await page.isVisible('[data-shop="late-pharmacy"] .details'), "a shared link opens that shop's details");

// ---------- 6. Christmas Day, and a phone
await page.goto(`${HELPER}?open=now&now=2026-12-25T12:00:00Z`);
// Wait for the list, not a fixed time: over the network the index takes longer. Not
// waitForFunction: a deployed helper's CSP forbids evaluating strings in the page.
await page.waitForSelector("#results > li", { timeout: 15000 }).catch(() => {});
const christmas = await page.textContent("#results");
expect(/No shop fits/.test(christmas), `on Christmas Day nothing is open now${/No shop fits/.test(christmas) ? "" : ` (the page lists: ${christmas.slice(0, 120)})`}`);
await page.goto(`${HELPER}?${SAT_11}`);
await page.waitForSelector("#results .shop");
await page.screenshot({ path: `${OUT}/helper-desktop.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: `${OUT}/helper-mobile.png`, fullPage: true });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
expect(!overflow, "nothing is wider than a phone screen");

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll \"Find a shop\" checks passed.");
process.exit(failures.length ? 1 : 0);
