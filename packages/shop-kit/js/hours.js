// Opening hours, worked out by code in the shop's own time zone, never by the model.
// Every function takes the moment to check, so tests and other sites get the same answer.

import { DAYS, DAY_NAMES, minutesOf } from "./business.js";

const SOON = 30; // minutes: "closing soon" / "opening soon"

/**
 * The shop's local date, weekday and minute for a moment.
 *
 * :param timezone: The shop's IANA time zone.
 * :param at: A Date (default now).
 * :return: {date: "YYYY-MM-DD", day: "mon".."sun", minutes, time: "HH:MM"}
 */
export function localNow(timezone, at = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = Number(parts.hour) % 24;
  const minutes = hour * 60 + Number(parts.minute);
  return { date, day: dayOf(date), minutes, time: timeText(minutes) };
}

/**
 * The weekday key of a calendar date.
 *
 * :param date: "YYYY-MM-DD"
 * :return: "mon".."sun"
 */
export function dayOf(date) {
  const [y, m, d] = date.split("-").map(Number);
  return DAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
}

/**
 * A calendar date some days later.
 *
 * :param date: "YYYY-MM-DD"
 * :param days: Days to add.
 * :return: "YYYY-MM-DD"
 */
export function addDays(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function timeText(minutes) {
  if (minutes === 1440) return "24:00";
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * A readable date, such as "Saturday 13 December".
 *
 * :param date: "YYYY-MM-DD"
 * :return: The text.
 */
export function dateText(date) {
  const [, m, d] = date.split("-").map(Number);
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1];
  return `${DAY_NAMES[dayOf(date)]} ${d} ${month}`;
}

/**
 * The closure covering a date, if any.
 *
 * :param business: A checked business.
 * :param date: "YYYY-MM-DD"
 * :return: The closure, or null.
 */
export function closureOn(business, date) {
  return (business.closures ?? []).find((c) => c.from <= date && date <= (c.to ?? c.from)) ?? null;
}

/**
 * The opening times on one date, after closures.
 *
 * :param business: A checked business.
 * :param date: "YYYY-MM-DD"
 * :return: {closure, ranges: [[open, close] in minutes]}
 */
export function rangesOn(business, date) {
  const closure = closureOn(business, date);
  if (closure) return { closure, ranges: [] };
  let ranges = (business.hours[dayOf(date)] ?? []).map(([a, b]) => [minutesOf(a), minutesOf(b)]);
  // A range from 00:00 that ends before midnight is the tail of last night's late opening
  // (the day before closes at 24:00). When last night was a closure, the tail goes too.
  const yesterday = addDays(date, -1);
  if (closureOn(business, yesterday) && continuesInto(business, dayOf(yesterday), dayOf(date))) {
    ranges = ranges.filter(([open, close]) => !(open === 0 && close < 1440));
  }
  return { closure: null, ranges };
}

/** Whether a weekday's hours end at 24:00 and the next weekday's start with a 00:00 tail. */
function continuesInto(business, day, next) {
  const today = business.hours[day] ?? [];
  const first = (business.hours[next] ?? [])[0];
  return today.at(-1)?.[1] === "24:00" && first?.[0] === "00:00" && first[1] !== "24:00";
}

/**
 * When the shop next opens, at or after a date and minute, within two weeks.
 *
 * :return: {date, time, text} or null when it does not open in the next 14 days.
 */
function nextOpening(business, date, minutes) {
  for (let offset = 0; offset < 14; offset += 1) {
    const day = addDays(date, offset);
    const { ranges } = rangesOn(business, day);
    // A range starting at 00:00 that continues yesterday's 24:00 is not an opening.
    const start = ranges.find(([open]) => (offset > 0 || open > minutes) && !(open === 0 && closesAtMidnight(business, addDays(day, -1))));
    if (start) {
      const when = offset === 0 ? "today" : offset === 1 ? "tomorrow" : dateText(day);
      return { date: day, time: timeText(start[0]), text: `${when} at ${timeText(start[0])}` };
    }
  }
  return null;
}

function closesAtMidnight(business, date) {
  return rangesOn(business, date).ranges.some(([, close]) => close === 1440);
}

/**
 * When an open stretch really ends, following 24:00 into a next day that opens at 00:00.
 */
function realClose(business, date, close) {
  let day = date;
  let end = close;
  for (let i = 0; i < 7 && end === 1440; i += 1) {
    const next = addDays(day, 1);
    const early = rangesOn(business, next).ranges.find(([open]) => open === 0);
    if (!early) break;
    day = next;
    end = early[1];
  }
  return { date: day, minutes: end };
}

/**
 * Whether the shop is open at a local date and time.
 *
 * :param business: A checked business.
 * :param date: The shop's local "YYYY-MM-DD".
 * :param minutes: The shop's local minute of the day (0-1439).
 * :return: {open, status: "open"|"closing-soon"|"closed"|"opening-soon", text,
 *   closes_at?, next_opening?, closure_note?}
 */
export function statusAt(business, date, minutes) {
  const { closure, ranges } = rangesOn(business, date);
  const current = ranges.find(([open, close]) => open <= minutes && minutes < close);
  if (current) {
    const end = realClose(business, date, current[1]);
    const left = (end.date === date ? end.minutes : 1440 + end.minutes) - minutes;
    const closesText = end.date === date ? timeText(end.minutes) : `${timeText(end.minutes)} ${end.date === addDays(date, 1) ? "tomorrow" : `on ${dateText(end.date)}`}`;
    return {
      open: true,
      status: left <= SOON ? "closing-soon" : "open",
      text: left <= SOON ? `Open, closing soon (${closesText})` : `Open until ${closesText}`,
      closes_at: closesText,
    };
  }
  const next = nextOpening(business, date, minutes);
  const soon = next && next.date === date && minutesOf(next.time) - minutes <= SOON;
  const parts = [closure ? `Closed today${closure.note ? `: ${closure.note}` : ""}` : "Closed"];
  parts.push(next ? `opens ${next.text}` : "no opening times in the next two weeks");
  return {
    open: false,
    status: soon ? "opening-soon" : "closed",
    text: parts.join(", "),
    ...(next ? { next_opening: next.text } : {}),
    ...(closure?.note ? { closure_note: closure.note } : {}),
  };
}

/**
 * Whether the shop is open at a moment.
 *
 * :param business: A checked business.
 * :param at: A Date (default now).
 * :return: statusAt()'s result, plus the shop's local date and time.
 */
export function openingStatus(business, at = new Date()) {
  const local = localNow(business.timezone, at);
  return { ...statusAt(business, local.date, local.minutes), local_date: local.date, local_time: local.time };
}

/**
 * The week's opening times as text, for the page and the tools.
 *
 * :param business: A checked business.
 * :return: [{day, name, text}] for Monday to Sunday.
 */
export function weekHours(business) {
  // Late nights read as one stretch: Friday "08:00–02:00", not Friday "08:00–24:00" and
  // Saturday "00:00–02:00".
  return DAYS.map((day, i) => {
    const before = DAYS[(i + 6) % 7];
    const after = DAYS[(i + 1) % 7];
    let ranges = (business.hours[day] ?? []).map(([a, b]) => [a, b]);
    if (continuesInto(business, before, day)) ranges = ranges.slice(1);
    if (ranges.length && continuesInto(business, day, after)) ranges.at(-1)[1] = business.hours[after][0][1];
    return { day, name: DAY_NAMES[day], text: ranges.length ? ranges.map(([a, b]) => `${a}–${b}`).join(", ") : "Closed" };
  });
}

/**
 * Closures from a date onwards, soonest first.
 *
 * :param business: A checked business.
 * :param today: "YYYY-MM-DD"
 * :param limit: How many to return.
 * :return: [{from, to, note, text}]
 */
export function upcomingClosures(business, today, limit = 5) {
  return (business.closures ?? [])
    .filter((c) => (c.to ?? c.from) >= today)
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(0, limit)
    .map((c) => ({ ...c, text: `${c.to && c.to !== c.from ? `${dateText(c.from)} to ${dateText(c.to)}` : dateText(c.from)}${c.note ? `: ${c.note}` : ""}` }));
}
