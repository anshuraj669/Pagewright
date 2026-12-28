// End-to-end check of the site-paid model route (packages/shop-kit/server/llm-proxy.js):
// a visitor with no key of their own chats on the directory and on a shop's website. The
// site's /api/llm/v1 forwards to the scripted model with the site's key. Start both first:
//   node tools/e2e/scripted-llm.mjs &
//   npm run serve &   (its LLM_UPSTREAM and LLM_API_KEY point the route at the scripted model)
//   CHROME_PATH=/usr/bin/google-chrome node tools/e2e/e2e-free-model.mjs
// Proves: with no saved key the assistant connects and says the site pays; it answers on
// the directory and on a shop's site; the browser sends no key and talks only to the site;
// and every model call reached the provider with the site's key.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
const SITE = process.env.SITE_URL || "http://localhost:8200/";
const SITE_KEY = process.env.SITE_KEY || "sk-test-site-key-9876";
const LOG_START = readFileSync(LOG, "utf8").length;

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
// The CSP blocks Playwright's waitForFunction; the page's own requests need no bypass here.
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, bypassCSP: true });
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
const requests = [];
ctx.on("request", (r) => requests.push({ origin: new URL(r.url()).origin, url: r.url(), headers: r.headers() }));

const bots = () => page.evaluate(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].map((m) => m.textContent));
async function ask(text, pattern) {
  const before = (await bots()).length;
  await page.fill("#ns-input", text);
  await page.press("#ns-input", "Enter");
  await page.waitForFunction(([n, source]) => {
    const all = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")];
    return all.length > n && new RegExp(source).test(all.at(-1).textContent);
  }, [before, pattern.source], { timeout: 40000 }).catch(() => {});
  return (await bots()).at(-1) ?? "";
}
const connected = async () => {
  await page.waitForFunction(() => /connected|needs/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 20000 }).catch(() => {});
  return /connected/i.test(await page.textContent("#assistant-status"));
};

// ---------- 1. the directory, with no key saved
await page.goto(`${SITE}?now=2027-01-02T09:00:00Z`);
expect(await connected(), "the directory's assistant connects with no key saved");
const inUse = await page.evaluate(() => document.body.textContent.match(/In use:[^\n]*?no key needed|In use:[^\n]{0,120}/)?.[0] ?? "");
expect(/paid for by this site, no key needed/.test(inUse), `the settings say the site pays ("${inUse}")`);
const answer = await ask("Where can I get a vegan lunch that's open now?", /Corner Café/);
expect(/Corner Café/.test(answer) && /Soup of the day/.test(answer), `it answers ("${answer.slice(0, 100)}…")`);
await page.screenshot({ path: `${OUT}/free-model-directory.png` });

// ---------- 2. a shop's own website, with no key saved
await page.goto(`${SITE}s/corner-cafe/`);
await page.waitForSelector("html.ready");
expect(await connected(), "the café's assistant connects with no key saved");
const vegan = await ask("Do you have anything vegan?", /Corner Café/);
expect(/Soup of the day/.test(vegan), `it answers from the café's details ("${vegan.slice(0, 100)}…")`);

// ---------- 3. where things went
const site = new URL(SITE).origin;
const calls = requests.filter((r) => r.url.includes("/api/llm/v1/chat/completions"));
expect(calls.length >= 2 && calls.every((r) => r.origin === site), `model calls go to the site's own route (${calls.length})`);
expect(calls.every((r) => !r.headers.authorization), "and carry no key from the browser");
const others = new Set(requests.map((r) => r.origin).filter((o) => o !== site && !o.startsWith("data:") && o !== "null"));
expect(others.size === 0, `the browser contacted no other site (${[...others].join(", ") || "none"})`);
const log = readFileSync(LOG, "utf8").slice(LOG_START).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
expect(log.length >= 2 && log.every((r) => r.auth === `Bearer ${SITE_KEY}`), `every model call reached the provider with the site's key (${log.length})`);
expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll free-model checks passed.");
process.exit(failures.length ? 1 : 0);
