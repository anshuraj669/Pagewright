// What this shop shares with other agent sites, such as the neighbourhood helper,
// through its action bridge. When another site's assistant calls this shop's network,
// the bridge loads this module in a hidden frame on the shop's origin. It has no page,
// so it shares only the read-only WebMCP tools: the very same definitions the page
// registers, turned into shared reads by webmcp-agentify with availability "bridge".
//
// They return only what the public page shows, from business.json, so every site may
// call them: callerOrigins ["*"]. Booking is never shared: it happens on the shop's page.
import { ModelContextPolyfill } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { agentify } from "../lib/webmcp-agentify/webmcp-agentify.js";
import { checkBusiness } from "../kit/business.js";
import { sharedTools } from "../kit/shared-tools.js";

const PAGE_URL = new URL("../", import.meta.url).href;

export async function registerActions(actions) {
  const response = await fetch(new URL("business.json", PAGE_URL));
  if (!response.ok) throw new Error(`business.json could not be loaded (HTTP ${response.status}).`);
  const business = await response.json();
  const check = checkBusiness(business);
  if (!check.ok) throw new Error(`business.json needs fixing: ${check.errors.map((e) => e.message).join(" ")}`);
  // A context of its own: the frame has no page and must not touch any native WebMCP.
  const context = new ModelContextPolyfill();
  await Promise.all(sharedTools(business, PAGE_URL).map((tool) => context.registerTool(tool)));
  return agentify({ context, availability: "bridge", callerOrigins: ["*"] })(actions);
}
