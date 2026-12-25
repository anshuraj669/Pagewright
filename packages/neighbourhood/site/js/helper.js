// The neighbourhood helper's page: loads shops-index.json, shows the filters and quick
// buttons, and lists the shops that fit, best first. Every result comes from findShops()
// in filters.js, for the resident and for the assistant's tools alike. The filters live
// in the address, so a search can be shared.
import { installWebMCP } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { KINDS } from "../kit/business.js";
import { dateText, localNow } from "../kit/hours.js";
import { filtersToQuery, findShops, parseFilters, pickableDays, QUICK, quickIsOn, toggleQuick } from "./filters.js";
import { pageTools } from "./helper-tools.js";

const $ = (selector) => document.querySelector(selector);

/** Make an element; children may be strings or elements, and null is skipped. */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

/** A clock for tests and demos: ?now=2027-01-02T23:30:00Z fixes the moment. */
function clock() {
  const fixed = new URLSearchParams(location.search).get("now");
  const at = fixed ? new Date(fixed) : null;
  return () => (at && !Number.isNaN(at.getTime()) ? new Date(at) : new Date());
}

/** A status for a picked day and time, which is not "today" for the resident. */
function thenText(text) {
  return text.replace(/^Open/, "Open then").replace(/^Closed(?! today)/, "Closed then").replace(/\btoday\b/g, "that day").replace(/\btomorrow\b/g, "the next day");
}

class Helper {
  constructor(index) {
    this.index = index;
    this.now = clock();
    this.filters = parseFilters(location.search);
  }

  start() {
    document.title = `${this.index.name}: what's open nearby`;
    $("#title").textContent = `Shops in ${this.index.name}`;
    $("#about").textContent = this.index.about ?? "";
    this.buildControls();
    this.renderNotListed();
    this.render();
    // "Now" moves on: check the times again every minute.
    setInterval(() => { if (!this.filters.day) this.render(); }, 60_000);
  }

  buildControls() {
    const quick = $("#quick");
    for (const q of QUICK) {
      const button = el("button", { type: "button", class: "chip", "data-quick": q.id, "aria-pressed": "false", text: q.label });
      button.addEventListener("click", () => this.update(toggleQuick(q, this.filters)));
      quick.append(button);
    }
    const kinds = [...new Set(this.index.shops.map((s) => s.business.kind))].sort((a, b) => KINDS[a].localeCompare(KINDS[b]));
    $("#kind").append(...kinds.map((k) => el("option", { value: k, text: KINDS[k] })));
    const today = localNow(this.index.timezone, this.now()).date;
    $("#day").append(...pickableDays(today).map((d, i) => el("option", { value: d, text: i === 0 ? "Today at…" : i === 1 ? `Tomorrow at…` : `${dateText(d)} at…` })));

    let typing;
    $("#q").addEventListener("input", () => {
      clearTimeout(typing);
      typing = setTimeout(() => this.update({ ...this.filters, q: $("#q").value.trim() }), 150);
    });
    $("#finder").addEventListener("submit", (event) => {
      event.preventDefault();
      this.update({ ...this.filters, q: $("#q").value.trim() });
    });
    $("#kind").addEventListener("change", () => this.update({ ...this.filters, kind: $("#kind").value }));
    $("#day").addEventListener("change", () => this.update({ ...this.filters, day: $("#day").value, time: $("#day").value ? $("#time").value : "" }));
    $("#time").addEventListener("change", () => this.update({ ...this.filters, time: $("#time").value }));
    $("#clear").addEventListener("click", () => this.update(parseFilters("")));
  }

  /**
   * Show these filters on the page, as the assistant's show_on_page tool asks.
   *
   * :return: How many shops the page now lists.
   */
  show(filters) {
    this.update(filters);
    return findShops(this.index, this.filters, this.now()).results.length;
  }

  update(filters) {
    this.filters = filters;
    const query = filtersToQuery(filters);
    const fixed = new URLSearchParams(location.search).get("now");
    const keep = fixed ? `${query ? "&" : ""}now=${encodeURIComponent(fixed)}` : "";
    history.replaceState(null, "", `${location.pathname}${query || keep ? "?" : ""}${query}${keep}`);
    this.render();
  }

  syncControls() {
    const f = this.filters;
    if (document.activeElement !== $("#q")) $("#q").value = f.q;
    $("#kind").value = f.kind;
    // A day from an old link that is no longer offered falls back to "now".
    if (f.day && ![...$("#day").options].some((o) => o.value === f.day)) this.filters = { ...f, day: "", time: "" };
    $("#day").value = this.filters.day;
    $("#time-label").hidden = !this.filters.day;
    if (this.filters.day && this.filters.time) $("#time").value = this.filters.time;
    for (const q of QUICK) document.querySelector(`[data-quick="${q.id}"]`).setAttribute("aria-pressed", String(quickIsOn(q, this.filters)));
  }

  render() {
    this.syncControls();
    const { moment, results } = findShops(this.index, this.filters, this.now());
    $("#summary").textContent = this.summary(results.length, moment);
    const list = $("#results");
    if (!results.length) {
      list.replaceChildren(el("li", { class: "empty" },
        el("p", { text: "No shop fits all of that." }),
        el("p", { class: "muted", text: "Try fewer words, another time, or clear the filters." })));
      return;
    }
    list.replaceChildren(...results.map((r) => this.card(r, moment)));
  }

  summary(count, moment) {
    const when = moment.now ? "" : ` (times for ${dateText(moment.date)} at ${String(Math.floor(moment.minutes / 60)).padStart(2, "0")}:${String(moment.minutes % 60).padStart(2, "0")})`;
    const of = this.index.shops.length;
    return count === of && !this.filters.q && !this.filters.kind && !this.filters.book && !this.filters.open
      ? `All ${of} shops${when}`
      : `${count} of ${of} shops fit${when}`;
  }

  card({ shop, status, late, items, answer }, moment) {
    const b = shop.business;
    const page = shop.url;
    const head = el("div", { class: "shop-head" },
      el("h2", {}, el("a", { href: page, text: b.name })),
      el("span", { class: `status ${status.status}`, text: moment.now ? status.text : thenText(status.text) }));
    const where = el("p", { class: "where", text: `${KINDS[b.kind]} · ${b.address}${late && this.filters.open !== "late" ? " · open after 10pm" : ""}` });
    const tagline = b.tagline ? el("p", { class: "tagline", text: b.tagline }) : null;
    const found = items.length
      ? el("ul", { class: "items", "aria-label": `Matches at ${b.name}` }, ...items.map((item) => el("li", {},
        el("span", {}, item.name, item.description ? el("small", { text: item.description }) : null),
        item.price ? el("span", { class: "price", text: item.price }) : null)))
      : null;
    const said = answer ? el("p", { class: "answer" }, el("strong", { text: `${answer.question} ` }), el("q", { text: answer.answer })) : null;
    const actions = el("div", { class: "actions" },
      el("a", { class: "button", href: page, text: "Visit the shop's page" }),
      b.booking ? el("a", { href: `${page}#booking`, text: `Book${b.booking.options?.length ? ` (${b.booking.options.slice(0, 2).join(", ").toLowerCase()})` : ""}` }) : null,
      b.contact?.phone ? el("a", { href: `tel:${b.contact.phone.replace(/[^\d+]/g, "")}`, text: `Call ${b.contact.phone}` }) : null);
    const card = el("li", { class: "shop", "data-shop": b.id }, head, where, tagline, found, said, actions);
    if (/^#[0-9a-f]{6}$/i.test(b.theme?.primary ?? "")) card.style.setProperty("--shop", b.theme.primary);
    return card;
  }

  renderNotListed() {
    const missing = this.index.not_listed ?? [];
    const box = $("#not-listed");
    if (!missing.length) return;
    box.hidden = false;
    box.querySelector("summary").textContent = `${missing.length} shop${missing.length === 1 ? " is" : "s are"} waiting to join`;
    box.querySelector("ul").replaceChildren(...missing.map((m) => el("li", { "data-site": m.site ?? "" },
      el("strong", { text: m.name ?? m.site ?? "A shop" }),
      m.url ? el("span", {}, " · ", el("a", { href: m.url, text: m.url })) : null,
      ...m.problems.map((p) => el("div", { class: "problem" },
        el("span", { text: p.problem }),
        el("ul", {}, ...p.reasons.slice(0, 4).map((r) => el("li", { text: r })),
          p.reasons.length > 4 ? el("li", { text: `and ${p.reasons.length - 4} more` }) : null))))));
  }
}

/** The running helper, for site.js and site-actions.js; null when the index failed to load. */
export let App = null;

try {
  const response = await fetch(new URL("../shops-index.json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(`shops-index.json answered ${response.status}`);
  const helper = new Helper(await response.json());
  helper.start();
  App = helper;
  // The page's tools, for the assistant (site-actions.js) and any WebMCP browser agent.
  const context = installWebMCP();
  await Promise.all(pageTools(helper).map((tool) => context.registerTool(tool)));
} catch (error) {
  $("#summary").textContent = `The list of shops could not be loaded (${error.message}).`;
  console.error("The helper could not start", error);
}
