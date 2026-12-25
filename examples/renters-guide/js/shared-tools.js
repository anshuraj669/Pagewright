// WebMCP tools that only read the guide's public content and rules. The page registers
// them on document.modelContext; bridge/bridge-actions.js registers the very same tools
// for other agent sites. They never touch the page, so they run in the bridge's hidden
// frame too.

import { GUIDE, PERSONAS, SECTIONS, SITUATIONS, sectionById, sectionText } from "./guide-data.js";
import { PERSONA_IDS, SITUATION_IDS, linkFor, planFor } from "./planner.js";
import { NOTICE_TYPES, calculateDeadline, todayIso } from "./deadlines.js";

const SECTION_IDS = SECTIONS.map((s) => s.id);

/**
 * The read-only WebMCP tools.
 *
 * :param pageUrl: The guide page's address, for links that open it adapted.
 * :return: An array of WebMCP tool objects for registerTool().
 */
export function sharedTools(pageUrl) {
  return [
    {
      name: "suggest_layout",
      title: "Suggest a layout",
      description: `Plan the ${GUIDE.title} for one kind of reader: which sections come first, which to hide and why, with one-line summaries and a link that opens the page already arranged that way. Changes nothing. Call it first for any question about renting in ${GUIDE.city}.`,
      inputSchema: {
        type: "object",
        properties: {
          persona: { type: "string", enum: PERSONA_IDS, description: "Who is reading: renter, landlord, or everyone." },
          situation: { type: "string", oneOf: SITUATION_IDS.map((id) => ({ const: id, title: SITUATIONS[id] })), description: "What they need help with, if known." },
          plainWords: { type: "boolean", description: "True when the reader asked for simple language." },
        },
        required: ["persona"],
      },
      annotations: { readOnlyHint: true },
      execute: ({ persona, situation = "", plainWords = false }) => {
        const plan = planFor(persona, situation);
        if (!plan.ok) return plan;
        return {
          ok: true,
          summary: plan.summary,
          open_adapted_page: linkFor(pageUrl, persona, situation, plainWords),
          sections_in_order: plan.order.filter((id) => !plan.hide.includes(id)).map((id) => {
            const s = sectionById(id);
            const highlight = plan.highlight.find((h) => h.id === id);
            return { id, title: s.title, summary: s.summary, ...(highlight ? { why_first: highlight.reason } : {}) };
          }),
          hidden_sections: plan.hide.map((id) => sectionById(id).title),
          highlight: plan.highlight,
          order: plan.order,
          hide: plan.hide,
        };
      },
    },
    {
      name: "read_section",
      title: "Read a section",
      description: `Read one section of the ${GUIDE.title}, in its standard wording or in plain words (both written by the guide's authors). Changes nothing. Quote rules and numbers only from this text.`,
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", enum: SECTION_IDS, description: "Section id from suggest_layout or get_page_state." },
          words: { type: "string", enum: ["standard", "plain"], description: "standard (default) or plain words." },
        },
        required: ["id"],
      },
      annotations: { readOnlyHint: true },
      execute: ({ id, words = "standard" }) => {
        const s = sectionById(id);
        if (!s) return { ok: false, reason: `No section ${id}.` };
        return {
          ok: true,
          id,
          title: s.title,
          for: s.audience === "both" ? "renters and landlords" : `${s.audience}s`,
          words,
          text: sectionText(s, words),
          link: `${pageUrl}#${id}`,
          disclaimer: GUIDE.disclaimer,
        };
      },
    },
    {
      name: "calculate_notice_deadline",
      title: "Calculate a notice deadline",
      description: `Work out the deadline for an eviction notice or a Housing Court summons under the ${GUIDE.city} Housing Code, from the day the paper was received. Changes nothing. Never work out these dates yourself: use this tool.`,
      inputSchema: {
        type: "object",
        properties: {
          noticeType: { type: "string", oneOf: Object.entries(NOTICE_TYPES).map(([id, t]) => ({ const: id, title: t.label })), description: "Which paper the renter received." },
          receivedOn: { type: "string", format: "date", description: `The day it was received, YYYY-MM-DD. Today is ${todayIso()} when this page loaded; ask the visitor rather than guess.` },
          yearsInHome: { type: "integer", minimum: 0, maximum: 99, description: "Whole years the renter has lived there (matters for no-fault notices)." },
        },
        required: ["noticeType", "receivedOn"],
      },
      annotations: { readOnlyHint: true },
      execute: (args) => calculateDeadline(args),
    },
  ];
}

/** Persona and situation names, for descriptions and UI. */
export { PERSONAS, SITUATIONS };
