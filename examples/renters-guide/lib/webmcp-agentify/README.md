# webmcp-agentify

**Turn a page's WebMCP tools into an open agentic website.**

[WebMCP](https://github.com/webmachinelearning/webmcp) lets a page describe what it can do
as tools (`document.modelContext.registerTool()`), so a browser's built-in agent can use
them. The [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web) lets a site
publish its own agent network, run it in the visitor's browser on the visitor's chosen
model, and let other sites' agents call it.

`webmcp-agentify` connects the two. You write your page's abilities once, as standard
WebMCP tools, and you get both:

- a browser's built-in agent (Chrome's native WebMCP) can call them, and
- your site's published agent network (MVP Profile 0.3 runtime) can call them as site
  actions, with the spec's confirmation, validation and outcome rules.

```js
// site-actions.js: named by agent-manifest.json -> actions.module
import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
import "./js/app.js";            // the script that registers your WebMCP tools

export const registerActions = agentify();
```

No build step, no dependencies, about 600 lines of plain ES modules.

## What it does

| WebMCP | Open agentic web site action |
| --- | --- |
| `annotations.consequentialHint: true` | `effect: "irreversible"`: the runtime asks the visitor to confirm before it runs |
| `annotations.readOnlyHint: true` | `effect: "read"` |
| anything else | `effect: "write"` (runs at once; must be undoable on the page). `agentify({confirmWrites: true})` makes writes ask too |
| no annotations at all (polyfill) | `effect: "irreversible"`, to fail safe |
| `annotations.untrustedContentHint` | the result is wrapped as `{untrusted_content: true, data}` and the description warns the model |
| `annotations.debugging` | not offered to agents |
| `inputSchema` (full JSON Schema) | converted to the runtime's checked subset: `const` and `oneOf` of constants become `enum` (with labels), `["string","null"]` becomes `"string"`, integer `exclusiveMinimum` becomes `minimum`, unsupported formats move into the description, objects are closed. Every change is reported; a schema with no safe equivalent (mixed `anyOf`, untyped values) is not offered |
| `execute(input, {signal})` | called through the public `executeTool()` with the runtime's `AbortSignal` (timeouts and cancellations reach your tool) |
| return value: string, JSON string, object, MCP `{content, structuredContent, isError}`, `null` (navigation), `undefined` | normalized to JSON data; `isError` becomes `{ok: false, reason}`, which the runtime reports as a refusal with nothing changed |
| a thrown error | rethrown, so the runtime reports the outcome as **unknown** and the agent must not retry (spec §3.1) |
| `waitForToolsUntil(promise)` | awaited (max 10 s) before tools are read |

It only uses the public WebMCP API (`getTools`, `executeTool`), so it works the same with
Chrome's native `document.modelContext` and with the included polyfill.

## Files

| File | |
| --- | --- |
| `webmcp-polyfill.js` | `document.modelContext` for browsers without WebMCP: `registerTool(tool, {signal})`, `getTools()`, `executeTool()`, `waitForToolsUntil()`, `toolchange`; plus the older `provideContext`/`unregisterTool` and `navigator.modelContext` alias |
| `webmcp-agentify.js` | `agentify(options)` → `registerActions`; `convertTools`, `effectFor`, `normalizeResult` |
| `schema.js` | `toActionSchema(schema)` → `{schema, notes, errors}` |
| `codegen.js` | `manifestFor`, `actionsBlock`, `hoconFor`, `linksFor`, `checkManifest`: the files a new site needs, and a drift check |
| `studio/` | **Pagewright Studio**: a page that inspects a site's WebMCP tools, shows each conversion, checks the published manifest, generates the files and lets you try a tool live |

## Options

```js
agentify({
  include: ["get_menu", "add_to_cart"],   // only these tools
  exclude: ["debug_dump"],                // never these
  effects: { place_order: "irreversible" },// fix an effect by name
  confirmWrites: true,                    // every write asks the visitor first
  unannotated: "irreversible",            // polyfilled tools with no hints (default)
  timeoutMs: 30000,                       // per-call limit the runtime enforces
  availability: "bridge",                 // share READ tools with other agent sites
  callerOrigins: ["*"],                   //   ... and which sites may call them
});
```

### Sharing reads with other agent sites

Another site's assistant can run your network in its visitor's browser, but it never
gets your page's actions. It gets only reads you share through your action bridge
(`bridge/bridge-actions.js`). Share the same tool definitions:

```js
import { ModelContextPolyfill } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { agentify } from "../lib/webmcp-agentify/webmcp-agentify.js";
import { sharedTools } from "../js/shared-tools.js";

export async function registerActions(actions) {
  const context = new ModelContextPolyfill();          // the bridge frame has no page
  await Promise.all(sharedTools(PAGE_URL).map((t) => context.registerTool(t)));
  return agentify({ context, availability: "bridge", callerOrigins: ["*"] })(actions);
}
```

Writes are never shared this way (`availability: "bridge"` skips them).

## Limits

- A native `getTools()` always returns annotations with defaults filled in, so the
  adapter cannot tell "not annotated" from "annotated false" there: such tools become
  `write`. Annotate every tool, or use `effects` / `confirmWrites`.
- Write actions run without a dialog in the reference runtime. Only make a tool a write if
  the visitor can see and undo the change on the page.
- WebMCP is an experimental API and may change; the polyfill follows Chrome's
  documentation as of November 2026.

## Tests

`node --test "packages/webmcp-agentify/test/*.test.mjs"` runs the adapter against the
reference runtime's own `ActionRegistry`, schema validator and network validator.

License: Apache-2.0.
