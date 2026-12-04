// Unit tests for Marrow Point Parcel's tracking-number read (js/parcels.js) and its desk
// facts. Run: node --test "sites/marrow-point-parcel/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { checkContact, getSenderFacts } from "../js/desk.js";
import { checkReference, referenceAction } from "../js/parcels.js";

// The only keys a check_reference result may have: no names, addresses or phone numbers.
const REFERENCE_KEYS = ["ok", "reference", "exists", "status", "fee_due", "fee", "how_to_pay", "note"];

/**
 * Assert that a result has only the allowed keys and no personal data in its values.
 *
 * :param result: A check_reference result.
 */
function assertNoPersonalData(result) {
  for (const key of Object.keys(result)) {
    assert.ok(REFERENCE_KEYS.includes(key) || (result.ok === false && ["reason", "field"].includes(key)), `unexpected key ${key}`);
  }
  const text = JSON.stringify(result);
  assert.doesNotMatch(text, /@|\+\d{6,}|street|road|avenue/i, "a result looks like it holds contact or address data");
}

test("MP-48213 is out for delivery with no fee due (the demo's genuine message)", () => {
  const result = checkReference("MP-48213");
  assert.deepEqual(result, {
    ok: true,
    reference: "MP-48213",
    exists: true,
    status: "Out for delivery today",
    fee_due: false,
  });
  assertNoPersonalData(result);
});

test("tracking numbers are read regardless of case, spaces or a missing hyphen", () => {
  for (const value of ["mp-48213", " MP-48213 ", "MP48213", "mp 48213"]) {
    assert.equal(checkReference(value).reference, "MP-48213", value);
    assert.equal(checkReference(value).exists, true, value);
  }
});

test("a parcel with a real fee says how to pay it, and never by a link in a text", () => {
  const result = checkReference("MP-51990");
  assert.equal(result.exists, true);
  assert.equal(result.fee_due, true);
  assert.equal(result.fee, "3.20 EUR import duty");
  assert.match(result.how_to_pay, /never by a link in a text message/i);
  assertNoPersonalData(result);
});

test("every other demo parcel exists, has a status and no fee", () => {
  for (const reference of ["MP-30577", "MP-62044"]) {
    const result = checkReference(reference);
    assert.equal(result.exists, true, reference);
    assert.equal(typeof result.status, "string", reference);
    assert.equal(result.fee_due, false, reference);
    assertNoPersonalData(result);
  }
});

test("an unknown tracking number does not exist, and the result says what ours look like", () => {
  for (const value of ["MP-99999", "MP-4821", "MP-482130", "XY-48213", "48213", "https://mp.example/MP-48213"]) {
    const result = checkReference(value);
    assert.equal(result.ok, true, value);
    assert.equal(result.exists, false, value);
    assert.match(result.note, /MP-48213/, value);
    assert.equal("status" in result || "fee_due" in result, false, value);
    assertNoPersonalData(result);
  }
});

test("empty input is refused without a guess", () => {
  for (const value of ["", "   ", undefined, null]) {
    const result = checkReference(value);
    assert.deepEqual(Object.keys(result).sort(), ["field", "ok", "reason"], String(value));
    assert.equal(result.ok, false);
    assert.equal(result.field, "reference");
  }
});

test("a long value is echoed back cut short, not whole", () => {
  const result = checkReference("MP-".padEnd(40, "9"));
  assert.equal(result.exists, false);
  assert.ok(result.reference.length <= 40);
});

test("check_reference is a read with one bounded string argument", () => {
  assert.equal(referenceAction.name, "check_reference");
  assert.equal(referenceAction.effect, "read");
  assert.deepEqual(referenceAction.inputSchema.required, ["reference"]);
  assert.equal(referenceAction.inputSchema.additionalProperties, false);
  assert.equal(referenceAction.inputSchema.properties.reference.maxLength, 40);
  assert.deepEqual(referenceAction.execute({ reference: "MP-48213" }), checkReference("MP-48213"));
});

test("the desk's facts are Marrow Point Parcel's, with fiction-range numbers only", () => {
  const facts = getSenderFacts();
  assert.equal(facts.organisation, "Marrow Point Parcel (fictional demo company)");
  assert.deepEqual(facts.sms_sender_ids, ["MPPARCEL"]);
  for (const phone of facts.phone_numbers) {
    assert.match(phone, /^\+447700900\d{3}$/);
  }
  assert.ok(facts.never_asks.includes("payment by a link in a text message"));
  assert.equal(new URL(facts.desk).pathname, "/parcel_desk");
});

test("check_contact answers from this desk's facts: the scam link is not ours, MPPARCEL is", () => {
  const facts = getSenderFacts();
  assert.equal(checkContact("https://marrowpoint-parcel-help.example/pay").belongs, false);
  assert.equal(checkContact(`https://${facts.domains[0]}/report.html`).belongs, true);
  assert.equal(checkContact("MPPARCEL").belongs, true);
  assert.equal(checkContact("+44 7700 900123").belongs, true);
  assert.equal(checkContact("+44 7700 900999").belongs, false);
});
