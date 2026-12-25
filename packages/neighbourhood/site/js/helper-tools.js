// The helper's WebMCP tools: plain document.modelContext.registerTool() definitions.
// find_shops and get_shop_details only read shops-index.json, so the action bridge also
// shares them with other sites. show_on_page changes this page's filters, so it stays here.
import { KINDS } from "../kit/business.js";
import { dateText, localNow, statusAt, upcomingClosures, weekHours } from "../kit/hours.js";
import { findShops, LATE } from "./filters.js";

/** The most shops one find_shops call returns. */
export const MAX_RESULTS = 5;

const TIME = "^([01]\\d|2[0-3]):[0-5]\\d$";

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
      day: { type: "string", format: "date", description: `YYYY-MM-DD in ${index.name}'s local time, within the next 7 days. Leave out for now.` },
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

function shopByName(index, name) {
  const wanted = String(name ?? "").trim().toLowerCase();
  return index.shops.find((s) => s.business.id === wanted || s.business.name.toLowerCase() === wanted)
    ?? index.shops.find((s) => wanted && s.business.name.toLowerCase().includes(wanted));
}

/**
 * The helper's read-only tools.
 *
 * :param index: The parsed shops-index.json.
 * :param now: Gives the current moment.
 * :return: WebMCP tool objects.
 */
export function readTools(index, now = () => new Date()) {
  return [
    {
      name: "find_shops",
      title: "Find shops",
      description: `Find shops in ${index.name} that fit what the resident wants: words to look for, open now or late, a kind of shop, bookable, or another day and time. Every word must fit the shop. Returns the best ${MAX_RESULTS}, open ones first, with matching items and prices in the owners' own words, each shop's page and the ask_tool that asks the shop's own assistant. Changes nothing.`,
      inputSchema: filterSchema(index),
      annotations: { readOnlyHint: true },
      execute: (args = {}) => {
        const filters = argsToFilters(args);
        const { moment, results } = findShops(index, filters, now());
        return {
          ok: true,
          when: `${moment.now ? "now, " : ""}${dateText(moment.date)} at ${clock(moment.minutes)} (${index.timezone})`,
          count: results.length,
          shops: results.slice(0, MAX_RESULTS).map(({ shop, status, late, items, answer }) => ({
            name: shop.business.name,
            kind: KINDS[shop.business.kind],
            address: shop.business.address,
            status: status.text,
            open: status.open,
            open_after_10pm: late,
            ...(items.length ? { matches: items.map((i) => ({ name: i.name, ...(i.price ? { price: i.price } : {}), ...(i.description ? { description: i.description } : {}) })) } : {}),
            ...(answer ? { owner_answer: answer } : {}),
            takes_bookings: Boolean(shop.business.booking),
            page: shop.url,
            ask_tool: shop.ask_tool,
          })),
          ...(results.length > MAX_RESULTS ? { more: results.length - MAX_RESULTS } : {}),
          ...(results.length ? {} : { tip: "No shop fits every word and filter. Try fewer words, or another time." }),
        };
      },
    },
    {
      name: "get_shop_details",
      title: "Read one shop's details",
      description: `Read one ${index.name} shop's details from its own business.json: opening hours for the week, closures, contact, how to book, and the questions its owner answers. Changes nothing.`,
      inputSchema: {
        type: "object",
        properties: { shop: { type: "string", maxLength: 80, description: "The shop's name, as website_find_shops gives it." } },
        required: ["shop"],
      },
      annotations: { readOnlyHint: true },
      execute: ({ shop } = {}) => {
        const found = shopByName(index, shop);
        if (!found) return { ok: false, reason: `No shop called "${String(shop ?? "").slice(0, 80)}" is listed. Listed: ${index.shops.map((s) => s.business.name).join(", ")}.` };
        const b = found.business;
        const local = localNow(index.timezone, now());
        return {
          ok: true,
          name: b.name,
          kind: KINDS[b.kind],
          address: b.address,
          status_now: statusAt(b, local.date, local.minutes).text,
          open_after_10pm_tonight: statusAt(b, local.date, LATE).open,
          week_hours: weekHours(b).map((d) => `${d.name}: ${d.text}`),
          upcoming_closures: upcomingClosures(b, local.date).map((c) => c.text),
          contact: b.contact,
          booking: b.booking ? { via: b.booking.via, what: b.booking.options ?? [], where: `${found.url}#booking` } : "This shop does not take bookings through its page.",
          owner_answers_questions: (b.faqs ?? []).map((f) => f.q),
          page: found.url,
          ask_tool: found.ask_tool,
        };
      },
    },
  ];
}

/**
 * Every tool of the helper page: the reads, plus show_on_page.
 *
 * :param helper: {index, now, show(filters) -> count}.
 * :return: WebMCP tool objects.
 */
export function pageTools(helper) {
  return [
    ...readTools(helper.index, helper.now),
    {
      name: "show_on_page",
      title: "Show shops on the page",
      description: "Set this page's filters, so the resident sees the same shops as website_find_shops gave. Use the same arguments. Changes only what the page shows.",
      inputSchema: filterSchema(helper.index),
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: (args = {}) => ({ ok: true, shown: helper.show(argsToFilters(args)) }),
    },
  ];
}
