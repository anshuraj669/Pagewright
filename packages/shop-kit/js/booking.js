// Booking without a server: the page checks the request against the opening hours, then
// prepares a message in the visitor's own email or WhatsApp. Nothing is sent until the
// visitor presses Send there, and nothing is stored.

import { isRealDate, minutesOf } from "./business.js";
import { addDays, dateText, localNow, statusAt } from "./hours.js";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const HORIZON_DAYS = 90;

/**
 * Check a booking request, changing nothing.
 *
 * :param business: A checked business.
 * :param args: {what?, date, time, people?, name, note?}
 * :param at: The moment to check against (default now).
 * :return: {ok: true, what, date, time, people, name, note, when} or
 *   {ok: false, field, reason}
 */
export function checkBooking(business, args = {}, at = new Date()) {
  const booking = business.booking;
  if (!booking) return { ok: false, field: "", reason: `${business.name} does not take bookings through this page. Contact them directly.` };
  const options = booking.options ?? [];
  const what = String(args.what ?? options[0] ?? "Booking").trim();
  if (options.length && !options.includes(what)) return { ok: false, field: "what", reason: `Choose what to book: ${options.join(", ")}.` };
  if (!isRealDate(args.date)) return { ok: false, field: "date", reason: "Give the date as YYYY-MM-DD." };
  if (typeof args.time !== "string" || !TIME.test(args.time)) return { ok: false, field: "time", reason: "Give the time as HH:MM, like 12:30." };
  const now = localNow(business.timezone, at);
  const minutes = minutesOf(args.time);
  if (args.date < now.date || (args.date === now.date && minutes <= now.minutes)) return { ok: false, field: "date", reason: "That time has already passed." };
  if (args.date > addDays(now.date, HORIZON_DAYS)) return { ok: false, field: "date", reason: `Bookings can be at most ${HORIZON_DAYS} days ahead.` };
  const status = statusAt(business, args.date, minutes);
  if (!status.open) return { ok: false, field: "time", reason: `${business.name} is closed then (${status.text.replace(/^Closed today/, "Closed that day")}). Choose a time when it is open.` };
  const max = booking.maxPeople ?? 1;
  const people = args.people === undefined ? 1 : Number(args.people);
  if (!Number.isInteger(people) || people < 1 || people > max) return { ok: false, field: "people", reason: max === 1 ? "This booking is for one person." : `Choose 1 to ${max} people.` };
  const name = String(args.name ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return { ok: false, field: "name", reason: "Give the name to book under." };
  const note = String(args.note ?? "").trim();
  if (note.length > 300) return { ok: false, field: "note", reason: "Keep the note under 300 characters." };
  return { ok: true, what, date: args.date, time: args.time, people, name, note, when: `${dateText(args.date)} at ${args.time}` };
}

/**
 * The message text and the link that opens it, for a checked booking.
 *
 * :param business: A checked business.
 * :param checked: checkBooking()'s ok result.
 * :return: {via, message, link, button}
 */
export function bookingMessage(business, checked) {
  const lines = [
    `Hello ${business.name},`,
    "",
    `I'd like to book: ${checked.what}${checked.people > 1 ? ` for ${checked.people} people` : ""}, on ${checked.when}.`,
    `Name: ${checked.name}`,
    ...(checked.note ? [`Note: ${checked.note}`] : []),
    "",
    "Please reply to confirm. Thank you!",
  ];
  const message = lines.join("\n");
  const via = business.booking.via;
  const contact = business.contact;
  if (via === "email") {
    const subject = `Booking request: ${checked.what}, ${checked.when}`;
    return { via, message, link: `mailto:${contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`, button: "Open the email" };
  }
  if (via === "whatsapp") {
    return { via, message, link: `https://wa.me/${contact.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`, button: "Open WhatsApp" };
  }
  return { via, message, link: `tel:${contact.phone.replace(/[^\d+]/g, "")}`, button: `Call ${contact.phone}` };
}
