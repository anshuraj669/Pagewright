# Storefront Wright

**Like WordPress, but for the shops on your street: an owner creates an account, picks the template made for their kind of shop and makes it their own, fills in what customers ask about and presses Publish. Their shop gets its own website, live at once, with its own AI assistant that answers from the owner's words, and a place in the neighbourhood's directory.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/),
conforming to the [MVP Specification, Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

**Live:** https://shopkit-millbrook.pages.dev

| | |
| --- | --- |
| **The directory**: find a shop near you, see what's open, book, or create your shop's website | `/` |
| **Each shop's own website**, in its owner's design, with its own assistant | `/s/<shop>/`, such as `/s/corner-cafe/` |
| **The owners' dashboard**: sign up, design, edit, preview, publish | `/dashboard/` |
| **webmcp-agentify**: the reusable WebMCP → open agentic web adapter | `packages/webmcp-agentify/` |
| **Scripted-model e2e harness**: test any agentic site with no API key | `tools/e2e/` |

The three built-in shops are made up and marked "Demo". Every name, address and number in them is fictional. (The live address still has the project's first name, Millbrook, in it.)

## The problem

Most small shops have no website worth the name, let alone an assistant. What they have
is facts that change: opening hours, a lunch break, a holiday closure, today's soup, what
a key copy costs. Building a website means paying someone, or wrestling a general-purpose
site builder that knows nothing about opening hours or bookings. Residents meanwhile ask
the same questions every day: *who's open now?*, *where can I get a vegan lunch?*, *is a
pharmacy open late tonight?*

## The idea

**A website platform made for local shops, where every site is an open agentic website.**

- **Create your website.** In the dashboard an owner signs up with the shop's name, an
  email and a password, then:
  - **picks a template**. Each kind of shop has its own, with its own layout, fonts, colours
    and order of sections: Market (cafés), Bistro (restaurants), Boutique (shops), Workshop
    (repairs), Clinic (health), Salon (hair and beauty), Studio (services) and Classic
    (anything else). Choosing the kind of shop picks its template until the owner picks
    another; any template works for any shop;
  - **makes it their own**: two colours, the fonts, the top of the page (text on the left,
    centred, text with a details card, or a colour banner), how offerings are shown (cards,
    a menu list, a price table or picture tiles), the corners, and the order of the
    sections, hiding the ones they don't need. Only choices that differ from the template
    are saved in `business.json` (`theme`), and `checkBusiness()` checks every one;
  - **fills in the shop**: about, opening hours with breaks, late nights and closures, what
    it offers with prices and tags, answers to common questions, contact, and bookings;
  - **watches the preview**, the real website with the draft's details, in a desktop or
    phone frame. The draft is saved to the account as they type, and every field is
    checked with the same `checkBusiness()` the server uses;
  - **presses Publish.** The website goes live at `/s/<web name>/` straight away. Publishing
    again updates it; "Take my website offline" removes it.
- **Each shop's website** shows the opening status worked out in the shop's own time zone,
  the menu or price list with its own search and tag filters, the week's hours with today
  highlighted, how to visit, a booking form, and the owner's answers, all with scroll
  animations in the chosen design. A booking is a prepared message: it opens in the
  visitor's own email or WhatsApp, or gives the number to call. Nothing is sent or stored.
- **Each website has its own assistant.** Publishing makes the shop's own agent network,
  manifest and discovery files from its details. Visitors ask it about hours, prices and
  questions, and it fills in the website's booking form for them to send.
- **The directory shows the shops near the visitor.** The page asks the browser for the
  visitor's location, then lists the published shops within 25 km, nearest first with their
  distance, and the built-in demo shops below them. Without a location it lists every shop.
  The position stays in the browser's memory: it is never saved or sent, and the assistant
  is told distances only. Owners set their shop's position in the dashboard with "Use my
  current location" or by typing it; no address is sent to a lookup service. Each shop's
  opening is worked out in its own time zone. It has a plain-words search, quick filters ("Open
  now", "Open after 10pm", "Vegan", "Step-free", "Can book"…), kinds of shop and another day
  and time, plus an assistant that searches all shops and books on the page. Each shop links
  to its website.

## What's in the demo

| Shop | Template | What it shows |
| --- | --- | --- |
| **Corner Café** (`/s/corner-cafe/`) | Market | vegan options, cake orders, booking by email |
| **Corner Keys** (`/s/corner-keys/`) | Workshop | a lunch break, a Christmas break, while-you-wait jobs, booking by WhatsApp |
| **Late Pharmacy** (`/s/late-pharmacy/`) | Clinic | open until midnight, until 2am at weekends; booking by phone; its assistant never gives medical advice |
| **Bob's Bikes** | | 7 mistakes in its `business.json`, so the directory shows it as "waiting to join", with every reason |

Create an account in the dashboard to make a fourth, in any of the eight templates.

## The open agentic websites

Every site here is an open agentic website (MVP Profile 0.3), running in the visitor's
browser. The site pays for the model by default (spec §4, "Default inference"), so anyone
can chat with no key; a visitor who adds their own key uses it instead.

**Each shop website** publishes its own network, `<web_name>` (such as `corner_cafe`),
with the page's WebMCP tools:

| Tool | Effect | What it does |
| --- | --- | --- |
| `get_shop_info` | read | name, kind, address, contact, today's status and local time, the page link |
| `check_opening` | read | open now, or at a date and time |
| `search_offerings` | read | items and prices, by words or tag |
| `get_answers` | read | the owner's answers to a question |
| `prepare_booking` | write | fills in the website's booking form; sends nothing (shops that take bookings) |

The server makes the shop's `agent-manifest.json`, `<network>.network.json` (parsed from
its HOCON with the reference runtime's parser), `links.json`, `agent-mcp.json`, the
`.well-known` discovery files and the bridge manifest from its published details. A test
runs the reference `build_network.mjs` on the demo shops and checks it accepts them and
writes byte-for-byte the files the server serves. Owner text only ever goes into JSON
values, never into the network's structure. Each website's action bridge shares the four
reads with any other site.

**The directory** publishes `local_shops_helper`, with eight tools: `find_shops`,
`get_shop_details`, `check_opening`, `search_offerings`, `get_answers` (reads, shared
with other sites through its bridge), and `show_on_page`, `open_shop`, `prepare_booking`
(writes that change only what the page shows).

## How it works

```
browser ──► /                 the directory (static) ─── GET /api/shops ──┐
        ──► /dashboard/       the owners' editor (static) ── /api/* ──────┤
        ──► /s/<id>/...       a shop's website: one static template,      │
                              plus business.json and agent files made     │
                              by functions/s/ from the published details  │
                                                                           ▼
            Cloudflare Pages Functions (functions/api, functions/s) ──► KV "SHOPKIT"
              user:<email>  salted PBKDF2-SHA-256 password hash, the shop's id
              session:<token> expires after 14 days
              shop:<id>     the dashboard's draft
              pub:<id>      the published business.json
```

- **Accounts and sessions** (`packages/shop-kit/server/auth.js`): passwords are hashed
  with PBKDF2-SHA-256, 100,000 rounds and a random salt per account; a session is a random
  256-bit token in an `HttpOnly; Secure; SameSite=Lax` cookie with the `__Host-` prefix.
  A wrong email and a wrong password get the same message.
- **The API** (`packages/shop-kit/server/api.js`) accepts only JSON from the same site
  (checked by `Origin` and content type), caps request size, and limits sign-ups and log-ins
  per IP address. A draft is always saved under the owner's own web name, and publishing
  runs `checkBusiness()` first.
- **Shop websites** (`packages/shop-kit/server/shop-pages.js`) serve the template with the
  page's Content-Security-Policy (`script-src 'self'`), the agent files with CORS for other
  agents, and the draft only to its signed-in owner, for the preview.

## The reusable pieces

- **The shop kit** (`packages/shop-kit/`): the `business.json` format and `checkBusiness()`,
  opening hours (`hours.js`), search (`search.js`), serverless booking messages
  (`booking.js`), a shop's read tools (`shared-tools.js`), the editor's data model
  (`draft.js`), the shop website template with its eight templates and design options (`site/`), and the server
  (`server/`).
- **webmcp-agentify** (`packages/webmcp-agentify/`): write a page's abilities once, as
  standard [WebMCP](https://github.com/webmachinelearning/webmcp) tools
  (`document.modelContext.registerTool()`), and get both a browser agent's tools and a
  published, callable agent network:

  ```js
  // site-actions.js: the whole file
  import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
  import "./js/app.js";                  // registers the page's WebMCP tools
  export const registerActions = agentify();
  ```

  WebMCP annotations become the spec's effects (`readOnlyHint` → read, `consequentialHint`
  → irreversible, otherwise write; no hints → irreversible, to fail safe). See
  [`packages/webmcp-agentify/README.md`](packages/webmcp-agentify/README.md).
- **The scripted model** (`tools/e2e/scripted-llm.mjs`): an OpenAI-compatible stand-in
  that follows a fixed script and logs where every key went, so browser tests of agentic
  sites need no API key.
- **Wrenford examples** (`examples/`): the project's first demo of the adapter.

## How it meets the specification

| Requirement | Where |
| --- | --- |
| Public conforming `.json` agent network | each shop's `/s/<id>/<network>.network.json` and `agent-manifest.json`, and the directory's `local_shops_helper.network.json`; Neuro SAN HOCON data model, parsed by the reference parser; served with `Access-Control-Allow-Origin: *` |
| Runtime that runs it in the browser | `runtime/`: the reference agentify-website runtime (nsDeploy-based), unmodified |
| Interface to interact | the chat on every website and on the directory, **and** the pages themselves |
| Interface to configure LLM and keys (BYOK) | ⚙ AI model settings in each chat: by default the site's own model (`google/gemini-3.5-flash-lite`, paid for by the site, no key needed); or the visitor's key with Otari, OpenRouter, OpenAI or any OpenAI-compatible router |
| Default inference (§4) | `/api/llm/v1` (`packages/shop-kit/server/llm-proxy.js`): adds the site's key from a server secret, only for the site's own pages and its one model, with `max_tokens` and a daily limit per visitor. The manifests say `publisher_funded: true`, with `byok_router` at Otari |
| Interacts with the website | the WebMCP tools above, as `website_*` actions |
| Is called by other agentic websites | every site's action bridge shares its reads with any site (`callerOrigins: ["*"]`); the calling site's runtime asks its visitor first |
| §3.1 validate, bound, report outcomes | the runtime's validator and limits; tools refuse with `{ok:false, reason}` and change nothing |
| §4 credential handling | the visitor's key stays in the browser and goes only to the chosen router, never to the site's route. Verified in the browser tests for the directory and a shop website: no request carried it anywhere else, and no other site was contacted. With no key, the browser sends none and the site's key reaches the provider (`e2e:free-model`) |

## Run it locally

Needs Node.js 22+.

```shell
npm install                 # wrangler (the local Cloudflare server) and playwright-core
npm run build               # the directory, the dashboard, the shop template, the examples
npm run serve               # http://localhost:8200/, with the API and local KV storage
```

Open http://localhost:8200/dashboard/ to create a shop's website. Local accounts and shops
are kept in `.wrangler/` (ignored by git); `npm run serve` turns off the sign-up and log-in
rate limits so the tests can sign up many times. `npm run serve:static` serves the
directory without the server: the built-in shops still work, without the dashboard.

Every page works without an AI key, and so does the chat on the live site, which pays for
the model. Locally, `npm run serve` points the site's model route at the scripted test
model (`npm run scripted-llm`). To chat with a real model locally, expand **⚙ AI model
settings** (or select **Set up the assistant**) and paste an [Otari](https://otari.ai)
key, or use **Connect with Otari / OpenRouter**. Use a key with a low spending limit.

Try on the directory: *"Where can I get a vegan lunch that's open now?"* · *"Book a table
for 2 at Corner Café on Saturday at 11:00 for Ana"*. On `/s/corner-cafe/`: *"Do you have
anything vegan?"*

`?now=2027-01-02T11:00:00Z` fixes the directory's clock, for demos and tests.

## Test

```shell
npm test                    # 204 tests: the kit, the server (in-memory KV), the agent files
                            # against build_network.mjs, the directory, the adapter
npm run check               # the reference build_network.mjs checks, without writing
```

Browser tests (no API key: the scripted model stands in for the provider):

```shell
npm run serve &             # the site and server on :8200
npm run scripted-llm &      # OpenAI-compatible scripted model on :8297
export CHROME_PATH=/usr/bin/google-chrome
npm run e2e:find            # the directory: filters, quick buttons, details and booking
npm run e2e:nearby          # the directory with a location: distances, time zones, refusals
npm run e2e:dashboard       # sign up, design, preview, publish, live site, listed, log in, offline
npm run e2e:assistant       # the directory's assistant: find, show, book; the key
npm run e2e:shop-site       # a shop website and its own assistant: answers, booking; the key
npm run e2e:free-model      # no key saved: both assistants chat on the site's own model route
```

`SITE_URL=https://shopkit-millbrook.pages.dev/` runs every browser test against the
deployed site, under its real Content-Security-Policy. `e2e:dashboard` creates a test
account there and takes its shop offline at the end. For `e2e:assistant` and
`e2e:shop-site`, Chrome blocks the public site from reaching the scripted model on
127.0.0.1; for the test browser only, allow it with
`CHROME_ARGS="--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"`. `npm run e2e:example` tests the
Wrenford examples.

## Deploy

One Cloudflare Pages project serves everything, with Pages Functions and one KV namespace.

1. `npx wrangler kv namespace create SHOPKIT` and note its id.
2. Put the site's address in `sites.config.json` → `public` → `neighbourhood`, and your
   project name and KV id in `wrangler.toml` (it holds the demo's).
3. The site's model key, so visitors can chat without one:
   `npx wrangler pages secret put LLM_API_KEY` and paste a Gemini API key from
   [Google AI Studio](https://aistudio.google.com/apikey). The hard cap is at the provider:
   the free tier's limits, or a spending limit on a paid key. Optional variables:
   `LLM_UPSTREAM` (another OpenAI-compatible provider, with its key) and `LLM_PER_VISITOR`
   (model calls per visitor per day, default 80). Without the secret the chat asks
   visitors for their own key.
4. `npm run build:public`, then `npx wrangler pages deploy --branch main` from the
   repository root (it uploads `sites/neighbourhood/` and `functions/`).
5. `npm run build` to go back to the local build.

## Built-in shops

The demo shops are files: `sites/neighbourhood/shops/<web name>/business.json`, listed in
`neighbourhood.members.json`. The build checks each with `checkBusiness()`, and lists it or
says exactly what is wrong. Their websites are served at `/s/<web name>/` like any other.

## Layout

```
functions/                  Cloudflare Pages Functions: api/ and s/ (one line each)
packages/shop-kit/          js/: business.json, hours, search, booking, tools, the draft model
                            site/: the shop website template and its eight templates
                            server/: accounts, the API, shop websites, agent files; tests
packages/neighbourhood/     site/: the directory, the dashboard (dashboard/), the editor
                            (js/form.js); its agent files; make-neighbourhood.mjs; tests
packages/webmcp-agentify/   the adapter (polyfill, converter, codegen), Agentify Studio, tests
sites/neighbourhood/        the built site: neighbourhood.members.json and shops/ are the
                            organiser's; the rest is built
examples/                   the Wrenford sites (scripts/build.mjs builds them)
tools/e2e/                  the scripted model and the Playwright browser tests
vendor/agentify-website/    the challenge's reference skill and runtime, unmodified (Apache-2.0)
```

## Limits

- **Anyone can create a website**, as on any open platform: there is no moderation, email
  check or password reset yet. Sign-ups (40 an hour) and log-ins are rate-limited per IP
  address. A forgotten password needs the operator, who can delete `user:<email>` in KV.
- Storage is Cloudflare KV. The dashboard saves a draft after a 4-second pause, or when the
  owner leaves the page, and the preview reads unsaved edits straight from the dashboard,
  so an editing session is a few writes. Chat uses no storage. The free plan allows about
  1,000 writes a day.
- The site-paid model's daily limit per visitor is counted in Cloudflare's edge cache, per
  data centre: a brake, not an exact count. The spending limit on the provider key is the
  hard cap.
- KV is eventually consistent: a change can take up to a minute to show everywhere.
- The runtime runs `write` actions without a dialog, a known gap of the reference runtime.
  Here the writes only change what the page shows and fill in a form, and the visitor sees both.
- A booking is a prepared message, not a reservation: the shop replies to confirm it.
- The directory works out times in one time zone, the neighbourhood's.
- The browser tests use a scripted model, so they prove the wiring and key handling, not
  how well a given real model follows the instructions.
- WebMCP is experimental; the polyfill follows Chrome's documentation as of November 2026.

## License

Apache-2.0 (`LICENSE`, `NOTICE`). `vendor/agentify-website/` is the challenge repository's
skill and runtime (Apache-2.0, nsDeploy runtime notice in `runtime/LICENSE.txt`).
