// The neighbourhood helper's filters: plain code over shops-index.json, with no AI. The
// same function answers the page now and the helper's assistant later (step 6), so a
// resident and an agent always get the same shops for the same question.
//
// Opening times come from the Shop Kit's own hours.js, in the neighbourhood's time zone
// (the index build refuses a shop in another zone).

import { KINDS, KIND_NOUNS } from "../kit/business.js";
import { addDays, localNow, statusAt } from "../kit/hours.js";
import { findAnswers, matches, searchOfferings, words } from "../kit/search.js";

/** "Open late" means still open at this minute of the evening (22:00). */
export const LATE = 22 * 60;

/** The quick buttons: each one sets some filters. */
export const QUICK = [
  { id: "open-now", label: "Open now", set: { open: "now" } },
  { id: "open-late", label: "Open after 10pm", set: { open: "late" } },
  { id: "vegan", label: "Vegan", set: { q: "vegan" } },
  { id: "while-you-wait", label: "While you wait", set: { q: "while you wait" } },
  { id: "step-free", label: "Step-free", set: { q: "step-free" } },
  { id: "can-book", label: "Can book", set: { book: true } },
];

const OPEN = ["", "now", "late"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Filters from a URL's query string, ignoring anything malformed.
 *
 * :param search: A URLSearchParams or query string.
 * :return: {q, open, kind, book, day, time}
 */
export function parseFilters(search) {
  const p = new URLSearchParams(search);
  const get = (k) => (p.get(k) ?? "").trim();
  return {
    q: get("q").slice(0, 100),
    open: OPEN.includes(get("open")) ? get("open") : "",
    kind: Object.hasOwn(KINDS, get("kind")) ? get("kind") : "",
    book: get("book") === "1",
    day: DATE.test(get("day")) ? get("day") : "",
    time: TIME.test(get("time")) ? get("time") : "",
  };
}

/**
 * The query string for some filters, leaving out the defaults.
 *
 * :param filters: As parseFilters gives.
 * :return: Text such as "q=vegan&open=now", or "".
 */
export function filtersToQuery(filters) {
  const p = new URLSearchParams();
  if (filters.q) p.set("q", filters.q);
  if (filters.open) p.set("open", filters.open);
  if (filters.kind) p.set("kind", filters.kind);
  if (filters.book) p.set("book", "1");
  if (filters.day) p.set("day", filters.day);
  if (filters.day && filters.time) p.set("time", filters.time);
  return p.toString();
}

/**
 * Whether a quick button's filters are all set.
 */
export function quickIsOn(quick, filters) {
  return Object.entries(quick.set).every(([k, v]) => filters[k] === v);
}

/**
 * Turn a quick button on or off.
 *
 * :return: New filters.
 */
export function toggleQuick(quick, filters) {
  const on = quickIsOn(quick, filters);
  const next = { ...filters };
  for (const [k, v] of Object.entries(quick.set)) next[k] = on ? (typeof v === "boolean" ? false : "") : v;
  return next;
}

/**
 * The moment the filters ask about, in the neighbourhood's time zone.
 *
 * :param filters: Filters with day and time, or neither for now.
 * :param timezone: The neighbourhood's time zone.
 * :param at: The current moment.
 * :return: {date, minutes, now: boolean}
 */
export function momentOf(filters, timezone, at = new Date()) {
  const now = localNow(timezone, at);
  if (!filters.day) return { date: now.date, minutes: now.minutes, now: true };
  const [h, m] = (filters.time || "12:00").split(":").map(Number);
  return { date: filters.day, minutes: h * 60 + m, now: false };
}

/**
 * The days a resident can pick: today and the next six.
 */
export function pickableDays(today) {
  return Array.from({ length: 7 }, (_, i) => addDays(today, i));
}

// Every word a shop can be found by, beyond its offerings and answers.
function shopWords(business) {
  return [...words(business.name), ...words(business.tagline), ...words(KINDS[business.kind]), ...words(KIND_NOUNS[business.kind]), ...words(business.address)];
}

const covers = matches;

/**
 * The shops that fit the filters, with what matched, best first.
 *
 * A shop fits a search when every word is found somewhere in it: its name, kind, address,
 * offerings or the owner's answers. Its best-matching offerings come with it, in the
 * owner's own words and prices, and the owner's answer when the words are in a question.
 *
 * :param index: The parsed shops-index.json.
 * :param filters: As parseFilters gives.
 * :param at: The current moment (a Date), for "now".
 * :return: {moment, results: [{shop, status, late, items, answer}]}
 */
export function findShops(index, filters, at = new Date()) {
  const moment = momentOf(filters, index.timezone, at);
  const wanted = words(filters.q);
  const results = [];
  for (const shop of index.shops) {
    const b = shop.business;
    if (filters.kind && b.kind !== filters.kind) continue;
    if (filters.book && !b.booking) continue;
    const status = statusAt(b, moment.date, moment.minutes);
    const late = statusAt(b, moment.date, LATE).open;
    if (filters.open === "now" && !status.open) continue;
    if (filters.open === "late" && !late) continue;

    let items = [];
    let answer = null;
    let score = 0;
    if (wanted.length) {
      const offers = searchOfferings(b, { query: filters.q });
      const answers = findAnswers(b, filters.q, 1).answers;
      const offerWords = (b.offerings ?? []).flatMap((o) => [...words(o.name), ...words(o.description), ...(o.tags ?? []).flatMap((t) => t.split("-"))]);
      const answerWords = (b.faqs ?? []).flatMap((f) => [...words(f.q), ...words(f.a)]);
      const all = [...shopWords(b), ...offerWords, ...answerWords];
      if (!wanted.every((w) => covers(w, all))) continue;
      // Items that have every word come first. If none does, the owner's answer to a
      // matching question, else the closest few items.
      const full = offers.items.filter((item) => wanted.every((w) => covers(w, [...words(item.name), ...words(item.description), ...item.tags.flatMap((t) => t.split("-"))])));
      if (!full.length && answers.length) answer = answers[0];
      items = (full.length ? full : answer ? [] : offers.items).slice(0, 3);
      score = full.length * 3 + (wanted.every((w) => covers(w, shopWords(b))) ? 4 : 0) + items.length + (answer ? 2 : 0);
    }
    results.push({ shop, status, late, items, answer, score });
  }
  results.sort((a, b) => (b.status.open - a.status.open) || (b.score - a.score) || a.shop.business.name.localeCompare(b.shop.business.name));
  return { moment, results };
}
