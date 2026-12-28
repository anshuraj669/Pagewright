// What this page shares with other agent sites through its action bridge: its five reads
// (find_shops, get_shop_details, check_opening, search_offerings, get_answers), the very
// same definitions the page registers. They only read the public shops-index.json, so
// every site may call them: callerOrigins ["*"]. The writes (show_on_page, open_shop,
// prepare_booking) are never shared: they change this page.
import { ModelContextPolyfill } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { agentify } from "../lib/webmcp-agentify/webmcp-agentify.js";
import { readTools } from "../js/helper-tools.js";

export async function registerActions(actions) {
  const response = await fetch(new URL("../shops-index.json", import.meta.url));
  if (!response.ok) throw new Error(`shops-index.json could not be loaded (HTTP ${response.status}).`);
  const index = await response.json();
  // A context of its own: the frame has no page and must not touch any native WebMCP.
  const context = new ModelContextPolyfill();
  await Promise.all(readTools(index).map((tool) => context.registerTool(tool)));
  return agentify({ context, availability: "bridge", callerOrigins: ["*"] })(actions);
}
