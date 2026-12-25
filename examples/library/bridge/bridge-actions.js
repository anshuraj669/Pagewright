// Shares the library's public, read-only WebMCP tools (opening hours, services, events)
// with every agent site, through its action bridge. Bookings stay on this site's page.
import { ModelContextPolyfill } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { agentify } from "../lib/webmcp-agentify/webmcp-agentify.js";
import { sharedTools } from "../js/shared-tools.js";

const PAGE_URL = new URL("../", import.meta.url).href;

export async function registerActions(actions) {
  const context = new ModelContextPolyfill();
  await Promise.all(sharedTools(PAGE_URL).map((tool) => context.registerTool(tool)));
  return agentify({ context, availability: "bridge", callerOrigins: ["*"] })(actions);
}
