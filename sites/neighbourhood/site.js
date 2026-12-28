// Mounts the assistant beside the shop list. Based on the agentify-website skill's
// templates/site.js (Apache 2.0): boot and consent-card handling are unchanged. The page
// has no irreversible action of its own, so any confirmation gets the runtime's own dialog.
import { App } from "./js/helper.js";

export class AssistantMount {
  /** The first chat message once the resident has a key. */
  static get GREETING() {
    const name = App?.index?.name ?? "the neighbourhood";
    return `Hi! Tell me what you need in ${name}, like "vegan lunch open now" or "a pharmacy open late", and I'll find the shops that fit. I can open a shop's details and fill in its booking form, but you send any message yourself.`;
  }

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    if (!App) {
      status.textContent = "The assistant is off because the list of shops could not be loaded.";
      return null;
    }
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      // The same test as the runtime's "API key required" badge in runtime/ui.js: no key is
      // needed when the site pays for the model (llm_router.publisher_funded).
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "The assistant needs an AI provider key. The rest of the page works without one."
        : "Assistant connected to this page.";
      status.parentElement.dataset.state = needsKey ? "setup" : "ready";
      if (needsKey) {
        AssistantMount.offerSetup();
      } else {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * The runtime opens its long settings panel when there is no key, which pushes the chat
   * out of sight. Close it and offer one button that opens it at the key field instead.
   */
  static offerSetup() {
    const settings = document.querySelector("#agent-app details.ns-settings");
    const button = document.querySelector("#assistant-setup");
    if (!settings || !button) {
      return;
    }
    settings.open = false;
    button.hidden = false;
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = "Hi! I can find shops, open their details and fill in a booking form for you. To start chatting, select Set up the assistant above and connect an AI provider.";
    }
    button.addEventListener("click", () => {
      settings.open = true;
      settings.scrollIntoView({ block: "start", behavior: "smooth" });
      document.querySelector("#ns-key")?.focus({ preventScroll: true });
    });
  }

  /** Replace the runtime's general first chat message with GREETING. */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the resident, with the runtime's consent card, before contacting another site. Focus
   * the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows: the site's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline".
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /** Name the newest consent card after its title and focus it, unless the resident is typing elsewhere. */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  /** Put focus back in the chat input when a card left it on the page body. */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

/** On a phone the assistant sits below the list: hide the "Ask the helper" button once it is in view. */
function watchAskButton() {
  const fab = document.querySelector("#ask-fab");
  const aside = document.querySelector("#assistant");
  if (!fab || !aside || !("IntersectionObserver" in window)) {
    return;
  }
  new IntersectionObserver(([entry]) => fab.classList.toggle("away", entry.isIntersecting)).observe(aside);
}

if (typeof window !== "undefined") {
  watchAskButton();
  await AssistantMount.start();
}
