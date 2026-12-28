// The owners' dashboard: create an account or log in, edit the shop with the same form
// and checks as everywhere else, pick a design, watch the website preview, and publish.
// Talks to /api/ (packages/shop-kit/server/api.js); the draft is saved to the account as
// the owner types.
import { KINDS, THEMES } from "../kit/business.js";
import { celebrate, checkAll, chooseTemplate, startForm } from "../js/form.js";
import { el } from "../js/details.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const MOCK_NAME = { market: "Café", bistro: "Bistro", boutique: "Atelier", workshop: "REPAIRS", clinic: "Pharmacy", salon: "Salon", studio: "Studio", classic: "Shop" };
/** The decoration in each template's little picture. */
const MOCK_ART = { market: "mock-awning", clinic: "mock-cross", workshop: "mock-tape", bistro: "mock-ornament", salon: "mock-blob", studio: "mock-square", classic: "mock-stripe" };

/** Call the API; resolves to {ok, status, body}. */
async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(new URL(`../api/${path}`, import.meta.url), {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try {
    data = await response.json();
  } catch {}
  return { ok: response.ok, status: response.status, body: data };
}

// --- signed out -------------------------------------------------------------------

function showAuth(which = location.hash === "#login" ? "login" : "signup") {
  $("#editor-view").hidden = true;
  $("#auth-view").hidden = false;
  $("#logout").hidden = true;
  const login = which === "login";
  $("#tab-login").setAttribute("aria-selected", String(login));
  $("#tab-signup").setAttribute("aria-selected", String(!login));
  $("#login-form").hidden = !login;
  $("#signup-form").hidden = login;
  $("#auth-error").textContent = "";
}

async function submitAuth(event, path) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  form.querySelectorAll("[aria-invalid]").forEach((n) => n.removeAttribute("aria-invalid"));
  const result = await api(path, { method: "POST", body: values });
  button.disabled = false;
  if (!result.ok) {
    $("#auth-error").textContent = result.body.error ?? "That did not work. Try again.";
    if (result.body.field) form.querySelector(`[name="${result.body.field}"]`)?.setAttribute("aria-invalid", "true");
    return;
  }
  await openEditor();
}

// --- signed in --------------------------------------------------------------------

let shop = null;
let saveTimer = null;
let frameTimer = null;
let pendingSave = null;

function setSaveState(text, saving = false) {
  const state = $("#save-state");
  state.textContent = text;
  state.classList.toggle("saving", saving);
}

/**
 * Keep a change. The preview shows it at once (it reads the draft from this page), and
 * the draft is sent to the account once the owner has paused for a few seconds, or
 * leaves the page, so a typing session is a handful of saves and not one per word.
 */
const SAVE_AFTER_MS = 4000;
let lastSaved = null;

function queueSave(draft) {
  if (JSON.stringify(draft) === lastSaved) return;
  setSaveState("Saving…", true);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    pendingSave = saveNow(draft);
  }, SAVE_AFTER_MS);
}

async function saveNow(draft, { keepalive = false } = {}) {
  const text = JSON.stringify(draft);
  if (text === lastSaved) {
    setSaveState("All changes saved");
    return true;
  }
  const result = keepalive
    ? await fetch(new URL("../api/shop/draft", import.meta.url), { method: "PUT", credentials: "same-origin", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draft }) })
      .then((r) => ({ ok: r.ok, status: r.status, body: {} }), () => ({ ok: false, status: 0, body: {} }))
    : await api("shop/draft", { method: "PUT", body: { draft } });
  if (result.status === 401) return showAuth("login");
  if (result.ok) lastSaved = text;
  setSaveState(result.ok ? "All changes saved" : `Not saved: ${result.body.error ?? "try again"}`);
  return result.ok;
}

/** Save now when the owner switches tab or closes the page. */
function saveOnLeave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const draft = window.__shopkitDraft;
  if (draft) pendingSave = saveNow(draft, { keepalive: true });
}

/** Wait for any queued save, so publishing uses the latest draft. */
async function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    const draft = window.__shopkitDraft;
    if (draft) pendingSave = saveNow(draft);
  }
  return pendingSave ? pendingSave : true;
}

/** Reload the preview. The shop page there asks this page for the draft (see app.js). */
function reloadPreview() {
  clearTimeout(frameTimer);
  frameTimer = setTimeout(() => {
    const frame = $("#site-frame");
    frame.classList.add("loading");
    frame.src = `../s/${shop.id}/?preview=1&t=${Date.now()}`;
  }, 450);
}

function showPublished(published, publishedAt) {
  shop.published = published;
  const state = $("#site-state");
  state.textContent = published ? "Live" : "Draft: not published yet";
  state.classList.toggle("live", published);
  $("#view-site").hidden = !published;
  $("#unpublish").hidden = !published;
  $("#publish").textContent = published ? "Publish my changes" : "Publish my website";
  $("#publish-top").textContent = published ? "Publish changes" : "Publish";
  $("#site-link").textContent = published ? new URL(shop.link, location.origin).href : "";
  if (publishedAt) state.title = `Published ${new Date(publishedAt).toLocaleString()}`;
}

async function publish() {
  if (!checkAll()) {
    $("#publish-result").replaceChildren(el("p", { class: "error", text: "Fix the things listed above, then publish." }));
    return;
  }
  $("#publish").disabled = true;
  $("#publish-top").disabled = true;
  await flushSave();
  const result = await api("shop/publish", { method: "POST", body: {} });
  $("#publish").disabled = false;
  $("#publish-top").disabled = false;
  if (!result.ok) {
    $("#publish-result").replaceChildren(el("p", { class: "error", text: result.body.error ?? "Publishing did not work. Try again." }),
      result.body.errors ? el("ul", { class: "problem-list" }, ...result.body.errors.slice(0, 8).map((e) => el("li", { text: e.message }))) : "");
    return;
  }
  showPublished(true, result.body.publishedAt);
  const link = new URL(result.body.link, location.origin).href;
  $("#publish-result").replaceChildren(el("div", { class: "publish-ok" },
    el("p", {}, el("strong", { text: "Your website is live! " }), "It is listed with the neighbourhood's shops, and its assistant is ready."),
    el("p", {}, el("a", { href: link, target: "_blank", rel: "noopener", text: link }))));
  $("#publish-box").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  celebrate();
}

async function unpublish() {
  if (!confirm("Take your website offline? Visitors will no longer see it, and it leaves the neighbourhood list. Your details stay here.")) return;
  const result = await api("shop/unpublish", { method: "POST", body: {} });
  if (result.ok) {
    showPublished(false);
    $("#publish-result").replaceChildren(el("p", { class: "hint", text: "Your website is offline. Publish again whenever you like." }));
  }
}

/** The template picker: one card per template, each a small picture of it. */
function buildThemeCards() {
  const mount = $("#theme-cards");
  mount.replaceChildren(...Object.entries(THEMES).map(([style, theme]) => el("button", {
    type: "button", role: "radio", class: "theme-card", "data-style": style, "aria-checked": "false",
    onclick: () => chooseTemplate(style),
  },
  el("span", { class: `mock mock-${style}`, "aria-hidden": "true" },
    MOCK_ART[style] ? el("span", { class: MOCK_ART[style] }) : null,
    el("b", { text: MOCK_NAME[style] }), el("i"), el("i"), el("em")),
  el("strong", { text: theme.label }),
  el("small", { class: "theme-kind", text: `Made for: ${KINDS[theme.kind]}` }),
  el("small", { text: theme.note }))));
}

/** Mark the chosen template, and the one made for the owner's kind of shop. */
function syncThemeCards(business) {
  const style = business.theme?.style;
  const made = Object.entries(THEMES).find(([, t]) => t.kind === business.kind)?.[0];
  for (const card of $$(".theme-card")) {
    card.setAttribute("aria-checked", String(card.dataset.style === style));
    card.toggleAttribute("data-recommended", card.dataset.style === made);
  }
}

async function openEditor() {
  const me = await api("me");
  if (!me.ok) return showAuth();
  shop = me.body.shop;
  $("#auth-view").hidden = true;
  $("#editor-view").hidden = false;
  $("#logout").hidden = false;
  if (location.hash) history.replaceState(null, "", location.pathname);
  $("#site-name").textContent = shop.name ?? shop.id;
  $("#browser-url").textContent = new URL(shop.link, location.origin).href;
  $("#view-site").href = shop.link.replace(/^\//, "../");
  $("#site-link").href = shop.link.replace(/^\//, "../");
  showPublished(shop.published, shop.publishedAt);
  buildThemeCards();
  lastSaved = shop.draft ? JSON.stringify(shop.draft) : null;
  startForm({
    draft: shop.draft,
    id: shop.id,
    name: shop.name,
    save: (draft) => {
      window.__shopkitDraft = draft;
      queueSave(draft);
    },
    onChange: ({ business }) => {
      $("#site-name").textContent = business.name || shop.name || shop.id;
      syncThemeCards(business);
      window.__shopkitPreview = { id: shop.id, business: { ...business, id: shop.id } };
      reloadPreview();
    },
  });
}

function start() {
  $("#tab-signup").addEventListener("click", () => showAuth("signup"));
  $("#tab-login").addEventListener("click", () => showAuth("login"));
  $("#signup-form").addEventListener("submit", (e) => submitAuth(e, "signup"));
  $("#login-form").addEventListener("submit", (e) => submitAuth(e, "login"));
  $("#logout").addEventListener("click", async () => {
    await flushSave();
    await api("logout", { method: "POST", body: {} });
    location.reload();
  });
  $("#publish").addEventListener("click", publish);
  $("#publish-top").addEventListener("click", publish);
  $("#unpublish").addEventListener("click", unpublish);
  $("#site-frame").addEventListener("load", (e) => e.currentTarget.classList.remove("loading"));
  for (const button of $$(".device-toggle button")) {
    button.addEventListener("click", () => {
      for (const b of $$(".device-toggle button")) b.setAttribute("aria-pressed", String(b === button));
      $(".browser").dataset.device = button.dataset.device;
    });
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveOnLeave(); });
  window.addEventListener("pagehide", saveOnLeave);
  window.addEventListener("beforeunload", (event) => {
    if (saveTimer) event.preventDefault();
  });
}

start();
const me = await api("me").catch(() => ({ ok: false, status: 0, body: {} }));
if (me.ok) await openEditor();
else if (me.status === 401) showAuth();
else $("#server-missing").hidden = false;
