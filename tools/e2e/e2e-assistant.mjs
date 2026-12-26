// End-to-end check of the neighbourhood helper's assistant asking the shops' own
// assistants, in a real browser, with the scripted model as the resident's BYOK provider.
// Start the helper, the three shops and the scripted model first:
//   npm run serve:helper & npm run serve:cafe & npm run serve:keys & npm run serve:pharmacy &
//   node tools/e2e/scripted-llm.mjs &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:agents
// Proves: the helper filters first with its own tools and shows the same shops on the
// page; it asks only the best shop; nothing reaches a shop before the resident allows its
// consent card; an allowed shop answers through its own network and bridge; a declined
// shop is not contacted and the helper falls back to the facts it has; the broken shop is
// never contacted; and the resident's key never reaches any shop.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const LLM = `http://127.0.0.1:${process.env.SCRIPTED_LLM_PORT || 8297}/v1`;
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
const HELPER = process.env.HELPER_URL || "http://localhost:8200/";
const SHOPS = { cafe: "http://127.0.0.1:8190", keys: "http://127.0.0.1:8193", pharmacy: "http://127.0.0.1:8194", broken: "http://127.0.0.1:8199" };
const KEY = "sk-test-resident-key-4321";

// Where this run starts in the scripted model's log.
const LOG_START = readFileSync(LOG, "utf8").length;

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
await ctx.addInitScript(([key, llm]) => {
  const now = new Date().toISOString();
  localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "t", updatedAt: now, profiles: [{ id: "t", name: "Scripted test model", key, model: "scripted", router: llm, runner: false, updatedAt: now }] }));
}, [KEY, LLM]);
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[console] ${m.text()}`); });
// Every request to a shop, from the page or any frame in it.
const toShops = [];
ctx.on("request", (r) => {
  const origin = new URL(r.url()).origin;
  const shop = Object.entries(SHOPS).find(([, o]) => o === origin)?.[0];
  if (shop) toShops.push({ shop, url: r.url(), headers: r.headers(), body: r.postData() || "" });
});
const count = (shop) => toShops.filter((r) => r.shop === shop).length;

const bots = () => page.evaluate(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].map((m) => m.textContent));
async function send(text) {
  await page.fill("#ns-input", text);
  await page.press("#ns-input", "Enter");
}
async function waitBot(pattern, before) {
  await page.waitForFunction(([n, source]) => {
    const all = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")];
    return all.length > n && new RegExp(source).test(all.at(-1).textContent);
  }, [before, pattern.source], { timeout: 40000 }).catch(() => {});
  return (await bots()).at(-1) ?? "";
}
async function consentCard() {
  await page.waitForSelector("#ns-msgs .ns-consent button", { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  return (await page.textContent("#ns-msgs .ns-consent:last-of-type").catch(() => "")).replace(/\s+/g, " ");
}
async function answerCard(pattern) {
  const buttons = await page.$$eval("#ns-msgs .ns-consent:last-of-type button", (bs) => bs.map((b) => b.textContent.trim()));
  const label = buttons.find((b) => pattern.test(b));
  await page.click(`#ns-msgs .ns-consent:last-of-type button:has-text("${label}")`);
  return { buttons, label };
}

// ---------- 1. the helper and its assistant
await page.goto(`${HELPER}?now=2027-01-02T11:00:00Z`);
await page.waitForFunction(() => /connected|needs/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
expect(/connected/i.test(await page.textContent("#assistant-status")), "the helper's assistant loads its generated network");
expect(/Millbrook/.test((await bots())[0] ?? ""), "its greeting names the neighbourhood");
const tools = await page.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name).sort().join(","));
expect(tools === "find_shops,get_shop_details,show_on_page", `the page registers its three WebMCP tools (${tools})`);
await page.waitForTimeout(1000);
const atStart = toShops.length;
expect(atStart === 0, `no shop is contacted when the page opens (${atStart} requests)`);

// ---------- 2. a question: filter first, then ask the best shop after consent
let before = (await bots()).length;
await send("Where can I get a vegan lunch that's open now?");
const card = await consentCard();
expect(/Corner Café/.test(card) && /127\.0\.0\.1:8190/.test(card), `a consent card names the café and its address ("${card.slice(0, 120)}…")`);
expect(/vegan lunch/i.test(card), "the card shows the question the shop will get");
expect(count("cafe") === 0, `nothing reaches the café before the resident answers (${count("cafe")} requests)`);
expect(JSON.stringify(await page.$$eval("#results .shop", (c) => c.map((x) => x.dataset.shop))) === '["corner-cafe"]', "the page already shows the same shops as the assistant found");
expect(new URL(page.url()).searchParams.get("q") === "vegan lunch", "and the search is in the page's address");
await page.screenshot({ path: `${OUT}/agents-consent.png` });
const { buttons } = await answerCard(/^allow/i);
expect(buttons.some((b) => /decline/i.test(b)), `the card offers a way to decline (${buttons.join(" | ")})`);
const answer = await waitBot(/Corner Café says/, before);
expect(/Corner Café says/.test(answer) && /Soup of the day/.test(answer) && /£6\.50/.test(answer), `the café's own assistant answers with its vegan items ("${answer.slice(0, 160)}…")`);
expect(/http:\/\/127\.0\.0\.1:8190\//.test(answer), "with the café's page link");
expect(count("cafe") > 0, `after Allow the café's files and bridge are used (${count("cafe")} requests)`);
await page.screenshot({ path: `${OUT}/agents-answer.png` });

// ---------- 3. a declined shop is never contacted
before = (await bots()).length;
const pharmacyBefore = count("pharmacy");
await send("Is there a pharmacy open late tonight?");
const card2 = await consentCard();
expect(/Millbrook Late Pharmacy/.test(card2), "the pharmacy gets its own consent card");
await answerCard(/decline/i);
const fallback = await waitBot(/didn't answer/, before);
expect(/Millbrook Late Pharmacy didn't answer/.test(fallback) && /open after 10pm/.test(fallback) && /8194/.test(fallback), `declined: the helper answers from the facts it has ("${fallback.slice(0, 140)}…")`);
expect(count("pharmacy") === pharmacyBefore, `nothing reached the pharmacy (${count("pharmacy") - pharmacyBefore} requests)`);

// ---------- 4. who was asked, and where the key went
expect(count("keys") === 0, "the key shop, which fits neither question, was never contacted");
expect(count("broken") === 0, "the broken shop, which is not listed, was never contacted");
const leaked = toShops.filter((r) => JSON.stringify(r).includes(KEY));
expect(leaked.length === 0, `the resident's key never reached a shop (${toShops.length} shop requests checked)`);
// Only this run's requests: the model's log lasts as long as the model does.
const log = readFileSync(LOG, "utf8").slice(LOG_START).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
expect(log.length > 0 && log.every((r) => r.auth === `Bearer ${KEY}`), "every model request carried the resident's key, to the chosen provider only");
const shopRuns = log.filter((r) => /website of Corner Café/.test(r.agent));
expect(shopRuns.length > 0 && shopRuns.every((r) => !r.tools.includes("website_prepare_booking")), "the café's network ran with its shared reads only, no booking tool");
expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll agent checks passed.");
process.exit(failures.length ? 1 : 0);
