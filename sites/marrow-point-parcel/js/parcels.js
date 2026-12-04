// Marrow Point Parcel's tracking numbers and the read that checks one. It touches no page,
// so the tracking box (js/page.js), the assistant (site-actions.js) and the action bridge
// share it. The records hold no names, addresses or phone numbers: only what the public
// tracking box shows.

/**
 * The demo parcels by tracking number. MP-48213 is the parcel in the demo messages.
 */
const PARCELS = {
  "MP-48213": { status: "Out for delivery today", fee_due: false },
  "MP-30577": { status: "Delivered", fee_due: false },
  "MP-62044": { status: "On its way to the Marrow Point depot", fee_due: false },
  "MP-51990": {
    status: "Held at the Marrow Point depot until the import duty is paid",
    fee_due: true,
    fee: "3.20 EUR import duty",
    how_to_pay: "Pay it at the Marrow Point depot counter, or by phone on the number on this website, never by a link in a text message.",
  },
};

/**
 * Check a tracking number: whether it exists, its status and whether any fee is due.
 *
 * :param reference: The tracking number as written, such as "MP-48213" or "mp 48213".
 * :return: {ok: true, reference, exists, status, fee_due, fee?, how_to_pay?} for a known
 *   parcel, {ok: true, reference, exists: false, note} for any other value, or
 *   {ok: false, reason, field} when it is empty.
 */
export function checkReference(reference) {
  const text = String(reference ?? "").trim().toUpperCase();
  if (!text) {
    return { ok: false, reason: "Give the tracking number, such as MP-48213.", field: "reference" };
  }
  const match = /^MP[\s-]*(\d{5})$/.exec(text);
  const normalised = match ? `MP-${match[1]}` : text.slice(0, 40);
  const parcel = PARCELS[normalised];
  if (!parcel) {
    return {
      ok: true,
      reference: normalised,
      exists: false,
      note: "Marrow Point Parcel has no parcel with this tracking number. Ours are MP- and five digits, such as MP-48213.",
    };
  }
  return { ok: true, reference: normalised, exists: true, ...parcel };
}

/**
 * The check_reference read, for the assistant and the action bridge.
 */
export const referenceAction = {
  name: "check_reference",
  description: "Check a Marrow Point Parcel tracking number, such as MP-48213: whether it exists, its delivery status, and whether any fee is due and how to pay it. Holds no names or addresses. Changes nothing.",
  effect: "read",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["reference"],
    properties: {
      reference: {
        type: "string",
        minLength: 1,
        maxLength: 40,
        description: "The tracking number as written in the message or by the visitor.",
      },
    },
  },
  execute: (args) => checkReference(args.reference),
};
