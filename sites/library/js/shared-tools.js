// The library's read-only WebMCP tools: the page registers them, and the bridge shares
// the same definitions with every other agent site (they show only public information).

import { LIBRARY, TOPICS, upcoming } from "./library-data.js";
import { SITE_CONFIG } from "./site-config.js";

export function sharedTools(pageUrl) {
  return [
    {
      name: "get_library_info",
      title: "Library information",
      description: "Read the Wrenford Public Library's address, phone, opening hours and free services (legal clinic, printing, computers, form help), with links to its page and its partner sites. Changes nothing.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => ({ ...LIBRARY, page: pageUrl, partner_sites: SITE_CONFIG.peers["renters-guide"] ? { "Wrenford Renters' Guide": SITE_CONFIG.peers["renters-guide"].url } : {} }),
    },
    {
      name: "find_events",
      title: "Find events",
      description: "List the library's upcoming sessions for the next weeks, optionally only those that help with a topic, such as the free legal clinic for housing. Each has a date, time, room, whether it needs booking, and its session id. Changes nothing.",
      inputSchema: {
        type: "object",
        properties: {
          topic: { type: "string", enum: TOPICS, description: "Only sessions that help with this topic." },
          weeks: { type: "integer", minimum: 1, maximum: 8, description: "How many weeks ahead (default 3)." },
        },
      },
      annotations: { readOnlyHint: true },
      execute: ({ topic = "", weeks = 3 }) => ({ sessions: upcoming({ topic, weeks }), booking_page: `${pageUrl}#events` }),
    },
  ];
}
