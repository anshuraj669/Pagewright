// Deterministic layout planning: which sections a persona with a situation needs first,
// which to hide, and why. The page's persona buttons use it with no AI at all; the agent
// uses it as a starting point (suggest_layout) and may adjust; other agent sites get the
// same plan through the bridge, with a link that opens the page already adapted.

import { PERSONAS, SECTIONS, SITUATIONS, sectionById } from "./guide-data.js";

export const PERSONA_IDS = Object.keys(PERSONAS);
export const SITUATION_IDS = Object.keys(SITUATIONS);

/**
 * Plan the page for a persona and an optional situation.
 *
 * :param persona: "renter", "landlord" or "everyone".
 * :param situation: One of SITUATION_IDS, or "" for none.
 * :return: {persona, situation, order, hide, highlight: [{id, reason}], summary}
 */
export function planFor(persona = "everyone", situation = "") {
  if (!PERSONA_IDS.includes(persona)) return { ok: false, reason: `Unknown persona "${persona}". Use one of: ${PERSONA_IDS.join(", ")}.` };
  if (situation && !SITUATION_IDS.includes(situation)) return { ok: false, reason: `Unknown situation "${situation}". Use one of: ${SITUATION_IDS.join(", ")}.` };
  if (persona === "everyone" && !situation) {
    return { ok: true, persona, situation: "", order: SECTIONS.map((s) => s.id), hide: [], highlight: [], summary: "The full guide in its usual order." };
  }
  const forPersona = (s) => persona === "everyone" || s.audience === "both" || s.audience === persona;
  const hide = SECTIONS.filter((s) => !forPersona(s)).map((s) => s.id);
  const scored = SECTIONS.filter(forPersona).map((s, index) => {
    let score = 0;
    if (situation && s.situations.includes(situation)) score += s.id === "free-help" ? 6 : 10 - s.situations.indexOf(situation);
    if (s.audience === persona) score += 2;
    if (s.id === "start-here") score -= situation ? 5 : 0;
    return { id: s.id, score, index };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  const order = [...scored.map((s) => s.id), ...hide];
  const highlight = situation
    ? SECTIONS.filter((s) => forPersona(s) && s.situations.includes(situation) && s.id !== "free-help")
      .slice(0, 2)
      .map((s) => ({ id: s.id, reason: reasonFor(s, persona, situation) }))
    : [];
  const who = PERSONAS[persona].label.toLowerCase();
  const summary = situation
    ? `For a ${who} with ${SITUATIONS[situation].toLowerCase()}: ${highlight.map((h) => sectionById(h.id).title).join(" and ") || "the most relevant sections"} first${hide.length ? `, ${hide.length} sections for ${persona === "renter" ? "landlords" : "renters"} hidden` : ""}.`
    : `Sections for a ${who} first${hide.length ? `; ${hide.length} sections for ${persona === "renter" ? "landlords" : "renters"} hidden` : ""}.`;
  return { ok: true, persona, situation, order, hide, highlight, summary };
}

function reasonFor(section, persona, situation) {
  const topic = SITUATIONS[situation].toLowerCase();
  if (section.id === "eviction-notice") return "Your deadlines start the day you received the notice.";
  if (section.id === "ending-tenancy") return "The notice you must give, and what is never allowed.";
  if (section.id === "repairs") return "How to ask in writing, and the landlord's 24-hour and 14-day limits.";
  if (section.id === "repair-duties") return "Your response times for repair requests.";
  if (section.id === "deposits") return "The 21-day return rule and what can be deducted.";
  return `Covers ${topic} for a ${PERSONAS[persona].label.toLowerCase()}.`;
}

/**
 * The page address that opens adapted for a plan, so another site can link to it.
 *
 * :param base: The page URL, such as "https://example.org/renters-guide/".
 */
export function linkFor(base, persona, situation, plain = false) {
  const url = new URL(base);
  url.searchParams.set("for", persona);
  if (situation) url.searchParams.set("situation", situation);
  if (plain) url.searchParams.set("words", "plain");
  return url.href;
}
