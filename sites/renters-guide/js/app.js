// Starts the Wrenford Renters' Guide: renders the Pagewright page, wires its own controls,
// and registers its WebMCP tools. The page works fully without the assistant: the
// persona buttons use the deterministic planner, no AI involved.

import { installWebMCP } from "../lib/webmcp-agentify/webmcp-polyfill.js";
import { Pagewright } from "./pagewright.js";
import { PERSONA_IDS, SITUATION_IDS } from "./planner.js";
import { DeadlineCalculator, HelpCallback, RepairLetter } from "./widgets.js";
import { registerPageTools } from "./page-tools.js";
import { SITE_CONFIG } from "./site-config.js";

const PAGE_URL = new URL("../", import.meta.url).href;

function q(selector) {
  return document.querySelector(selector);
}

const page = new Pagewright(
  { root: q("#guide"), tray: q("#hidden-tray"), banner: q("#adapt-banner"), toc: q("#toc") },
  { pageUrl: PAGE_URL, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches, onChange: syncControls },
);
page.render();

const deadlines = new DeadlineCalculator(page.widgetMount("deadlines"));
const letter = new RepairLetter(page.widgetMount("repair-letter"));
const callback = new HelpCallback(page.widgetMount("callback"));
deadlines.render();
letter.render();
callback.render(async (args) => {
  // A person pressing the form's own button is their confirmation.
  const result = callback.submit(args);
  if (!result.ok) callback.paintError(result.reason);
});

/** The page object the assistant mount (site.js) and the tests use. */
export const App = { page, deadlines, letter, callback, pageUrl: PAGE_URL };

// --- the page's own controls -------------------------------------------------

let chosenPersona = "everyone";

function syncControls(state) {
  const persona = state.adapted_for?.persona || "everyone";
  for (const button of document.querySelectorAll("[data-persona]")) {
    button.setAttribute("aria-pressed", String(button.dataset.persona === persona && !!state.adapted_for));
  }
  const situation = q("#situation");
  if (situation && state.adapted_for) situation.value = state.adapted_for.situation || "";
  const plain = q("#plain-toggle");
  if (plain) plain.checked = state.sections.every((s) => s.words === "plain");
  const share = q("#share-link");
  if (share) share.href = state.share_link;
}

for (const button of document.querySelectorAll("[data-persona]")) {
  button.addEventListener("click", () => {
    chosenPersona = button.dataset.persona;
    if (chosenPersona === "everyone" && !q("#situation").value) page.reset("you");
    else page.applyPlan(chosenPersona, q("#situation").value, "you");
  });
}
q("#situation")?.addEventListener("change", (event) => {
  const persona = page.getState().adapted_for?.persona || chosenPersona;
  page.applyPlan(persona, event.target.value, "you");
});
q("#plain-toggle")?.addEventListener("change", (event) => page.adapt({ allWords: event.target.checked ? "plain" : "standard" }, "you"));
q("[data-banner-undo]")?.addEventListener("click", () => page.undo());
q("[data-banner-reset]")?.addEventListener("click", () => page.reset("you"));
q("#share-link")?.addEventListener("click", async (event) => {
  if (!navigator.clipboard) return;
  event.preventDefault();
  await navigator.clipboard.writeText(event.currentTarget.href);
  event.currentTarget.textContent = "Link copied";
  setTimeout(() => { event.currentTarget.textContent = "Copy a link to this view"; }, 2000);
});

const libraryLink = q("#library-link");
if (libraryLink && SITE_CONFIG.peers.library) libraryLink.href = SITE_CONFIG.peers.library.url;

// --- a link from another site can open the page already arranged ---------------

const params = new URLSearchParams(location.search);
const linkPersona = params.get("for");
if (PERSONA_IDS.includes(linkPersona)) {
  const situation = SITUATION_IDS.includes(params.get("situation")) ? params.get("situation") : "";
  page.applyPlan(linkPersona, situation, "link", params.get("words") === "plain" ? "plain" : undefined);
}

// --- WebMCP: the same operations, as tools any agent can call -----------------

const context = installWebMCP();
const registered = registerPageTools(context, App, PAGE_URL);
context.waitForToolsUntil?.(registered);
registered.catch((error) => console.error("WebMCP tool registration failed", error));
