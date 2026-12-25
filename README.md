# Shop Kit

**A form that turns a small shop's details into an open agentic website, and a
neighbourhood helper whose assistant asks the shops' own assistants, only when you agree.**

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/),
conforming to the [MVP Specification, Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

| | |
| --- | --- |
| **The shop form**: fill it in, watch the preview, download the site | `sites/shop-maker/` · live: _add URL after deploying_ |
| **Three demo shops**, made with the form | `sites/shops/` · live: _add URLs after deploying_ |
| **The Millbrook neighbourhood helper**, which finds and asks the shops | `sites/neighbourhood/` · live: _add URL after deploying_ |
| **A shop that is broken on purpose**, which the join check refuses | `sites/broken-shop/` |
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

**Each shop owns its facts and its own assistant. The neighbourhood only connects them.**

1. **An owner fills in one form** (`sites/shop-maker/`): name, hours, what they offer and
   prices, the questions people ask, how to book. A live preview shows the real site as
   they type. "Download my website" gives a zip that works on any static host, with no
   server, account or database. The form never sends their details anywhere.
2. **The zip is a complete open agentic website**: a shop page, plus a conforming agent
   network and manifest generated from the owner's `business.json`. Its assistant answers
   from the owner's own words: opening times are worked out by code in the shop's time
   zone, never by the model. It can fill in a booking message, but it never sends
   anything: the visitor sends it from their own email, WhatsApp or phone.
3. **The neighbourhood helper** (`sites/neighbourhood/`) lists the shops that joined, with
   filters and quick buttons ("Open now", "Open after 10pm", "Vegan", "Step-free"…) that
   work with no AI at all. Its assistant filters first with the same code, shows the
   result on the page, then asks only the best one to three shops' own assistants. **Each
   shop gets its own consent card**: nothing reaches a shop until the resident presses
   Allow, and a declined shop is never contacted.
4. **Joining is checked.** The organiser adds a shop to one file
   (`neighbourhood.members.json`). The build reads the shop's `business.json` and runs the
   reference `check_partner.mjs` checks on its network, using the headers the shop's own
   `_headers` file gives, as a real host would send them. A shop that fails is not
   listed: the page shows it as "waiting to join", with every reason, so the owner can fix it.

## What's in the demo

| Site | What it shows |
| --- | --- |
| **Corner Café** (`sites/shops/corner-cafe`) | vegan options, cake orders, booking by email |
| **Corner Keys** (`sites/shops/corner-keys`) | a lunch break, a Christmas break, while-you-wait jobs, booking by WhatsApp |
| **Millbrook Late Pharmacy** (`sites/shops/late-pharmacy`) | open until midnight, until 2am at weekends; closed Christmas Day; booking by phone; its assistant is told never to give medical advice |
| **Bob's Bikes** (`sites/broken-shop`) | 7 mistakes in `business.json` and 4 in its agent files (`README.md` lists them), so the helper refuses it |
| **Millbrook helper** (`sites/neighbourhood`) | filters, quick buttons, shareable searches, and an assistant that asks the shops |

The three shops' `business.json` files are exactly what the form makes: a test runs each
one through the form and back.

## The reusable pieces

Everything is open source, and each piece works on its own:

- **Shop Kit template** (`packages/shop-kit/`): `business.json` (one documented format and
  one checker, `checkBusiness()`, shared by the form, the page and the build), the shop
  page, its WebMCP tools and the agent files generated from it.
- **The join check** (`packages/neighbourhood/join.js`): run `check_partner.mjs` against a
  site's folder with the headers its `_headers` file gives, so you find missing CORS
  before you deploy. `serve_site.mjs` adds CORS itself, so it hides that mistake.
- **`shops-index.json`**: a public, CORS-enabled list of every listed shop with its page and
  agent network, so other sites and agents can find them too. The helper's own network
  shares its two read tools with any site.
- **webmcp-agentify** (`packages/webmcp-agentify/`): write a page's abilities once, as
  standard [WebMCP](https://github.com/webmachinelearning/webmcp) tools
  (`document.modelContext.registerTool()`), and get both a browser agent's tools and a
  published, callable agent network. Every site here uses it:

  ```js
  // site-actions.js: the whole file
  import { agentify } from "./lib/webmcp-agentify/webmcp-agentify.js";
  import "./js/app.js";                  // registers the page's WebMCP tools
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
| Public conforming `.json` agent network | each site's `<network>.network.json` (Neuro SAN HOCON data model, built from `.hocon` with the reference parser) and `agent-manifest.json`, served with `Access-Control-Allow-Origin: *` (`_headers`) |
| Runtime that runs it in the browser | `runtime/`: the reference agentify-website runtime (nsDeploy-based), unmodified |
| Interface to interact | the chat beside each page, **and** the page itself: shop search and booking form; the helper's filters |
| Interface to configure LLM and keys (BYOK) | ⚙ AI model settings in the chat: Otari (default, `alibaba/qwen3.8-flash`), OpenRouter, OpenAI, any OpenAI-compatible router |
| Interacts with the website | shops: 4 read tools (shop info, opening, search, answers) and `prepare_booking`, a write that only fills in the page's form; helper: `find_shops`, `get_shop_details`, `show_on_page` |
| Calls / is called by other agentic websites | the helper calls each listed shop (one partner tool per shop, generated `allowed_peers` and `link_labels`, a consent card per origin); every shop and the helper share their reads through their action bridges with any site |
| §3.1 validate, bound, report outcomes | the runtime's validator and limits; tools refuse with `{ok:false, reason}` and change nothing |
| §4 credential handling | the key stays in the browser and goes only to the chosen router. Verified in the browser tests: no request to a shop's origin carried it |
| §5 consent before contact | verified in the browser tests: 0 requests to a shop before Allow, and 0 to a shop whose card was declined |

## Run it locally

Needs Node.js 22+. Nothing to install to build and run.

```shell
npm run build               # every site: shops, form, helper (join check included), examples
npm run serve:maker         # the form        http://127.0.0.1:8191/
npm run serve:helper        # the helper      http://localhost:8200/
npm run serve:cafe          # Corner Café     http://127.0.0.1:8190/
npm run serve:keys          # Corner Keys     http://127.0.0.1:8193/
npm run serve:pharmacy      # the pharmacy    http://127.0.0.1:8194/
npm run serve:broken        # Bob's Bikes     http://127.0.0.1:8199/
```

The helper runs on `localhost` and the shops on `127.0.0.1`, so they are different
origins and the cross-site flow is real. Start the helper and the three shops together to
let the helper's assistant ask them.

The pages, filters and form all work without an AI key. For the assistants, expand
**⚙ AI model settings** and paste an [Otari](https://otari.ai) key, or use **Connect with
Otari / OpenRouter**. Use a key with a low spending limit; on localhost the runtime also
keeps it in a cookie. Afterwards select **Delete setup** and close the tab.

Try on the helper: *"Where can I get a vegan lunch that's open now?"* · *"Is there a
pharmacy open late tonight?"* · *"Who can copy a car key on Saturday morning?"*

The helper's `?now=2027-01-02T11:00:00Z` parameter fixes its clock, for demos and tests.

## Test

```shell
npm test                    # 73 tests, run against the real runtime
npm run check               # the reference build_network.mjs checks and the join check, without writing
```

Browser tests, with the scripted model as the visitor's provider (no API key):

```shell
npm install                 # playwright-core (dev only)
npm run scripted-llm &      # OpenAI-compatible scripted model on :8297
export CHROME_PATH=/usr/bin/google-chrome
npm run e2e:shop            # 9 checks: a shop's assistant answers and fills in a booking, key stays put
npm run e2e:maker           # 17 checks: fill the form, download the zip, serve it, its assistant boots
npm run e2e:helper          # 25 checks: filters, quick buttons, a picked day and time, shared links
npm run e2e:agents          # 22 checks: consent per shop, allow and decline, who is contacted, the key
```

Each test's header says which servers it needs. `npm run e2e:example` tests the Wrenford examples.

## Deploy

Each site must be its own origin, so the consent cards and CORS are real. Cloudflare Pages
works well: it is free, uses HTTPS and honours the generated `_headers`.

1. Create a Pages project for each of: `sites/shops/corner-cafe`, `sites/shops/corner-keys`,
   `sites/shops/late-pharmacy`, `sites/neighbourhood` and `sites/shop-maker`
   (optionally `sites/broken-shop`, to show the refusal on a real host).
2. Put their addresses in `sites.config.json` → `public`.
3. `npm run build:public`. The join check runs again with the public addresses, and the
   helper's partner tools, `allowed_peers` and CSP are rebuilt from them.
4. Deploy each folder, for example
   `npx wrangler pages deploy sites/neighbourhood --project-name <helper project>`,
   or upload the folders in the dashboard.
5. Check each shop as the helper will call it:
   `node vendor/agentify-website/scripts/check_partner.mjs https://<shop>/<network> --origin https://<helper>`
6. Optional: list the sites in the challenge repo's
   [`docs/agentic_websites.md`](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md) by pull request.

A shop made with the form needs no build: its owner uploads the zip as it is.

## Layout

```
packages/shop-kit/          the shop template (template/), the agent files generated from
                            business.json (src/), the form (maker/), make-shop.mjs,
                            make-maker.mjs, tests
packages/neighbourhood/     the helper page (site/), the join check (join.js), its agent files
                            (agent-files.js), make-neighbourhood.mjs, tests
packages/webmcp-agentify/   the adapter (polyfill, converter, codegen), Agentify Studio, tests
sites/shops/<shop>/         one folder per shop: business.json is the owner's, the rest is built
sites/neighbourhood/        neighbourhood.members.json is the organiser's, the rest is built
sites/shop-maker/           the form, built by make-maker.mjs
sites/broken-shop/          hand-written, broken on purpose
examples/                   the Wrenford sites (scripts/build.mjs builds them)
tools/e2e/                  the scripted model and the Playwright browser tests
vendor/agentify-website/    the challenge's reference skill and runtime, unmodified (Apache-2.0)
```

Edit `business.json`, `neighbourhood.members.json` and the files under `packages/`. Each
build script lists what it generates at its top; never edit generated files.

## Limits

- The runtime runs `write` actions without a dialog, a known gap of the reference runtime.
  Here the writes only fill in a form or change the page's filters, and the visitor sees both.
- A booking is a prepared message, not a reservation: the shop replies to confirm it.
- Opening times assume one time zone per neighbourhood; the join check refuses a shop in
  another one.
- The browser tests use a scripted model, so they prove the wiring, consent and key
  handling, not how well a given real model follows the instructions.
- WebMCP is experimental; the polyfill follows Chrome's documentation as of November 2026.

## License

Apache-2.0 (`LICENSE`, `NOTICE`). `vendor/agentify-website/` is the challenge repository's
skill and runtime (Apache-2.0, nsDeploy runtime notice in `runtime/LICENSE.txt`).
