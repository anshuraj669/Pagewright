# Examples: the Wrenford sites

These two sites were this project's first demo of
[webmcp-agentify](../packages/webmcp-agentify/), before it became Storefront Wright. They are kept
as a second, very different use of the same adapter: a public information page whose
assistant rearranges the page itself, instead of answering in a box.

| Site | What it shows |
| --- | --- |
| `renters-guide/` | **Wrenford Renters' Guide.** Tell it your situation ("I got a pay-or-quit notice on Monday") and the page moves the section that matters to the top with a "Why this is here" note, hides what doesn't apply, switches to authored plain words, and fills in a deadline calculator whose date is worked out by code. Undo and "Show the full guide" are always there. Also hosts **Agentify Studio** (`studio.html`). |
| `library/` | **Wrenford Public Library**, on a second origin. Its assistant asks the guide's network after a consent card, and gets back the key rules and a link that opens the guide already arranged for the visitor. It also books free legal clinic places (confirmed by the visitor). |

Wrenford is a made-up city and its housing code is invented: this is a demo, not legal advice.

## Run, test

```shell
npm run build                    # builds everything, these two included (scripts/build.mjs)
npm run serve:example-guide      # http://127.0.0.1:8180/
npm run serve:example-library    # http://localhost:8181/   (a second origin)

npm test                         # includes examples/*/tests
npm run scripted-llm &           # then, with both sites running:
CHROME_PATH=/usr/bin/google-chrome npm run e2e:example
```

`scripts/build.mjs` copies the runtime and the adapter into each site, fills the
`*.tmpl` files with the addresses in `../sites.config.json`, writes `_headers`, and runs
the reference `build_network.mjs`. Everything it writes is listed at the top of the script;
edit the `.tmpl` files, `js/` and `site.js`, not the generated files.
