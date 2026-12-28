// End-to-end check of the neighbourhood page's assistant in a real browser, with the
// scripted model as the resident's BYOK provider. Start the site and the model first:
//   npm run serve & node tools/e2e/scripted-llm.mjs &
//   CHROME_PATH=/usr/bin/google-chrome npm run e2e:assistant
// Proves: the assistant boots from the generated network with the page's eight tools; it
// finds shops with the page's own code and shows the same shops on the page; it opens a
// shop's details and fills in its booking form on the page, sending nothing; it contacts
// no other site; and the resident's key goes only to the chosen model provider.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = process.env.E2E_OUT || fileURLToPath(new URL("./screenshots", import.meta.url));
mkdirSync(OUT, { recursive: true });
const LLM = `http://127.0.0.1:${process.env.SCRIPTED_LLM_PORT || 8297}/v1`;
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
const SITE = process.env.SITE_URL || "http://localhost:8200/";
const KEY = "sk-test-resident-key-4321";
// Where this run starts in the scripted model's log.
const LOG_START = readFileSync(LOG, "utf8").length;

const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

// CHROME_ARGS adds Chrome flags: against a deployed site, Chrome blocks the public page from
// reaching the scripted model on 127.0.0.1 unless local network checks are turned off.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: (process.env.CHROME_ARGS || "").split(" ").filter(Boolean) });
// The local scripted model is plain http, which the page's CSP (connect-src https:) rightly
// blocks; the CSP also blocks waitForFunction. This local test bypasses it.
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, bypassCSP: true });
await ctx.addInitScript(([key, llm]) => {
  const now = new Date().toISOString();
  localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "t", updatedAt: now, profiles: [{ id: "t", name: "Scripted test model", key, model: "scripted", router: llm, runner: false, updatedAt: now }] }));
}, [KEY, LLM]);
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") problems.push(`[console] ${m.text()}`); });
// Every request the page makes, to check where things go.
const requests = [];
ctx.on("request", (r) => requests.push({ origin: new URL(r.url()).origin, url: r.url(), headers: r.headers(), body: r.postData() || "" }));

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

// ---------- 1. the assistant on the one page
await page.goto(`${SITE}?now=2027-01-02T09:00:00Z`);
await page.waitForFunction(() => /connected|needs/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
expect(/connected/i.test(await page.textContent("#assistant-status")), "the assistant loads the page's generated network");
expect(/Millbrook/.test((await bots())[0] ?? ""), "its greeting names the neighbourhood");
const tools = await page.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name).sort().join(","));
expect(tools === "check_opening,find_shops,get_answers,get_shop_details,open_shop,prepare_booking,search_offerings,show_on_page", `the page registers its eight WebMCP tools (${tools})`);

// ---------- 2. find shops: the answer and the page agree
const answer = await ask("Where can I get a vegan lunch that's open now?", /Corner Café/);
expect(/Corner Café \(Open until 16:00\)/.test(answer) && /Soup of the day £6\.50/.test(answer), `it answers with the café, its status and prices ("${answer.slice(0, 120)}…")`);
expect(/\/s\/corner-cafe\//.test(answer), "with the link to the café's own website");
expect(JSON.stringify(await page.$$eval("#results .shop", (c) => c.map((x) => x.dataset.shop))) === '["corner-cafe"]', "the page lists the same shop");
expect(new URL(page.url()).searchParams.get("q") === "vegan lunch", "and the search is in the page's address");
await page.screenshot({ path: `${OUT}/assistant-find.png` });

// ---------- 3. a booking, prepared on the page and not sent
const booked = await ask("Please book a table for 2 at Corner Café today at 13:00 for Ana Silva", /booking message|couldn't/);
expect(/booking message for Corner Café is ready on the page: Table for 2, Saturday 2 January at 13:00, under Ana Silva/.test(booked), `it prepares the booking ("${booked.slice(0, 140)}…")`);
expect(/Nothing has been sent/.test(booked), "and says nothing has been sent");
expect(await page.isVisible('[data-shop="corner-cafe"] .details'), "the café's details are open on the page");
const out = await page.textContent('[data-shop="corner-cafe"] .booking-out');
expect(/Ready to send: Table for 2, Saturday 2 January at 13:00, under Ana Silva/.test(out), "its booking form shows the prepared message");
expect((await page.inputValue('[data-booking="corner-cafe"] input[name=name]')) === "Ana Silva", "filled in, for the resident to check");
const mail = await page.getAttribute('[data-shop="corner-cafe"] .booking-out a', "href").catch(() => "");
expect(mail.startsWith("mailto:hello@cornercafe.example?"), "the resident sends it from their own email");
await page.screenshot({ path: `${OUT}/assistant-booking.png` });

// ---------- 4. where things went
const site = new URL(SITE).origin;
const llm = new URL(LLM).origin;
const elsewhere = requests.filter((r) => r.origin !== site && r.origin !== llm && !r.url.startsWith("data:") && !r.url.startsWith("blob:"));
expect(elsewhere.length === 0, `the page contacted no other site (${elsewhere.map((r) => r.origin).join(", ") || "none"})`);
const leaked = requests.filter((r) => r.origin !== llm && JSON.stringify(r).includes(KEY));
expect(leaked.length === 0, `the resident's key went to no one but the model provider (${requests.length} requests checked)`);
expect(!(await page.$("#ns-msgs .ns-consent")), "no consent card was needed: nothing left the page");
// Only this run's requests: the model's log lasts as long as the model does.
const log = readFileSync(LOG, "utf8").slice(LOG_START).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
expect(log.length > 0 && log.every((r) => r.auth === `Bearer ${KEY}`), "every model request carried the resident's key, to the chosen provider only");
expect(problems.length === 0, `no page errors${problems.length ? `: ${problems.join(" | ")}` : ""}`);

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll assistant checks passed.");
process.exit(failures.length ? 1 : 0);
