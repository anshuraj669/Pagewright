# Vendored code

`agentify-website/` is an unmodified copy of the `skills/agentify-website` folder from
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
(downloaded 2026-12-08). Its `runtime/` is a patched copy of the nsdeploy browser runtime
(Apache 2.0, see `agentify-website/runtime/LICENSE.txt`). The repository license is in
`agentify-website/REPO-LICENSE`.

This project uses it unchanged: `scripts/sync.mjs` copies `runtime/` into each site, and
`build_network.mjs`, `serve_site.mjs` and `check_partner.mjs` build, serve and check them.
