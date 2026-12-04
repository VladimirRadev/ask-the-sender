// Registers Marrow Point Parcel's Sender Desk reads with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Every action here is a read on public facts, and bridge/bridge-actions.js shares the
// same list with every other agentic site.
import { deskActions } from "./js/desk.js";
import { referenceAction } from "./js/parcels.js";

/**
 * Every action of this desk, in the order the model sees them.
 */
export const ACTIONS = [...deskActions, referenceAction];

/**
 * Register every action with the runtime.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  for (const action of ACTIONS) {
    actions.register(action);
  }
}
