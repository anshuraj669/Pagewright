// End-to-end check of a Shop Kit shop in a real browser, with the scripted model as the
// visitor's BYOK provider. Start the shop and the scripted model first:
//   npm run serve:cafe & node tools/e2e/scripted-llm.mjs &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:shop
// Proves: the assistant boots from the generated agent files and greets with the shop's
// name; it answers from the shop's WebMCP tools; it fills in the booking form without
// sending anything; and the visitor's key never reaches the shop's origin.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const LLM = `http://127.0.0.1:${process.env.SCRIPTED_LLM_PORT || 8297}/v1`;
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
const SHOP = process.env.SHOP_URL || "http://127.0.0.1:8190/";
const KEY = "sk-test-visitor-key-5678";

// Where this run starts in the scripted model's log.
const LOG_START = readFileSync(LOG, "utf8").length;

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
await ctx.addInitScript(([key, llm]) => {
  const now = new Date().toISOString();
  localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "t", updatedAt: now, profiles: [{ id: "t", name: "Scripted test model", key, model: "scripted", router: llm, runner: false, updatedAt: now }] }));
}, [KEY, LLM]);
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[console] ${m.text()}`); });
const toShop = [];
page.on("request", (r) => {
  if (r.url().startsWith(new URL(SHOP).origin)) toShop.push({ url: r.url(), headers: r.headers(), body: r.postData() || "" });
});

const bots = () => page.evaluate(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].map((m) => m.textContent));
async function ask(text, pattern) {
  const before = (await bots()).length;
  await page.fill("#ns-input", text);
  await page.press("#ns-input", "Enter");
  await page.waitForFunction(([n, source]) => {
    const all = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")];
    return all.length > n && new RegExp(source).test(all.at(-1).textContent);
  }, [before, pattern.source], { timeout: 30000 }).catch(() => {});
  return (await bots()).at(-1) ?? "";
}

await page.goto(SHOP);
await page.waitForFunction(() => /connected|needs/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
const status = await page.textContent("#assistant-status");
expect(/connected/i.test(status), `assistant boots from the generated agent files ("${status}")`);
expect(/Corner Café/.test((await bots())[0] ?? ""), "the greeting names the shop, from business.json");

const vegan = await ask("Do you have anything vegan? Are you open?", /Vegan options/);
console.log(`  reply: ${vegan.slice(0, 240)}`);
expect(/Oat milk latte \(£3\.60\)/.test(vegan) && /Banana bread/.test(vegan), "answers with the owner's items and prices from search_offerings");

const booked = await ask("Please book a table for 2 on Saturday at 11:00 under Ana Silva", /booking message is ready|couldn't prepare/);
console.log(`  reply: ${booked.slice(0, 240)}`);
const out = await page.textContent(".booking-out").catch(() => "");
expect(/Ready to send: Table for 2/.test(out) && /under Ana Silva/.test(out), "prepare_booking fills in the page's booking form");
expect(await page.locator(".booking-out a[href^='mailto:hello@cornercafe.example']").count() === 1, "the message opens in the visitor's own email; nothing was sent");
await page.locator("#booking").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/shop-after-agent.png`, fullPage: true });

const leaked = toShop.filter((r) => JSON.stringify(r).includes(KEY));
expect(leaked.length === 0, `the visitor's key never reaches the shop's origin (${toShop.length} requests checked)`);

// Only this run's requests: the model's log lasts as long as the model does.
const log = readFileSync(LOG, "utf8").slice(LOG_START).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const shopCalls = log.filter((r) => r.agent?.includes("You are the assistant on the website of"));
const toolCalls = shopCalls.flatMap((r) => (Array.isArray(r.reply) ? r.reply : []));
console.log(`  tools the model called: ${toolCalls.join(", ")}`);
expect(["website_get_shop_info", "website_search_offerings", "website_prepare_booking"].every((t) => toolCalls.includes(t)), "the model used the shop's tools");
expect(shopCalls.every((r) => r.auth === `Bearer ${KEY}`), "every model request carried the visitor's key, to the chosen provider only");

expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll shop checks passed.");
process.exit(failures.length ? 1 : 0);
