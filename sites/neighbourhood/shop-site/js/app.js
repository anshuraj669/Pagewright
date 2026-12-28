// A shop's own website: loads its business.json, draws every section from it in the
// owner's chosen template, with their layout, fonts, colours and order of sections, wires the search and the booking form, and registers
// the page's WebMCP tools. Everything works without the assistant; the tools only do
// what the page's own controls do. With ?preview the page shows the owner's draft.

import { installWebMCP } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { KINDS, checkBusiness, designOf } from "../kit/business.js";
import { bookingMessage, checkBooking } from "../kit/booking.js";
import { localNow, openingStatus, rangesOn, upcomingClosures, weekHours } from "../kit/hours.js";
import { allTags, searchOfferings } from "../kit/search.js";
import { registerPageTools } from "./page-tools.js";

const PAGE_URL = new URL("../", import.meta.url).href;
export const PREVIEW = new URLSearchParams(location.search).has("preview");

/** Make an element; "text" sets textContent, "on*" adds a listener, null children are skipped. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return node;
}

const q = (selector) => document.querySelector(selector);
const tel = (phone) => `tel:${phone.replace(/[^\d+]/g, "")}`;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What to call the list of offerings, by kind of shop. */
const OFFER_TITLE = { cafe: "Menu", restaurant: "Menu", health: "Services", repair: "Services and prices", beauty: "Treatments", services: "Services", shop: "Products" };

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
    const form = el("form", { class: "booking-form", novalidate: true, "data-booking": this.business.id, onsubmit: (event) => { event.preventDefault(); this.prepare(this.values()); } },
      this.inputs.what && field("What", this.inputs.what),
      el("div", { class: "row" }, field("Date", this.inputs.date), field("Time", this.inputs.time), this.inputs.people && field("People", this.inputs.people)),
      field("Your name", this.inputs.name),
      field("Note (optional)", this.inputs.note),
      el("button", { type: "submit", class: "btn btn-solid", text: "Prepare my booking message" }),
    );
    this.mount.replaceChildren(booking.note ? el("p", { class: "muted", text: booking.note }) : "", form, this.out);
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
   * :return: {ok, summary, message, link, sent: false} or {ok: false, field, reason}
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
      el("p", { text: prepared.via === "phone" ? "This shop takes bookings by phone. Call and read them this:" : "Nothing has been sent yet. Check the message, then send it from your own app:" }),
      el("pre", { class: "message", text: prepared.message }),
      el("a", { class: "btn btn-solid", href: prepared.link, target: prepared.via === "whatsapp" ? "_blank" : null, rel: "noopener", text: prepared.button }),
    );
    this.mount.scrollIntoView?.({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
    return { ok: true, summary, via: prepared.via, message: prepared.message, link: prepared.link, sent: false, next_step: `The visitor sends it from their own ${prepared.via === "phone" ? "phone" : prepared.via}; the shop replies to confirm.` };
  }
}

function initials(name) {
  return name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "•";
}

/** Apply the owner's template and every choice they made in it. */
function renderTheme(business) {
  const design = designOf(business);
  const root = document.documentElement;
  Object.assign(root.dataset, { theme: design.style, hero: design.hero, offers: design.offers, font: design.font, corners: design.corners });
  root.style.setProperty("--brand", design.primary);
  root.style.setProperty("--accent", design.accent);
  // The sections in the owner's order, hidden ones left out, every other one shaded.
  const main = q("#main");
  for (const id of design.sections) {
    const section = q(`#${id}`);
    if (section) main.append(section);
  }
  for (const id of design.hide) {
    q(`#${id}`)?.setAttribute("data-owner-hidden", "");
    q(`#nav-${id === "offerings" ? "offer" : id === "faqs" ? "faq" : id}`)?.setAttribute("data-owner-hidden", "");
  }
  return design;
}

/** Shade every other visible section, after the owner's order and what is empty. */
function shadeSections() {
  const visible = [...q("#main").children].filter((s) => !s.hidden && !s.hasAttribute("data-owner-hidden"));
  visible.forEach((s, i) => s.classList.toggle("alt", i % 2 === 1));
}

function renderHeader(business) {
  document.title = `${business.name}${business.tagline ? ` · ${business.tagline}` : ""}`;
  q("#brand-name").textContent = business.name;
  q("#brand-mark").textContent = initials(business.name);
  q("#shop-name").textContent = business.name;
  q("#foot-name").textContent = `${business.name} · ${business.address}`;
  q("#shop-kind").textContent = `${KINDS[business.kind]} · ${business.area}`;
  q("#shop-tagline").textContent = business.tagline ?? "";
  const c = business.contact ?? {};
  const actions = [
    business.booking ? el("a", { class: "btn btn-solid btn-big", href: "#booking", text: "Book now" }) : null,
    c.phone ? el("a", { class: "btn btn-line btn-big", href: tel(c.phone), text: `Call ${c.phone}` }) : null,
    el("a", { class: "btn btn-ghost btn-big", href: `https://www.openstreetmap.org/search?query=${encodeURIComponent(business.address)}`, target: "_blank", rel: "noopener", text: "Directions ↗" }),
  ];
  q("#hero-actions").replaceChildren(...actions.filter(Boolean));
  const cta = q("#nav-cta");
  if (business.booking) {
    cta.textContent = "Book";
    cta.href = "#booking";
  }
}

function renderStatus(business) {
  const status = openingStatus(business);
  const badge = q("#open-status");
  badge.textContent = status.text;
  badge.dataset.status = status.status;
  const local = localNow(business.timezone);
  const closed = rangesOn(business, local.date).closure;
  q("#fact-today").textContent = closed ? "Closed today" : weekHours(business).find((d) => d.day === local.day)?.text ?? "";
  q("#card-today").textContent = `${q("#fact-today").textContent} · ${status.text}`;
}

function renderAbout(business) {
  const paragraphs = (business.about ?? "").split(/\n{2,}/).filter(Boolean);
  q("#about-body").replaceChildren(...paragraphs.map((p) => el("p", { text: p })));
  q("#about").hidden = paragraphs.length === 0;
}

function renderOfferings(business) {
  const list = q("#offer-list");
  const search = q("#offer-search");
  const chips = q("#offer-tags");
  const total = (business.offerings ?? []).length;
  const title = OFFER_TITLE[business.kind] ?? "What we offer";
  q("#offer-title").textContent = title;
  q("#nav-offer a").textContent = title.split(" ")[0];
  let tag = "";
  const draw = () => {
    const result = searchOfferings(business, { query: search.value, tag });
    list.replaceChildren(...result.items.map((item, i) => {
      const card = el("li", { class: "offer" },
        el("span", { class: "offer-art", "aria-hidden": "true", text: initials(item.name) }),
        el("div", { class: "offer-top" }, el("h3", { class: "offer-name", text: item.name }), item.price ? el("span", { class: "offer-price", text: item.price }) : ""),
        item.description ? el("p", { class: "muted", text: item.description }) : "",
        item.tags.length ? el("p", { class: "tags" }, ...item.tags.map((t) => el("span", { class: "tag", text: t.replace(/-/g, " ") }))) : "");
      card.style.setProperty("--i", String(i));
      return card;
    }));
    q("#offer-count").textContent = result.count === total ? "" : `${result.count} of ${total} shown`;
    if (!result.count) list.replaceChildren(el("li", { class: "offer empty", text: "Nothing matches. Try other words, or ask us." }));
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
  q("#offerings").hidden = total === 0;
  q("#nav-offer").hidden = total === 0;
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
  q("#fact-address").textContent = business.address;
  q("#map-link").href = `https://www.openstreetmap.org/search?query=${encodeURIComponent(business.address)}`;
}

function renderFaqs(business) {
  const faqs = business.faqs ?? [];
  q("#faq-list").replaceChildren(...faqs.map((f) => el("details", { class: "faq" }, el("summary", { text: f.q }), el("p", { text: f.a }))));
  q("#faqs").hidden = faqs.length === 0;
  q("#nav-faq").hidden = faqs.length === 0;
}

function renderContact(business) {
  const c = business.contact ?? {};
  q("#contact-list").replaceChildren(
    c.phone ? el("li", {}, el("span", { class: "icon", "aria-hidden": "true", text: "☎" }), el("a", { href: tel(c.phone), text: c.phone })) : "",
    c.whatsapp ? el("li", {}, el("span", { class: "icon", "aria-hidden": "true", text: "✆" }), el("a", { href: `https://wa.me/${c.whatsapp.replace(/\D/g, "")}`, target: "_blank", rel: "noopener", text: "Message on WhatsApp" })) : "",
    c.email ? el("li", {}, el("span", { class: "icon", "aria-hidden": "true", text: "✉" }), el("a", { href: `mailto:${c.email}`, text: c.email })) : "",
  );
  q("#fact-phone").textContent = c.phone ?? "";
  q("#fact-phone-wrap").hidden = !c.phone;
  q("#card-address").textContent = business.address;
  q("#card-phone").textContent = c.phone ?? "";
  if (c.phone) q("#card-phone").href = tel(c.phone);
  q("#card-phone-wrap").hidden = !c.phone;
}

function renderErrors(errors) {
  q("#shop-name").textContent = PREVIEW ? "Your website will appear here" : "This website has a problem";
  q("#main").replaceChildren(el("section", { class: "section" }, el("div", { class: "wrap narrow problem-card" },
    el("h2", { text: PREVIEW ? "A few details are still missing" : "The shop's details need fixing" }),
    el("p", { text: PREVIEW ? "Fill these in on the dashboard, and the preview shows your website:" : "The page cannot show the shop until these are fixed:" }),
    el("ul", {}, ...errors.slice(0, 12).map((e) => el("li", { text: e.message }))),
  )));
}

/** Fade sections in as they scroll into view. */
function revealOnScroll() {
  const sections = document.querySelectorAll(".reveal");
  if (reduced() || !("IntersectionObserver" in window)) {
    sections.forEach((s) => s.classList.add("in"));
    return;
  }
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("in"); seen.unobserve(entry.target); }
  }, { rootMargin: "0px 0px -10% 0px" });
  sections.forEach((s) => seen.observe(s));
}

/** Load business.json from the page's folder (the owner's draft in preview) and check it. */
async function loadBusiness() {
  try {
    // In the dashboard's preview frame, show the owner's latest edits straight from the
    // dashboard (same site), before they are saved. Anywhere else this finds nothing.
    if (PREVIEW) {
      let fromDashboard = null;
      try {
        const shared = window.parent !== window ? window.parent.__shopkitPreview : null;
        const id = new URL(PAGE_URL).pathname.match(/\/s\/([^/]+)\//)?.[1];
        if (shared && shared.id === id) fromDashboard = JSON.parse(JSON.stringify(shared.business));
      } catch { /* another site's frame, or no dashboard */ }
      if (fromDashboard) {
        const check = checkBusiness(fromDashboard);
        return check.ok ? { business: fromDashboard } : { errors: check.errors };
      }
    }
    const response = await fetch(new URL(`business.json${PREVIEW ? "?preview=1" : ""}`, PAGE_URL), { cache: "no-store" });
    if (!response.ok) return { errors: [{ field: "", message: PREVIEW ? "Log in to the dashboard to see your preview." : `The shop's details could not be loaded (HTTP ${response.status}).` }] };
    const business = await response.json();
    const check = checkBusiness(business);
    return check.ok ? { business } : { errors: check.errors };
  } catch (error) {
    return { errors: [{ field: "", message: `The shop's details could not be read: ${error.message}` }] };
  }
}

q("#preview-banner").hidden = !PREVIEW;
const loaded = await loadBusiness();

/** The page object for the assistant mount, the page tools and tests; null when the details are broken. */
export const App = loaded.business ? { business: loaded.business, pageUrl: PAGE_URL, booking: null } : null;

if (!App) {
  renderErrors(loaded.errors);
} else {
  const { business } = App;
  renderTheme(business);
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
  shadeSections();
  revealOnScroll();

  const context = installWebMCP();
  const registered = registerPageTools(context, business, App, PAGE_URL);
  context.waitForToolsUntil?.(registered);
  registered.catch((error) => console.error("WebMCP tool registration failed", error));
}
document.documentElement.classList.add("ready");
