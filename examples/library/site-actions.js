// The library page's WebMCP tools become its agent actions, with webmcp-agentify.
import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
import "./js/app.js";

export const registerActions = agentify();
