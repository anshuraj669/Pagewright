// The page's WebMCP tools: plain document.modelContext.registerTool() definitions.
// The five reads only read shops-index.json, so the action bridge also shares them with
// other sites. The three writes change only what this page shows (filters, an open shop,
// a filled-in booking form) and send nothing, so they stay on this page.
import { KINDS } from "../kit/business.js";
import { dateText, localNow, statusAt, upcomingClosures, weekHours } from "../kit/hours.js";
import { sharedTools } from "../kit/shared-tools.js";
import { findShops, LATE } from "./filters.js";
import { NEARBY_KM, distanceText } from "./near.js";

/** The most shops one find_shops call returns. */
export const MAX_RESULTS = 5;

const TIME = "^([01]\\d|2[0-3]):[0-5]\\d$";
const SHOP = { type: "string", maxLength: 80, description: "The shop's name, as website_find_shops gives it." };

/** The filter fields, shared by find_shops and show_on_page. */
function filterSchema(index) {
  const kinds = [...new Set(index.shops.map((s) => s.business.kind))];
  return {
    type: "object",
    properties: {
      query: { type: "string", maxLength: 100, description: "What the resident wants, in a few words, such as \"vegan lunch\" or \"car key\". Leave out for every shop." },
      open: { type: "string", enum: ["now", "late"], description: "\"now\": open at the moment asked about. \"late\": still open at 22:00 that day." },
      kind: { type: "string", enum: kinds, description: `Only one kind of shop: ${kinds.map((k) => `${k} (${KINDS[k]})`).join(", ")}.` },
      can_book: { type: "boolean", description: "Only shops that take bookings." },
      day: { type: "string", format: "date", description: "YYYY-MM-DD in local time, within the next 7 days. Leave out for now." },
      time: { type: "string", pattern: TIME, description: "HH:MM local time on that day. Needs day." },
    },
  };
}

/** Tool arguments as the page's filters. */
export function argsToFilters(args = {}) {
  return {
    q: typeof args.query === "string" ? args.query.trim().slice(0, 100) : "",
    open: ["now", "late"].includes(args.open) ? args.open : "",
    kind: typeof args.kind === "string" && Object.hasOwn(KINDS, args.kind) ? args.kind : "",
    book: args.can_book === true,
    day: typeof args.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.day) ? args.day : "",
    time: typeof args.time === "string" && new RegExp(TIME).test(args.time) ? args.time : "",
  };
}

function clock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * A listed shop by its name or web name, as a model may write it.
 *
 * :return: The index entry, or undefined.
 */
export function shopByName(index, name) {
  const wanted = String(name ?? "").trim().toLowerCase();
  if (!wanted) return undefined;
  return index.shops.find((s) => s.id === wanted || s.business.name.toLowerCase() === wanted)
    ?? index.shops.find((s) => s.business.name.toLowerCase().includes(wanted) || wanted.includes(s.business.name.toLowerCase()));
}

function unknownShop(index, name) {
  return { ok: false, reason: `No shop called "${String(name ?? "").slice(0, 80)}" is listed. Listed: ${index.shops.map((s) => s.business.name).join(", ")}.` };
}

/**
 * One of Storefront Wright's per-shop reads, with a "shop" argument added.
 *
 * :param index: The parsed shops-index.json.
 * :param name: The Storefront Wright tool: check_opening, search_offerings or get_answers.
 * :param title: The tool's title here.
 * :param description: The tool's description here.
 * :param now: Gives the current moment.
 */
function perShop(index, name, title, description, now) {
  // The schema of the Storefront Wright tool, from any listed shop: they differ only in enums.
  const sample = index.shops[0] ? sharedTools(index.shops[0].business, index.shops[0].link, now).find((t) => t.name === name) : null;
  const properties = { ...(sample?.inputSchema.properties ?? {}) };
  if (properties.tag) properties.tag = { type: "string", maxLength: 40, description: "Only items with this tag, such as vegan or while-you-wait." };
  return {
    name,
    title,
    description,
    inputSchema: { type: "object", properties: { shop: SHOP, ...properties }, required: ["shop"] },
    annotations: { readOnlyHint: true },
    execute: ({ shop, ...args } = {}) => {
      const found = shopByName(index, shop);
      if (!found) return unknownShop(index, shop);
      const result = sharedTools(found.business, found.link, now).find((t) => t.name === name).execute(args);
      return { shop: found.business.name, ...result, link: found.link };
    },
  };
}

/**
 * The page's read-only tools.
 *
 * :param index: The parsed shops-index.json.
 * :param now: Gives the current moment.
 * :param near: Gives the visitor's {lat, lng}, or null. Results carry distances only; the
 *   position itself never leaves the page.
 * :return: WebMCP tool objects.
 */
export function readTools(index, now = () => new Date(), near = () => null) {
  return [
    {
      name: "find_shops",
      title: "Find shops",
      description: `Find local shops that fit what the resident wants: words to look for, open now or late, a kind of shop, bookable, or another day and time. Every word must fit the shop. Returns the best ${MAX_RESULTS}, nearest and open ones first, with the distance when the resident has shared their location, matching items and prices in the owners' own words and each shop's link. Changes nothing.`,
      inputSchema: filterSchema(index),
      annotations: { readOnlyHint: true },
      execute: (args = {}) => {
        const filters = argsToFilters(args);
        const position = near();
        const { moment, results, farAway } = findShops(index, filters, now(), { near: position });
        return {
          ok: true,
          when: `${moment.now ? "now, " : ""}${dateText(moment.date)} at ${clock(moment.minutes)} (${index.timezone})`,
          date: moment.date,
          location: position ? `shared: shops within ${NEARBY_KM} km` : "not shared: shops everywhere",
          count: results.length,
          shops: results.slice(0, MAX_RESULTS).map(({ shop, status, late, items, answer, km }) => ({
            name: shop.business.name,
            ...(shop.demo ? { demo: true } : {}),
            ...(km === null ? {} : { distance: distanceText(km) }),
            kind: KINDS[shop.business.kind],
            address: shop.business.address,
            status: status.text,
            ...(shop.business.timezone === index.timezone ? {} : { timezone: shop.business.timezone }),
            open: status.open,
            open_after_10pm: late,
            ...(items.length ? { matches: items.map((i) => ({ name: i.name, ...(i.price ? { price: i.price } : {}), ...(i.description ? { description: i.description } : {}) })) } : {}),
            ...(answer ? { owner_answer: answer } : {}),
            takes_bookings: Boolean(shop.business.booking),
            link: shop.link,
          })),
          ...(results.length > MAX_RESULTS ? { more: results.length - MAX_RESULTS } : {}),
          ...(farAway ? { further_away: farAway } : {}),
          ...(results.length ? {} : { tip: "No shop fits every word and filter. Try fewer words, or another time." }),
        };
      },
    },
    {
      name: "get_shop_details",
      title: "Read one shop's details",
      description: `Read one shop's details from its owner's business.json: opening hours for the week, closures, contact, how to book, and the questions its owner answers. Changes nothing.`,
      inputSchema: { type: "object", properties: { shop: SHOP }, required: ["shop"] },
      annotations: { readOnlyHint: true },
      execute: ({ shop } = {}) => {
        const found = shopByName(index, shop);
        if (!found) return unknownShop(index, shop);
        const b = found.business;
        const local = localNow(b.timezone, now());
        return {
          ok: true,
          name: b.name,
          ...(found.demo ? { demo: true } : {}),
          kind: KINDS[b.kind],
          ...(b.tagline ? { tagline: b.tagline } : {}),
          address: b.address,
          today: `${local.date} (${dateText(local.date)}), ${local.time} ${b.timezone}`,
          status_now: statusAt(b, local.date, local.minutes).text,
          open_after_10pm_tonight: statusAt(b, local.date, LATE).open,
          week_hours: weekHours(b).map((d) => `${d.name}: ${d.text}`),
          upcoming_closures: upcomingClosures(b, local.date).map((c) => c.text),
          contact: b.contact,
          booking: b.booking ? { via: b.booking.via, what: b.booking.options ?? [], ...(b.booking.maxPeople ? { most_people: b.booking.maxPeople } : {}), ...(b.booking.note ? { note: b.booking.note } : {}) } : "This shop does not take bookings through this page.",
          owner_answers_questions: (b.faqs ?? []).map((f) => f.q),
          link: found.link,
        };
      },
    },
    perShop(index, "check_opening", "Check if a shop is open",
      `Check whether one shop is open now, or at a date and time in local time, with its closing or next opening time. Changes nothing. Never work out opening times yourself: use this tool.`, now),
    perShop(index, "search_offerings", "Search what a shop offers",
      "Search one shop's list of what it offers, with prices and tags (such as vegan or while-you-wait), as the owner wrote it. Changes nothing. Leave the query empty to list everything. Quote names and prices only from this tool.", now),
    perShop(index, "get_answers", "Find a shop owner's answers",
      "Find the answers one shop's owner wrote to the questions people ask, best match first. Changes nothing. Quote the answer as written; if none fits, say you do not know and give the shop's contact details.", now),
  ];
}

/**
 * Every tool of the page: the reads, plus the three that change what the page shows.
 *
 * :param helper: {index, now, near: the visitor's position or null, show(filters) -> count, openShop(id) -> card or null}.
 * :return: WebMCP tool objects.
 */
export function pageTools(helper) {
  const { index } = helper;
  const write = { readOnlyHint: false, consequentialHint: false };
  const booking = index.shops.some((s) => s.business.booking);
  return [
    ...readTools(index, helper.now, () => helper.near ?? null),
    {
      name: "show_on_page",
      title: "Show shops on the page",
      description: "Set this page's filters, so the resident sees the same shops as website_find_shops gave. Use the same arguments. Changes only what the page shows.",
      inputSchema: filterSchema(index),
      annotations: write,
      execute: (args = {}) => ({ ok: true, shown: helper.show(argsToFilters(args)) }),
    },
    {
      name: "open_shop",
      title: "Open a shop's details",
      description: "Open one shop's details on this page: its hours, everything it offers, the owner's answers, contact and booking form. Changes only what the page shows.",
      inputSchema: { type: "object", properties: { shop: SHOP }, required: ["shop"] },
      annotations: write,
      execute: ({ shop } = {}) => {
        const found = shopByName(index, shop);
        if (!found) return unknownShop(index, shop);
        helper.openShop(found.id);
        return { ok: true, opened: found.business.name, link: found.link };
      },
    },
    {
      name: "prepare_booking",
      title: "Prepare a booking message",
      description: `Open one shop's booking form on this page, fill it in and prepare the message to the shop${booking ? "" : " (no listed shop takes bookings yet)"}. Nothing is sent: the resident reads it and sends it from their own email, WhatsApp or phone. Use only the date, time and name the resident gave you; never invent them. It checks the shop's opening hours and refuses times when it is closed.`,
      inputSchema: {
        type: "object",
        properties: {
          shop: SHOP,
          what: { type: "string", maxLength: 60, description: "What to book, from the shop's booking options in website_get_shop_details. Leave out for the first one." },
          date: { type: "string", format: "date", description: "YYYY-MM-DD in local time." },
          time: { type: "string", pattern: TIME, description: "HH:MM in local time." },
          people: { type: "integer", minimum: 1, maximum: 50, description: "How many people, when the shop asks for it." },
          name: { type: "string", maxLength: 80, description: "The name to book under, as the resident gave it." },
          note: { type: "string", maxLength: 300, description: "Anything the resident asked to add." },
        },
        required: ["shop", "date", "time", "name"],
      },
      annotations: write,
      execute: ({ shop, ...args } = {}) => {
        const found = shopByName(index, shop);
        if (!found) return unknownShop(index, shop);
        if (!found.business.booking) return { ok: false, reason: `${found.business.name} does not take bookings through this page. Its contact details are in website_get_shop_details.` };
        const card = helper.openShop(found.id);
        return card.booking().prepare(args);
      },
    },
  ];
}
