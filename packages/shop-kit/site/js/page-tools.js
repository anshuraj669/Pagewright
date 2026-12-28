// Every WebMCP tool of the shop page: the shared reads, plus one that fills in the page's
// booking form. Plain document.modelContext.registerTool() calls, for any WebMCP agent.

import { sharedTools } from "../kit/shared-tools.js";

/**
 * Register the shop page's tools.
 *
 * :param context: document.modelContext (native or polyfilled).
 * :param business: A checked business.
 * :param app: {booking} with booking.prepare(args) -> result.
 * :param pageUrl: The page's address.
 * :param now: Gives the current moment.
 * :return: The registered tool names.
 */
export async function registerPageTools(context, business, app, pageUrl, now = () => new Date()) {
  const tools = sharedTools(business, pageUrl, now);
  if (business.booking) {
    const options = business.booking.options ?? [];
    tools.push({
      name: "prepare_booking",
      title: "Prepare a booking message",
      description: `Fill in ${business.name}'s booking form on this page and prepare the message to the shop by ${business.booking.via}. Nothing is sent: the visitor reads it and sends it from their own app. Use only the date, time and name the visitor gave you; never invent them. Checks the opening hours and refuses times when the shop is closed.`,
      inputSchema: {
        type: "object",
        properties: {
          ...(options.length ? { what: { type: "string", enum: options, description: "What to book." } } : {}),
          date: { type: "string", format: "date", description: "YYYY-MM-DD in the shop's local time." },
          time: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "HH:MM in the shop's local time." },
          ...((business.booking.maxPeople ?? 1) > 1 ? { people: { type: "integer", minimum: 1, maximum: business.booking.maxPeople } } : {}),
          name: { type: "string", maxLength: 80, description: "The name to book under, as the visitor gave it." },
          note: { type: "string", maxLength: 300, description: "Anything the visitor asked to add." },
        },
        required: ["date", "time", "name"],
      },
      annotations: { readOnlyHint: false, consequentialHint: false },
      execute: (args) => app.booking.prepare(args),
    });
  }
  await Promise.all(tools.map((tool) => context.registerTool(tool)));
  return tools.map((t) => t.name);
}
