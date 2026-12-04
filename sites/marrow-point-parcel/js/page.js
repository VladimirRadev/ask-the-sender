// The tracking box. It calls the same function as the assistant's website_check_reference.
import { checkReference } from "./parcels.js";

/**
 * Say a check_reference result in one plain sentence.
 *
 * :param result: The result of checkReference().
 * :return: The sentence.
 */
function describeReference(result) {
  if (!result.ok) {
    return result.reason;
  }
  if (!result.exists) {
    return `${result.reference}: ${result.note}`;
  }
  const fee = result.fee_due ? `Fee due: ${result.fee}. ${result.how_to_pay}` : "No fee is due.";
  return `${result.reference}: ${result.status}. ${fee}`;
}

document.getElementById("track-form").addEventListener("submit", (event) => {
  event.preventDefault();
  document.getElementById("track-result").textContent = describeReference(checkReference(document.getElementById("track-reference").value));
});
