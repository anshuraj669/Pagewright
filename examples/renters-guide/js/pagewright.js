// The Pagewright engine: one page object that renders the guide and rearranges it.
// The page's own buttons, the WebMCP tools (and through them the agent network) all call
// these same methods, so a person and an agent change the page under one set of rules.
// Every change is reversible: undo() steps back, reset() restores the full guide.
//
// Text from the guide is set with textContent; nothing an agent sends is parsed as HTML.

import { GUIDE, PERSONAS, SECTIONS, SITUATIONS, sectionById } from "./guide-data.js";
import { PERSONA_IDS, SITUATION_IDS, linkFor, planFor } from "./planner.js";
import { todayIso } from "./deadlines.js";

const MAX_HIGHLIGHTS = 3;
const MAX_REASON = 160;
const MAX_GOAL = 160;

function blankLayout() {
  return {
    persona: "everyone",
    situation: "",
    goal: "",
    source: "",
    order: SECTIONS.map((s) => s.id),
    hidden: [],
    highlight: [],
    words: {},
  };
}

function copy(layout) {
  return JSON.parse(JSON.stringify(layout));
}

export class Pagewright {
  /**
   * :param elements: {root, tray, banner, toc} page elements; root holds the sections.
   * :param options: {pageUrl, reducedMotion, onChange}
   */
  constructor(elements, options = {}) {
    this.el = elements;
    this.pageUrl = options.pageUrl || (typeof location !== "undefined" ? location.href.split(/[?#]/)[0] : "");
    this.reducedMotion = !!options.reducedMotion;
    this.onChange = options.onChange || (() => {});
    this.layout = blankLayout();
    this.history = [];
    this.lastChanges = [];
    this.version = 0;
    this.sectionEls = new Map();
    this.widgetMounts = new Map();
  }

  // ---------------------------------------------------------------- rendering

  /** Build every section once. Later changes move and restyle these elements. */
  render() {
    const { root } = this.el;
    root.textContent = "";
    for (const section of SECTIONS) {
      const article = document.createElement("article");
      article.className = "g-section";
      article.id = section.id;
      article.dataset.audience = section.audience;
      article.setAttribute("aria-labelledby", `${section.id}-title`);

      const head = document.createElement("header");
      head.className = "g-head";
      const chip = document.createElement("span");
      chip.className = `g-chip g-chip-${section.audience}`;
      chip.textContent = section.audience === "both" ? "Renters & landlords" : section.audience === "renter" ? "For renters" : "For landlords";
      const title = document.createElement("h2");
      title.id = `${section.id}-title`;
      title.textContent = section.title;
      const words = document.createElement("button");
      words.type = "button";
      words.className = "g-words";
      words.addEventListener("click", () => this.setWords(section.id, this.wordsOf(section.id) === "plain" ? "standard" : "plain", "you"));
      head.append(chip, title, words);

      const reason = document.createElement("p");
      reason.className = "g-reason";
      reason.hidden = true;

      const body = document.createElement("div");
      body.className = "g-body";

      const widget = document.createElement("div");
      widget.className = "g-widget";
      if (section.widget) this.widgetMounts.set(section.widget, widget);

      article.append(head, reason, body, widget);
      root.append(article);
      this.sectionEls.set(section.id, article);
      this.fillBody(section.id);
    }
    this.paint({ animate: false });
  }

  /** Mount point for a section's widget, such as the deadline calculator. */
  widgetMount(name) {
    return this.widgetMounts.get(name) || null;
  }

  fillBody(id) {
    const section = sectionById(id);
    const article = this.sectionEls.get(id);
    const body = article.querySelector(".g-body");
    const plain = this.wordsOf(id) === "plain";
    body.textContent = "";
    for (const part of plain ? section.plain : section.body) {
      if (typeof part === "string") {
        const p = document.createElement("p");
        p.textContent = part;
        body.append(p);
      } else {
        const ul = document.createElement("ul");
        for (const item of part.list) {
          const li = document.createElement("li");
          li.textContent = item;
          ul.append(li);
        }
        body.append(ul);
      }
    }
    article.classList.toggle("is-plain", plain);
    const button = article.querySelector(".g-words");
    button.textContent = plain ? "Standard wording" : "Plain words";
    button.setAttribute("aria-pressed", String(plain));
  }

  wordsOf(id) {
    return this.layout.words[id] || "standard";
  }

  /** Apply the current layout to the DOM, animating moves (FLIP). */
  paint({ animate = true, changedWords = [] } = {}) {
    const { root } = this.el;
    const doAnimate = animate && !this.reducedMotion && typeof root.animate === "function" ? true : false;
    const before = new Map();
    if (doAnimate) for (const [id, el] of this.sectionEls) before.set(id, el.getBoundingClientRect());

    const visibleOrder = this.layout.order.filter((id) => !this.layout.hidden.includes(id));
    for (const id of visibleOrder) root.append(this.sectionEls.get(id));
    for (const id of this.layout.hidden) root.append(this.sectionEls.get(id));

    for (const [id, el] of this.sectionEls) {
      const hidden = this.layout.hidden.includes(id);
      el.classList.toggle("is-hidden", hidden);
      el.hidden = hidden;
      const highlight = this.layout.highlight.find((h) => h.id === id);
      el.classList.toggle("is-highlighted", !!highlight);
      const reason = el.querySelector(".g-reason");
      reason.hidden = !highlight;
      reason.textContent = highlight ? highlight.reason : "";
    }
    for (const id of changedWords) this.fillBody(id);

    if (doAnimate) {
      for (const [id, el] of this.sectionEls) {
        if (el.hidden) continue;
        const first = before.get(id);
        const last = el.getBoundingClientRect();
        if (!first || (first.width === 0 && first.height === 0)) {
          el.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" });
          continue;
        }
        const dy = first.top - last.top;
        if (Math.abs(dy) > 1) {
          el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 650, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
      }
      for (const id of changedWords) {
        this.sectionEls.get(id).querySelector(".g-body").animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 500, easing: "ease-out" });
      }
    }
    this.paintTray();
    this.paintToc();
    this.paintBanner();
    this.onChange(this.getState());
  }

  paintTray() {
    const { tray } = this.el;
    if (!tray) return;
    tray.textContent = "";
    tray.hidden = !this.layout.hidden.length;
    if (!this.layout.hidden.length) return;
    const label = document.createElement("span");
    label.className = "tray-label";
    label.textContent = `Hidden for you (${this.layout.hidden.length}):`;
    tray.append(label);
    for (const id of this.layout.hidden) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tray-chip";
      button.textContent = sectionById(id).title;
      button.title = "Show this section again";
      button.addEventListener("click", () => this.adapt({ show: [id], goal: this.layout.goal }, "you"));
      tray.append(button);
    }
  }

  paintToc() {
    const { toc } = this.el;
    if (!toc) return;
    toc.textContent = "";
    for (const id of this.layout.order) {
      if (this.layout.hidden.includes(id)) continue;
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${id}`;
      a.textContent = sectionById(id).title;
      if (this.layout.highlight.some((h) => h.id === id)) a.className = "is-highlighted";
      li.append(a);
      toc.append(li);
    }
  }

  paintBanner() {
    const { banner } = this.el;
    if (!banner) return;
    const adapted = this.isAdapted();
    banner.hidden = !adapted;
    if (!adapted) return;
    banner.querySelector("[data-banner-goal]").textContent = this.layout.goal || "your situation";
    banner.querySelector("[data-banner-source]").textContent = this.layout.source === "assistant" ? "Arranged by the assistant" : this.layout.source === "link" ? "Arranged from a link" : "Arranged by you";
    const list = banner.querySelector("[data-banner-changes]");
    list.textContent = "";
    for (const change of this.lastChanges.slice(0, 8)) {
      const li = document.createElement("li");
      li.textContent = change;
      list.append(li);
    }
    banner.querySelector("[data-banner-undo]").disabled = !this.history.length;
  }

  isAdapted() {
    const blank = blankLayout();
    return JSON.stringify({ ...this.layout, goal: "", source: "", persona: "", situation: "" }) !== JSON.stringify({ ...blank, persona: "", situation: "" });
  }

  // ---------------------------------------------------------------- state

  /** Plain JSON copy of what the page shows, for the read tool. */
  getState() {
    const visible = this.layout.order.filter((id) => !this.layout.hidden.includes(id));
    return {
      guide: GUIDE.title,
      city: GUIDE.city,
      disclaimer: GUIDE.disclaimer,
      today: todayIso(),
      version: this.version,
      adapted_for: this.isAdapted() ? { persona: this.layout.persona, situation: this.layout.situation, goal: this.layout.goal } : null,
      can_undo: this.history.length > 0,
      sections: SECTIONS.map((s) => {
        const highlight = this.layout.highlight.find((h) => h.id === s.id);
        return {
          id: s.id,
          title: s.title,
          for: s.audience,
          summary: s.summary,
          position: this.layout.hidden.includes(s.id) ? null : visible.indexOf(s.id) + 1,
          hidden: this.layout.hidden.includes(s.id),
          words: this.wordsOf(s.id),
          ...(highlight ? { highlighted_because: highlight.reason } : {}),
          ...(s.widget ? { has_tool: s.widget } : {}),
        };
      }).sort((a, b) => (a.position ?? 99) - (b.position ?? 99)),
      personas: Object.keys(PERSONAS),
      situations: SITUATIONS,
      share_link: linkFor(this.pageUrl, this.layout.persona, this.layout.situation, Object.values(this.layout.words).includes("plain")),
      last_changes: this.lastChanges,
    };
  }

  // ---------------------------------------------------------------- changes

  /**
   * Rearrange the page. Every field is optional except where noted; ids are checked
   * against the guide. Refuses (returns ok false, changes nothing) on bad input.
   *
   * :param request: {persona, situation, goal, order, hide, show, highlight: [{id, reason}],
   *   plain: [ids], standard: [ids], allWords: "plain" | "standard"}
   * :param source: "assistant", "you" or "link", shown on the banner.
   * :return: {ok, version, changes, state} or {ok: false, reason, field}
   */
  adapt(request = {}, source = "assistant") {
    const problem = this.check(request);
    if (problem) return { ok: false, ...problem };
    const before = copy(this.layout);
    const next = copy(this.layout);
    if (request.persona) next.persona = request.persona;
    if (request.situation !== undefined) next.situation = request.situation;
    if (request.goal !== undefined) next.goal = String(request.goal).trim().slice(0, MAX_GOAL);
    if (request.order?.length) {
      const front = [...new Set(request.order)];
      next.order = [...front, ...next.order.filter((id) => !front.includes(id))];
    }
    const hidden = new Set(next.hidden);
    for (const id of request.hide || []) hidden.add(id);
    for (const id of request.show || []) hidden.delete(id);
    next.hidden = next.order.filter((id) => hidden.has(id));
    if (request.highlight) {
      next.highlight = request.highlight.map((h) => ({ id: h.id, reason: String(h.reason || "").trim().slice(0, MAX_REASON) || "Relevant to your situation." }));
    }
    next.highlight = next.highlight.filter((h) => !hidden.has(h.id));
    if (request.allWords) for (const s of SECTIONS) next.words[s.id] = request.allWords;
    for (const id of request.plain || []) next.words[id] = "plain";
    for (const id of request.standard || []) next.words[id] = "standard";
    for (const [id, words] of Object.entries(next.words)) if (words === "standard") delete next.words[id];
    if (!next.order.some((id) => !hidden.has(id))) return { ok: false, field: "hide", reason: "At least one section must stay visible." };
    next.source = source;

    this.history.push(before);
    if (this.history.length > 30) this.history.shift();
    return this.commit(before, next);
  }

  /** Apply the deterministic plan for a persona and situation (no AI involved). */
  applyPlan(persona, situation = "", source = "you", allWords) {
    const plan = planFor(persona, situation);
    if (!plan.ok) return plan;
    const goal = situation ? `${PERSONAS[persona].label}: ${SITUATIONS[situation].toLowerCase()}` : PERSONAS[persona].label;
    return this.adapt({
      persona,
      situation,
      goal,
      order: plan.order,
      show: SECTIONS.map((s) => s.id).filter((id) => !plan.hide.includes(id)),
      hide: plan.hide,
      highlight: plan.highlight,
      ...(allWords ? { allWords } : {}),
    }, source);
  }

  setWords(id, words, source = "assistant") {
    return this.adapt(words === "plain" ? { plain: [id] } : { standard: [id] }, source);
  }

  /** Step back one change. */
  undo() {
    if (!this.history.length) return { ok: false, reason: "There is nothing to undo." };
    const before = copy(this.layout);
    const previous = this.history.pop();
    return this.commit(before, previous);
  }

  /** Back to the full guide in its usual order. */
  reset(source = "you") {
    if (!this.isAdapted()) return { ok: true, version: this.version, changes: [], note: "The page already shows the full guide." };
    const before = copy(this.layout);
    this.history.push(before);
    return this.commit(before, { ...blankLayout(), source });
  }

  commit(before, next) {
    this.layout = next;
    this.version++;
    const changedWords = SECTIONS.map((s) => s.id).filter((id) => (before.words[id] || "standard") !== (next.words[id] || "standard"));
    this.lastChanges = describeChanges(before, next);
    this.paint({ animate: true, changedWords });
    return { ok: true, version: this.version, changes: this.lastChanges, share_link: this.getState().share_link };
  }

  /** Validate a request without changing anything. */
  check(request) {
    if (!request || typeof request !== "object") return { reason: "Send the changes as an object." };
    if (request.persona !== undefined && !PERSONA_IDS.includes(request.persona)) return { field: "persona", reason: `Unknown persona. Use one of: ${PERSONA_IDS.join(", ")}.` };
    if (request.situation !== undefined && request.situation !== "" && !SITUATION_IDS.includes(request.situation)) return { field: "situation", reason: `Unknown situation. Use one of: ${SITUATION_IDS.join(", ")}.` };
    for (const field of ["order", "hide", "show", "plain", "standard"]) {
      const list = request[field];
      if (list === undefined) continue;
      if (!Array.isArray(list)) return { field, reason: `${field} must be a list of section ids.` };
      const bad = list.find((id) => !sectionById(id));
      if (bad !== undefined) return { field, reason: `No section "${bad}". Read the ids with get_page_state.` };
    }
    const both = (request.hide || []).find((id) => (request.show || []).includes(id));
    if (both) return { field: "hide", reason: `Section "${both}" cannot be both hidden and shown.` };
    if (request.highlight !== undefined) {
      if (!Array.isArray(request.highlight) || request.highlight.length > MAX_HIGHLIGHTS) return { field: "highlight", reason: `Highlight at most ${MAX_HIGHLIGHTS} sections.` };
      const bad = request.highlight.find((h) => !h || !sectionById(h.id));
      if (bad) return { field: "highlight", reason: "Each highlight needs a section id from get_page_state." };
      const hiddenToo = request.highlight.find((h) => (request.hide || []).includes(h.id));
      if (hiddenToo) return { field: "highlight", reason: `Section "${hiddenToo.id}" cannot be highlighted and hidden.` };
    }
    if (request.allWords !== undefined && !["plain", "standard"].includes(request.allWords)) return { field: "allWords", reason: "allWords is plain or standard." };
    return null;
  }
}

/** Human-readable list of what changed between two layouts. */
export function describeChanges(before, after) {
  const changes = [];
  const title = (id) => `"${sectionById(id).title}"`;
  const visBefore = before.order.filter((id) => !before.hidden.includes(id));
  const visAfter = after.order.filter((id) => !after.hidden.includes(id));
  visAfter.slice(0, 3).forEach((id, i) => {
    const was = visBefore.indexOf(id);
    if (was !== i && (was === -1 || was > i)) changes.push(`Moved ${title(id)} to position ${i + 1}`);
  });
  for (const id of after.hidden) if (!before.hidden.includes(id)) changes.push(`Hid ${title(id)}`);
  for (const id of before.hidden) if (!after.hidden.includes(id)) changes.push(`Showed ${title(id)} again`);
  for (const h of after.highlight) if (!before.highlight.some((b) => b.id === h.id)) changes.push(`Highlighted ${title(h.id)}: ${h.reason}`);
  const toPlain = [];
  const toStandard = [];
  for (const s of SECTIONS) {
    const was = before.words[s.id] || "standard";
    const now = after.words[s.id] || "standard";
    if (was !== now) (now === "plain" ? toPlain : toStandard).push(s.id);
  }
  const words = (ids, how) => (ids.length > 2 ? `Switched ${ids.length} sections to ${how}` : ids.map((id) => `Switched ${title(id)} to ${how}`));
  if (toPlain.length) changes.push(...[words(toPlain, "plain words")].flat());
  if (toStandard.length) changes.push(...[words(toStandard, "standard wording")].flat());
  if (!changes.length && JSON.stringify(after.order) !== JSON.stringify(before.order)) changes.push("Reordered sections lower on the page");
  return changes;
}
