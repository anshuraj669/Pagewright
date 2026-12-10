// What this site shares with other agent sites, through its action bridge.
// When another site's assistant calls the guide's network, the bridge loads this module
// in a hidden frame on this site's origin. It has no page, so it shares only the guide's
// read-only WebMCP tools: the very same tool definitions the page registers, turned into
// shared reads by webmcp-agentify with availability "bridge".
//
// All three return only what the public page shows (the guide's text, the planner and
// the deadline rules), so every site may call them: callerOrigins ["*"].
import { ModelContextPolyfill } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { agentify } from "../lib/webmcp-agentify/webmcp-agentify.js";
import { sharedTools } from "../js/shared-tools.js";

const PAGE_URL = new URL("../", import.meta.url).href;

export async function registerActions(actions) {
  // A context of its own: the frame has no page and must not touch any native WebMCP.
  const context = new ModelContextPolyfill();
  await Promise.all(sharedTools(PAGE_URL).map((tool) => context.registerTool(tool)));
  return agentify({ context, availability: "bridge", callerOrigins: ["*"] })(actions);
}
