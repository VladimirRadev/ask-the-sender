// Sender Desk page, from the Ask the Sender kit (kit/sender-desk). Copy it unchanged.
// It fills the page's facts from sender-facts.json, and its "check a link, number or
// sender name" form calls the same function as the assistant's website_check_contact.
import { checkContact, getSenderFacts } from "./desk.js";

/**
 * The words for each kind of contact check_contact reads.
 */
const KINDS = {
  domain: "web domains",
  phone: "phone numbers",
  sms_sender_id: "SMS sender names",
};

/**
 * Say a check_contact result in one plain sentence.
 *
 * :param result: The result of checkContact().
 * :return: The sentence.
 */
export function describeContact(result) {
  if (!result.ok) {
    return result.reason;
  }
  const kind = KINDS[result.kind];
  if (result.belongs) {
    return `Yes: ${result.normalised} is one of the ${kind} published by ${result.organisation}.`;
  }
  return `No: ${result.normalised} is not one of the ${kind} published by ${result.organisation}. Published: ${result.official.join(", ") || "none"}.`;
}

/**
 * Fill a list element with one item per text.
 *
 * :param id: The list's id.
 * :param texts: The texts.
 */
function fillList(id, texts) {
  const items = texts.map((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  });
  document.getElementById(id).replaceChildren(...items);
}

const facts = getSenderFacts();
for (const element of document.querySelectorAll("[data-fact=organisation]")) {
  element.textContent = facts.organisation;
}
fillList("facts-domains", facts.domains);
fillList("facts-sms", facts.sms_sender_ids);
fillList("facts-phones", facts.phone_numbers);
fillList("facts-never", facts.never_asks);
document.getElementById("contact-form").addEventListener("submit", (event) => {
  event.preventDefault();
  document.getElementById("contact-result").textContent = describeContact(checkContact(document.getElementById("contact-value").value));
});
