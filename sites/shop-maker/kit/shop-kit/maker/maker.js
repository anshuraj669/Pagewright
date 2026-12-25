// The shop form: the owner types, the live preview updates, and "Download my website"
// gives a zip that is the same as a shop built from the repo. Everything runs in the
// browser; the draft is saved only in this browser's localStorage.

import { DAYS, DAY_NAMES, KINDS, LIMITS, checkBusiness } from "../template/js/business.js";
import { generatedFiles } from "../src/site-files.js";
import { networkFor } from "../src/agent-files.js";
import { parseHocon } from "../../runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../../runtime/kernel.js";
import { blank, businessToDraft, draftToBusiness, emptyDraft, formField, slugFor } from "./draft.js";
import { makeZip } from "./zip.js";

const STORE = "shopkit-draft-v1";
const PREVIEW_CACHE = "shopkit-preview";
const ROOT = new URL("../../../", import.meta.url); // the maker site's root
const ENV = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
  locale: navigator.language || "en-GB",
};

const q = (selector, root = document) => root.querySelector(selector);
const qa = (selector, root = document) => [...root.querySelectorAll(selector)];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

// --- the draft and its paths ---------------------------------------------------

let draft = loadDraft();
let showAllProblems = false;

function loadDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved && saved.hours && saved.contact) return saved;
  } catch {}
  return emptyDraft(ENV);
}

/** "offerings[2].name" -> ["offerings", 2, "name"] */
function keysOf(path) {
  return path.replace(/\[(\d+)\]/g, ".$1").split(".").map((k) => (/^\d+$/.test(k) ? Number(k) : k));
}

function getAt(path) {
  return keysOf(path).reduce((obj, key) => obj?.[key], draft);
}

function setAt(path, value) {
  const keys = keysOf(path);
  const last = keys.pop();
  keys.reduce((obj, key) => obj[key], draft)[last] = value;
}

/** Show the draft's value in an input and keep the draft up to date as the owner types. */
function bind(input) {
  const path = input.dataset.path;
  input.dataset.field ??= path.replace(/\.(\d+)/g, "[$1]");
  const value = getAt(path);
  if (input.type === "checkbox") input.checked = Boolean(value);
  else input.value = value ?? "";
  const update = () => {
    setAt(path, input.type === "checkbox" ? input.checked : input.value);
    if (path === "name" && !draft.idEdited) {
      draft.id = slugFor(draft.name);
      const id = q('[data-path="id"]');
      if (id) id.value = draft.id;
    }
    if (path === "id") draft.idEdited = input.value.trim() !== "";
    changed();
  };
  input.addEventListener(input.type === "checkbox" || input.tagName === "SELECT" ? "change" : "input", update);
}

// --- rows ------------------------------------------------------------------------

function removeButton(list, index, label) {
  return el("button", {
    type: "button", class: "remove", "aria-label": `Remove ${label}`, text: "✕",
    onclick: () => {
      draft[list].splice(index, 1);
      if (!draft[list].length) draft[list].push(blank[list === "offerings" ? "offering" : list === "faqs" ? "faq" : "closure"]());
      renderRows();
      changed();
    },
  });
}

function renderHours() {
  const mount = q("#hours-rows");
  mount.replaceChildren(...DAYS.map((day) => {
    const entry = draft.hours[day];
    const ranges = entry.ranges.map((r, i) => el("span", { class: "range", "data-field": `hours.${day}[${i}]` },
      el("input", { type: "time", "data-path": `hours.${day}.ranges.${i}.open`, "data-field": `hours.${day}[${i}]`, "aria-label": `${DAY_NAMES[day]} opens${i ? " (second time)" : ""}`, disabled: entry.closed }),
      el("span", { "aria-hidden": "true", text: "–" }),
      el("input", { type: "time", "data-path": `hours.${day}.ranges.${i}.close`, "data-field": `hours.${day}[${i}]`, "aria-label": `${DAY_NAMES[day]} closes${i ? " (second time)" : ""}`, disabled: entry.closed }),
      i > 0 ? el("button", { type: "button", class: "remove", "aria-label": `Remove ${DAY_NAMES[day]}'s second opening time`, text: "✕", onclick: () => { entry.ranges.splice(i, 1); renderHours(); changed(); } }) : "",
    ));
    return el("div", { class: "day", "data-field": `hours.${day}` },
      el("span", { class: "day-name", text: DAY_NAMES[day] }),
      el("label", { class: "check" }, el("input", { type: "checkbox", "data-path": `hours.${day}.closed`, onchange: () => setTimeout(renderHours) }), " Closed"),
      el("span", { class: "ranges" }, ...ranges),
      !entry.closed && entry.ranges.length < 2 ? el("button", { type: "button", class: "quiet small", text: "Add a break", onclick: () => { entry.ranges.push(blank.range()); renderHours(); } }) : "",
    );
  }));
  qa("[data-path]", mount).forEach(bind);
}

function renderClosures() {
  q("#closure-rows").replaceChildren(...draft.closures.map((c, i) => el("div", { class: "row closure" },
    el("label", { class: "field" }, "First day", el("input", { type: "date", "data-path": `closures.${i}.from` })),
    el("label", { class: "field" }, "Last day", el("input", { type: "date", "data-path": `closures.${i}.to` })),
    el("label", { class: "field grow" }, "Note", el("input", { "data-path": `closures.${i}.note`, maxlength: 80, placeholder: "Christmas" })),
    removeButton("closures", i, `closed day ${i + 1}`),
  )));
  qa("#closure-rows [data-path]").forEach(bind);
}

function renderOfferings() {
  q("#offering-rows").replaceChildren(...draft.offerings.map((o, i) => el("div", { class: "row offering" },
    el("label", { class: "field grow" }, "Name", el("input", { "data-path": `offerings.${i}.name`, maxlength: 80 })),
    el("label", { class: "field price" }, "Price", el("input", { "data-path": `offerings.${i}.price`, inputmode: "decimal", placeholder: "3.50" })),
    el("label", { class: "check from" }, el("input", { type: "checkbox", "data-path": `offerings.${i}.priceFrom` }), " “from”"),
    removeButton("offerings", i, `item ${i + 1}`),
    el("label", { class: "field wide" }, "Description", el("input", { "data-path": `offerings.${i}.description`, maxlength: 300 })),
    el("label", { class: "field wide" }, "Tags", el("input", { "data-path": `offerings.${i}.tags`, placeholder: "vegan, while you wait" })),
  )));
  qa("#offering-rows [data-path]").forEach(bind);
}

function renderFaqs() {
  q("#faq-rows").replaceChildren(...draft.faqs.map((f, i) => el("div", { class: "row faq" },
    el("label", { class: "field grow" }, "Question", el("input", { "data-path": `faqs.${i}.q`, maxlength: 160, placeholder: i === 0 ? "Do you have step-free access?" : "" })),
    removeButton("faqs", i, `question ${i + 1}`),
    el("label", { class: "field wide" }, "Your answer", el("textarea", { "data-path": `faqs.${i}.a`, rows: 2, maxlength: 600 })),
  )));
  qa("#faq-rows [data-path]").forEach(bind);
}

function renderRows() {
  renderHours();
  renderClosures();
  renderOfferings();
  renderFaqs();
  q('[data-add="faqs"]').disabled = draft.faqs.length >= LIMITS.faqs;
  q('[data-add="offerings"]').disabled = draft.offerings.length >= LIMITS.offerings;
}

/** Put the whole draft into the form, after loading an example, a file or a saved draft. */
function renderAll() {
  qa("#form > fieldset [data-path]").filter((i) => !i.closest("#hours-rows, #closure-rows, #offering-rows, #faq-rows")).forEach((input) => {
    const fresh = input.cloneNode(true); // drop the old listeners
    input.replaceWith(fresh);
    bind(fresh);
  });
  renderRows();
  changed({ save: false });
}

// --- checking, saving and the preview ---------------------------------------------

let current = draftToBusiness(draft);
let previewTimer = null;

function changed({ save = true } = {}) {
  current = draftToBusiness(draft);
  q("#booking-fields").hidden = !draft.booking.enabled;
  if (save) localStorage.setItem(STORE, JSON.stringify(draft));
  showProblems();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 600);
}

/** The owner's problems, each pointing at its field in the form. */
function problems() {
  const check = checkBusiness(current.business);
  if (check.ok) return [];
  // The web name is made from the shop name, so with no name, ask for the name only.
  const errors = current.business.name ? check.errors : check.errors.filter((e) => e.field !== "id");
  return errors.map((e) => ({ ...e, formField: formField(e.field, current.rowOf) }));
}

function fieldElement(formPath) {
  const exact = q(`[data-field="${CSS.escape(formPath)}"]`);
  if (exact) return exact;
  // "offerings[2].tags" may have no element of its own: fall back to the nearest parent.
  const parts = formPath.split(/(?=\.|\[)/);
  while (parts.length > 1) {
    parts.pop();
    const found = q(`[data-field="${CSS.escape(parts.join(""))}"]`);
    if (found) return found;
  }
  return null;
}

function focusField(formPath) {
  const target = fieldElement(formPath);
  if (!target) return;
  target.closest("details")?.setAttribute("open", "");
  const input = target.matches("input, select, textarea") ? target : q("input:not([disabled]), select, textarea", target);
  (input ?? target).scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  input?.focus({ preventScroll: true });
}

function showProblems() {
  const list = problems();
  qa("[aria-invalid]").forEach((n) => n.removeAttribute("aria-invalid"));
  const mount = q("#problems");
  if (!list.length) {
    mount.replaceChildren(el("p", { class: "ok", text: "✓ Everything is filled in. Your website is ready to download." }));
    return list;
  }
  if (showAllProblems) {
    for (const p of list) {
      const target = fieldElement(p.formField);
      const input = target?.matches("input, select, textarea") ? target : target && q("input, select, textarea", target);
      input?.setAttribute("aria-invalid", "true");
    }
  }
  mount.replaceChildren(
    el("p", { text: list.length === 1 ? "1 thing to fix before you download:" : `${list.length} things to fix before you download:` }),
    el("ul", { class: "problem-list" }, ...list.slice(0, showAllProblems ? 50 : 6).map((p) => el("li", {},
      el("button", { type: "button", class: "link", text: p.message, onclick: () => focusField(p.formField) })))),
    !showAllProblems && list.length > 6 ? el("p", { class: "hint", text: `…and ${list.length - 6} more.` }) : "",
  );
  return list;
}

const TYPES = { json: "application/json", hocon: "text/plain", html: "text/html", js: "text/javascript", css: "text/css" };

async function writePreviewFiles(files) {
  const cache = await caches.open(PREVIEW_CACHE);
  for (const request of await cache.keys()) await cache.delete(request);
  for (const [path, text] of files) {
    const type = TYPES[path.split(".").pop()] ?? "text/plain";
    await cache.put(new URL(`preview/${path}`, ROOT).href, new Response(text, { headers: { "Content-Type": `${type}; charset=utf-8` } }));
  }
}

let previewReady = null;

async function startPreview() {
  if (!("serviceWorker" in navigator) || !window.caches) throw new Error("This browser cannot show the live preview.");
  const registration = await navigator.serviceWorker.register(new URL("preview-sw.js", ROOT), { scope: new URL("preview/", ROOT).pathname });
  const worker = registration.active ?? registration.waiting ?? registration.installing;
  if (worker.state !== "activated") {
    await new Promise((resolve) => worker.addEventListener("statechange", () => worker.state === "activated" && resolve()));
  }
}

async function updatePreview() {
  const state = q("#preview-state");
  try {
    await (previewReady ??= startPreview());
    const ok = checkBusiness(current.business).ok;
    // With mistakes, the preview shows the shop page's own "needs fixing" message.
    await writePreviewFiles(ok ? generatedFiles(current.business, parseHocon) : new Map([["business.json", `${JSON.stringify(current.business, null, 2)}\n`]]));
    const frame = q("#preview");
    let scroll = 0;
    try { scroll = frame.contentWindow.scrollY; } catch {}
    frame.addEventListener("load", () => { try { frame.contentWindow.scrollTo(0, scroll); } catch {} }, { once: true });
    frame.src = new URL(`preview/index.html?v=${Date.now()}`, ROOT).href;
    state.textContent = ok ? "Up to date" : "Showing what needs fixing";
  } catch (error) {
    state.textContent = `Preview unavailable: ${error.message}`;
    console.error(error);
  }
}

// --- download --------------------------------------------------------------------

function notice(text) {
  const box = q("#notice");
  box.textContent = text;
  box.hidden = !text;
}

function save(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = el("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Every file of the shop site: the kit's files (kit/files.json) and the generated ones.
 *
 * :param business: A checked business.
 * :return: [{path, data}] for makeZip().
 */
async function siteFiles(business) {
  const generated = generatedFiles(business, parseHocon);
  const network = networkFor(business);
  const { errors } = validateNetwork(new AgentNetwork(JSON.parse(generated.get(`${network}.network.json`)), network));
  if (errors.length) throw new Error(`The assistant's network did not pass the runtime's checks: ${errors.join("; ")}`);
  const list = await (await fetch(new URL("kit/files.json", ROOT), { cache: "no-cache" })).json();
  const kit = await Promise.all(list.files.map(async ([path, from]) => {
    const response = await fetch(new URL(from, ROOT), { cache: "no-cache" });
    if (!response.ok) throw new Error(`Could not load ${from} (HTTP ${response.status}).`);
    return { path, data: new Uint8Array(await response.arrayBuffer()) };
  }));
  return [...kit.filter((f) => !generated.has(f.path)), ...[...generated].map(([path, data]) => ({ path, data }))];
}

async function download() {
  showAllProblems = true;
  const list = showProblems();
  if (list.length) {
    focusField(list[0].formField);
    return;
  }
  const button = q("#download");
  button.disabled = true;
  button.textContent = "Making your website…";
  try {
    const files = await siteFiles(current.business);
    save(`${current.business.id}-website.zip`, makeZip(files), "application/zip");
    q("#published").hidden = false;
    notice("");
  } catch (error) {
    notice(`Sorry, the website could not be made: ${error.message}`);
    console.error(error);
  } finally {
    button.disabled = false;
    button.textContent = "Download my website";
  }
}

// --- start -----------------------------------------------------------------------

function fillChoices() {
  const kind = q('[data-path="kind"]');
  kind.append(...Object.entries(KINDS).map(([value, label]) => el("option", { value, text: label })));
  const zones = Intl.supportedValuesOf?.("timeZone") ?? [ENV.timezone];
  q("#zones").append(...zones.map((z) => el("option", { value: z })));
}

async function loadExample() {
  const response = await fetch(new URL("kit/examples/corner-cafe.json", ROOT));
  draft = businessToDraft(await response.json(), ENV);
  localStorage.setItem(STORE, JSON.stringify(draft));
  renderAll();
  notice("Loaded the Corner Café example. Change anything you like; your changes are saved in this browser.");
}

fillChoices();
q("#load-example").addEventListener("click", loadExample);
q("#start-over").addEventListener("click", () => {
  if (!confirm("Clear the form and start again? What you typed will be lost unless you downloaded it.")) return;
  draft = emptyDraft(ENV);
  showAllProblems = false;
  localStorage.removeItem(STORE);
  renderAll();
  notice("");
});
q("#open-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    draft = businessToDraft(JSON.parse(await file.text()), ENV);
    showAllProblems = true;
    localStorage.setItem(STORE, JSON.stringify(draft));
    renderAll();
    notice(`Opened ${file.name}.`);
  } catch (error) {
    notice(`${file.name} is not a business.json file: ${error.message}`);
  }
});
for (const button of qa("[data-add]")) {
  button.addEventListener("click", () => {
    const list = button.dataset.add;
    draft[list].push(blank[list === "offerings" ? "offering" : list === "faqs" ? "faq" : "closure"]());
    renderRows();
    const rows = qa(`#${list === "offerings" ? "offering" : list === "faqs" ? "faq" : "closure"}-rows .row`);
    q("input", rows.at(-1))?.focus();
  });
}
q("#copy-monday").addEventListener("click", () => {
  for (const day of ["tue", "wed", "thu", "fri"]) draft.hours[day] = structuredClone(draft.hours.mon);
  renderHours();
  changed();
});
q("#download").addEventListener("click", download);
q("#download-json").addEventListener("click", () => save(`${current.business.id || "shop"}-business.json`, `${JSON.stringify(current.business, null, 2)}\n`, "application/json"));
q("#form").addEventListener("submit", (event) => event.preventDefault());

renderAll();
