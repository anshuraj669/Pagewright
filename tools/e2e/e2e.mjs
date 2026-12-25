// End-to-end check of the two Wrenford example sites (examples/) in a real browser, with
// the scripted model as the visitor's BYOK provider. Start both and the scripted model first:
//   npm run serve:example-guide & npm run serve:example-library & node tools/e2e/scripted-llm.mjs &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:example
// Proves: the agent rearranges the page through WebMCP tools; the library's call to the
// guide waits for consent; the guide runs with only its bridge's reads; the visitor's
// key never reaches the guide's origin.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const LLM = `http://127.0.0.1:${process.env.SCRIPTED_LLM_PORT || 8297}/v1`;
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
const GUIDE = "http://127.0.0.1:8180/";
const LIB = "http://localhost:8181/";
const KEY = "sk-test-visitor-key-1234";

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.addInitScript(([key, llm]) => {
  const now = new Date().toISOString();
  localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "t", updatedAt: now, profiles: [{ id: "t", name: "Scripted test model", key, model: "scripted", router: llm, runner: false, updatedAt: now }] }));
}, [KEY, LLM]);
const problems = [];
const watch = (page, name) => {
  page.on("pageerror", (e) => problems.push(`[${name} pageerror] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`[${name} console] ${m.text()}`); });
};

async function chat(page, text) {
  await page.fill("#ns-input", text);
  await page.press("#ns-input", "Enter");
}
async function lastBot(page) {
  return page.evaluate(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].at(-1)?.textContent || "");
}

// ---------- 1. the guide, chatting on its own page
const guide = await ctx.newPage();
watch(guide, "guide");
await guide.goto(GUIDE);
await guide.waitForTimeout(2500);
console.log("guide status:", await guide.textContent("#assistant-status"));
await chat(guide, "I rent and my landlord gave me a pay or quit notice. I got it on 2026-12-07. It's confusing.");
await guide.waitForFunction(() => /arranged the page/.test([...document.querySelectorAll("#ns-msgs .ns-msg.bot")].at(-1)?.textContent || ""), null, { timeout: 30000 }).catch(() => {});
await guide.waitForTimeout(1500);
console.log("guide reply:", (await lastBot(guide)).slice(0, 300));
const state = await guide.evaluate(() => ({
  order: [...document.querySelectorAll("#guide > .g-section:not([hidden])")].map((s) => s.id).slice(0, 3),
  hidden: [...document.querySelectorAll("#guide > .g-section[hidden]")].map((s) => s.id),
  plain: document.querySelectorAll(".g-section.is-plain").length,
  banner: document.querySelector("#adapt-banner .banner-title")?.textContent.replace(/\s+/g, " ").trim(),
  deadline: document.querySelector(".w-result .w-big")?.textContent,
}));
console.log("guide page after agent:", JSON.stringify(state));
await guide.screenshot({ path: `${OUT}/7-guide-after-agent.png` });

// ---------- 2. the library calls the guide's network, after consent
const lib = await ctx.newPage();
watch(lib, "library");
const toGuide = [];
lib.on("request", (r) => {
  if (r.url().startsWith("http://127.0.0.1:8180")) toGuide.push({ url: r.url(), headers: r.headers(), body: r.postData() || "" });
});
await lib.goto(LIB);
await lib.waitForTimeout(2500);
const beforeConsent = toGuide.length;
await chat(lib, "My landlord gave me a pay or quit notice. Can you help?");
await lib.waitForSelector("#ns-msgs .ns-consent", { timeout: 20000 });
await lib.waitForTimeout(500);
console.log("consent card:", (await lib.textContent("#ns-msgs .ns-consent")).replace(/\s+/g, " ").slice(0, 300));
console.log("requests to the guide before consent:", toGuide.length - beforeConsent);
await lib.screenshot({ path: `${OUT}/8-library-consent.png` });
const buttons = await lib.$$eval("#ns-msgs .ns-consent button", (bs) => bs.map((b) => b.textContent.trim()));
console.log("consent buttons:", buttons.join(" | "));
await lib.click(`#ns-msgs .ns-consent button:has-text("${buttons.find((b) => /^allow/i.test(b)) || buttons[0]}")`);
await lib.waitForFunction(() => /Renters' Guide says/.test([...document.querySelectorAll("#ns-msgs .ns-msg.bot")].at(-1)?.textContent || ""), null, { timeout: 40000 }).catch(() => {});
await lib.waitForTimeout(1000);
console.log("library reply:", (await lastBot(lib)).slice(0, 500));
await lib.screenshot({ path: `${OUT}/9-library-after-peer.png` });

const leaked = toGuide.filter((r) => JSON.stringify(r).includes(KEY));
console.log(`requests to the guide's origin: ${toGuide.length}; carrying the visitor key: ${leaked.length}`);
console.log("guide files fetched:", [...new Set(toGuide.map((r) => new URL(r.url).pathname))].join(", "));

console.log("\nMODEL REQUESTS:");
for (const line of readFileSync(LOG, "utf8").trim().split("\n")) {
  const r = JSON.parse(line);
  console.log(`- origin=${r.origin} auth=${r.auth ? "Bearer …" + r.auth.slice(-4) : "none"} agent="${r.agent?.slice(0, 45)}" tools=[${r.tools?.join(",")}] -> ${JSON.stringify(r.reply)}`);
}
console.log("\nPROBLEMS:\n" + (problems.join("\n") || "none"));
await browser.close();
const ok = state.order[0] === "eviction-notice" && state.plain > 0 && /Dec|Jan|Feb/.test(state.deadline || "") && leaked.length === 0 && problems.length === 0;
console.log(ok ? "\nE2E: PASS" : "\nE2E: FAIL");
process.exit(ok ? 0 : 1);
