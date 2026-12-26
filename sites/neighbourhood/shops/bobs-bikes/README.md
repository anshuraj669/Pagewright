# Bob's Bikes: a shop that is broken on purpose

This folder is a test site, not a demo shop. The neighbourhood's join check must refuse
it, and every mistake below is one a real owner could make by editing files by hand.
It lives outside `sites/shops/` so `npm run build` does not try to build it.

Serve it with `npm run serve:broken` (http://127.0.0.1:8199).

## Mistakes in business.json

Each one gets a message from `checkBusiness()`, the same check the form and the shop page use:

| Field | Mistake |
| --- | --- |
| `kind` | "bike shop" is not one of the kinds |
| `area` | missing |
| `timezone` | "Millbrook" is not a time zone |
| `hours.monday` | "monday" instead of "mon", and "9am-6pm" instead of a list of times |
| `offerings[0].price` | "£8" is text, not a number |
| `currency` | missing, though an item has a price |
| `contact` | no email, phone or WhatsApp |

## Mistakes in the agent files

The join check (`packages/neighbourhood/join.js`) runs `check_partner.mjs`'s checks on the
shop's network, with the headers its own `_headers` file gives, as a static host would
send them. It reports four errors, so the helper never calls this network:

- No `_headers` file, so the manifest and the network file go out without CORS, and
  other sites' browsers cannot read them. (`serve_site.mjs` adds CORS itself, so
  `check_partner.mjs` run against `npm run serve:broken` does not show these two.)
- `bobs_bikes.network.json`: the front agent lists the tool `repair_desk`, which the
  network does not define. The runtime refuses the whole network.
- `agent-manifest.json`: it has `actions` but no `actions.bridge`, so another site's
  assistant would wait 10 seconds, ask for a popup, and never run.

The tests in `packages/shop-kit/test/demo-shops.test.mjs` check that these mistakes stay.
