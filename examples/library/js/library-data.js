// The (made-up) Wrenford Public Library: opening hours and a programme of recurring
// events, with dates worked out from today so the demo never goes stale.

export const LIBRARY = {
  name: "Wrenford Public Library",
  address: "12 Lantern Row, Wrenford",
  phone: "(555) 010-2040",
  disclaimer: "Wrenford is a made-up city. This library, its events and bookings are a demonstration.",
  hours: [
    ["Monday", "9:00–19:00"],
    ["Tuesday", "9:00–19:00"],
    ["Wednesday", "9:00–19:00"],
    ["Thursday", "9:00–20:00"],
    ["Friday", "9:00–17:00"],
    ["Saturday", "10:00–16:00"],
    ["Sunday", "Closed"],
  ],
  services: [
    "Free legal clinic with volunteer lawyers (housing, debt, benefits): Thursdays 17:30–19:30, booking needed.",
    "Free printing of up to 20 pages a day, including letters to landlords.",
    "Computers and Wi-Fi for everyone, no card needed.",
    "Help filling in forms: ask at the front desk.",
  ],
};

// weekday: 0 = Sunday. topics are what the event can help with.
export const PROGRAMME = [
  { id: "legal-clinic", title: "Free legal clinic", weekday: 4, time: "17:30–19:30", room: "Room 2", topics: ["housing", "eviction", "repairs", "deposit", "debt", "benefits"], bookable: true, seats: 6, about: "Twenty-minute sessions with a volunteer lawyer. Bring any letters or notices you received." },
  { id: "renters-rights-talk", title: "Know your rights as a renter", weekday: 2, everyOtherWeek: true, time: "18:00–19:00", room: "Main hall", topics: ["housing", "eviction", "repairs", "deposit", "rent-increase"], bookable: false, about: "A short talk by the Tenant Help Desk, with time for questions. Drop in." },
  { id: "digital-help", title: "Computer and phone help", weekday: 3, time: "10:00–12:00", room: "Computer room", topics: ["computers", "forms"], bookable: false, about: "Help with email, online forms and printing. Drop in." },
  { id: "story-time", title: "Story time for under-5s", weekday: 6, time: "10:30–11:00", room: "Children's corner", topics: ["children"], bookable: false, about: "Songs and stories. Drop in." },
];

export const TOPICS = ["housing", "eviction", "repairs", "deposit", "rent-increase", "debt", "benefits", "computers", "forms", "children"];

const DAY = 86400000;

export function todayIso(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function label(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * Upcoming sessions from today, for the next `weeks` weeks.
 *
 * :return: [{session, event, date, date_label, time, room, bookable, about}]
 */
export function upcoming({ topic = "", weeks = 4, today = todayIso() } = {}) {
  const start = new Date(`${today}T00:00:00Z`);
  const out = [];
  for (let i = 0; i < weeks * 7; i++) {
    const day = new Date(start.getTime() + i * DAY);
    const iso = day.toISOString().slice(0, 10);
    const weekNumber = Math.floor(day.getTime() / (7 * DAY));
    for (const event of PROGRAMME) {
      if (day.getUTCDay() !== event.weekday) continue;
      if (event.everyOtherWeek && weekNumber % 2) continue;
      if (topic && !event.topics.includes(topic)) continue;
      out.push({ session: `${event.id}@${iso}`, event: event.id, title: event.title, date: iso, date_label: label(iso), time: event.time, room: event.room, bookable: event.bookable, about: event.about });
    }
  }
  return out;
}
