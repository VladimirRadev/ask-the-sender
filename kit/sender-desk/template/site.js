// Mounts the Sender Desk assistant in the page, from the Ask the Sender kit. Copy it unchanged.
// Adapted from templates/site.js of the agentify-website skill (cognizant-ai-labs/agentic-web,
// Apache-2.0). A desk has only reads, so it keeps no confirmation dialog of its own, and it
// calls no partner site, so it shows no consent card. The first chat message once a key is
// set comes from data-greeting on #agent-app in the page.

/**
 * Boots the browser runtime in the page's assistant section.
 */
export class AssistantMount {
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
      AssistantMount.engine = booted.engine;
      // Without a key the chat cannot answer yet. This is the same test as the
      // runtime's "API key required" badge in runtime/ui.js.
      const needsKey = !booted.engine.mockLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "The Sender Desk needs your AI provider key to chat. Add it in AI model settings below. The checks above work without one."
        : "Sender Desk connected to this page.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still use the checks above.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Replace the runtime's general first chat message with the page's greeting. "New chat"
   * keeps the first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = document.querySelector("#agent-app").dataset.greeting;
    }
  }
}

// Boot only in a browser.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
