# Shop Kit

**Every local shop on one page: what's open, what each one offers and how to book, with
an assistant that answers from the owners' own details. Shop owners add themselves with
one form.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/),
conforming to the [MVP Specification, Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

**Live:** https://shopkit-millbrook.pages.dev, one site, one page.

| | |
| --- | --- |
| **The Millbrook page**: find a shop, open its details, book, or add your own shop | `sites/neighbourhood/` |
| **webmcp-agentify**: the reusable WebMCP → open agentic web adapter, and Agentify Studio | `packages/webmcp-agentify/` |
| **Scripted-model e2e harness**: test any agentic site with no API key | `tools/e2e/` |

Millbrook and its shops are made up. Every name, address and number in the demo is fictional.

## The problem

Most small shops have no website worth the name, let alone an assistant. What they have
is facts that change: opening hours, a lunch break, a holiday closure, today's soup, what
a key copy costs. Residents ask the same questions every day: *who's open now?*, *where
can I get a vegan lunch?*, *is a pharmacy open late tonight?* The answers exist, scattered
over a dozen shop doors and social media posts.

## The idea

**One page for the whole neighbourhood, built from each owner's own details.**

- **Find a shop.** The page lists every shop that joined, open ones first. A search box
  in plain words ("vegan lunch", "car key"), quick buttons ("Open now", "Open after 10pm",
  "Vegan", "Step-free", "Can book"…), the kind of shop, and another day and time filter it.
  None of this needs AI. Opening times are worked out by code in the neighbourhood's
  time zone, with lunch breaks, late nights past midnight and holiday closures.
- **Every shop's details open inside its card**, on the same page: about, the week's
  hours, everything it offers with prices, the owner's answers to common questions,
  contact, and a booking form. A booking is a prepared message: it opens in the
  resident's own email or WhatsApp, or gives the number to call. Nothing is sent or stored.
  A shop's link (`?shop=corner-cafe`) opens the page with that shop open.
- **Ask the helper.** The assistant beside the list finds shops with the same code and
  shows the same result on the page, answers about one shop from its owner's details,
  opens its card, and fills in its booking form for the resident to send.
- **Add your shop.** An owner fills in one form on the same page. The preview draws their
  shop exactly as it will appear in the list. "Download business.json" gives the file the
  organiser adds to the site; the form sends nothing anywhere.
- **Joining is checked.** The organiser lists the shop in `neighbourhood.members.json`.
  The build checks each shop's `business.json` with the same checker the form uses. A
  shop that fails is not listed: the page shows it as "waiting to join", with every
  reason, so the owner can fix it.

## What's in the demo

| Shop | What it shows |
| --- | --- |
| **Corner Café** | vegan options, cake orders, booking by email |
| **Corner Keys** | a lunch break, a Christmas break, while-you-wait jobs, booking by WhatsApp |
| **Millbrook Late Pharmacy** | open until midnight, until 2am at weekends; closed Christmas Day; booking by phone; the assistant is told never to give medical advice |
| **Bob's Bikes** | 7 mistakes in its `business.json` (its `README.md` lists them), so the build refuses it |

The three shops' `business.json` files are exactly what the form makes: a test runs each
one through the form and back.

## The open agentic website

The page is an open agentic website (MVP Profile 0.3): it publishes one agent network,
`millbrook_helper`, that runs in the resident's browser on the resident's chosen model and
key. Its abilities are the page's eight WebMCP tools:

| Tool | Effect | What it does |
| --- | --- | --- |
| `find_shops` | read | the filters above, with each shop's matches, status and link |
| `get_shop_details` | read | one shop's hours, closures, contact, booking and FAQ list |
| `check_opening` | read | one shop, now or at a date and time |
| `search_offerings` | read | one shop's items and prices |
| `get_answers` | read | one shop's owner answers |
| `show_on_page` | write | sets the page's filters to match |
| `open_shop` | write | opens a shop's details on the page |
| `prepare_booking` | write | fills in a shop's booking form; sends nothing |

**Other sites can call it.** Its action bridge shares the five reads with any site, so
another site's assistant can ask "what's open in Millbrook?" after its own visitor agrees.
`shops-index.json` and each `shops/<id>/business.json` are public with CORS too, so any
agent can read the shops directly.

## The reusable pieces

- **Shop Kit** (`packages/shop-kit/`): the `business.json` format and its checker,
  `checkBusiness()`, shared by the form, the page and the build; opening hours
  (`hours.js`), search (`search.js`), serverless booking messages (`booking.js`), one
  shop's read tools (`shared-tools.js`) and the form's data model (`draft.js`).
- **webmcp-agentify** (`packages/webmcp-agentify/`): write a page's abilities once, as
  standard [WebMCP](https://github.com/webmachinelearning/webmcp) tools
  (`document.modelContext.registerTool()`), and get both a browser agent's tools and a
  published, callable agent network:

  ```js
  // site-actions.js: the whole file
  import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
  import "./js/helper.js";               // registers the page's WebMCP tools
  export const registerActions = agentify();
  ```

  WebMCP annotations become the spec's effects (`readOnlyHint` → read, `consequentialHint`
  → irreversible, otherwise write; no hints → irreversible, to fail safe). The same
  definitions are shared with other sites through the action bridge, reads only. See
  [`packages/webmcp-agentify/README.md`](packages/webmcp-agentify/README.md).
- **The scripted model** (`tools/e2e/scripted-llm.mjs`): an OpenAI-compatible stand-in
  that follows a fixed script and logs where every key went, so browser tests of agentic
  sites need no API key.
- **Wrenford examples** (`examples/`): the project's first demo of the adapter, a renters'
  guide that rearranges itself around the visitor, and a library site that calls it.

## How it meets the specification

| Requirement | Where |
| --- | --- |
| Public conforming `.json` agent network | `millbrook_helper.network.json` (Neuro SAN HOCON data model, built from `.hocon` with the reference parser) and `agent-manifest.json`, served with `Access-Control-Allow-Origin: *` (`_headers`) |
| Runtime that runs it in the browser | `runtime/`: the reference agentify-website runtime (nsDeploy-based), unmodified |
| Interface to interact | the chat beside the list, **and** the page itself: filters, shop details, booking forms, the "Add your shop" form |
| Interface to configure LLM and keys (BYOK) | ⚙ AI model settings in the chat: Otari (default, `alibaba/qwen3.8-flash`), OpenRouter, OpenAI, any OpenAI-compatible router |
| Interacts with the website | the eight WebMCP tools above, as `website_*` actions |
| Is called by other agentic websites | the action bridge shares the five reads with any site (`callerOrigins: ["*"]`); the calling site's runtime asks its visitor first |
| §3.1 validate, bound, report outcomes | the runtime's validator and limits; tools refuse with `{ok:false, reason}` and change nothing |
| §4 credential handling | the key stays in the browser and goes only to the chosen router. Verified in the browser test: no request carried it anywhere else, and the page contacted no other site |

Everything lives on one site by design, so the page's assistant calls no other site and
needs no consent cards: nothing it does leaves the page except the model call the resident
set up.

## Run it locally

Needs Node.js 22+. Nothing to install to build and run.

```shell
npm run build               # the neighbourhood site (join check included) and the examples
npm run serve               # http://localhost:8200/
```

The page, its filters, shop details, bookings and the form all work without an AI key.
For the assistant, expand **⚙ AI model settings** and paste an [Otari](https://otari.ai)
key, or use **Connect with Otari / OpenRouter**. Use a key with a low spending limit; on
localhost the runtime also keeps it in a cookie. Afterwards select **Delete setup** and
close the tab.

Try: *"Where can I get a vegan lunch that's open now?"* · *"Is there a pharmacy open late
tonight?"* · *"Book a table for 2 at Corner Café on Saturday at 11:00 for Ana"*

`?now=2027-01-02T11:00:00Z` fixes the page's clock, for demos and tests.

## Test

```shell
npm test                    # 61 tests, run against the real runtime
npm run check               # the reference build_network.mjs checks and the join check, without writing
```

Browser tests (no API key: the scripted model stands in for the resident's provider):

```shell
npm install                 # playwright-core (dev only)
npm run serve &             # the site on :8200
npm run scripted-llm &      # OpenAI-compatible scripted model on :8297
export CHROME_PATH=/usr/bin/google-chrome
npm run e2e:find            # 35 checks: filters, quick buttons, shop details and booking on the page
npm run e2e:add             # 19 checks: the form, its preview, the downloaded business.json
npm run e2e:assistant       # 18 checks: find, show, book on the page; no other site; the key
```

`SITE_URL=https://shopkit-millbrook.pages.dev/` runs `e2e:find` and `e2e:add` against the
deployed site, under its real Content-Security-Policy. `npm run e2e:example` tests the
Wrenford examples.

## Add a shop

1. The owner fills in "Add your shop" on the page and downloads `business.json`.
2. Save it as `sites/neighbourhood/shops/<web name>/business.json`, and add the web name to
   `shops` in `sites/neighbourhood/neighbourhood.members.json`.
3. `npm run build`. The build lists the shop, or says exactly what is wrong with it.

## Deploy

One Cloudflare Pages project serves the whole site: it is free, uses HTTPS and honours the
generated `_headers`. The demo is deployed this way.

1. Put the site's address in `sites.config.json` → `public` → `neighbourhood`.
2. `npm run build:public`. Shop links in `shops-index.json` are built from that address.
3. `npx wrangler pages deploy sites/neighbourhood --project-name <project> --branch main`,
   or upload the folder in the dashboard.
4. `npm run build` to go back to the local build.

## Layout

```
packages/neighbourhood/     the page (site/: index.html, styles, js/ for the list, details,
                            form and tools, site.js, bridge/), its agent files
                            (agent-files.js), make-neighbourhood.mjs, tests
packages/shop-kit/          business.json, hours, search, booking, one shop's tools, the
                            form's draft model (js/), tests
packages/webmcp-agentify/   the adapter (polyfill, converter, codegen), Agentify Studio, tests
sites/neighbourhood/        the site: neighbourhood.members.json and shops/<id>/business.json
                            are the organiser's and owners'; the rest is built
examples/                   the Wrenford sites (scripts/build.mjs builds them)
tools/e2e/                  the scripted model and the Playwright browser tests
vendor/agentify-website/    the challenge's reference skill and runtime, unmodified (Apache-2.0)
```

Edit `neighbourhood.members.json`, the shops' `business.json` files and the files under
`packages/`. Each build script lists what it generates at its top; never edit generated files.

## Limits

- The runtime runs `write` actions without a dialog, a known gap of the reference runtime.
  Here the writes only change what the page shows and fill in a form, and the resident sees both.
- A booking is a prepared message, not a reservation: the shop replies to confirm it.
- Opening times assume one time zone per neighbourhood; the build refuses a shop in another one.
- Joining is by the organiser: the form gives the owner a file to send, not a live listing.
- The browser tests use a scripted model, so they prove the wiring and key handling, not
  how well a given real model follows the instructions.
- WebMCP is experimental; the polyfill follows Chrome's documentation as of November 2026.

## License

Apache-2.0 (`LICENSE`, `NOTICE`). `vendor/agentify-website/` is the challenge repository's
skill and runtime (Apache-2.0, nsDeploy runtime notice in `runtime/LICENSE.txt`).
