// Unit tests for Marrow Point Savings' notice-code read (js/notices.js) and its desk facts.
// Run: node --test "sites/marrow-point-savings/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { checkContact, getSenderFacts } from "../js/desk.js";
import { checkNotice, noticeAction } from "../js/notices.js";

// The only keys a check_notice result may have: no names, accounts, balances or numbers.
const NOTICE_KEYS = ["ok", "code", "exists", "notice", "what_to_do", "note"];

/**
 * Assert that a result has only the allowed keys and no personal data in its values.
 *
 * :param result: A check_notice result.
 */
function assertNoPersonalData(result) {
  for (const key of Object.keys(result)) {
    assert.ok(NOTICE_KEYS.includes(key) || (result.ok === false && ["reason", "field"].includes(key)), `unexpected key ${key}`);
  }
  assert.doesNotMatch(JSON.stringify(result), /@|\+\d{6,}|\b\d{8}\b|\bIBAN\b|balance|account number|sort code/i, "a result looks like it holds account or contact data");
}

test("SN-204871 is a real new-device notice, and says the bank never asks for a code", () => {
  const result = checkNotice("SN-204871");
  assert.equal(result.ok, true);
  assert.equal(result.code, "SN-204871");
  assert.equal(result.exists, true);
  assert.equal(result.notice, "A new device was added to online banking");
  assert.match(result.what_to_do, /never ask you to reply with a code/);
  assertNoPersonalData(result);
});

test("every demo notice exists, says what it is about and what to do", () => {
  for (const code of ["SN-204871", "SN-339150", "SN-118642"]) {
    const result = checkNotice(code);
    assert.equal(result.exists, true, code);
    assert.equal(typeof result.notice, "string", code);
    assert.equal(typeof result.what_to_do, "string", code);
    assertNoPersonalData(result);
  }
});

test("notice codes are read regardless of case, spaces or a missing hyphen", () => {
  for (const value of ["sn-204871", " SN-204871 ", "SN204871", "sn 204871"]) {
    assert.equal(checkNotice(value).code, "SN-204871", value);
    assert.equal(checkNotice(value).exists, true, value);
  }
});

test("an unknown code is not a real notice, and the result says what ours look like", () => {
  for (const value of ["SN-999999", "SN-20487", "SN-2048711", "MP-48213", "VERIFY-NOW", "https://savings.example/SN-204871"]) {
    const result = checkNotice(value);
    assert.equal(result.ok, true, value);
    assert.equal(result.exists, false, value);
    assert.match(result.note, /SN-204871/, value);
    assert.equal("notice" in result || "what_to_do" in result, false, value);
    assertNoPersonalData(result);
  }
});

test("empty input is refused without a guess", () => {
  for (const value of ["", "   ", undefined, null]) {
    const result = checkNotice(value);
    assert.deepEqual(Object.keys(result).sort(), ["field", "ok", "reason"], String(value));
    assert.equal(result.ok, false);
    assert.equal(result.field, "code");
  }
});

test("a long value is echoed back cut short, not whole", () => {
  const result = checkNotice("SN-".padEnd(60, "9"));
  assert.equal(result.exists, false);
  assert.ok(result.code.length <= 40);
});

test("check_notice is a read with one bounded string argument", () => {
  assert.equal(noticeAction.name, "check_notice");
  assert.equal(noticeAction.effect, "read");
  assert.deepEqual(noticeAction.inputSchema.required, ["code"]);
  assert.equal(noticeAction.inputSchema.additionalProperties, false);
  assert.equal(noticeAction.inputSchema.properties.code.maxLength, 40);
  assert.deepEqual(noticeAction.execute({ code: "SN-204871" }), checkNotice("SN-204871"));
});

test("the desk's facts are Marrow Point Savings', with fiction-range numbers only", () => {
  const facts = getSenderFacts();
  assert.equal(facts.organisation, "Marrow Point Savings (fictional demo company)");
  assert.deepEqual(facts.sms_sender_ids, ["MPSAVINGS"]);
  for (const phone of facts.phone_numbers) {
    assert.match(phone, /^\+447700900\d{3}$/);
  }
  assert.ok(facts.never_asks.some((text) => /one-time code/.test(text)));
  assert.equal(new URL(facts.desk).pathname, "/savings_desk");
});

test("check_contact answers from this desk's facts: a lookalike is not ours, MPSAVINGS is", () => {
  const facts = getSenderFacts();
  assert.equal(checkContact("marrowpoint-savings-secure.example").belongs, false);
  assert.equal(checkContact(facts.domains[0]).belongs, true);
  assert.equal(checkContact("MPSAVINGS").belongs, true);
  assert.equal(checkContact("MPPARCEL").belongs, false);
  assert.equal(checkContact("+44 7700 900456").belongs, true);
});
