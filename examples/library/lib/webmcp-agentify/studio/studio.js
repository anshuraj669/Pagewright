// Pagewright Studio: inspects the WebMCP tools of the site's page (loaded in a frame on the
// same origin) and shows the open agentic web actions webmcp-agentify makes from them.
import { convertTools, normalizeResult, toolsReady } from "../webmcp-agentify.js";
import { checkManifest, hoconFor, manifestFor, networkNameFor } from "../codegen.js";
import { validateData } from "../../../runtime/actions.js";

const $ = (s) => document.querySelector(s);
const frame = $("#s-frame");
let tools = [];
let report = { actions: [], skipped: [] };
let context = null;
let tab = "actions";

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

async function waitForContext() {
  await new Promise((resolve) => (frame.contentDocument?.readyState === "complete" ? resolve() : frame.addEventListener("load", resolve, { once: true })));
  for (let i = 0; i < 100; i++) {
    const doc = frame.contentDocument;
    if (doc?.modelContext) return doc.modelContext;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("The page registered no WebMCP model context.");
}

function hints(tool) {
  const on = Object.entries(tool.annotations || {}).filter(([, v]) => v).map(([k]) => k);
  if (tool.annotationsGiven === false) return "none given";
  return on.length ? on.join(", ") : "all false";
}

function renderTools() {
  const body = $("#s-tools");
  body.textContent = "";
  for (const a of report.actions) {
    const tool = tools.find((t) => t.name === a.name);
    body.append(el("tr", {},
      el("td", {}, el("code", { text: a.name }), el("div", { class: "s-sub", text: tool.title || tool.description.slice(0, 80) })),
      el("td", { text: hints(tool) }),
      el("td", {}, el("span", { class: `s-effect s-${a.effect}`, text: a.effect }), el("div", { class: "s-sub", text: `website_${a.name}` })),
      el("td", { text: a.why }),
      el("td", {}, a.notes.length ? el("details", {}, el("summary", { text: `${a.notes.length} change${a.notes.length > 1 ? "s" : ""}` }), el("ul", {}, ...a.notes.map((n) => el("li", { text: n })))) : el("span", { class: "s-sub", text: "none" }))));
  }
  const skipped = $("#s-skipped");
  skipped.textContent = "";
  if (report.skipped.length) {
    skipped.append(el("h3", { text: "Not offered to agents" }), el("ul", { class: "s-list" }, ...report.skipped.map((s) => el("li", {}, el("code", { text: s.name }), document.createTextNode(`: ${s.reasons.join("; ")}`)))));
  }
  const select = $("#s-try-tool");
  select.textContent = "";
  for (const a of report.actions) select.append(el("option", { value: a.name, text: `${a.name} (${a.effect})` }));
  fillExample();
}

function exampleFor(schema) {
  const out = {};
  for (const key of schema.required || []) {
    const p = schema.properties[key];
    if (p.enum) out[key] = p.enum.find((v) => v !== "") ?? p.enum[0];
    else if (p.format === "date") out[key] = new Date().toISOString().slice(0, 10);
    else if (p.type === "integer" || p.type === "number") out[key] = p.minimum ?? 0;
    else if (p.type === "boolean") out[key] = false;
    else if (p.type === "array") out[key] = [];
    else out[key] = "";
  }
  return out;
}

const EXAMPLES = {
  adapt_page: { goal: "Renter with a pay-or-quit notice", persona: "renter", order: ["eviction-notice", "free-help"], hide: ["ending-tenancy", "repair-duties", "first-rental"], highlight: [{ id: "eviction-notice", reason: "You have 14 days from the day you got the notice." }], plain: ["eviction-notice"] },
  suggest_layout: { persona: "landlord", situation: "repairs" },
  find_events: { topic: "housing" },
};

function fillExample() {
  const name = $("#s-try-tool").value;
  const action = report.actions.find((a) => a.name === name);
  if (!action) return;
  $("#s-try-args").value = JSON.stringify(EXAMPLES[name] || exampleFor(action.definition.inputSchema), null, 2);
  $("#s-try-effect").textContent = action.effect === "irreversible" ? "Irreversible: in the assistant, the visitor would confirm first. Here, you are the visitor." : action.effect === "write" ? "Write: changes the page below, undoable there." : "Read: changes nothing.";
}

async function runTry() {
  const out = $("#s-try-out");
  const name = $("#s-try-tool").value;
  const action = report.actions.find((a) => a.name === name);
  let args;
  try {
    args = JSON.parse($("#s-try-args").value || "{}");
  } catch (error) {
    out.textContent = `Not JSON: ${error.message}`;
    return;
  }
  try {
    validateData(action.definition.inputSchema, args);
  } catch (error) {
    out.textContent = `Refused by the runtime's validator, nothing ran:\n${error.message}`;
    return;
  }
  if (action.effect === "irreversible" && !confirm(`Run ${name} on the page? It cannot be undone there.`)) {
    out.textContent = "Cancelled: nothing ran.";
    return;
  }
  try {
    const tool = tools.find((t) => t.name === name);
    const result = normalizeResult(await context.executeTool(tool, args), tool);
    out.textContent = `Receipt the agent would get:\n${JSON.stringify({ status: "succeeded", result }, null, 2)}`;
    frame.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    out.textContent = `The tool threw, so the runtime reports outcome "unknown":\n${error.message}`;
  }
}

async function renderCheck() {
  const badge = $("#s-check");
  const list = $("#s-check-list");
  list.textContent = "";
  try {
    const manifest = await (await fetch("./agent-manifest.json", { cache: "no-store" })).json();
    const result = checkManifest(manifest, report);
    badge.textContent = result.ok ? "In sync" : "Out of sync";
    badge.className = `s-badge ${result.ok ? "s-ok" : "s-bad"}`;
    list.append(el("li", { text: `Network: ${manifest.networks?.map((n) => `${n.name} (front agent ${n.front_man})`).join(", ")}` }));
    list.append(el("li", { text: `${manifest.actions?.agentTools?.length || 0} actions listed, ${report.actions.length} tools offered by the page.` }));
    for (const name of result.missing) list.append(el("li", { class: "s-bad-text", text: `Page tool "${name}" is not in actions.agentTools: agents cannot call it.` }));
    for (const name of result.stale) list.append(el("li", { class: "s-bad-text", text: `actions.agentTools lists "${name}", which the page no longer registers.` }));
    for (const problem of result.problems) list.append(el("li", { class: "s-bad-text", text: problem }));
    $("#s-site-name").value = (manifest.brand || "My site").replace(/ Assistant$/, "");
    renderGen();
  } catch (error) {
    badge.textContent = "No manifest";
    badge.className = "s-badge s-bad";
    list.append(el("li", { text: `Could not read agent-manifest.json: ${error.message}. Use the files in step 4.` }));
  }
}

function genText() {
  const siteName = $("#s-site-name").value.trim() || "My site";
  const networkName = networkNameFor(siteName);
  if (tab === "actions") return { file: "actions.json", text: JSON.stringify(manifestFor(report, { siteName }).actions, null, 2) };
  if (tab === "manifest") return { file: "agent-manifest.json", text: JSON.stringify(manifestFor(report, { siteName }), null, 2) };
  if (tab === "hocon") return { file: `${networkName}.hocon`, text: hoconFor(report, { siteName }) };
  return { file: "site-actions.js", text: `// Turns this page's WebMCP tools into open agentic web site actions.\nimport { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";\nimport "./js/app.js"; // the script that registers the page's tools\n\nexport const registerActions = agentify();\n` };
}

function renderGen() {
  $("#s-gen-out").textContent = genText().text;
}

for (const button of document.querySelectorAll("[data-tab]")) {
  button.addEventListener("click", () => {
    tab = button.dataset.tab;
    for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b === button));
    renderGen();
  });
}
$("#s-site-name").addEventListener("input", renderGen);
$("#s-try-tool").addEventListener("change", fillExample);
$("#s-try-run").addEventListener("click", runTry);
$("#s-copy").addEventListener("click", async () => {
  await navigator.clipboard?.writeText(genText().text);
  $("#s-copy").textContent = "Copied";
  setTimeout(() => { $("#s-copy").textContent = "Copy"; }, 1500);
});
$("#s-download").addEventListener("click", () => {
  const { file, text } = genText();
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain" })), download: file });
  document.body.append(a);
  a.click();
  a.remove();
});

try {
  context = await waitForContext();
  await toolsReady(context);
  tools = await context.getTools();
  report = convertTools(tools);
  $("#s-env").textContent = context.isPolyfill ? `${tools.length} tools · WebMCP polyfill (this browser has no native WebMCP)` : `${tools.length} tools · native WebMCP`;
  $("#s-env").className = "s-badge s-ok";
  renderTools();
  await renderCheck();
} catch (error) {
  $("#s-env").textContent = error.message;
  $("#s-env").className = "s-badge s-bad";
}
