// The page's WebMCP tools become this site's agent actions. That is the whole file.
// agent-manifest.json names it in "actions.module"; the runtime calls registerActions.
// Effects come from each tool's WebMCP annotations: readOnlyHint -> read,
// consequentialHint -> irreversible (the visitor confirms), otherwise write.
import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
// Load the page script first, by the same URL the page uses, so its tools are registered.
import "./js/app.js";

export const registerActions = agentify();
