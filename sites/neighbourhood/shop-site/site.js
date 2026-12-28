// Mounts this shop's assistant on its website. Based on the agentify-website skill's
// templates/site.js (Apache 2.0). The shop calls no other site, so it needs no consent
// cards; any confirmation gets the runtime's own dialog. In the owner's preview the
// assistant stays off: it runs on the published details only.
import { App, PREVIEW } from "./js/app.js";

const status = document.querySelector("#assistant-status");

/** Replace the runtime's long first chat message with a short one. */
function firstMessage(text) {
  const first = document.querySelector("#ns-msgs .ns-msg.bot");
  if (first) first.textContent = text;
}

/** Close the runtime's long settings panel and offer one button that opens it at the key. */
function offerSetup() {
  const settings = document.querySelector("#agent-app details.ns-settings");
  const button = document.querySelector("#assistant-setup");
  if (!settings || !button) return;
  settings.open = false;
  button.hidden = false;
  button.addEventListener("click", () => {
    settings.open = true;
    settings.scrollIntoView({ block: "start", behavior: "smooth" });
    document.querySelector("#ns-key")?.focus({ preventScroll: true });
  });
}

async function start() {
  // With broken details the page shows only what needs fixing, without the assistant.
  if (!status) return null;
  if (!App) {
    status.textContent = "The assistant is off because the shop's details could not be loaded.";
    return null;
  }
  if (PREVIEW) {
    status.textContent = "The assistant starts on your live website once you publish. Visitors can ask it about your hours, prices and questions.";
    status.parentElement.dataset.state = "setup";
    return null;
  }
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    // The same test as the runtime's "API key required" badge in runtime/ui.js: no key is
    // needed when the site pays for the model (llm_router.publisher_funded).
    const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    status.parentElement.dataset.state = needsKey ? "setup" : "ready";
    if (needsKey) {
      status.textContent = "The assistant needs an AI provider key. The rest of the website works without one.";
      offerSetup();
      firstMessage(`Hi! I'm ${App.business.name}'s assistant. To start chatting, select Set up the assistant above and connect an AI provider.`);
    } else {
      status.textContent = "Assistant connected.";
      firstMessage(`Hi! Ask me anything about ${App.business.name}: opening times, prices, or what people often ask.${App.business.booking ? " I can fill in the booking form for you, too." : ""}`);
    }
    return booted.engine;
  } catch (error) {
    // The page must keep working without the assistant.
    status.textContent = "The assistant could not load. You can still use the website directly.";
    console.error("Assistant startup failed", error);
    return null;
  }
}

if (typeof window !== "undefined") await start();
