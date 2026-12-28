// End-to-end check of a shop's own website and its own assistant, in a real browser, with
// the scripted model as the visitor's BYOK provider. Start the site and the model first:
//   npm run serve & node tools/e2e/scripted-llm.mjs &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:shop-site
// Proves: /s/corner-cafe/ is the café's own website in its design; its assistant boots
// from the café's own network (made by the server from business.json) with the page's
// five tools; it answers from the owner's details; it fills in the website's booking form,
// sending nothing; and the visitor's key goes only to the chosen model provider.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const LLM = `http://127.0.0.1:${process.env.SCRIPTED_LLM_PORT || 8297}/v1`;
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
const SITE = process.env.SITE_URL || "http://localhost:8200/";
const SHOP = new URL("s/corner-cafe/", SITE).href;
const KEY = "sk-test-visitor-key-9876";
const LOG_START = readFileSync(LOG, "utf8").length;

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

// CHROME_ARGS adds Chrome flags: against a deployed site, Chrome blocks the public page from
// reaching the scripted model on 127.0.0.1 unless local network checks are turned off.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: (process.env.CHROME_ARGS || "").split(" ").filter(Boolean) });
// The local scripted model is plain http, which the page's CSP rightly blocks; this local
// test bypasses the CSP.
const ctx = await browser.newContext({ viewport: { width: 1300, height: 950 }, bypassCSP: true });
await ctx.addInitScript(([key, llm]) => {
  const now = new Date().toISOString();
  localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "t", updatedAt: now, profiles: [{ id: "t", name: "Scripted test model", key, model: "scripted", router: llm, runner: false, updatedAt: now }] }));
}, [KEY, LLM]);
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[console] ${m.text()}`); });
const requests = [];
ctx.on("request", (r) => requests.push({ origin: new URL(r.url()).origin, headers: r.headers() }));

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

// ---------- 1. the café's own website
await page.goto(SHOP);
await page.waitForSelector("html.ready");
expect((await page.textContent("h1")) === "Corner Café", "the café has its own website");
expect((await page.getAttribute("html", "data-theme")) === "market", "in the design its owner chose");
expect((await page.$$eval("#offer-list .offer", (n) => n.length)) === 9, "with everything it offers");
await page.fill("#offer-search", "vegan");
await page.waitForTimeout(200);
const vegan = await page.$$eval("#offer-list .offer-name", (n) => n.map((x) => x.textContent));
expect(vegan.includes("Soup of the day") && !vegan.includes("Flat white"), `its own search finds vegan items (${vegan.join(", ")})`);
await page.fill("#offer-search", "");
await page.waitForFunction(() => /connected|needs/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 20000 }).catch(() => {});
expect(/connected/i.test(await page.textContent("#assistant-status")), "its assistant loads the café's own network");
const tools = await page.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name).sort().join(","));
expect(tools === "check_opening,get_answers,get_shop_info,prepare_booking,search_offerings", `the page registers its five WebMCP tools (${tools})`);

// ---------- 2. it answers from the owner's details
const answer = await ask("Do you have anything vegan?", /Corner Café/);
expect(/Soup of the day \(£6\.50\)/.test(answer), `it answers with the café's own vegan items ("${answer.slice(0, 110)}…")`);
expect(answer.includes("/s/corner-cafe/"), "and gives the website's address");

// ---------- 3. it fills in the website's booking form
const booked = await ask("Please book a table for 2 on Saturday at 11:00 under Ana Silva", /booking|couldn't/i);
expect(/ready on the page/.test(booked), `it prepares the booking ("${booked.slice(0, 110)}…")`);
expect((await page.inputValue("[data-booking] input[name=name]")) === "Ana Silva", "in the website's own booking form");
expect(await page.isVisible(".booking-out .message"), "which shows the message for the visitor to send");
await page.screenshot({ path: `${OUT}/shop-site-assistant.png` });

// ---------- 4. where things went
const lines = readFileSync(LOG, "utf8").slice(LOG_START).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
expect(lines.some((l) => /You are the assistant on the website of Corner Café/.test(JSON.stringify(l))), "the model got the café's own instructions");
const keyHolders = new Set(requests.filter((r) => Object.values(r.headers).some((v) => v.includes(KEY))).map((r) => r.origin));
expect(keyHolders.size === 1 && keyHolders.has(new URL(LLM).origin), `the key went only to the model provider (${[...keyHolders].join(", ")})`);
const others = new Set(requests.map((r) => r.origin).filter((o) => o !== new URL(SITE).origin && o !== new URL(LLM).origin));
expect(others.size === 0, `no other site was contacted${others.size ? ` (${[...others].join(", ")})` : ""}`);

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
if (failures.length) {
  console.log(`\n${failures.length} shop website check(s) failed.`);
  process.exit(1);
}
console.log("\nAll shop website checks passed.");
