// Sender Desk core, from the Ask the Sender kit (kit/sender-desk). Copy it unchanged.
// It answers from this site's sender-facts.json and touches no page, so the page, its
// assistant (site-actions.js) and the action bridge (bridge/bridge-actions.js) share it.
import FACTS from "../sender-facts.json" with { type: "json" };

/**
 * Return the company's own published facts.
 *
 * :return: A copy of sender-facts.json, so a caller cannot change the stored facts.
 */
export function getSenderFacts() {
  return structuredClone(FACTS);
}

/**
 * Check whether one web address or domain, phone number or SMS sender name belongs to the
 * company, by exact match with its published facts. Lookalikes never match.
 *
 * :param value: The value as written in a message.
 * :param facts: The facts to check against; this site's sender-facts.json by default.
 * :return: {ok: true, value, kind, normalised, belongs, official, organisation}, or
 *   {ok: false, reason, field} when the value is none of the three kinds.
 */
export function checkContact(value, facts = FACTS) {
  const text = String(value ?? "").trim();
  if (!text) {
    return refuse("Give one web address, phone number or SMS sender name.");
  }
  let kind = "";
  let normalised = "";
  let official = [];
  if (/^[+(]?\d[\d\s().-]{5,}$/.test(text)) {
    // "+44 (0) 7700 ..." writes the national trunk 0 in brackets; it is not dialled.
    let digits = text.replace(/\(0\)/g, "").replace(/[\s().-]/g, "");
    if (digits.startsWith("00")) {
      digits = `+${digits.slice(2)}`;
    }
    if (!/^\+[1-9]\d{6,14}$/.test(digits)) {
      return refuse("Give the phone number with its country code, such as +44 7700 900123.");
    }
    [kind, normalised, official] = ["phone", digits, facts.phone_numbers];
  } else if (/[./:@]/.test(text)) {
    let host = "";
    try {
      // The URL parser lowercases, turns lookalike letters into punycode and drops a
      // "name@" prefix, so https://brand.example@evil.example is read as evil.example.
      host = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname.replace(/\.$/, "");
    } catch {
      host = "";
    }
    if (!host.includes(".")) {
      return refuse("This is not a web address that can be read.");
    }
    [kind, normalised, official] = ["domain", host, facts.domains];
  } else if (/^[a-z\d ]{1,11}$/i.test(text)) {
    [kind, normalised, official] = ["sms_sender_id", text.toUpperCase(), facts.sms_sender_ids];
  } else {
    return refuse("This is not a web address, phone number or SMS sender name.");
  }
  return {
    ok: true,
    value: text,
    kind: kind,
    normalised: normalised,
    belongs: official.some((entry) => entry.toUpperCase() === normalised.toUpperCase()),
    official: [...official],
    organisation: facts.organisation,
  };
}

/**
 * Build a refusal for check_contact, in the shape the runtime expects.
 *
 * :param reason: What is wrong and what to give instead.
 * :return: {ok: false, reason, field}.
 */
function refuse(reason) {
  return { ok: false, reason: reason, field: "value" };
}

/**
 * The two reads every Sender Desk shares with its own assistant and, through its action
 * bridge, with every other agentic site. Both return only public facts.
 */
export const deskActions = [
  {
    name: "get_sender_facts",
    description: "Read this company's own published sender facts: organisation name, official web domains, SMS sender names, phone numbers, what it never asks for by message, and its report page. Changes nothing. Call it before saying what is or is not the company's, or what it never asks for.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: getSenderFacts,
  },
  {
    name: "check_contact",
    description: "Check whether one web address or domain, phone number or SMS sender name belongs to this company, by exact match with its published facts. Lookalikes never match. Returns kind, belongs (true or false) and the official values of that kind, or ok false with a reason. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["value"],
      properties: {
        value: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description: "One link, domain, phone number (with country code) or SMS sender name, as written in the message.",
        },
      },
    },
    execute: (args) => checkContact(args.value),
  },
];
