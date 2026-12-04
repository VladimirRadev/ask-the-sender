// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site's network, the bridge loads it in a hidden frame on this site's origin,
// which has no page. Only the names in the manifest's "actions.agentTools" reach a partner.
// It imports only the checker, never the page script.
import { Checker, Directory } from "../js/checker.js";

/**
 * Shares the message check and the directory look-up with every agent site (design 4.5),
 * so an email client or a marketplace can ask whether a message is from who it says.
 */
class BridgeActions {
  /**
   * Every site on the web. Both reads return only the public directory and what the
   * caller's own text holds, so sharing them with "*" exposes nothing (design 3.3).
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.checkMessageAction());
    actions.register(BridgeActions.findSenderAction());
  }

  /**
   * Describe the shared message check. Its input is the page action's input.
   *
   * :return: The action definition.
   */
  static checkMessageAction() {
    return {
      name: "check_message",
      description: "Check a message with Ask the Sender's code, not a model: the company it claims to be from, and its links, numbers and requests against that company's own published facts. Give the whole message as text. Returns the verdict (never safe), each reason with the quoted words, and the references, link domains and requests found. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: Checker.CHECK_INPUT,
      execute: BridgeActions.checkMessage,
    };
  }

  /**
   * Check the caller's text. The bridge frame has no paste box.
   *
   * :param args: The validated arguments.
   * :return: A promise of the check's result, or ok false without a text.
   */
  static async checkMessage(args) {
    if (!args.text) {
      return {ok: false, reason: "Give the whole message as text: other sites cannot read Ask the Sender's paste box."};
    }
    return Checker.check(args.text, await Directory.entries());
  }

  /**
   * Describe the shared directory look-up. Its input is the page action's input.
   *
   * :return: The action definition.
   */
  static findSenderAction() {
    return {
      name: "find_sender",
      description: "Look up a company in Ask the Sender's Sender Desk directory by name, SMS sender name or web domain: its official domains, SMS sender names and phone numbers, what it never asks for by message, its Sender Desk and report page, and whether the company published these facts or they are community-curated. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: Checker.FIND_INPUT,
      execute: BridgeActions.findSender,
    };
  }

  /**
   * Look the company up in the directory.
   *
   * :param args: The validated arguments.
   * :return: A promise of the company's facts, or ok false with the reason.
   */
  static async findSender(args) {
    return Checker.findSender(args.name_or_domain, await Directory.entries());
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
