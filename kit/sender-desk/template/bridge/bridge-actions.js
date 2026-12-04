// The reads this desk shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// asks this desk on its visitor's behalf, the bridge loads this module in a hidden frame
// on this site's origin and shares these reads with that page.
// They return only the public facts the desk's own page shows, so they are shared with
// every site ("*"), as the Sender Desk is meant to be asked by any agentic site.
import { ACTIONS } from "../site-actions.js";

/**
 * Register the page's reads again for the bridge, shared with every site.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  for (const action of ACTIONS) {
    actions.register({ ...action, availability: "bridge", callerOrigins: ["*"] });
  }
}
