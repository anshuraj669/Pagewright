// "Add your shop": the owner types, the preview shows the shop exactly as it will look on
// this page (the same shopCard() and details), and "Download business.json" gives the file
// the organiser adds to the site. Everything runs in the browser; the draft is saved only
// in this browser's localStorage.
import { DAYS, DAY_NAMES, KINDS, LIMITS, checkBusiness } from "../kit/business.js";
import { openingStatus } from "../kit/hours.js";
import { blank, businessToDraft, draftToBusiness, emptyDraft, formField, slugFor } from "../kit/draft.js";
import { el, shopCard } from "./details.js";

const STORE = "shopkit-draft-v1";
const ENV = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
  locale: navigator.language || "en-GB",
};

const q = (selector, root = document) => root.querySelector(selector);
const qa = (selector, root = document) => [...root.querySelectorAll(selector)];

let started = false;
let now = () => new Date();
let draft = null;
let current = null;
let showAllProblems = false;
let previewTimer = null;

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

const rowKind = (list) => (list === "offerings" ? "offering" : list === "faqs" ? "faq" : "closure");

function removeButton(list, index, label) {
  return el("button", {
    type: "button", class: "remove", "aria-label": `Remove ${label}`, text: "✕",
    onclick: () => {
      draft[list].splice(index, 1);
      if (!draft[list].length) draft[list].push(blank[rowKind(list)]());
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
      i > 0 ? el("button", { type: "button", class: "remove", "aria-label": `Remove ${DAY_NAMES[day]}'s second opening time`, text: "✕", onclick: () => { entry.ranges.splice(i, 1); renderHours(); changed(); } }) : null,
    ));
    return el("div", { class: "day", "data-field": `hours.${day}` },
      el("span", { class: "day-name", text: DAY_NAMES[day] }),
      el("label", { class: "check" }, el("input", { type: "checkbox", "data-path": `hours.${day}.closed`, onchange: () => setTimeout(renderHours) }), " Closed"),
      el("span", { class: "ranges" }, ...ranges),
      !entry.closed && entry.ranges.length < 2 ? el("button", { type: "button", class: "quiet small", text: "Add a break", onclick: () => { entry.ranges.push(blank.range()); renderHours(); } }) : null,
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

function changed({ save = true } = {}) {
  current = draftToBusiness(draft);
  q("#booking-fields").hidden = !draft.booking.enabled;
  if (save) localStorage.setItem(STORE, JSON.stringify(draft));
  showProblems();
  showProgress();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 300);
}

// --- progress ----------------------------------------------------------------------

/** Which step of the form each business.json field belongs to. */
const STEP_OF = {
  hours: "step-hours", closures: "step-hours",
  offerings: "step-offerings", faqs: "step-faqs",
  contact: "step-contact", booking: "step-contact",
};
const STEPS = ["step-basics", "step-hours", "step-offerings", "step-faqs", "step-contact"];

/** A step is done when it has something in it and nothing in it needs fixing. */
function showProgress() {
  const b = current.business;
  const filled = {
    "step-basics": Boolean(b.name && b.address),
    "step-hours": Object.values(b.hours ?? {}).some((ranges) => ranges?.length),
    "step-offerings": (b.offerings ?? []).length > 0,
    "step-faqs": (b.faqs ?? []).length > 0,
    "step-contact": Object.values(b.contact ?? {}).some(Boolean),
  };
  const broken = new Set(problems().map((p) => STEP_OF[String(p.field).split(/[.[]/)[0]] ?? "step-basics"));
  let done = 0;
  for (const step of STEPS) {
    const ok = filled[step] && !broken.has(step);
    done += ok ? 1 : 0;
    q(`#${step}`)?.toggleAttribute("data-done", ok);
    q(`.stepper [data-step="${step}"]`)?.toggleAttribute("data-done", ok);
  }
  q("#progress-text").textContent = done === STEPS.length ? "All 5 steps done: ready to download" : `${done} of ${STEPS.length} steps done`;
  q("#progress-bar").style.width = `${(done / STEPS.length) * 100}%`;
}

/** A short burst of paper confetti over the finish box. Skipped when motion is reduced. */
function celebrate() {
  const box = q("#confetti");
  if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const colours = ["#ff7a59", "#ffc857", "#3fb68b", "#5b8def", "#c86bfa"];
  box.replaceChildren(...Array.from({ length: 48 }, (_, i) => {
    const bit = el("i");
    bit.style.setProperty("--x", `${Math.round(Math.random() * 100)}%`);
    bit.style.setProperty("--dx", `${Math.round(Math.random() * 160 - 80)}px`);
    bit.style.setProperty("--r", `${Math.round(Math.random() * 720 - 360)}deg`);
    bit.style.setProperty("--d", `${(Math.random() * 0.4).toFixed(2)}s`);
    bit.style.background = colours[i % colours.length];
    return bit;
  }));
  setTimeout(() => box.replaceChildren(), 2600);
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
  qa("#form [aria-invalid]").forEach((n) => n.removeAttribute("aria-invalid"));
  const mount = q("#problems");
  if (!list.length) {
    mount.replaceChildren(el("p", { class: "ok", text: "✓ Everything is filled in. Your business.json is ready to download." }));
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
    !showAllProblems && list.length > 6 ? el("p", { class: "hint", text: `…and ${list.length - 6} more.` }) : null,
  );
  return list;
}

/** Draw the shop as residents will see it: its card, with the details open. */
function updatePreview() {
  const state = q("#preview-state");
  const mount = q("#preview");
  const business = current.business;
  if (!checkBusiness(business).ok) {
    const count = problems().length;
    mount.replaceChildren(el("div", { class: "preview-problems" },
      el("p", { text: business.name ? `${business.name} will appear here once the form is complete.` : "Your shop will appear here as you fill in the form." }),
      el("p", { class: "muted", text: `${count === 1 ? "1 thing" : `${count} things`} to fix first: see “Join the neighbourhood” below the form.` })));
    state.textContent = "Showing what needs fixing";
    return;
  }
  const status = openingStatus(business, now());
  const card = shopCard({ shop: { id: business.id, link: "#add", business }, status, late: false, items: [] }, { now, open: true });
  card.node.querySelector(".details-toggle")?.remove();
  mount.replaceChildren(el("ol", { class: "results", "aria-label": "Preview of your shop" }, card.node));
  state.textContent = "Up to date";
  mount.classList.remove("flash");
  void mount.offsetWidth;
  mount.classList.add("flash");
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

function download() {
  showAllProblems = true;
  const list = showProblems();
  if (list.length) {
    focusField(list[0].formField);
    return;
  }
  save("business.json", `${JSON.stringify(current.business, null, 2)}\n`, "application/json");
  q("#join-path").textContent = `shops/${current.business.id}/business.json`;
  q("#joined").hidden = false;
  celebrate();
}

// --- start -----------------------------------------------------------------------

async function loadExample() {
  const response = await fetch(new URL("../shops/corner-cafe/business.json", import.meta.url));
  draft = businessToDraft(await response.json(), ENV);
  localStorage.setItem(STORE, JSON.stringify(draft));
  renderAll();
  notice("Loaded the Corner Café as an example. Change anything you like; your changes are saved in this browser.");
}

/**
 * Start the form, once, when the "Add your shop" view first opens.
 *
 * :param options: {now}: the page's clock, so the preview agrees with the list.
 */
export function startForm(options = {}) {
  if (started) return;
  started = true;
  now = options.now ?? now;
  draft = loadDraft();
  q('[data-path="kind"]').append(...Object.entries(KINDS).map(([value, label]) => el("option", { value, text: label })));
  q("#zones").append(...(Intl.supportedValuesOf?.("timeZone") ?? [ENV.timezone]).map((z) => el("option", { value: z })));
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
      draft[list].push(blank[rowKind(list)]());
      renderRows();
      q("input", qa(`#${rowKind(list)}-rows .row`).at(-1))?.focus();
    });
  }
  q("#copy-monday").addEventListener("click", () => {
    for (const day of ["tue", "wed", "thu", "fri"]) draft.hours[day] = structuredClone(draft.hours.mon);
    renderHours();
    changed();
  });
  q("#download").addEventListener("click", download);
  for (const link of qa(".stepper a")) {
    link.addEventListener("click", (event) => {
      // The address's #add keeps this view open, so scroll instead of following the link.
      event.preventDefault();
      q(`#${link.dataset.step}`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  }
  q("#form").addEventListener("submit", (event) => event.preventDefault());
  renderAll();
}
