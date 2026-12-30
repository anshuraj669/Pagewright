// End-to-end check of the owners' dashboard, in a real browser, with the real server
// (Cloudflare Pages Functions and KV, run locally by Wrangler). Start it first:
//   npm run serve &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:dashboard
// SITE_URL=https://<site>/ runs the same checks against a deployed site (it creates a
// test account and shop there, and takes the shop offline at the end).
// Proves: an owner signs up, picks a design, fills in the shop with the live preview,
// and publishes; the website goes live at /s/<id>/ in that design with its own agent
// files and assistant; the neighbourhood lists it; another visitor cannot edit or preview
// it; the owner logs out and back in, finds the draft, and takes the site offline.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const SITE = process.env.SITE_URL || "http://localhost:8200/";
const RUN = Date.now().toString(36);
const EMAIL = `owner-${RUN}@example.com`;
const PASSWORD = `correct horse ${RUN}`;
const SHOP = `Station Bakery ${RUN}`;

/** Poll a check from outside the page: the pages' CSP blocks Playwright's waitForFunction. */
async function until(check, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

/** A weekday (Monday to Friday) between 2 and 9 days from now, as YYYY-MM-DD. */
function nextWeekday() {
  const d = new Date(Date.now() + 2 * 86400000);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const context = await browser.newContext({ viewport: { width: 1400, height: 950 }, permissions: ["geolocation"], geolocation: { latitude: 51.507351, longitude: -0.127758, accuracy: 12 } });
const page = await context.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
// 401: "who is signed in?" before signing up; 400: the short password, refused on purpose.
page.on("console", (m) => { if (m.type() === "error" && !/status of 40[01]/.test(m.text())) problems.push(`[console] ${m.text()}`); });

// ---------- 1. the neighbourhood page leads owners to the dashboard
await page.goto(`${SITE}#add`);
await page.waitForSelector("#add-view:not([hidden])");
expect(await page.isVisible(".theme-gallery"), "\"Create your website\" shows the templates");
await page.click("#create-site");
await page.waitForSelector("#auth-view:not([hidden])");
expect(true, "and leads to the dashboard's sign-up");

// ---------- 2. sign up
await page.fill('#signup-form [name="shopName"]', SHOP);
await page.fill('#signup-form [name="email"]', EMAIL);
await page.fill('#signup-form [name="password"]', "short");
await page.click("#signup-form button[type=submit]");
await page.waitForSelector("#auth-error:not(:empty)");
expect(/at least 10/.test(await page.textContent("#auth-error")), "a short password is refused");
await page.fill('#signup-form [name="password"]', PASSWORD);
await page.click("#signup-form button[type=submit]");
await page.waitForSelector("#editor-view:not([hidden])");
const shopId = await page.evaluate(() => new URL(document.querySelector("#browser-url").textContent).pathname.split("/")[2]);
expect(/^station-bakery-/.test(shopId), `the shop gets its own address: /s/${shopId}/`);
expect((await page.textContent("#site-state")).startsWith("Draft"), "it starts as a draft");
expect((await page.inputValue('[data-path="name"]')) === SHOP, "the editor already has the shop's name");

// ---------- 3. design and details, with the live preview
await page.selectOption('[data-path="kind"]', "beauty");
expect((await page.getAttribute('.theme-card[data-style="salon"]', "aria-checked")) === "true", "choosing the kind of shop picks the template made for it (Salon for beauty)");
expect(await page.$('.theme-card[data-style="salon"][data-recommended]') !== null, "and marks it as made for the shop");
await page.click('.theme-card[data-style="boutique"]');
expect((await page.getAttribute('.theme-card[data-style="boutique"]', "aria-checked")) === "true", "the owner picks the Boutique template instead");
await page.selectOption('[data-path="kind"]', "cafe");
expect((await page.getAttribute('.theme-card[data-style="boutique"]', "aria-checked")) === "true", "and changing the kind later keeps the owner's choice");
expect((await page.inputValue('[data-path="offers"]')) === "tiles", "the customise panel shows the template's own layout");
await page.selectOption('[data-path="hero"]', "banner");
await page.selectOption('[data-path="offers"]', "menu");
await page.selectOption('[data-path="font"]', "friendly");
await page.click('[data-move="booking:-1"]');
expect((await page.getAttribute('.section-rows li:nth-child(4)', "data-section")) === "booking", "the owner moves Booking up a place");
await page.fill('[data-path="tagline"]', "Bread from 7am");
await page.fill('[data-path="about"]', "Sourdough and cakes, baked on Station Road every morning.");
await page.fill('[data-path="address"]', "1 Station Road, Demo Town");
await page.fill('[data-path="area"]', "Demo Town");
await page.fill('[data-path="location.lat"]', "north");
await until(async () => /map position/.test(await page.textContent("#problems")));
expect(/map position/.test(await page.textContent("#problems")), "a position that is not a number is explained");
await page.click("#use-location");
await until(async () => /filled in/.test(await page.textContent("#location-note")));
expect((await page.inputValue('[data-path="location.lat"]')) === "51.50735" && (await page.inputValue('[data-path="location.lng"]')) === "-0.12776", "\"Use my current location\" fills in the shop's position");
await page.click(".more-fields summary");
await page.fill('[data-path="timezone"]', "Europe/London");
await page.fill('[data-path="currency"]', "GBP");
await page.fill('[data-path="offerings.0.name"]', "Sourdough loaf");
await page.fill('[data-path="offerings.0.price"]', "4.50");
await page.fill('[data-path="offerings.0.tags"]', "bread, vegan");
await page.fill('[data-path="faqs.0.q"]', "Do you slice bread?");
await page.fill('[data-path="faqs.0.a"]', "Yes, just ask at the counter.");
await page.fill('[data-path="contact.phone"]', "+44 20 7946 0999");
await page.check('[data-path="booking.enabled"]');
await page.selectOption('[data-path="booking.via"]', "phone");
await page.fill('[data-path="booking.options"]', "Cake order");
await until(async () => (await page.textContent("#save-state")) === "All changes saved");
expect((await page.textContent("#save-state")) === "All changes saved", "every change is saved to the account");
expect(/ready/i.test(await page.textContent("#problems")), "a complete form says it is ready");

const frame = page.frameLocator("#site-frame");
await frame.locator("html.ready").waitFor({ timeout: 15000 });
await page.waitForTimeout(800);
expect((await frame.locator("#shop-name").textContent()) === SHOP, "the preview shows the website with the owner's details");
expect((await frame.locator("html").getAttribute("data-theme")) === "boutique", "in the chosen template");
expect((await frame.locator("html").getAttribute("data-hero")) === "banner" && (await frame.locator("html").getAttribute("data-offers")) === "menu" && (await frame.locator("html").getAttribute("data-font")) === "friendly", "with the owner's changes to it");
const order = await frame.locator("#main > section").evaluateAll((s) => s.map((x) => x.id));
expect(order.indexOf("booking") < order.indexOf("faqs"), `and the sections in the owner's order: ${order.join(", ")}`);
expect(await frame.locator("#preview-banner").isVisible(), "marked as a preview");
await page.screenshot({ path: `${OUT}/dashboard-editor.png` });

// ---------- 4. nobody else sees the draft yet
const stranger = await browser.newContext();
const other = await stranger.newPage();
const before = await other.goto(`${SITE}s/${shopId}/`);
expect(before.status() === 404, "before publishing, visitors find no website");
const peek = await other.goto(`${SITE}s/${shopId}/business.json?preview=1`);
expect(peek.status() === 404, "and nobody else can read the draft");

// ---------- 5. publish
await page.click("#publish");
await page.waitForSelector(".publish-ok", { timeout: 15000 });
expect((await page.textContent("#site-state")) === "Live", "Publish puts the website live");
expect(await page.isVisible("#view-site"), "with a link to the live site");

const live = await other.goto(`${SITE}s/${shopId}/`);
expect(live.status() === 200, "visitors can now open the website");
await other.waitForSelector("html.ready");
expect((await other.textContent("#shop-name")) === SHOP, "it shows the shop");
expect((await other.getAttribute("html", "data-theme")) === "boutique", "in the owner's design");
expect(!(await other.isVisible("#preview-banner")), "without the preview banner");
expect(/Sourdough loaf/.test(await other.textContent("#offer-list")), "with what the owner offers");
await other.fill('[data-booking] input[name=date]', nextWeekday());
await other.fill('[data-booking] input[name=time]', "10:00");
await other.fill('[data-booking] input[name=name]', "Ana Silva");
await other.click('[data-booking] button[type=submit]');
await other.waitForSelector(".booking-out .message", { timeout: 5000 }).catch(() => {});
const booked = await other.textContent(".booking-out").catch(() => "");
expect(/Ana Silva/.test(booked), `a visitor can prepare a booking on it${/Ana Silva/.test(booked) ? "" : `: ${booked}`}`);
const manifest = await (await other.request.get(`${SITE}s/${shopId}/agent-manifest.json`)).json();
expect(manifest.brand === SHOP && manifest.actions.agentTools.includes("prepare_booking"), "it has its own agent manifest, with the booking tool");
const network = manifest.networks[0];
const net = await other.request.get(new URL(network.hocon, `${SITE}s/${shopId}/`).href);
expect(net.ok() && (await net.json()).tools[0].name === "shop_assistant", "and its own agent network");
await until(async () => /needs an AI provider key|connected/i.test(await other.textContent("#assistant-status")), 20000);
expect(/needs an AI provider key|connected/i.test(await other.textContent("#assistant-status")), "its assistant loads");
await other.screenshot({ path: `${OUT}/dashboard-live-site.png` });

// ---------- 6. the neighbourhood lists it
await other.goto(SITE);
await other.waitForSelector(`#results .shop[data-shop="${shopId}"]`, { timeout: 10000 }).catch(() => {});
expect(await other.isVisible(`#results .shop[data-shop="${shopId}"]`), "the neighbourhood page lists the new shop");
expect((await other.getAttribute(`.shop[data-shop="${shopId}"] [data-site]`, "href")).endsWith(`/s/${shopId}/`), "with a link to its website");

// ---------- 7. other visitors cannot change it
const put = await other.request.put(`${SITE}api/shop/draft`, { data: { draft: { name: "Hacked" } }, headers: { "Content-Type": "application/json" } });
expect(put.status() === 401, "a visitor who is not logged in cannot change a shop");
await stranger.close();

// ---------- 8. log out, log in again, take it offline
await page.click("#logout");
await page.waitForSelector("#auth-view:not([hidden])");
await page.click("#tab-login");
await page.fill('#login-form [name="email"]', EMAIL);
await page.fill('#login-form [name="password"]', "wrong password!!");
await page.click("#login-form button[type=submit]");
await page.waitForSelector("#auth-error:not(:empty)");
expect(/do not match/.test(await page.textContent("#auth-error")), "a wrong password is refused");
await page.fill('#login-form [name="password"]', PASSWORD);
await page.click("#login-form button[type=submit]");
await page.waitForSelector("#editor-view:not([hidden])");
expect((await page.inputValue('[data-path="tagline"]')) === "Bread from 7am", "logging back in brings back the saved details");
page.once("dialog", (d) => d.accept());
await page.click("#unpublish");
await until(async () => (await page.textContent("#site-state")).startsWith("Draft"));
const gone = await page.request.get(`${SITE}s/${shopId}/`);
expect(gone.status() === 404, "\"Take my website offline\" removes it");

// ---------- 9. phone
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
expect(!overflow, "the dashboard fits a phone screen");

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
if (failures.length) {
  console.log(`\n${failures.length} dashboard check(s) failed.`);
  process.exit(1);
}
console.log("\nAll dashboard checks passed.");
