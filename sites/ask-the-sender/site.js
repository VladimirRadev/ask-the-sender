// Mounts the assistant inside the page. Load it with:
//   <script type="module" src="site.js"></script>
// Based on cognizant-ai-labs/agentic-web skills/agentify-website/templates/site.js (Apache-2.0).
// The site has no irreversible action, so it keeps the runtime's own confirmation dialog
// and adds only the consent card's name and focus, for screen readers and keyboards.

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = "Paste the message here: I check it with this site's code, explain the verdict in plain words, in your language, and can ask the company's own Sender Desk about the reference and the link, after you agree. The box above works without me.";

  /**
   * Make Connect with OpenRouter save the network's own default model. The runtime's button
   * saves a fixed model of its own, which then overrides llm_config.model_name, so without
   * this the network's one model line would not reach visitors who connect.
   *
   * :param siteBase: The folder that holds agent-manifest.json.
   * :return: A promise of the model Connect now saves, or null when the network names none.
   */
  static async useNetworkModel(siteBase) {
    const manifest = await (await fetch(new URL("agent-manifest.json", siteBase))).json();
    const network = await (await fetch(new URL(manifest.networks[0].hocon, siteBase))).json();
    const model = network.llm_config?.model_name || null;
    if (model) {
      const { OpenRouterConnect } = await import("./runtime/openrouter-connect.js");
      OpenRouterConnect.MODEL = model;
    }
    return model;
  }

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      await AssistantMount.useNetworkModel(siteBase);
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      // Without a key the chat cannot answer yet. This is the same test as the
      // runtime's "API key required" badge in runtime/ui.js.
      const needsKey = !booted.engine.mockLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "The assistant needs an AI key: open AI model settings below and press Connect with OpenRouter (free model) or paste your own key. Check works without one."
        : "Assistant connected to this page.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still check messages above.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Replace the runtime's general first chat message with GREETING.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a company's desk.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the desk's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline".
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Put focus back in the chat input when the consent card left it on the page body.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the consent card handling.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
