// End-to-end check of "shops near you" in a real browser with a made-up position. Start the
// site first: npm run serve &   then
//   CHROME_PATH=/usr/bin/google-chrome node tools/e2e/e2e-nearby.mjs
// Proves: nearby shops come first with distances and the demos are marked; far shops are
// left out until asked for; refusing keeps every shop; a half-written booking survives; and
// the position is not saved, put in the address or sent.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const SITE = process.env.SITE_URL || "http://localhost:8200/";
const PAGE = `${SITE}?now=2027-01-02T11:00:00Z`;
const LONDON = { latitude: 51.507412, longitude: -0.127812 };
const cafe = JSON.parse(readFileSync(new URL("../../sites/neighbourhood/shops/corner-cafe/business.json", import.meta.url), "utf8"));

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

/** Owners' shops, served in place of the real directory so the test does not depend on it. */
const owned = (id, name, lat, lng, timezone = "Europe/London") => ({ id, link: `/s/${id}/`, data: `/s/${id}/business.json`, business: { ...cafe, id, name, timezone, location: { lat, lng } } });
const SHOPS = [owned("paris-bakery", "Paris Bakery", 48.8566, 2.3522, "Europe/Paris"), owned("brixton-books", "Brixton Books", 51.4613, -0.1156), owned("soho-tea", "Soho Tea", 51.5136, -0.1365)];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const problems = [];
async function visitor(options = {}, shops = SHOPS) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "Europe/London", bypassCSP: true, ...options });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(e.message));
  await page.route("**/api/shops", (route) => route.fulfill({ json: { version: 1, shops } }));
  const sent = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  return { context, page, sent };
}
const ids = (page) => page.$$eval("#results .shop", (cards) => cards.map((c) => c.dataset.shop));
const near = (page, pattern) => page.waitForFunction((source) => new RegExp(source).test(document.querySelector("#near-text").textContent), pattern.source, { timeout: 15000 });

// ---------- 1. a visitor who shares their location
{
  const { page, sent } = await visitor({ permissions: ["geolocation"], geolocation: LONDON });
  await page.goto(PAGE);
  await near(page, /within 25 km/);
  const list = await ids(page);
  expect(list.slice(0, 2).join() === "soho-tea,brixton-books", `the nearest shops come first (${list.join(", ")})`);
  expect((await page.textContent("h1")) === "Shops near you", "the page is titled \"Shops near you\"");
  expect(/^\d+ m away/.test(await page.textContent('[data-shop="soho-tea"] .where')), `with the distance (${await page.textContent('[data-shop="soho-tea"] .distance')})`);
  expect(!list.includes("paris-bakery") && /1 shop is further away/.test(await page.textContent("#near-text")), "a shop in Paris is left out, and counted");
  expect((await page.$$(".demo-tag")).length === 3 && list.slice(-3).every((id) => /^(corner|late)/.test(id)), "the three made-up shops come last, marked Demo");
  const told = await page.evaluate(async () => JSON.stringify(await document.modelContext.executeTool("find_shops", {})));
  expect(/m away/.test(told) && !/51\.5074|0\.1278/.test(told), "the assistant is told distances, not the position");
  const opened = await page.evaluate(async () => document.modelContext.executeTool("open_shop", { shop: "Paris Bakery" }));
  expect(opened.ok && await page.isVisible("#details-paris-bakery"), "a far shop still opens when asked for by name");
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie + location.href);
  expect(![kept, ...sent].some((text) => /51\.50\d|0\.127/.test(text)), "the position is not saved, in the address or sent");
  await page.screenshot({ path: `${OUT}/nearby.png` });

  await page.click("#near-button");
  await near(page, /everywhere/);
  expect((await ids(page)).includes("paris-bakery") && (await page.textContent("h1")) === "Local shops", "\"Show shops everywhere\" lists every shop");
  await page.reload();
  await page.waitForSelector("#results .shop");
  await page.waitForTimeout(500);
  expect(/everywhere/.test(await page.textContent("#near-text")), "and that choice is remembered");
}

// ---------- 2. a visitor who refuses, then changes their mind halfway through a booking
{
  const { context, page } = await visitor();
  await page.goto(PAGE);
  await near(page, /not sharing your location/);
  expect((await ids(page)).length === 6, "refusing keeps every shop on the page");
  await page.click('[data-shop="soho-tea"] [data-book]');
  await page.fill('[data-shop="soho-tea"] .booking-form [name="name"]', "Ana");
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(LONDON);
  await page.click("#near-button");
  await near(page, /within 25 km/);
  expect((await page.inputValue('[data-shop="soho-tea"] .booking-form [name="name"]')) === "Ana", "a half-written booking is kept when the location arrives");
  expect(/m away/.test(await page.textContent('[data-shop="soho-tea"] .where')), "and that shop now shows its distance");
}

// ---------- 3. nobody nearby, on a phone
{
  const { page } = await visitor({ permissions: ["geolocation"], geolocation: { latitude: -45.03, longitude: 168.66 }, viewport: { width: 380, height: 800 } }, []);
  await page.goto(PAGE);
  await near(page, /No shop within 25 km/);
  expect(/demo shops below/.test(await page.textContent("#near-text")) && (await ids(page)).length === 3, "with no shop nearby, the page says so and shows the demos");
  expect(/3\s*demo shops/.test(await page.textContent("#stats")) && (await page.textContent("h1")) === "Local shops", "without calling the demos nearby or local");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "and fits a phone's width");
  await page.screenshot({ path: `${OUT}/nearby-phone.png` });
}

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll nearby checks passed.");
process.exit(failures.length ? 1 : 0);
