// Starts a shop page: loads business.json, draws the page from it, wires the search and
// booking form, and registers the page's WebMCP tools. Everything works without the
// assistant; the tools only do what the page's own controls do.

import { installWebMCP } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { KINDS, checkBusiness } from "./business.js";
import { bookingMessage, checkBooking } from "./booking.js";
import { localNow, openingStatus, upcomingClosures, weekHours } from "./hours.js";
import { allTags, searchOfferings } from "./search.js";
import { registerPageTools } from "./page-tools.js";

const PAGE_URL = new URL("../", import.meta.url).href;

/**
 * Make an element.
 *
 * :param tag: The tag name.
 * :param attrs: Attributes; "text" sets textContent, "on*" adds a listener.
 * :param children: Child nodes or strings.
 * :return: The element.
 */
export function el(tag, attrs = {}, ...children) {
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

const q = (selector) => document.querySelector(selector);

/** The page's booking form: the visitor's own button and the assistant both use it. */
export class BookingForm {
  constructor(mount, business, now = () => new Date()) {
    this.mount = mount;
    this.business = business;
    this.now = now;
  }

  render() {
    const { booking } = this.business;
    const today = localNow(this.business.timezone, this.now()).date;
    const field = (label, input) => el("label", { class: "field" }, el("span", { text: label }), input);
    this.inputs = {
      what: booking.options?.length ? el("select", { name: "what" }, ...booking.options.map((o) => el("option", { value: o, text: o }))) : null,
      date: el("input", { type: "date", name: "date", min: today, required: true }),
      time: el("input", { type: "time", name: "time", required: true, step: 300 }),
      people: (booking.maxPeople ?? 1) > 1 ? el("input", { type: "number", name: "people", min: 1, max: booking.maxPeople, value: 2 }) : null,
      name: el("input", { type: "text", name: "name", autocomplete: "name", maxlength: 80, required: true }),
      note: el("textarea", { name: "note", rows: 2, maxlength: 300 }),
    };
    this.out = el("div", { class: "booking-out", "aria-live": "polite" });
    const form = el("form", { class: "booking-form", novalidate: true, onsubmit: (event) => { event.preventDefault(); this.prepare(this.values()); } },
      this.inputs.what && field("What", this.inputs.what),
      el("div", { class: "row" }, field("Date", this.inputs.date), field("Time", this.inputs.time), this.inputs.people && field("People", this.inputs.people)),
      field("Your name", this.inputs.name),
      field("Note (optional)", this.inputs.note),
      el("button", { type: "submit", class: "primary", text: "Prepare my booking message" }),
    );
    this.mount.replaceChildren(
      booking.note ? el("p", { class: "muted", text: booking.note }) : "",
      form,
      this.out,
    );
  }

  values() {
    const values = {};
    for (const [key, input] of Object.entries(this.inputs)) {
      if (input && input.value !== "") values[key] = key === "people" ? Number(input.value) : input.value;
    }
    return values;
  }

  /**
   * Fill in the form, check it and show the prepared message. Sends nothing.
   *
   * :param args: {what?, date, time, people?, name, note?}
   * :return: {ok, summary, message, link} or {ok: false, field, reason}
   */
  prepare(args) {
    for (const [key, input] of Object.entries(this.inputs)) {
      if (input && args[key] !== undefined) input.value = String(args[key]);
    }
    const checked = checkBooking(this.business, args, this.now());
    for (const input of Object.values(this.inputs)) input?.removeAttribute("aria-invalid");
    if (!checked.ok) {
      this.inputs[checked.field]?.setAttribute("aria-invalid", "true");
      this.out.replaceChildren(el("p", { class: "error", role: "alert", text: checked.reason }));
      return checked;
    }
    const prepared = bookingMessage(this.business, checked);
    const summary = `${checked.what}${checked.people > 1 ? ` for ${checked.people}` : ""}, ${checked.when}, under ${checked.name}`;
    this.out.replaceChildren(
      el("p", {}, el("strong", { text: "Ready to send: " }), summary),
      prepared.via === "phone" ? el("p", { text: "This shop takes bookings by phone. Call and read them this:" }) : el("p", { text: "Nothing has been sent yet. Check the message, then send it from your own app:" }),
      el("pre", { class: "message", text: prepared.message }),
      el("a", { class: "button primary", href: prepared.link, target: prepared.via === "whatsapp" ? "_blank" : null, rel: "noopener", text: prepared.button }),
    );
    this.mount.scrollIntoView?.({ block: "nearest" });
    return { ok: true, summary, via: prepared.via, message: prepared.message, link: prepared.link, sent: false, next_step: `The visitor sends it from their own ${prepared.via === "phone" ? "phone" : prepared.via}; the shop replies to confirm.` };
  }
}

function renderHeader(business) {
  document.title = `${business.name}${business.tagline ? ` — ${business.tagline}` : ""}`;
  q("#shop-name").textContent = business.name;
  q("#shop-kind").textContent = `${KINDS[business.kind]} · ${business.area}`;
  q("#shop-tagline").textContent = business.tagline ?? "";
  if (business.theme?.primary && /^#[0-9a-f]{6}$/i.test(business.theme.primary)) {
    document.documentElement.style.setProperty("--brand", business.theme.primary);
  }
}

function renderStatus(business) {
  const status = openingStatus(business);
  const badge = q("#open-status");
  badge.textContent = status.text;
  badge.dataset.status = status.status;
}

function renderAbout(business) {
  const mount = q("#about-body");
  const paragraphs = (business.about ?? "").split(/\n{2,}/).filter(Boolean);
  mount.replaceChildren(...paragraphs.map((p) => el("p", { text: p })));
  q("#about").hidden = paragraphs.length === 0;
}

function renderOfferings(business) {
  const list = q("#offer-list");
  const search = q("#offer-search");
  const chips = q("#offer-tags");
  let tag = "";
  const draw = () => {
    const result = searchOfferings(business, { query: search.value, tag });
    list.replaceChildren(...result.items.map((item) => el("li", { class: "offer" },
      el("div", { class: "offer-top" }, el("span", { class: "offer-name", text: item.name }), item.price ? el("span", { class: "offer-price", text: item.price }) : ""),
      item.description ? el("p", { class: "muted", text: item.description }) : "",
      item.tags.length ? el("p", { class: "tags" }, ...item.tags.map((t) => el("span", { class: "tag", text: t.replace(/-/g, " ") }))) : "",
    )));
    q("#offer-count").textContent = result.count === (business.offerings ?? []).length ? "" : `${result.count} of ${(business.offerings ?? []).length} shown`;
    if (!result.count) list.replaceChildren(el("li", { class: "muted", text: "Nothing matches. Try other words, or ask the shop." }));
  };
  const tags = allTags(business);
  chips.replaceChildren(...["", ...tags].map((t) => el("button", {
    type: "button", class: "chip", "aria-pressed": String(t === tag), text: t ? t.replace(/-/g, " ") : "All",
    onclick: (event) => {
      tag = t;
      for (const chip of chips.children) chip.setAttribute("aria-pressed", String(chip === event.currentTarget));
      draw();
    },
  })));
  chips.hidden = tags.length === 0;
  search.addEventListener("input", draw);
  q("#offerings").hidden = (business.offerings ?? []).length === 0;
  draw();
}

function renderHours(business) {
  const today = localNow(business.timezone).day;
  q("#hours-table").replaceChildren(...weekHours(business).map((d) => el("tr", { class: d.day === today ? "today" : null, "aria-current": d.day === today ? "date" : null },
    el("th", { scope: "row", text: d.name }), el("td", { text: d.text }))));
  const closures = upcomingClosures(business, localNow(business.timezone).date);
  q("#closures").replaceChildren(...closures.map((c) => el("li", { text: c.text })));
  q("#closures-wrap").hidden = closures.length === 0;
  q("#address").textContent = business.address;
  q("#map-link").href = `https://www.openstreetmap.org/search?query=${encodeURIComponent(business.address)}`;
}

function renderFaqs(business) {
  const faqs = business.faqs ?? [];
  q("#faq-list").replaceChildren(...faqs.map((f) => el("details", { class: "faq" }, el("summary", { text: f.q }), el("p", { text: f.a }))));
  q("#faqs").hidden = faqs.length === 0;
}

function renderContact(business) {
  const c = business.contact;
  q("#contact-list").replaceChildren(
    c.phone ? el("li", {}, el("a", { href: `tel:${c.phone.replace(/[^\d+]/g, "")}`, text: `Call ${c.phone}` })) : "",
    c.whatsapp ? el("li", {}, el("a", { href: `https://wa.me/${c.whatsapp.replace(/\D/g, "")}`, target: "_blank", rel: "noopener", text: "Message on WhatsApp" })) : "",
    c.email ? el("li", {}, el("a", { href: `mailto:${c.email}`, text: c.email })) : "",
  );
}

function renderErrors(errors) {
  q("#shop-name").textContent = "This shop page has a problem";
  q("#page").replaceChildren(el("section", { class: "card problem" },
    el("h2", { text: "business.json needs fixing" }),
    el("p", { text: "The page cannot show the shop until these are fixed:" }),
    el("ul", {}, ...errors.map((e) => el("li", {}, e.field ? el("code", { text: e.field }) : "", e.field ? " " : "", e.message))),
  ));
}

/**
 * Load business.json from the page's folder and check it.
 *
 * :return: {business} or {errors}
 */
async function loadBusiness() {
  try {
    const response = await fetch(new URL("business.json", PAGE_URL));
    if (!response.ok) return { errors: [{ field: "", message: `business.json could not be loaded (HTTP ${response.status}).` }] };
    const business = await response.json();
    const check = checkBusiness(business);
    return check.ok ? { business } : { errors: check.errors };
  } catch (error) {
    return { errors: [{ field: "", message: `business.json could not be read: ${error.message}` }] };
  }
}

const loaded = await loadBusiness();

/** The page object the assistant mount (step 2) and tests use; null when business.json is broken. */
export const App = loaded.business ? { business: loaded.business, pageUrl: PAGE_URL, booking: null } : null;

if (!App) {
  renderErrors(loaded.errors);
} else {
  const { business } = App;
  renderHeader(business);
  renderStatus(business);
  setInterval(() => renderStatus(business), 60_000);
  renderAbout(business);
  renderOfferings(business);
  renderHours(business);
  renderFaqs(business);
  renderContact(business);
  if (business.booking) {
    App.booking = new BookingForm(q("#booking-body"), business);
    App.booking.render();
  }
  q("#booking").hidden = !business.booking;
  if (!business.booking) q("#assistant-booking")?.remove();

  const context = installWebMCP();
  const registered = registerPageTools(context, business, App, PAGE_URL);
  context.waitForToolsUntil?.(registered);
  registered.catch((error) => console.error("WebMCP tool registration failed", error));
}
