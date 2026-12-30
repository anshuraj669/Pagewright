// The neighbourhood page: one page for every shop. It loads shops-index.json, shows the
// filters and quick buttons, lists the shops that fit (each with its details inside its
// card), and switches to "Create your website", which leads shop owners to the dashboard. Every result comes from findShops()
// in filters.js, for the resident and for the assistant's tools alike. The filters and
// the open shop live in the address, so a search or a shop can be shared.
import { installWebMCP } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { KINDS } from "../kit/business.js";
import { dateText, localNow, statusAt } from "../kit/hours.js";
import { el, shopCard, thenText } from "./details.js";
import { filtersToQuery, findShops, momentOf, parseFilters, pickableDays, QUICK, quickIsOn, toggleQuick } from "./filters.js";
import { pageTools } from "./helper-tools.js";
import { NEARBY_KM, askPosition } from "./near.js";

const $ = (selector) => document.querySelector(selector);

/** A clock for tests and demos: ?now=2027-01-02T23:30:00Z fixes the moment. */
function clock() {
  const fixed = new URLSearchParams(location.search).get("now");
  const at = fixed ? new Date(fixed) : null;
  return () => (at && !Number.isNaN(at.getTime()) ? new Date(at) : new Date());
}

/** Remembers only that the visitor chose to see every shop, never where they are. */
const NEAR_OFF = "shops-near-off";
const remember = {
  get off() { try { return localStorage.getItem(NEAR_OFF) === "1"; } catch { return false; } },
  set off(value) { try { if (value) localStorage.setItem(NEAR_OFF, "1"); else localStorage.removeItem(NEAR_OFF); } catch { /* storage is blocked */ } },
};

class Helper {
  constructor(index) {
    this.index = index;
    // Days and "now" in the filters are the visitor's own.
    index.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || index.timezone;
    /** The visitor's position, or null. In memory only. */
    this.near = null;
    this.nearState = "off";
    this.now = clock();
    this.filters = parseFilters(location.search);
    this.openId = new URLSearchParams(location.search).get("shop") || "";
    this.cards = new Map();
  }

  start() {
    $("#about").textContent = this.index.about ?? "";
    this.buildControls();
    this.renderNotListed();
    this.render();
    this.renderStats();
    if (this.openId) this.cards.get(this.openId)?.node.scrollIntoView({ block: "start" });
    // "Now" moves on: update the open or closed line every minute, keeping any open details.
    setInterval(() => { this.renderStats(); if (!this.filters.day) this.refreshStatuses(); }, 60_000);
    window.addEventListener("hashchange", () => this.showView());
    this.showView();
    $("#near-button").addEventListener("click", () => (this.near ? this.showEverywhere() : this.locate()));
    this.renderNear();
    if (!remember.off) this.locate();
  }

  /** The shops that fit some filters, for this visitor. */
  find(filters = this.filters) {
    return findShops(this.index, filters, this.now(), { near: this.near, keep: this.openId });
  }

  /** Ask the browser for the visitor's position, then list the shops near them. */
  async locate() {
    if (this.nearState === "asking") return;
    this.nearState = "asking";
    this.renderNear();
    const { near, problem } = await askPosition();
    this.near = near ?? null;
    this.nearState = near ? "on" : problem;
    if (near) {
      remember.off = false;
      this.render({ keepOpen: true });
      this.renderStats();
    }
    this.renderNear();
  }

  /** Stop using the visitor's position and list every shop. */
  showEverywhere() {
    this.near = null;
    this.nearState = "off";
    remember.off = true;
    this.render({ keepOpen: true });
    this.renderStats();
    this.renderNear();
  }

  /** The line above the list that says whose shops these are, and its button. */
  renderNear() {
    const on = this.nearState === "on";
    const { farAway, results } = this.find(parseFilters(""));
    const close = results.some((r) => r.km !== null && r.km <= NEARBY_KM);
    const text = {
      asking: "Finding the shops near you… Your browser may ask you first.",
      on: close
        ? `Showing shops within ${NEARBY_KM} km of you, nearest first.`
        : `No shop within ${NEARBY_KM} km of you has joined yet. ${results.some((r) => !r.shop.demo) ? "These shops have not set their position." : "The demo shops below show how it works."}`,
      off: "Showing shops everywhere.",
      denied: "Showing shops everywhere, because your browser is not sharing your location. To see the shops near you, allow location for this site in your browser, then try again.",
      failed: "Showing shops everywhere, because your location could not be found.",
      unsupported: "Showing shops everywhere, because this browser cannot share a location.",
    }[this.nearState];
    $("#title").textContent = on && close ? "Shops near you" : "Local shops";
    $("#near-text").textContent = on && farAway ? `${text} ${farAway === 1 ? "1 shop is" : `${farAway} shops are`} further away.` : text;
    $("#near-button").textContent = on ? "Show shops everywhere" : "Use my location";
    $("#near-button").disabled = this.nearState === "asking";
    $("#near-button").hidden = this.nearState === "unsupported";
  }

  /** Show "Find a shop" or "Add your shop", from the address's #find or #add. */
  showView() {
    const add = location.hash === "#add";
    $("#find-view").hidden = add;
    $("#add-view").hidden = !add;
    $("#tab-find").removeAttribute("aria-current");
    $("#tab-add").removeAttribute("aria-current");
    $(add ? "#tab-add" : "#tab-find").setAttribute("aria-current", "page");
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
    $("#day").append(...pickableDays(today).map((d, i) => el("option", { value: d, text: i === 0 ? "Today at…" : i === 1 ? "Tomorrow at…" : `${dateText(d)} at…` })));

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

  /** Keep the filters, the open shop and a fixed clock in the address. */
  writeAddress() {
    const p = new URLSearchParams(filtersToQuery(this.filters));
    if (this.openId) p.set("shop", this.openId);
    const fixed = new URLSearchParams(location.search).get("now");
    if (fixed) p.set("now", fixed);
    const query = p.toString();
    history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
  }

  /**
   * Show these filters on the page, as the assistant's show_on_page tool asks.
   *
   * :return: How many shops the page now lists.
   */
  show(filters) {
    if (location.hash === "#add") location.hash = "#find";
    this.update(filters);
    return this.find().results.length;
  }

  update(filters) {
    this.filters = filters;
    this.writeAddress();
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

  /**
   * Draw the list for the filters.
   *
   * :param options: {keepOpen: move an open card instead of drawing it again, so a
   *   half-written booking is not lost when the visitor's position arrives}
   */
  render({ keepOpen = false } = {}) {
    this.syncControls();
    const { moment, results } = this.find();
    $("#summary").textContent = this.summary(results.length, moment);
    const before = keepOpen ? new Map(this.cards) : new Map();
    const focused = document.activeElement;
    this.cards.clear();
    const list = $("#results");
    if (!results.length) {
      list.replaceChildren(el("li", { class: "empty" },
        el("p", { text: "No shop fits all of that." }),
        el("p", { class: "muted", text: "Try fewer words, another time, or clear the filters." })));
      return;
    }
    list.replaceChildren(...results.map((r) => {
      const kept = before.get(r.shop.id);
      if (kept?.isOpen()) {
        kept.setDistance(r.km);
        this.cards.set(r.shop.id, kept);
        return kept.node;
      }
      const card = shopCard(r, {
        now: this.now,
        picked: !moment.now,
        showLate: this.filters.open !== "late",
        open: r.shop.id === this.openId,
        onToggle: (id, open) => this.toggled(id, open),
      });
      this.cards.set(r.shop.id, card);
      return card.node;
    }));
    if (keepOpen && list.contains(focused)) focused.focus({ preventScroll: true });
    // Cards rise in one after another (styles.css reads --i).
    [...list.children].forEach((node, i) => node.style.setProperty("--i", String(i)));
  }

  /** The header's live counts: shops listed, open right now, and taking bookings. */
  renderStats() {
    const mount = $("#stats");
    if (!mount) return;
    const shops = this.find(parseFilters("")).results;
    const open = shops.filter((r) => /^(open|closing-soon)$/.test(r.status.status)).length;
    const book = shops.filter((r) => r.shop.business.booking).length;
    const what = shops.every((r) => r.shop.demo) ? "demo shop" : "local shop";
    const stat = (n, label, kind) => el("li", { class: `stat ${kind}` }, el("strong", { text: String(n) }), el("span", { text: label }));
    mount.replaceChildren(
      stat(shops.length, shops.length === 1 ? what : `${what}s`, "all"),
      stat(open, "open now", "open"),
      stat(book, "take bookings", "book"));
  }

  toggled(id, open) {
    if (open) {
      // One shop open at a time keeps the page short.
      for (const [other, card] of this.cards) if (other !== id && card.isOpen()) card.close();
      this.openId = id;
    } else if (this.openId === id) {
      this.openId = "";
    }
    this.writeAddress();
  }

  refreshStatuses() {
    for (const [id, card] of this.cards) {
      const shop = this.index.shops.find((s) => s.id === id);
      const moment = momentOf(this.filters, shop.business.timezone, this.now());
      const status = statusAt(shop.business, moment.date, moment.minutes);
      const line = card.node.querySelector(".status");
      line.className = `status ${status.status}`;
      line.textContent = moment.now ? status.text : thenText(status.text);
    }
  }

  summary(count, moment) {
    const when = moment.now ? "" : ` (times for ${dateText(moment.date)} at ${String(Math.floor(moment.minutes / 60)).padStart(2, "0")}:${String(moment.minutes % 60).padStart(2, "0")})`;
    const of = this.find(parseFilters("")).results.length;
    return count === of && !this.filters.q && !this.filters.kind && !this.filters.book && !this.filters.open
      ? `All ${of} shops${when}`
      : `${count} of ${of} shops fit${when}`;
  }

  /**
   * Open one shop's details on the page, clearing filters that hide it.
   *
   * :param id: The shop's web name.
   * :return: The shop's card controls, or null when no listed shop has that name.
   */
  openShop(id) {
    if (!this.index.shops.some((s) => s.id === id)) return null;
    if (location.hash === "#add") location.hash = "#find";
    if (!this.cards.has(id)) {
      this.openId = id; // also lists a shop that is too far away
      this.update(parseFilters(""));
    }
    const card = this.cards.get(id);
    card.open();
    card.node.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return card;
  }

  renderNotListed() {
    const missing = this.index.not_listed ?? [];
    const box = $("#not-listed");
    if (!missing.length) return;
    box.hidden = false;
    box.querySelector("summary").textContent = `${missing.length} shop${missing.length === 1 ? " is" : "s are"} waiting to join`;
    box.querySelector("ul").replaceChildren(...missing.map((m) => el("li", { "data-id": m.id },
      el("strong", { text: m.name ?? m.id }),
      ...m.problems.map((p) => el("div", { class: "problem" },
        el("span", { text: p.problem }),
        el("ul", {}, ...p.reasons.slice(0, 4).map((r) => el("li", { text: r })),
          p.reasons.length > 4 ? el("li", { text: `and ${p.reasons.length - 4} more` }) : null))))));
  }
}

/** The running page, for site.js and site-actions.js; null when the index failed to load. */
export let App = null;

/**
 * Add the shops whose owners published their website from the dashboard. The page works
 * without them: on a plain static server there is no /api/ and only the built-in shops show.
 *
 * :param index: The parsed shops-index.json; changed in place.
 */
async function addPublishedShops(index) {
  try {
    const response = await fetch(new URL("../api/shops", import.meta.url), { cache: "no-cache" });
    if (!response.ok) return;
    const { shops = [] } = await response.json();
    const known = new Set(index.shops.map((s) => s.id));
    for (const shop of shops) {
      if (known.has(shop.id)) continue;
      known.add(shop.id);
      index.shops.push({ id: shop.id, link: new URL(shop.link, location.origin).href, data: new URL(shop.data, location.origin).href, business: shop.business });
    }
  } catch (error) {
    console.warn("Published shops could not be loaded", error);
  }
}

try {
  const response = await fetch(new URL("../shops-index.json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(`shops-index.json answered ${response.status}`);
  const index = await response.json();
  await addPublishedShops(index);
  const helper = new Helper(index);
  helper.start();
  App = helper;
  // The page's tools, for the assistant (site-actions.js) and any WebMCP browser agent.
  const context = installWebMCP();
  await Promise.all(pageTools(helper).map((tool) => context.registerTool(tool)));
} catch (error) {
  $("#summary").textContent = `The list of shops could not be loaded (${error.message}).`;
  console.error("The page could not start", error);
}
