// The notice box. It calls the same function as the assistant's website_check_notice.
import { checkNotice } from "./notices.js";

/**
 * Say a check_notice result in one plain sentence.
 *
 * :param result: The result of checkNotice().
 * :return: The sentence.
 */
function describeNotice(result) {
  if (!result.ok) {
    return result.reason;
  }
  if (!result.exists) {
    return `${result.code}: ${result.note}`;
  }
  return `${result.code} is a real notice: ${result.notice}. What to do: ${result.what_to_do}`;
}

document.getElementById("notice-form").addEventListener("submit", (event) => {
  event.preventDefault();
  document.getElementById("notice-result").textContent = describeNotice(checkNotice(document.getElementById("notice-code").value));
});
