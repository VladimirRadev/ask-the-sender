// Registers this website's two reads with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// The page script is imported by the URL index.html loads it from, so both share one page.
import { App } from "./js/page.js";
import { Checker, Directory } from "./js/checker.js";

/**
 * Describes the page's operations as actions the agents can call. Both are reads: they
 * run the same checker and directory look-up as the page and change nothing.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.checkMessageAction());
    actions.register(SiteActions.findSenderAction());
  }

  /**
   * Describe the message check.
   *
   * :return: The action definition.
   */
  static checkMessageAction() {
    return {
      name: "check_message",
      description: "Check a message with this site's code, not a model: the company it claims to be from, and its links, numbers and requests against that company's own published facts. Returns the verdict (never safe), each reason with the quoted words, and the references, link domains and requests found. Call it before saying anything about a message, and again in each turn that needs it. Changes nothing.",
      effect: "read",
      inputSchema: Checker.CHECK_INPUT,
      execute: SiteActions.checkMessage,
    };
  }

  /**
   * Check the given text, or the message in the paste box.
   *
   * :param args: The validated arguments, with an optional text.
   * :return: A promise of the check's result, or ok false when there is no message.
   */
  static async checkMessage(args) {
    const text = args.text ?? App.page.messageText();
    if (!text) {
      return {ok: false, reason: "There is no message to check: the paste box is empty. Ask the visitor to paste the message in the box."};
    }
    return Checker.check(text, await Directory.entries());
  }

  /**
   * Describe the directory look-up.
   *
   * :return: The action definition.
   */
  static findSenderAction() {
    return {
      name: "find_sender",
      description: "Look up a company in the Sender Desk directory by name, SMS sender name or web domain: its official domains, SMS sender names and phone numbers, what it never asks for by message, its Sender Desk and report page, and whether the company published these facts or they are community-curated. Changes nothing.",
      effect: "read",
      inputSchema: Checker.FIND_INPUT,
      execute: SiteActions.findSender,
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

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
