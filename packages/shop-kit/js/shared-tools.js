// One shop's read-only tools: its details, opening times, offerings and the owner's
// answers. They only read business.json. The neighbourhood page wraps them as its own
// WebMCP tools, with a "shop" argument, and its action bridge shares them with other sites.

import { KINDS, isRealDate, minutesOf } from "./business.js";
import { dateText, openingStatus, rangesOn, statusAt, upcomingClosures, weekHours } from "./hours.js";
import { allTags, findAnswers, searchOfferings } from "./search.js";

/**
 * The read-only WebMCP tools of one shop.
 *
 * :param business: A checked business.
 * :param pageUrl: The address that shows this shop, for links.
 * :param now: Gives the current moment (tests pass a fixed one).
 * :return: An array of WebMCP tool objects for registerTool().
 */
export function sharedTools(business, pageUrl, now = () => new Date()) {
  const name = business.name;
  return [
    {
      name: "get_shop_info",
      title: "Read the shop's details",
      description: `Read ${name}'s details as its owner wrote them: what it is, the address and area, how to contact or book, the week's opening hours, whether it is open now and upcoming closures. Changes nothing. Call it first for any question about ${name}.`,
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => {
        const status = openingStatus(business, now());
        return {
          ok: true,
          name,
          kind: KINDS[business.kind],
          ...(business.tagline ? { tagline: business.tagline } : {}),
          ...(business.about ? { about: business.about } : {}),
          address: business.address,
          area: business.area,
          contact: business.contact,
          booking: business.booking ? { via: business.booking.via, what: business.booking.options ?? [], ...(business.booking.note ? { note: business.booking.note } : {}) } : "This shop does not take bookings through its page.",
          open_now: status.text,
          local_time: `${status.local_date} ${status.local_time} (${business.timezone})`,
          week_hours: weekHours(business).map((d) => `${d.name}: ${d.text}`),
          upcoming_closures: upcomingClosures(business, status.local_date).map((c) => c.text),
          offering_tags: allTags(business),
          page: pageUrl,
        };
      },
    },
    {
      name: "check_opening",
      title: "Check if the shop is open",
      description: `Check whether ${name} is open now, or at a date and time in the shop's local time, with closing or next opening time. Changes nothing. Never work out opening times yourself: use this tool.`,
      inputSchema: {
        type: "object",
        properties: {
          date: { type: "string", format: "date", description: "YYYY-MM-DD in the shop's local time. Leave out for now." },
          time: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "HH:MM in the shop's local time. Leave out for now; with a date and no time, the result covers the whole day." },
        },
      },
      annotations: { readOnlyHint: true },
      execute: ({ date, time } = {}) => {
        const current = openingStatus(business, now());
        if (!date && !time) return { ok: true, when: "now", ...current };
        if (date && !isRealDate(date)) return { ok: false, field: "date", reason: "Give the date as YYYY-MM-DD." };
        if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, field: "time", reason: "Give the time as HH:MM." };
        const day = date ?? current.local_date;
        if (!time) {
          const { closure, ranges } = rangesOn(business, day);
          const hours = closure
            ? `Closed${closure.note ? `: ${closure.note}` : ""}`
            : ranges.length ? ranges.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(", ") : "Closed";
          return { ok: true, when: dateText(day), hours };
        }
        return { ok: true, when: `${day} ${time}`, ...statusAt(business, day, minutesOf(time)) };
      },
    },
    {
      name: "search_offerings",
      title: "Search what the shop offers",
      description: `Search ${name}'s list of what it offers, with prices and tags (such as vegan or while-you-wait), as the owner wrote it. Changes nothing. Leave the query empty to list everything. Quote names and prices only from this tool.`,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", maxLength: 120, description: "Words to look for, such as \"oat milk\" or \"car key\"." },
          tag: { type: "string", enum: ["", ...allTags(business)], description: "Only items with this tag." },
          maxPrice: { type: "number", minimum: 0, description: `Only items at or under this price, in ${business.currency ?? "the shop's currency"}.` },
        },
      },
      annotations: { readOnlyHint: true },
      execute: (args = {}) => searchOfferings(business, args),
    },
    {
      name: "get_answers",
      title: "Find the owner's answers",
      description: `Find the answers ${name}'s owner wrote to the questions people ask, best match first. Changes nothing. Quote the answer as written; if none fits, say you do not know and give the shop's contact details.`,
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", maxLength: 200, description: "The visitor's question. Leave out for every answer." },
        },
      },
      annotations: { readOnlyHint: true },
      execute: ({ question = "" } = {}) => findAnswers(business, question),
    },
  ];
}

function clock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
