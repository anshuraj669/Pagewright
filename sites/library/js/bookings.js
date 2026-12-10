// Legal clinic bookings, kept in this browser (demo). No DOM: the page, the WebMCP tool
// and the tests all use this class.
import { PROGRAMME, upcoming } from "./library-data.js";

const STORE_KEY = "wrenford-library-bookings";

/** Clinic bookings, kept in this browser (demo). */
export class ClinicBookings {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }

  list() {
    try {
      return JSON.parse(this.storage.getItem(STORE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  seatsLeft(session) {
    const event = PROGRAMME.find((e) => e.id === session.split("@")[0]);
    return (event?.seats || 0) - this.list().filter((b) => b.session === session).length;
  }

  /** Read-only check of a booking request. */
  check({ session, name } = {}) {
    const found = upcoming({ weeks: 8 }).find((s) => s.session === session);
    if (!found) return { ok: false, field: "session", reason: "That session is not on the programme. Use a session id from find_events." };
    if (!found.bookable) return { ok: false, field: "session", reason: `${found.title} is drop-in: no booking needed.` };
    const cleanName = String(name || "").trim();
    if (cleanName.length < 2 || cleanName.length > 80) return { ok: false, field: "name", reason: "Give a name of 2 to 80 characters." };
    if (this.seatsLeft(session) <= 0) return { ok: false, field: "session", reason: `${found.title} on ${found.date_label} is full. Choose another date.` };
    if (this.list().some((b) => b.session === session && b.name.toLowerCase() === cleanName.toLowerCase())) return { ok: false, field: "name", reason: "There is already a booking under that name for this session." };
    return { ok: true, session: found, name: cleanName, seats_left: this.seatsLeft(session) };
  }

  book(args) {
    const check = this.check(args);
    if (!check.ok) return check;
    const reference = `LIB-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    this.storage.setItem(STORE_KEY, JSON.stringify([...this.list(), { reference, session: args.session, name: check.name, at: new Date().toISOString() }]));
    return { ok: true, reference, session: check.session.title, date: check.session.date_label, time: check.session.time, room: check.session.room, bring: "Any letters or notices you received.", note: "Demo: the booking is kept in this browser only." };
  }
}

