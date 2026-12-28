// A scripted OpenAI-compatible "model" for end-to-end tests of open agentic websites.
// Not an LLM: it follows a fixed script, chosen from the agent's system prompt, the tools
// the runtime offers and the tool results so far. It streams like a real provider (SSE),
// answers CORS preflights, and logs every request (who asked, with which tools, and the
// Authorization header's last 4 characters) so a test can prove where the key went.
// Usage: node tools/e2e/scripted-llm.mjs [port]   (default 8297)
import http from "node:http";
import { fileURLToPath } from "node:url";
import { appendFileSync, writeFileSync } from "node:fs";

const PORT = Number(process.argv[2] || process.env.SCRIPTED_LLM_PORT || 8297);
const LOG = process.env.SCRIPTED_LLM_LOG || fileURLToPath(new URL("./llm-requests.jsonl", import.meta.url));
writeFileSync(LOG, "");
let n = 0;

function decide(body) {
  if (!Array.isArray(body.messages)) return { content: "ok" };
  const sys = body.messages.find((m) => m.role === "system")?.content || "";
  const tools = (body.tools || []).map((t) => t.function.name);
  // Messages since the last user message.
  const lastUser = body.messages.map((m) => m.role).lastIndexOf("user");
  const turn = body.messages.slice(lastUser + 1);
  const results = turn.filter((m) => m.role === "tool");
  const called = turn.filter((m) => m.role === "assistant").flatMap((m) => (m.tool_calls || []).map((c) => c.function.name));
  const userText = body.messages[lastUser]?.content || "";
  const parse = (name) => {
    const all = turn.filter((m) => m.role === "tool");
    for (let i = all.length - 1; i >= 0; i--) {
      try {
        const v = JSON.parse(all[i].content);
        const inner = v.result ?? v;
        if (name === "suggest" && inner.order) return inner;
        if (name === "deadline" && inner.deadline) return inner;
        if (name === "any") return inner;
      } catch {}
    }
    return null;
  };

  if (sys.includes("Wrenford Renters' Guide, a page that rearranges")) {
    const onPage = tools.includes("website_adapt_page");
    if (!called.includes("website_suggest_layout")) {
      return { tool_calls: [{ name: "website_suggest_layout", args: { persona: "renter", situation: "eviction", plainWords: onPage } }] };
    }
    const plan = parse("suggest");
    if (onPage && !called.includes("website_adapt_page")) {
      return { tool_calls: [
        { name: "website_adapt_page", args: { goal: "Renter with a pay-or-quit notice", persona: "renter", situation: "eviction", order: plan.order, hide: plan.hide, highlight: [{ id: "eviction-notice", reason: "You have 14 days from the day you got the notice to pay in full." }], allWords: "plain" } },
        { name: "website_fill_deadline_calculator", args: { noticeType: "pay-or-quit", receivedOn: "2026-12-07" } },
      ] };
    }
    if (onPage) {
      const d = parse("deadline");
      return { content: `I've arranged the page for you: the eviction notice section is at the top in plain words. A pay or quit notice gives you 14 days to pay all the rent you owe; yours runs until **${d?.deadline?.label}**. Your landlord can't change the locks — only the Housing Court can order you to leave.` };
    }
    // Called by another site: answer with the plan and the link.
    return { content: `${plan.summary} Key rules: a pay or quit notice gives 14 days to pay all rent owed; only the Housing Court can order a renter to leave. Open the guide arranged for this: ${results.length ? JSON.parse(turn.filter((m) => m.role === "tool").at(-1).content).result?.open_adapted_page || plan.open_adapted_page : ""}` };
  }

  if (sys.includes("assistant at the Wrenford Public Library")) {
    const peerTool = tools.find((t) => t.startsWith("wrenford_renters_guide"));
    if (/landlord|notice/i.test(userText) && peerTool && !called.includes(peerTool)) {
      return { tool_calls: [{ name: peerTool, args: { request: "A renter received a pay-or-quit notice on 2026-12-07. What should they know and do?" } }] };
    }
    const last = turn.filter((m) => m.role === "tool").at(-1)?.content || "";
    return { content: `The Wrenford Renters' Guide says: ${last.slice(0, 600)}\n\nI can also book you a free legal clinic place on Thursday.` };
  }
  if (sys.includes("You are the neighbourhood helper on the ")) {
    // The neighbourhood page's assistant: find shops and show them on the page, or read one
    // shop's details and prepare a booking in its form on the page.
    const latest = (test) => {
      for (const m of turn.filter((x) => x.role === "tool").reverse()) {
        try {
          const inner = JSON.parse(m.content).result ?? JSON.parse(m.content);
          if (test(inner)) return inner;
        } catch {}
      }
      return null;
    };
    if (/\bbook\b/i.test(userText) && tools.includes("website_prepare_booking")) {
      const shop = "Corner Café";
      if (!called.includes("website_get_shop_details")) return { tool_calls: [{ name: "website_get_shop_details", args: { shop } }] };
      const details = latest((r) => r.today);
      if (!called.includes("website_prepare_booking")) {
        return { tool_calls: [{ name: "website_prepare_booking", args: { shop, what: details.booking.what[0], date: details.today.slice(0, 10), time: "13:00", people: 2, name: "Ana Silva" } }] };
      }
      const booking = latest((r) => "summary" in r || "reason" in r);
      return { content: booking?.ok ? `Your booking message for ${booking.shop} is ready on the page: ${booking.summary}. Nothing has been sent: press "Open the email" to send it, and ${booking.shop} replies to confirm. ${details.link}` : `I couldn't prepare that: ${booking?.reason}` };
    }
    const args = /vegan/i.test(userText) ? { query: "vegan lunch", open: "now" } : /pharmacy/i.test(userText) ? { query: "pharmacy", open: "late" } : { open: "now" };
    if (!called.includes("website_find_shops")) return { tool_calls: [{ name: "website_find_shops", args }] };
    const found = latest((r) => Array.isArray(r.shops));
    const shops = found?.shops ?? [];
    if (tools.includes("website_show_on_page") && !called.includes("website_show_on_page")) return { tool_calls: [{ name: "website_show_on_page", args }] };
    if (!shops.length) return { content: "No shop fits that right now. Try fewer words, or another time." };
    return { content: shops.map((s) => `${s.name} (${s.status})${s.matches ? `: ${s.matches.map((m) => `${m.name} ${m.price ?? ""}`.trim()).join(", ")}` : ""}. ${s.link}`).join("\n") };
  }

  if (sys.includes("You are the assistant on the website of ")) {
    // A Storefront Wright shop: on its own page, or called by another site (no booking tool then).
    const latest = (prefix) => {
      const all = turn.filter((m) => m.role === "tool");
      for (let i = all.length - 1; i >= 0; i--) {
        try {
          const v = JSON.parse(all[i].content);
          const inner = v.result ?? v;
          if (prefix === "info" && inner.open_now) return inner;
          if (prefix === "items" && Array.isArray(inner.items)) return inner;
          if (prefix === "booking" && ("summary" in inner || "reason" in inner)) return inner;
        } catch {}
      }
      return null;
    };
    if (!called.includes("website_get_shop_info")) return { tool_calls: [{ name: "website_get_shop_info", args: {} }] };
    const info = latest("info");
    if (/book/i.test(userText) && tools.includes("website_prepare_booking")) {
      if (!called.includes("website_prepare_booking")) {
        // The first Saturday at least 3 days after the shop's local date, which keeps clear
        // of the demo café's Christmas closure on Saturday 26 December.
        const [y, m, d] = info.local_time.slice(0, 10).split("-").map(Number);
        const today = new Date(Date.UTC(y, m - 1, d));
        let ahead = (6 - today.getUTCDay() + 7) % 7;
        if (ahead < 3) ahead += 7;
        const date = new Date(today.getTime() + ahead * 86400000).toISOString().slice(0, 10);
        return { tool_calls: [{ name: "website_prepare_booking", args: { what: "Table", date, time: "11:00", people: 2, name: "Ana Silva" } }] };
      }
      const booking = latest("booking");
      return { content: booking?.ok ? `Your booking message is ready on the page: ${booking.summary}. Press "Open the email" to send it; ${info.name} replies to confirm.` : `I couldn't prepare that: ${booking?.reason}` };
    }
    if (/vegan/i.test(userText) && !called.includes("website_search_offerings")) {
      return { tool_calls: [{ name: "website_search_offerings", args: { query: "vegan" } }] };
    }
    const items = latest("items");
    const list = items ? ` Vegan options: ${items.items.map((i) => `${i.name} (${i.price})`).join(", ")}.` : "";
    return { content: `${info.name}: ${info.open_now}.${list} Shop page: ${info.page}` };
  }

  return { content: "I am a scripted test model." };
}

function send(res, body, reply) {
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (!body.stream) {
    const message = reply.tool_calls
      ? { role: "assistant", content: null, tool_calls: reply.tool_calls.map((c, i) => ({ id: `call_${++n}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
      : { role: "assistant", content: reply.content };
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: "x", object: "chat.completion", choices: [{ index: 0, message, finish_reason: reply.tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } }));
    return;
  }
  res.writeHead(200, { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  const chunk = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  if (reply.tool_calls) {
    reply.tool_calls.forEach((c, i) => chunk({ tool_calls: [{ index: i, id: `call_${++n}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } }] }));
    chunk({}, "tool_calls");
  } else {
    for (const piece of reply.content.match(/.{1,40}/gs)) chunk({ content: piece });
    chunk({}, "stop");
  }
  res.write("data: [DONE]\n\n");
  res.end();
}

http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" });
    return res.end();
  }
  if (req.method !== "POST" || req.url.includes("/models")) {
    res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" });
    return res.end(JSON.stringify({ data: [{ id: "scripted", type: "chat", supported_parameters: ["tools"] }] }));
  }
  let data = "";
  req.on("data", (c) => (data += c));
  req.on("end", () => {
    try {
      const body = JSON.parse(data);
      const reply = decide(body);
      appendFileSync(LOG, `${JSON.stringify({ auth: req.headers.authorization, origin: req.headers.origin, agent: (body.messages.find((m) => m.role === "system")?.content || "").slice(0, 70), tools: (body.tools || []).map((t) => t.function.name), reply: reply.tool_calls ? reply.tool_calls.map((c) => c.name) : "text" })}\n`);
      send(res, body, reply);
    } catch (error) {
      res.writeHead(500, { "Access-Control-Allow-Origin": "*" });
      res.end(String(error.stack));
      appendFileSync(LOG, `${JSON.stringify({ error: error.message })}\n`);
    }
  });
}).listen(PORT, "127.0.0.1", () => console.log(`scripted LLM on http://127.0.0.1:${PORT}/v1 (log: ${LOG})`));
