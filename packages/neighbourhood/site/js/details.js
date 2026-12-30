// One shop, drawn on the page: its card in the list, and the details that open inside it
// (about, opening hours, everything it offers, the owner's answers, contact and booking).
// The "Add your shop" preview draws a shop with the same functions, so an owner sees
// exactly what residents will see.
import { KINDS, mapLink } from "../kit/business.js";
import { distanceText } from "./near.js";
import { bookingMessage, checkBooking } from "../kit/booking.js";
import { dateText, localNow, upcomingClosures, weekHours } from "../kit/hours.js";
import { searchOfferings } from "../kit/search.js";

/** Make an element; "text" sets textContent, "on*" adds a listener, null children are skipped. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return node;
}

const telOf = (phone) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** A status for a picked day and time, which is not "today" for the resident. */
export function thenText(text) {
  return text.replace(/^Open/, "Open then").replace(/^Closed(?! today)/, "Closed then").replace(/\btoday\b/g, "that day").replace(/\btomorrow\b/g, "the next day");
}

/** A shop's booking form: the resident's own button and the assistant both use it. */
export class BookingForm {
  constructor(mount, business, now = () => new Date()) {
    this.mount = mount;
    this.business = business;
    this.now = now;
    this.render();
  }

  render() {
    const { booking } = this.business;
    const today = localNow(this.business.timezone, this.now()).date;
    const id = this.business.id;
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
    const form = el("form", { class: "booking-form", novalidate: true, "aria-label": `Book at ${this.business.name}`, "data-booking": id, onsubmit: (event) => { event.preventDefault(); this.prepare(this.values()); } },
      this.inputs.what && field("What", this.inputs.what),
      el("div", { class: "row" }, field("Date", this.inputs.date), field("Time", this.inputs.time), this.inputs.people && field("People", this.inputs.people)),
      field("Your name", this.inputs.name),
      field("Note (optional)", this.inputs.note),
      el("button", { type: "submit", class: "primary", text: "Prepare my booking message" }),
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
   * :return: {ok, summary, via, message, link, sent: false} or {ok: false, field, reason}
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
      el("a", { class: "button primary", href: prepared.link, target: prepared.via === "whatsapp" ? "_blank" : null, rel: "noopener", text: prepared.button }),
    );
    this.mount.scrollIntoView?.({ block: "nearest" });
    return { ok: true, shop: this.business.name, summary, via: prepared.via, message: prepared.message, link: prepared.link, sent: false, next_step: `The resident sends it from their own ${prepared.via === "phone" ? "phone" : prepared.via}; the shop replies to confirm.` };
  }
}

/**
 * The details of one shop, for inside its card.
 *
 * :param business: A checked business.
 * :param now: Gives the current moment.
 * :return: {node, booking}: the details element, and its BookingForm or null.
 */
export function shopDetails(business, now = () => new Date()) {
  const local = localNow(business.timezone, now());
  const about = (business.about ?? "").split(/\n{2,}/).filter(Boolean);
  const closures = upcomingClosures(business, local.date);
  const offers = searchOfferings(business, {}).items;
  const faqs = business.faqs ?? [];
  const c = business.contact ?? {};
  const bookingMount = business.booking ? el("div", { class: "booking-body" }) : null;
  const node = el("div", { class: "details", id: `details-${business.id}` },
    about.length ? el("section", { class: "about wide" }, el("h3", { text: "About" }), ...about.map((p) => el("p", { text: p }))) : null,
    el("section", { class: "hours" },
      el("h3", { text: "Opening hours" }),
      el("table", { class: "hours-table" }, el("tbody", {}, ...weekHours(business).map((d) => el("tr", { class: d.day === local.day ? "today" : null, "aria-current": d.day === local.day ? "date" : null },
        el("th", { scope: "row", text: d.name }), el("td", { text: d.text }))))),
      closures.length ? el("p", { class: "muted" }, el("strong", { text: "Closed on: " }), closures.map((x) => x.text).join("; ")) : null,
    ),
    el("section", { class: "contact" },
      el("h3", { text: "Find and contact" }),
      el("ul", { class: "plain" },
        el("li", {}, business.address, " · ", el("a", { href: mapLink(business), target: "_blank", rel: "noopener", text: "Map" })),
        c.phone ? el("li", {}, el("a", { href: telOf(c.phone), text: `Call ${c.phone}` })) : null,
        c.whatsapp ? el("li", {}, el("a", { href: `https://wa.me/${c.whatsapp.replace(/\D/g, "")}`, target: "_blank", rel: "noopener", text: "Message on WhatsApp" })) : null,
        c.email ? el("li", {}, el("a", { href: `mailto:${c.email}`, text: c.email })) : null,
      ),
    ),
    offers.length ? el("section", { class: "offerings wide" },
      el("h3", { text: "What they offer" }),
      el("ul", { class: "offer-list" }, ...offers.map((item) => el("li", { class: "offer" },
        el("div", { class: "offer-top" }, el("span", { class: "offer-name", text: item.name }), item.price ? el("span", { class: "offer-price", text: item.price }) : null),
        item.description ? el("p", { text: item.description }) : null)))) : null,
    faqs.length ? el("section", { class: "faqs wide" },
      el("h3", { text: "Questions people ask" }),
      ...faqs.map((f) => el("details", { class: "faq" }, el("summary", { text: f.q }), el("p", { text: f.a })))) : null,
    bookingMount ? el("section", { class: "booking wide", id: `booking-${business.id}` }, el("h3", { text: "Book" }), bookingMount) : null,
  );
  return { node, booking: bookingMount ? new BookingForm(bookingMount, business, now) : null };
}

/**
 * One shop's card: name, status, where, matching items or the owner's answer, actions,
 * and a "Details" button that opens shopDetails() inside it.
 *
 * :param result: {shop, status, late, items, answer, km} from findShops(), or the same shape.
 * :param options: {now, picked: a picked day and time (statuses say "then"), open: start
 *   with the details open, onToggle(id, open), showLate}
 * :return: {node, open(), close(), booking(), setDistance(km)}: the card and its controls.
 */
export function shopCard({ shop, status, late, items = [], answer = null, km = null }, options = {}) {
  const b = shop.business;
  const now = options.now ?? (() => new Date());
  const toggle = el("button", { type: "button", class: "btn details-toggle", "aria-expanded": "false", "aria-controls": `details-${b.id}`, text: "Details" });
  const initials = b.name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const head = el("div", { class: "shop-head" },
    el("span", { class: "monogram", "aria-hidden": "true", text: initials || "•" }),
    el("h2", {}, el("a", { href: shop.link ?? `?shop=${b.id}`, text: b.name }), shop.demo ? el("span", { class: "demo-tag", title: "A made-up shop that shows how this page works", text: "Demo" }) : null),
    el("span", { class: `status ${status.status}`, text: options.picked ? thenText(status.text) : status.text }));
  const distance = el("strong", { class: "distance" });
  const setDistance = (to) => { distance.textContent = to === null ? "" : `${distanceText(to)} · `; };
  setDistance(km);
  const where = el("p", { class: "where" }, distance, `${KINDS[b.kind]} · ${b.address}${late && options.showLate ? " · open after 10pm" : ""}`);
  const tagline = b.tagline ? el("p", { class: "tagline", text: b.tagline }) : null;
  const found = items.length
    ? el("ul", { class: "items", "aria-label": `Matches at ${b.name}` }, ...items.map((item) => el("li", {},
      el("span", {}, item.name, item.description ? el("small", { text: item.description }) : null),
      item.price ? el("span", { class: "price", text: item.price }) : null)))
    : null;
  const said = answer ? el("p", { class: "answer" }, el("strong", { text: `${answer.question} ` }), el("q", { text: answer.answer })) : null;
  const bookable = b.booking?.options?.length ? b.booking.options.slice(0, 2).join(", ").toLowerCase() : "";
  const actions = el("div", { class: "actions" },
    b.booking ? el("button", { type: "button", class: "btn btn-fill", "data-book": b.id, "aria-label": `Book at ${b.name}${bookable ? `: ${bookable}` : ""}`, text: "Book" }) : null,
    toggle,
    shop.link && !shop.link.startsWith("#") ? el("a", { class: "btn btn-site", href: shop.link, "data-site": b.id, text: "Website ↗" }) : null,
    b.contact?.phone ? el("a", { class: "btn btn-quiet", href: telOf(b.contact.phone), "aria-label": `Call ${b.name} on ${b.contact.phone}`, text: `Call ${b.contact.phone}` }) : null,
    bookable ? el("span", { class: "bookable", text: `Book: ${bookable}` }) : null);
  const card = el("li", { class: "shop", "data-shop": b.id }, head, where, tagline, found, said, actions);
  if (/^#[0-9a-f]{6}$/i.test(b.theme?.primary ?? "")) card.style.setProperty("--shop", b.theme.primary);

  let details = null;
  const controls = {
    node: card,
    isOpen: () => details !== null,
    open() {
      if (details) return details;
      details = shopDetails(b, now);
      card.append(details.node);
      toggle.setAttribute("aria-expanded", "true");
      toggle.textContent = "Hide details";
      options.onToggle?.(b.id, true);
      return details;
    },
    close() {
      details?.node.remove();
      details = null;
      toggle.setAttribute("aria-expanded", "false");
      toggle.textContent = "Details";
      options.onToggle?.(b.id, false);
    },
    booking: () => controls.open().booking,
    setDistance,
  };
  toggle.addEventListener("click", () => (details ? controls.close() : controls.open()));
  card.querySelector("[data-book]")?.addEventListener("click", () => {
    controls.open();
    card.querySelector(".booking-form input[name=date]")?.focus();
  });
  if (options.open) controls.open();
  return controls;
}

export { dateText };
