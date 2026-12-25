// Starts the Wrenford Public Library page and registers its WebMCP tools. The page works
// without the assistant; the assistant calls the same methods through WebMCP.

import { installWebMCP } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { LIBRARY, PROGRAMME, TOPICS, upcoming } from "./library-data.js";
import { sharedTools } from "./shared-tools.js";
import { SITE_CONFIG } from "./site-config.js";
import { ClinicBookings } from "./bookings.js";

const PAGE_URL = new URL("../", import.meta.url).href;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

const bookings = new ClinicBookings();
let filter = "";

function renderInfo() {
  const hours = document.querySelector("#hours");
  hours.textContent = "";
  for (const [day, time] of LIBRARY.hours) hours.append(el("tr", {}, el("th", { scope: "row", text: day }), el("td", { text: time })));
  const services = document.querySelector("#services");
  services.textContent = "";
  for (const s of LIBRARY.services) services.append(el("li", { text: s }));
}

function renderEvents() {
  const list = document.querySelector("#event-list");
  list.textContent = "";
  const sessions = upcoming({ topic: filter, weeks: 3 });
  document.querySelector("#event-filter").value = filter;
  document.querySelector("#filter-note").textContent = filter ? `Showing sessions that help with ${filter}.` : "";
  for (const s of sessions) {
    const left = s.bookable ? bookings.seatsLeft(s.session) : null;
    list.append(el("li", { class: `event${s.event === "legal-clinic" ? " is-clinic" : ""}` },
      el("div", { class: "event-date" }, el("strong", { text: s.date_label.split(",")[0] }), el("span", { text: s.date_label.split(",").slice(1).join(",").trim() })),
      el("div", { class: "event-body" }, el("h3", { text: s.title }), el("p", { class: "event-meta", text: `${s.time} · ${s.room}${s.bookable ? ` · ${left} of 6 places left` : " · drop in"}` }), el("p", { text: s.about })),
      s.bookable ? el("button", { type: "button", class: "book", disabled: left <= 0, onclick: () => openBooking(s.session) , text: left > 0 ? "Book a place" : "Full" }) : null));
  }
}

function openBooking(session) {
  const form = document.querySelector("#booking");
  form.hidden = false;
  form.querySelector("[name=session]").value = session;
  form.querySelector("#booking-what").textContent = upcoming({ weeks: 8 }).find((s) => s.session === session)?.date_label || session;
  form.querySelector("[name=name]").focus();
}

document.querySelector("#booking").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const result = bookings.book({ session: form.session.value, name: form.name.value });
  const out = form.querySelector(".result");
  out.textContent = result.ok ? `Booked: ${result.reference} — ${result.session}, ${result.date}, ${result.time}. (Demo: kept in this browser.)` : result.reason;
  out.className = `result ${result.ok ? "ok" : "error"}`;
  if (result.ok) renderEvents();
});

document.querySelector("#event-filter").addEventListener("change", (event) => {
  filter = event.target.value;
  renderEvents();
});

/** Page object for site.js and tests. */
export const App = {
  bookings,
  setFilter(topic) {
    if (topic && !TOPICS.includes(topic)) return { ok: false, field: "topic", reason: `Unknown topic. Use one of: ${TOPICS.join(", ")}.` };
    filter = topic || "";
    renderEvents();
    document.querySelector("#events")?.animate?.([{ background: "#fff4e0" }, { background: "transparent" }], { duration: 1200 });
    return { ok: true, showing: filter || "all events", sessions: upcoming({ topic: filter, weeks: 3 }).length };
  },
};

renderInfo();
renderEvents();
const guideLink = document.querySelector("#guide-link");
if (guideLink && SITE_CONFIG.peers["renters-guide"]) guideLink.href = SITE_CONFIG.peers["renters-guide"].url;

// --- WebMCP tools --------------------------------------------------------------
const context = installWebMCP();
const registered = Promise.all([
  ...sharedTools(PAGE_URL),
  {
    name: "show_events",
    title: "Filter the events list",
    description: "Filter the events list on the library page to sessions that help with a topic, so the visitor sees them, or pass an empty topic to show everything. Changes only what the page shows.",
    inputSchema: { type: "object", properties: { topic: { type: "string", enum: ["", ...TOPICS] } }, required: ["topic"] },
    annotations: { readOnlyHint: false, consequentialHint: false },
    execute: ({ topic }) => App.setFilter(topic),
  },
  {
    name: "book_clinic_place",
    title: "Book a legal clinic place",
    description: "Book a place at the free legal clinic for the visitor, using a session id from find_events and the name they gave you (never invent one). The browser asks the visitor to confirm. Returns a booking reference. Demo: kept in this browser.",
    inputSchema: {
      type: "object",
      properties: {
        session: { type: "string", maxLength: 60, description: "Session id from find_events, such as legal-clinic@2026-12-10." },
        name: { type: "string", maxLength: 100, description: "The visitor's name, as they gave it." },
      },
      required: ["session", "name"],
    },
    annotations: { consequentialHint: true },
    execute: (args) => {
      const result = bookings.book(args);
      if (result.ok) renderEvents();
      return result;
    },
  },
].map((tool) => context.registerTool(tool)));
context.waitForToolsUntil?.(registered);
registered.catch((error) => console.error("WebMCP tool registration failed", error));
