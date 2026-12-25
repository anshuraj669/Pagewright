// The page's WebMCP tools: plain document.modelContext.registerTool() calls, written
// for any WebMCP agent (a browser's built-in one included). Nothing here knows about the
// open agentic web runtime: site-actions.js turns these tools into site actions with
// webmcp-agentify, and the annotations decide what the visitor must confirm.

import { SECTIONS } from "./guide-data.js";
import { PERSONA_IDS, SITUATION_IDS } from "./planner.js";
import { NOTICE_TYPES } from "./deadlines.js";
import { CALLBACK_TIMES, CALLBACK_TOPICS, REPAIR_ISSUES } from "./widgets.js";
import { sharedTools } from "./shared-tools.js";
import { SITE_CONFIG } from "./site-config.js";

const IDS = SECTIONS.map((s) => s.id);
const idList = (description, max = IDS.length) => ({ type: "array", items: { type: "string", enum: IDS }, maxItems: max, description });

/**
 * Register every tool of the guide page.
 *
 * :param context: document.modelContext (native or polyfilled).
 * :param app: {page, deadlines, letter, callback}
 * :param pageUrl: The page's address.
 */
export async function registerPageTools(context, app, pageUrl) {
  const { page, deadlines, letter, callback } = app;
  const tools = [
    ...sharedTools(pageUrl),
    {
      name: "get_page_state",
      title: "Read the page",
      description: "Read how the guide page is arranged right now: every section's id, title, who it is for, its position or hidden, plain or standard words, any highlight, today's date, the deadline calculator's last result, the repair letter's fields and partner sites' links. Changes nothing. Call it before changing the page, in each turn: the visitor can also change it.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => ({ ...page.getState(), partner_sites: SITE_CONFIG.peers.library ? { "Wrenford Public Library": SITE_CONFIG.peers.library.url } : {}, deadline_calculator: deadlines.getState(), repair_letter: letter.getState(), callback: callback.getState() }),
    },
    {
      name: "adapt_page",
      title: "Rearrange the page",
      description: "Rearrange the guide page for this visitor: move sections to the top, hide sections that do not apply, highlight up to 3 with a short reason, and switch sections to plain words. The visitor sees it change at once and can undo it. Use section ids from get_page_state or suggest_layout. Only call it when the visitor described their situation or asked for a change. Returns the list of changes and a link to this arrangement.",
      inputSchema: {
        type: "object",
        properties: {
          goal: { type: "string", maxLength: 160, description: "Who and what the page is arranged for, in the visitor's terms, e.g. \"Renter with a pay-or-quit notice\". Shown on the page." },
          persona: { type: "string", enum: PERSONA_IDS, description: "renter, landlord or everyone." },
          situation: { type: "string", enum: ["", ...SITUATION_IDS], description: "The situation, if one fits." },
          order: idList("Section ids to put first, in this order. Others keep their order after them."),
          hide: idList("Section ids to hide (they stay one click away)."),
          show: idList("Hidden section ids to show again."),
          highlight: {
            type: "array",
            maxItems: 3,
            description: "Sections to highlight, each with why it matters to this visitor (one short sentence, from the section's text).",
            items: {
              type: "object",
              properties: {
                id: { type: "string", enum: IDS },
                reason: { type: "string", maxLength: 160 },
              },
              required: ["id", "reason"],
            },
          },
          plain: idList("Section ids to show in plain words."),
          standard: idList("Section ids to show in standard wording again."),
          allWords: { type: "string", enum: ["plain", "standard"], description: "Switch every section's wording at once." },
        },
        required: ["goal"],
      },
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: (args) => page.adapt(args, "assistant"),
    },
    {
      name: "undo_page_change",
      title: "Undo the last change",
      description: "Undo the last change to the page's arrangement. Call it only when the visitor asks to go back.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: () => page.undo(),
    },
    {
      name: "reset_page",
      title: "Show the full guide",
      description: "Put the whole guide back in its usual order with every section shown in standard wording. Call it when the visitor asks to see everything.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: () => page.reset("assistant"),
    },
    {
      name: "fill_deadline_calculator",
      title: "Show a deadline on the page",
      description: "Fill in the page's deadline calculator and show the result in the eviction section, so the visitor sees their dates on the page. Returns the same result as calculate_notice_deadline. Call it when the visitor gave the paper type and the day they received it.",
      inputSchema: {
        type: "object",
        properties: {
          noticeType: { type: "string", enum: Object.keys(NOTICE_TYPES), description: "Which paper the renter received." },
          receivedOn: { type: "string", format: "date", description: "YYYY-MM-DD, from the visitor." },
          yearsInHome: { type: "integer", minimum: 0, maximum: 99 },
        },
        required: ["noticeType", "receivedOn"],
      },
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: (args) => deadlines.fill(args),
    },
    {
      name: "fill_repair_letter",
      title: "Fill the repair letter",
      description: "Fill in the page's repair request letter. Fields you leave out keep what the visitor typed. Nothing is sent: the visitor downloads or copies the letter. Returns the letter text and the repair deadline rule.",
      inputSchema: {
        type: "object",
        properties: {
          issue: { type: "string", enum: Object.keys(REPAIR_ISSUES), description: "The problem." },
          details: { type: "string", maxLength: 600, description: "What the visitor said about it." },
          noticedOn: { type: "string", format: "date", description: "When they first noticed it, YYYY-MM-DD." },
          tenantName: { type: "string", maxLength: 80, description: "Only if the visitor gave it." },
          address: { type: "string", maxLength: 160, description: "Only if the visitor gave it." },
          landlordName: { type: "string", maxLength: 80, description: "Only if the visitor gave it." },
        },
      },
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: (args) => letter.fill(args),
    },
    {
      name: "request_help_callback",
      title: "Request a Tenant Help Desk callback",
      description: "Ask the Wrenford Tenant Help Desk to phone the visitor back (demo: kept in this browser, no one calls). Needs the topic, morning or afternoon, and the name and phone number the visitor gave you; never invent them. The browser asks the visitor to confirm. Returns a reference.",
      inputSchema: {
        type: "object",
        properties: {
          topic: { type: "string", enum: Object.keys(CALLBACK_TOPICS) },
          preferredTime: { type: "string", enum: Object.keys(CALLBACK_TIMES) },
          name: { type: "string", maxLength: 100, description: "As the visitor gave it." },
          phone: { type: "string", maxLength: 30, description: "As the visitor gave it." },
        },
        required: ["topic", "preferredTime", "name", "phone"],
      },
      annotations: { readOnlyHint: false, consequentialHint: true },
      execute: (args) => callback.submit(args),
    },
  ];
  await Promise.all(tools.map((tool) => context.registerTool(tool)));
  return tools.map((t) => t.name);
}
