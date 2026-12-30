// The shop form's data: a "draft" holds exactly what the owner typed, as strings, and
// converts to and from business.json. Pure functions, tested in Node.
//
// Empty rows (a blank item, question or closure) are dropped when converting, so the
// owner can leave spare rows. rowOf maps each business.json row back to its form row,
// so checkBusiness()'s messages point at the field the owner actually sees.

import { DAYS, THEMES, designOf } from "./business.js";

/** A form row with nothing typed in it. */
export const blank = {
  range: () => ({ open: "", close: "" }),
  closure: () => ({ from: "", to: "", note: "" }),
  offering: () => ({ name: "", price: "", priceFrom: false, description: "", tags: "" }),
  faq: () => ({ q: "", a: "" }),
};

/**
 * An empty draft, with sensible defaults for this browser.
 *
 * :param env: {timezone, locale} of the owner's browser.
 * :return: The draft.
 */
/**
 * A template's full design as draft fields, to start from when the owner picks it.
 *
 * :param style: A key of THEMES.
 * :return: {style, color, accent, font, hero, offers, corners, sections, hide}
 */
export function templateDesign(style) {
  const d = THEMES[style]?.defaults ?? THEMES.market.defaults;
  return { style: THEMES[style] ? style : "market", color: d.primary, accent: d.accent, font: d.font, hero: d.hero, offers: d.offers, corners: d.corners, sections: [...d.sections], hide: [] };
}

export function emptyDraft({ timezone = "Europe/London", locale = "en-GB" } = {}) {
  const day = (open, close) => ({ closed: false, ranges: [{ open, close }] });
  return {
    name: "", id: "", idEdited: false, kind: "", tagline: "", about: "",
    address: "", area: "", location: { lat: "", lng: "" }, timezone, currency: guessCurrency(locale), locale, ...templateDesign("market"), styleEdited: false,
    hours: {
      mon: day("09:00", "17:30"), tue: day("09:00", "17:30"), wed: day("09:00", "17:30"),
      thu: day("09:00", "17:30"), fri: day("09:00", "17:30"), sat: day("10:00", "16:00"),
      sun: { closed: true, ranges: [blank.range()] },
    },
    closures: [blank.closure()],
    offerings: [blank.offering(), blank.offering(), blank.offering()],
    faqs: [blank.faq(), blank.faq()],
    contact: { phone: "", email: "", whatsapp: "" },
    booking: { enabled: false, via: "email", options: "", maxPeople: "1", note: "" },
  };
}

const CURRENCY_BY_REGION = {
  GB: "GBP", US: "USD", IN: "INR", CA: "CAD", AU: "AUD", NZ: "NZD", IE: "EUR", DE: "EUR", FR: "EUR",
  ES: "EUR", IT: "EUR", NL: "EUR", BE: "EUR", PT: "EUR", AT: "EUR", FI: "EUR", GR: "EUR", JP: "JPY",
  SG: "SGD", ZA: "ZAR", NG: "NGN", KE: "KES", AE: "AED", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK",
  BR: "BRL", MX: "MXN", PK: "PKR", BD: "BDT", LK: "LKR", PH: "PHP", MY: "MYR",
};

/**
 * A currency for a browser language, such as "GBP" for "en-GB".
 *
 * :param locale: A BCP 47 language tag.
 * :return: A currency code, "GBP" when unknown.
 */
export function guessCurrency(locale) {
  try {
    const region = new Intl.Locale(locale).maximize().region;
    return CURRENCY_BY_REGION[region] ?? "GBP";
  } catch {
    return "GBP";
  }
}

/**
 * A web name from a shop name, such as "Corner Café" -> "corner-cafe".
 *
 * :param name: The shop's name.
 * :return: Lower-case letters, numbers and hyphens, at most 40 characters.
 */
export function slugFor(name) {
  return String(name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

/**
 * Tags from what the owner typed, such as "Vegan, while you wait" -> ["vegan", "while-you-wait"].
 *
 * :param text: Comma-separated tags.
 * :return: The tags, without repeats.
 */
export function parseTags(text) {
  return [...new Set(String(text).split(",").map(slugFor).filter(Boolean))];
}

/**
 * A price from what the owner typed: "3.20", "£3.20" or "3,20" -> 3.2.
 *
 * :param text: The typed price.
 * :return: The number, undefined when empty, or the text itself when it is not a price
 *   (so checkBusiness() reports it).
 */
export function parsePrice(text) {
  const raw = String(text).trim();
  if (!raw) return undefined;
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/,(\d{1,2})$/, ".$1").replace(/,/g, "");
  const value = Number(cleaned);
  return cleaned && Number.isFinite(value) && /^[^\d]*[\d.,]+[^\d]*$/.test(raw) ? Math.round(value * 100) / 100 : raw;
}

const trim = (s) => String(s ?? "").trim();
const some = (row) => Object.values(row).some((v) => typeof v === "string" && v.trim() !== "");

/**
 * Degrees as the owner typed them, to 5 decimals (about a metre). Text that is not a
 * number is kept, so the check reports it.
 */
function parseDegrees(value) {
  const typed = trim(value);
  if (!typed) return undefined;
  const degrees = Number(typed.replace(/^(-?\d+),(\d+)$/, "$1.$2"));
  return Number.isFinite(degrees) ? Number(degrees.toFixed(5)) : typed;
}

/**
 * Convert a draft to business.json.
 *
 * :param draft: The form's draft.
 * :return: {business, rowOf} where rowOf.offerings[i] is the form row of
 *   business.offerings[i], and the same for faqs, closures and hours.<day>.
 */
export function draftToBusiness(draft) {
  const rowOf = { offerings: [], faqs: [], closures: [], hours: {} };
  const business = {
    version: 1,
    id: trim(draft.id) || slugFor(draft.name),
    name: trim(draft.name),
    kind: draft.kind,
  };
  if (trim(draft.tagline)) business.tagline = trim(draft.tagline);
  if (trim(draft.about)) business.about = String(draft.about).trim().replace(/\r\n/g, "\n");
  business.address = trim(draft.address);
  business.area = trim(draft.area);
  // Drafts saved before shops had a map position have no location.
  const position = { lat: parseDegrees(draft.location?.lat), lng: parseDegrees(draft.location?.lng) };
  if (position.lat !== undefined || position.lng !== undefined) business.location = position;
  business.timezone = trim(draft.timezone);
  if (trim(draft.currency)) business.currency = trim(draft.currency).toUpperCase();
  if (trim(draft.locale)) business.locale = trim(draft.locale);

  business.hours = {};
  for (const day of DAYS) {
    const entry = draft.hours[day];
    rowOf.hours[day] = [];
    business.hours[day] = [];
    if (entry.closed) continue;
    entry.ranges.forEach((r, i) => {
      if (!trim(r.open) && !trim(r.close)) return;
      rowOf.hours[day].push(i);
      business.hours[day].push([trim(r.open), trim(r.close)]);
    });
  }

  business.closures = [];
  draft.closures.forEach((c, i) => {
    if (!some(c)) return;
    rowOf.closures.push(i);
    const closure = { from: trim(c.from) };
    if (trim(c.to) && trim(c.to) !== trim(c.from)) closure.to = trim(c.to);
    if (trim(c.note)) closure.note = trim(c.note);
    business.closures.push(closure);
  });

  business.offerings = [];
  draft.offerings.forEach((o, i) => {
    if (!some({ name: o.name, price: o.price, description: o.description, tags: o.tags })) return;
    rowOf.offerings.push(i);
    const item = { name: trim(o.name) };
    const price = parsePrice(o.price);
    if (price !== undefined) item.price = price;
    if (o.priceFrom && price !== undefined) item.priceFrom = true;
    if (trim(o.description)) item.description = trim(o.description);
    const tags = parseTags(o.tags);
    if (tags.length) item.tags = tags;
    business.offerings.push(item);
  });

  business.faqs = [];
  draft.faqs.forEach((f, i) => {
    if (!some(f)) return;
    rowOf.faqs.push(i);
    business.faqs.push({ q: trim(f.q), a: trim(f.a) });
  });

  business.contact = {};
  for (const key of ["phone", "email", "whatsapp"]) if (trim(draft.contact[key])) business.contact[key] = trim(draft.contact[key]);

  if (draft.booking.enabled) {
    const booking = { via: draft.booking.via };
    const options = String(draft.booking.options).split(",").map(trim).filter(Boolean);
    if (options.length) booking.options = options;
    const max = Number(trim(draft.booking.maxPeople) || "1");
    booking.maxPeople = Number.isInteger(max) ? max : trim(draft.booking.maxPeople);
    if (trim(draft.booking.note)) booking.note = trim(draft.booking.note);
    business.booking = booking;
  }
  business.theme = themeOf(draft);
  if (!Object.keys(business.theme).length) delete business.theme;
  return { business, rowOf };
}

/**
 * The theme of business.json for a draft: the template, the colour, and only the choices
 * that differ from the template's own, so business.json stays short.
 */
function themeOf(draft) {
  const theme = {};
  const hex = (v) => /^#[0-9a-f]{6}$/i.test(v ?? "");
  if (hex(draft.color)) theme.primary = draft.color.toLowerCase();
  if (!draft.style) return theme;
  theme.style = draft.style;
  const d = THEMES[draft.style]?.defaults;
  if (!d) return theme;
  if (hex(draft.accent) && draft.accent.toLowerCase() !== d.accent) theme.accent = draft.accent.toLowerCase();
  for (const key of ["font", "hero", "offers", "corners"]) if (draft[key] && draft[key] !== d[key]) theme[key] = draft[key];
  if (Array.isArray(draft.sections) && draft.sections.length && draft.sections.join() !== d.sections.join()) theme.sections = [...draft.sections];
  if (Array.isArray(draft.hide) && draft.hide.length) theme.hide = [...draft.hide];
  return theme;
}

/**
 * Convert business.json back to a draft, to edit an existing shop.
 *
 * :param business: A business.json object (checked or not).
 * :param env: {timezone, locale} defaults for missing fields.
 * :return: The draft.
 */
export function businessToDraft(business, env = {}) {
  const draft = emptyDraft(env);
  const b = business ?? {};
  Object.assign(draft, {
    name: b.name ?? "", id: b.id ?? "", idEdited: Boolean(b.id && b.id !== slugFor(b.name ?? "")),
    kind: b.kind ?? "", tagline: b.tagline ?? "", about: b.about ?? "",
    address: b.address ?? "", area: b.area ?? "",
    location: { lat: String(b.location?.lat ?? ""), lng: String(b.location?.lng ?? "") }, timezone: b.timezone ?? draft.timezone,
    currency: b.currency ?? draft.currency, locale: b.locale ?? draft.locale,
  });
  const design = designOf(b);
  Object.assign(draft, {
    style: design.style, styleEdited: Boolean(b.theme?.style), color: design.primary, accent: design.accent,
    font: design.font, hero: design.hero, offers: design.offers, corners: design.corners, sections: design.sections, hide: design.hide,
  });
  for (const day of DAYS) {
    const ranges = b.hours?.[day] ?? [];
    draft.hours[day] = ranges.length
      ? { closed: false, ranges: ranges.map(([open, close]) => ({ open, close })) }
      : { closed: true, ranges: [blank.range()] };
  }
  const rows = (list, make, fallback) => (list?.length ? list.map(make) : [fallback()]);
  draft.closures = rows(b.closures, (c) => ({ from: c.from ?? "", to: c.to ?? "", note: c.note ?? "" }), blank.closure);
  draft.offerings = rows(b.offerings, (o) => ({ name: o.name ?? "", price: o.price === undefined ? "" : String(o.price), priceFrom: Boolean(o.priceFrom), description: o.description ?? "", tags: (o.tags ?? []).join(", ") }), blank.offering);
  draft.faqs = rows(b.faqs, (f) => ({ q: f.q ?? "", a: f.a ?? "" }), blank.faq);
  draft.contact = { phone: b.contact?.phone ?? "", email: b.contact?.email ?? "", whatsapp: b.contact?.whatsapp ?? "" };
  draft.booking = b.booking
    ? { enabled: true, via: b.booking.via ?? "email", options: (b.booking.options ?? []).join(", "), maxPeople: String(b.booking.maxPeople ?? 1), note: b.booking.note ?? "" }
    : { ...draft.booking, enabled: false };
  return draft;
}

/**
 * Where checkBusiness()'s field path points in the form.
 *
 * :param field: A path such as "offerings[2].price" or "hours.mon[0]".
 * :param rowOf: From draftToBusiness().
 * :return: The form's path, such as "offerings[4].price".
 */
export function formField(field, rowOf) {
  const list = field.match(/^(offerings|faqs|closures)\[(\d+)\](.*)$/);
  if (list) return `${list[1]}[${rowOf[list[1]][Number(list[2])] ?? list[2]}]${list[3]}`;
  const hours = field.match(/^hours\.(\w+)\[(\d+)\]$/);
  if (hours && rowOf.hours[hours[1]]) return `hours.${hours[1]}[${rowOf.hours[hours[1]][Number(hours[2])] ?? hours[2]}]`;
  return field;
}
