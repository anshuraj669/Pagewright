# Pagewright

**A web page that rearranges itself around you — and the open-source adapter that lets any
WebMCP page join the open agentic web.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/),
conforming to the [MVP Specification, Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

| | |
| --- | --- |
| **Wrenford Renters' Guide** (built with Pagewright) | `sites/renters-guide/` · live: _add URL after deploying_ |
| **Wrenford Public Library** (a second site that calls it) | `sites/library/` · live: _add URL after deploying_ |
| **webmcp-agentify** (the reusable adapter + Pagewright Studio) | `packages/webmcp-agentify/` · Studio: `<guide URL>/studio.html` |
| **Scripted-model e2e harness** (test any agentic site with no API key) | `tools/e2e/` |

## The problem

Public information pages — housing rights, benefits, permits — are written for everyone,
so they are long, and most of each page does not apply to the person reading it, often at
a stressful moment. Chatbots bolted onto such pages answer in a separate box, paraphrase
the rules (sometimes wrongly), and leave the page itself unchanged.

## The idea

**Don't add a chatbot next to the page — let the page itself adapt.** Tell the Wrenford
Renters' Guide "I got a pay-or-quit notice on Monday" and the page:

- moves "You got an eviction notice" to the top with a **"Why this is here"** note,
- hides the landlord-only sections (one click to bring them back),
- switches to **plain words** — an authored plain version, never an AI paraphrase,
- fills in the **deadline calculator** (the date is computed by code, not the model),
- and shows a banner: *what changed, by whom, Undo, Show the full guide, Copy a link to this view.*

Every word on the page is still the guide's own. Rearranging is always undoable; anything
that can't be undone (asking the Tenant Help Desk to call you) asks you first.

It works **without any AI** too: the "I rent my home / I rent out a home" buttons use the
same deterministic planner. And **other agentic websites can call it**: the library's
assistant asks the guide's network (after a consent card), and gets back the key rules
plus a link that opens the guide **already arranged** for that visitor.

Wrenford is a made-up city and its housing code is invented — this is a demo, not legal advice.

## The building block: webmcp-agentify

The page's abilities are written **once**, as standard
[WebMCP](https://github.com/webmachinelearning/webmcp) tools
(`document.modelContext.registerTool()`), the API Chrome is shipping for browser agents.
`webmcp-agentify` turns them into open agentic web site actions:

```js
// site-actions.js — the whole file
import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
import "./js/app.js";                  // registers the page's WebMCP tools
export const registerActions = agentify();
```

- WebMCP annotations become spec effects: `readOnlyHint` → **read**, `consequentialHint`
  → **irreversible** (visitor confirms), otherwise **write**; no hints → irreversible (fail safe).
- Full JSON Schema is converted to the runtime's checked subset, with every change reported.
- Results (strings, JSON, MCP content, errors) are normalized; a thrown error becomes the
  spec's **unknown outcome**; the runtime's `AbortSignal` reaches the tool.
- A polyfill gives every browser `document.modelContext`; Chrome's native one is used when present.
- The same tool definitions are shared with other sites through the action bridge
  (`agentify({availability: "bridge"})` — reads only, never writes).
- **Pagewright Studio** (`studio.html`) shows each tool's conversion, checks the published
  manifest for drift, lets you try a tool live, and generates the manifest / HOCON /
  `site-actions.js` for a new site.

So a site gets **two kinds of agents for one set of tools**: the browser's built-in WebMCP
agent, and its own published, portable agent network that other sites can call. See
[`packages/webmcp-agentify/README.md`](packages/webmcp-agentify/README.md).

## How it meets the specification

| Requirement | Where |
| --- | --- |
| Public conforming `.json` agent network | `wrenford_renters_guide.network.json` (Neuro SAN HOCON data model, built from `.hocon` with the reference parser) and `agent-manifest.json`, served with `Access-Control-Allow-Origin: *` (`_headers`) |
| Runtime that runs it in the browser | `runtime/` — the reference agentify-website runtime (nsDeploy-based), unmodified |
| Interface to interact | the chat beside the page, **and** the page itself (persona buttons, calculator, letter, callback) |
| Interface to configure LLM and keys (BYOK) | ⚙ AI model settings in the chat: Otari (default), OpenRouter, OpenAI, any OpenAI-compatible router; Connect with Otari / OpenRouter |
| Interacts with the website | 10 WebMCP tools → `website_*` actions: read the page, rearrange it, undo/reset, calculate and show deadlines, fill the repair letter, request a callback (irreversible, confirmed) |
| Calls / is called by other agentic websites | the library calls the guide (`allowed_peers`, `link_labels`, consent card); the guide can ask the library about clinic sessions; both share reads through their action bridges with any site |
| §3.1 validate, bound, report outcomes | the runtime's validator and limits; tools refuse with `{ok:false, reason}` and change nothing; throws → unknown outcome |
| §4 credential handling | key stays in the browser, sent only to the chosen router — verified by `tools/e2e`: 37 requests to the partner's origin, 0 carried the key |
| §5 consent before contact | verified by `tools/e2e`: 0 requests to the partner before the visitor pressed Allow |

## Run it locally

Needs Node.js 22+. No install needed to build and run.

```shell
npm run build              # copies runtime + adapter into each site, builds and checks both networks
npm run serve:guide        # http://127.0.0.1:8180/
npm run serve:library      # http://localhost:8181/   (a second origin)
```

Open the guide, expand **⚙ AI model settings**, and paste an [Otari](https://otari.ai) key
(the default router; `alibaba/qwen3.8-flash`) or use **Connect with Otari / OpenRouter**.
Use a key with a low spending limit; on localhost the runtime also keeps it in a cookie.
Afterwards select **Delete setup** and close the tab.

Try: *"I rent, and I got a pay or quit notice on Monday. It's confusing."* ·
*"I'm a landlord and my tenant says the heating is broken."* · on the library:
*"My landlord gave me a pay or quit notice. Can you help?"*

## Test

```shell
npm test                   # 23 tests: adapter, rules, tools, bridges, published networks (real runtime)
npm run check              # the reference build_network.mjs checks, without writing
node vendor/agentify-website/scripts/check_partner.mjs http://127.0.0.1:8180/wrenford_renters_guide --origin http://localhost:8181

# full browser run with a scripted model as the visitor's provider (no API key):
npm install                # playwright-core (dev only)
npm run scripted-llm &     # OpenAI-compatible scripted model on :8297
CHROME_PATH=/usr/bin/google-chrome npm run e2e
```

## Deploy (two origins, free)

Each site must be its own origin so the cross-site flow is real. Cloudflare Pages works
well (HTTPS, honours the generated `_headers` for CORS and CSP):

1. Create two Pages projects, e.g. `pagewright-guide` and `pagewright-library`.
2. Put their addresses in `sites.config.json` → `public`.
3. `npm run build:public`
4. Deploy each folder: `npx wrangler pages deploy sites/renters-guide --project-name pagewright-guide`
   and `npx wrangler pages deploy sites/library --project-name pagewright-library`
   (or upload the folders in the dashboard).
5. Check: `node vendor/agentify-website/scripts/check_partner.mjs https://<guide>/wrenford_renters_guide --origin https://<library>`
6. Optional: list both sites in the challenge repo's
   [`docs/agentic_websites.md`](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md) by pull request.

Any static HTTPS host works if it sends the headers in each site's `_headers` file.

## Layout

```
packages/webmcp-agentify/   the adapter (polyfill, converter, codegen), Studio, tests
sites/renters-guide/        the Pagewright page: js/ (data, planner, deadlines, layout engine,
                            widgets, WebMCP tools), *.hocon.tmpl, agent-manifest.tmpl.json,
                            bridge/bridge-actions.js, site.js, tests/
sites/library/              the second site, built the same way
scripts/build.mjs           sync + template fill + _headers + reference build/check
tools/e2e/                  scripted OpenAI-compatible model + Playwright end-to-end check
vendor/agentify-website/    the challenge's reference skill and runtime, unmodified (Apache-2.0)
```

Generated by the build (do not edit): each site's `runtime/`, `lib/`, `studio.html`,
`*.network.json`, `*.hocon`, `agent-manifest.json`, `agent-mcp.json`, `.well-known/`,
`bridge/action-bridge.html`, `bridge/agent-manifest.json`, `js/site-config.js`, `_headers`.

## Limits

- The runtime runs `write` actions without a dialog (a known gap of the reference runtime);
  this project only makes a tool a write if its change is visible and undoable on the page.
- A native WebMCP `getTools()` fills in default annotations, so the adapter cannot detect an
  unannotated native tool; annotate every tool.
- WebMCP is experimental; the polyfill follows Chrome's documentation as of November 2026.
- Callbacks and clinic bookings are demos kept in the browser's storage.

## License

Apache-2.0. `vendor/agentify-website/` is the challenge repository's skill and runtime
(Apache-2.0, nsDeploy runtime notice in `runtime/LICENSE.txt`).
