// Marrow Point Savings' security notice codes and the read that checks one. It touches no
// page, so the notice box (js/page.js), the assistant (site-actions.js) and the action
// bridge share it. A code names the kind of notice, not a customer, so the records hold
// no names, accounts or balances.

/**
 * The bank's notice codes. Every text or letter the bank sends carries one of them.
 */
const NOTICES = {
  "SN-204871": {
    notice: "A new device was added to online banking",
    what_to_do: "If you did not add a new device, call us on the number on this website. We never ask you to reply with a code or to sign in through a link.",
  },
  "SN-339150": {
    notice: "Your replacement card has been posted",
    what_to_do: "Nothing. The card arrives by post within five working days. We never ask for your card number or PIN.",
  },
  "SN-118642": {
    notice: "Your statement is ready",
    what_to_do: "Sign in by typing our web address yourself or through our app. Notices never contain a sign-in link.",
  },
};

/**
 * Check a security notice code: whether it is a real notice, what it is about and what
 * the customer should do.
 *
 * :param code: The code as written, such as "SN-204871" or "sn 204871".
 * :return: {ok: true, code, exists: true, notice, what_to_do} for a real notice,
 *   {ok: true, code, exists: false, note} for any other value, or {ok: false, reason,
 *   field} when it is empty.
 */
export function checkNotice(code) {
  const text = String(code ?? "").trim().toUpperCase();
  if (!text) {
    return { ok: false, reason: "Give the notice code, such as SN-204871.", field: "code" };
  }
  const match = /^SN[\s-]*(\d{6})$/.exec(text);
  const normalised = match ? `SN-${match[1]}` : text.slice(0, 40);
  const notice = NOTICES[normalised];
  if (!notice) {
    return {
      ok: true,
      code: normalised,
      exists: false,
      note: "Marrow Point Savings sends no notice with this code. Ours are SN- and six digits, such as SN-204871.",
    };
  }
  return { ok: true, code: normalised, exists: true, ...notice };
}

/**
 * The check_notice read, for the assistant and the action bridge.
 */
export const noticeAction = {
  name: "check_notice",
  description: "Check a Marrow Point Savings security notice code, such as SN-204871: whether it is a real notice, what it is about and what the customer should do. Codes name the kind of notice, not a customer. Changes nothing.",
  effect: "read",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["code"],
    properties: {
      code: {
        type: "string",
        minLength: 1,
        maxLength: 40,
        description: "The notice code as written in the message or by the visitor.",
      },
    },
  },
  execute: (args) => checkNotice(args.code),
};
