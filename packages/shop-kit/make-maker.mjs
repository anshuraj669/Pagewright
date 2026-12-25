// Builds the shop form site in sites/shop-maker/: the form page, its preview service
// worker, and a kit/ folder laid out like the repo, so the same modules import each other
// unchanged in the browser:
//   kit/shop-kit/{maker,src,template}/  kit/webmcp-agentify/src/  kit/runtime/
//   kit/agentify-templates/action-bridge.html  kit/examples/corner-cafe.json
// It also writes kit/files.json: every file a shop site copies from the kit, with its
// path in the site. The zip and the preview both use that list, which is the same
// mapping make-shop.mjs uses (a test checks).
//
// Usage: node packages/shop-kit/make-maker.mjs
import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(KIT, "../..");
const OUT = path.join(ROOT, "sites/shop-maker");

/** Every file under a folder, as "/"-separated paths relative to it. */
async function walk(dir, prefix = "") {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await walk(path.join(dir, entry.name), rel));
    else found.push(rel);
  }
  return found.sort();
}

/**
 * The kit files of a shop site: [path in the site, path in the maker site].
 */
export async function kitFiles() {
  const files = [];
  for (const rel of await walk(path.join(KIT, "template"))) files.push([rel, `kit/shop-kit/template/${rel}`]);
  for (const rel of await walk(path.join(ROOT, "packages/webmcp-agentify/src"))) files.push([`lib/webmcp-agentify/${rel}`, `kit/webmcp-agentify/src/${rel}`]);
  for (const rel of await walk(path.join(ROOT, "vendor/agentify-website/runtime"))) files.push([`runtime/${rel}`, `kit/runtime/${rel}`]);
  files.push(["bridge/action-bridge.html", "kit/agentify-templates/action-bridge.html"]);
  return files;
}

function headers() {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self'",
    "worker-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
  return ["/", "/index.html"].flatMap((page) => [page, `  Content-Security-Policy: ${csp}`, "  Referrer-Policy: strict-origin-when-cross-origin", "  X-Content-Type-Options: nosniff", ""]).join("\n");
}

async function build() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(path.join(OUT, "kit/shop-kit"), { recursive: true });
  for (const name of ["index.html", "maker.css", "preview-sw.js"]) await cp(path.join(KIT, "maker", name), path.join(OUT, name));
  await cp(path.join(KIT, "template/favicon.svg"), path.join(OUT, "favicon.svg"));
  for (const name of ["maker", "src", "template"]) await cp(path.join(KIT, name), path.join(OUT, "kit/shop-kit", name), { recursive: true });
  for (const name of ["index.html", "maker.css", "preview-sw.js"]) await rm(path.join(OUT, "kit/shop-kit/maker", name));
  await cp(path.join(ROOT, "packages/webmcp-agentify/src"), path.join(OUT, "kit/webmcp-agentify/src"), { recursive: true });
  await cp(path.join(ROOT, "vendor/agentify-website/runtime"), path.join(OUT, "kit/runtime"), { recursive: true });
  await mkdir(path.join(OUT, "kit/agentify-templates"), { recursive: true });
  await cp(path.join(ROOT, "vendor/agentify-website/templates/bridge/action-bridge.html"), path.join(OUT, "kit/agentify-templates/action-bridge.html"));
  await mkdir(path.join(OUT, "kit/examples"), { recursive: true });
  await cp(path.join(ROOT, "sites/shops/corner-cafe/business.json"), path.join(OUT, "kit/examples/corner-cafe.json"));
  await writeFile(path.join(OUT, "kit/files.json"), `${JSON.stringify({ version: 1, files: await kitFiles() }, null, 1)}\n`);
  await writeFile(path.join(OUT, "_headers"), headers());
  console.log(`✓ ${path.relative(ROOT, OUT)}: the shop form`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build();
