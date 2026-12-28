// End-to-end check of "Add your shop" on the neighbourhood page, in a real browser.
// Start the site first:
//   npm run serve &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:add
// SITE_URL=https://<site>/ runs the same checks against the deployed site.
// Proves: the form is a view of the same page, not another site; an empty form lists what
// to fix and each message jumps to its field; the preview draws the shop with the page's
// own card and details as the owner types; "Download business.json" gives a file the
// Shop Kit accepts, and the page says how to join; the draft survives a reload.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkBusiness } from "../../packages/shop-kit/js/business.js";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const SITE = process.env.SITE_URL || "http://localhost:8200/";

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[console] ${m.text()}`); });
const settle = () => page.waitForTimeout(500);

// ---------- 1. the same page, another view
await page.goto(SITE);
await page.waitForSelector("#results .shop");
const address = new URL(page.url());
await page.click("#tab-add");
await page.waitForSelector("#add-view:not([hidden])");
// The form loads when the view first opens: wait for it, not a fixed time (over the network
// it takes longer). Not waitForFunction: a deployed site's CSP forbids evaluating strings.
await page.waitForSelector("#problems > *", { timeout: 15000 }).catch(() => {});
await page.waitForSelector("#preview > *", { timeout: 15000 }).catch(() => {});
expect(new URL(page.url()).pathname === address.pathname && new URL(page.url()).hash === "#add", "\"Add your shop\" is a view of the same page");
expect(!(await page.isVisible("#find-view")), "the shop list steps aside while the owner fills in the form");
expect((await page.getAttribute("#tab-add", "aria-current")) === "page", "the tab says which view is open");

// ---------- 2. an empty form
const empty = await page.textContent("#problems");
expect(/5 things to fix/.test(empty), `an empty form lists what to fix ("${empty.slice(0, 60)}…")`);
expect(/will appear here as you fill in the form/.test(await page.textContent("#preview")), "the preview waits for a complete form");
await page.click("#problems .link");
expect(await page.evaluate(() => document.activeElement?.dataset.path) === "name", "a message jumps to its field");

// ---------- 3. the owner fills it in
await page.fill('[data-path="name"]', "Station Bakery");
expect(await page.inputValue('[data-path="id"]') === "station-bakery", "the web name is made from the shop name");
await page.selectOption('[data-path="kind"]', "cafe");
await page.fill('[data-path="tagline"]', "Bread from 7am");
await page.fill('[data-path="address"]', "1 Station Road, Millbrook");
await page.fill('[data-path="area"]', "Millbrook");
await page.click(".more-fields summary");
await page.fill('[data-path="timezone"]', "Europe/London");
await page.fill('[data-path="currency"]', "GBP");
await page.fill('[data-path="offerings.0.name"]', "Sourdough loaf");
await page.fill('[data-path="offerings.0.price"]', "£4.50");
await page.fill('[data-path="offerings.0.tags"]', "bread, vegan");
await page.fill('[data-path="offerings.1.name"]', "Birthday cake");
await page.fill('[data-path="offerings.1.price"]', "30");
await page.check('[data-path="offerings.1.priceFrom"]');
await page.fill('[data-path="faqs.0.q"]', "Do you slice bread?");
await page.fill('[data-path="faqs.0.a"]', "Yes, just ask at the counter.");
await page.fill('[data-path="contact.phone"]', "+44 20 7946 0999");
await page.check('[data-path="booking.enabled"]');
await page.selectOption('[data-path="booking.via"]', "phone");
await page.fill('[data-path="booking.options"]', "Cake order");
await settle();
expect(/Everything is filled in/.test(await page.textContent("#problems")), "a complete form says it is ready");
expect((await page.textContent("#preview .shop h2")) === "Station Bakery", "the preview shows the shop as a card on this page");
const offers = await page.textContent("#preview .offer-list").catch(() => "");
expect(/Birthday cake\s*from £30\.00/.test(offers) && /Sourdough loaf\s*£4\.50/.test(offers), "with its items and prices");
expect(await page.isVisible('#preview [data-booking="station-bakery"]'), "and its booking form, as residents will see it");
expect((await page.textContent("#preview .status")).length > 0, "the preview works out whether the shop is open");
await page.screenshot({ path: `${OUT}/add-filled.png` });

// ---------- 4. download business.json
const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
expect(download.suggestedFilename() === "business.json", `the download is the shop's business.json (${download.suggestedFilename()})`);
const file = JSON.parse(readFileSync(await download.path(), "utf8"));
expect(checkBusiness(file).ok && file.id === "station-bakery" && file.offerings[1].priceFrom === true, "the Shop Kit accepts it as it is");
expect(await page.isVisible("#joined") && (await page.textContent("#join-path")) === "shops/station-bakery/business.json", "the page says how to join, and where the file goes");

// ---------- 5. the draft stays, and a phone
await page.setViewportSize({ width: 390, height: 844 });
await page.reload();
await page.waitForSelector("#add-view:not([hidden])");
await page.waitForSelector("#problems > *", { timeout: 15000 }).catch(() => {});
expect(await page.inputValue('[data-path="name"]') === "Station Bakery", "the draft is still there after a reload");
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
expect(!overflow, "nothing is wider than a phone screen");
await page.screenshot({ path: `${OUT}/add-mobile.png` });
await page.click("#tab-find");
await page.waitForSelector("#find-view:not([hidden])");
expect(!(await page.isVisible("#add-view")), "\"Find a shop\" brings the list back");

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll \"Add your shop\" checks passed.");
process.exit(failures.length ? 1 : 0);
