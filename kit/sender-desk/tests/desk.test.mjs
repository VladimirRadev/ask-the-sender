// Unit tests for the kit's shared desk code (template/js/desk.js): the two reads every
// Sender Desk has, get_sender_facts and check_contact. Run: node --test "kit/sender-desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkContact, deskActions, getSenderFacts } from "../template/js/desk.js";

const FACTS = JSON.parse(await readFile(new URL("../template/sender-facts.json", import.meta.url), "utf8"));

// The only keys a check_contact result may have, so no other data can slip into it.
const CONTACT_KEYS = ["ok", "value", "kind", "normalised", "belongs", "official", "organisation"];

test("get_sender_facts returns the published file, as a copy", () => {
  const facts = getSenderFacts();
  assert.deepEqual(facts, FACTS);
  facts.domains.push("evil.example");
  assert.deepEqual(getSenderFacts(), FACTS, "a caller changed the stored facts");
});

test("check_contact matches the official domain, with or without scheme, path, case or trailing dot", () => {
  for (const value of [
    "sender.example",
    "SENDER.EXAMPLE",
    "sender.example.",
    "https://sender.example/report.html",
    "http://sender.example:8080/track?id=1",
    "  sender.example/pay  ",
  ]) {
    const result = checkContact(value);
    assert.equal(result.ok, true, value);
    assert.equal(result.kind, "domain", value);
    assert.equal(result.normalised, "sender.example", value);
    assert.equal(result.belongs, true, value);
    assert.deepEqual(result.official, FACTS.domains);
    assert.equal(result.organisation, FACTS.organisation);
  }
});

test("check_contact refuses lookalike domains and URL tricks", () => {
  for (const [value, host] of [
    ["sender-example-help.example", "sender-example-help.example"],
    ["sender.example.evil.example", "sender.example.evil.example"],
    ["https://sender.example@evil.example/pay", "evil.example"],
    ["www.sender.example", "www.sender.example"],
    ["pay.sender.example", "pay.sender.example"],
    // A Cyrillic "е" becomes punycode, so the trick shows in the result.
    ["sеnder.example", "xn--snder-zwe.example"],
  ]) {
    const result = checkContact(value);
    assert.equal(result.ok, true, value);
    assert.equal(result.kind, "domain", value);
    assert.equal(result.normalised, host, value);
    assert.equal(result.belongs, false, value);
  }
});

test("check_contact matches phone numbers written in common international forms", () => {
  for (const value of ["+447700900999", "+44 7700 900999", "+44 (0) 7700 900999", "0044 7700-900999", "+44.7700.900.999"]) {
    const result = checkContact(value);
    assert.equal(result.ok, true, value);
    assert.equal(result.kind, "phone", value);
    assert.equal(result.normalised, "+447700900999", value);
    assert.equal(result.belongs, true, value);
    assert.deepEqual(result.official, FACTS.phone_numbers);
  }
  const other = checkContact("+44 7700 900111");
  assert.equal(other.belongs, false);
  // The same national digits under another country code are not this company's number.
  assert.equal(checkContact("+1 7700 900999").belongs, false);
});

test("check_contact asks for the country code instead of guessing it", () => {
  const result = checkContact("07700 900999");
  assert.equal(result.ok, false);
  assert.match(result.reason, /country code/);
  assert.equal(result.field, "value");
});

test("check_contact matches SMS sender names exactly, ignoring case", () => {
  const match = checkContact("exsender");
  assert.deepEqual([match.ok, match.kind, match.normalised, match.belongs], [true, "sms_sender_id", "EXSENDER", true]);
  assert.deepEqual(match.official, FACTS.sms_sender_ids);
  for (const value of ["EX SENDER", "EXSENDER1", "EXSENDR"]) {
    assert.equal(checkContact(value).belongs, false, value);
  }
});

test("check_contact refuses empty and unreadable input without guessing", () => {
  for (const value of ["", "   ", undefined, null, "mailto:", "MP-48213", "!!!", "https://", "a sender name that is far too long"]) {
    const result = checkContact(value);
    assert.equal(result.ok, false, String(value));
    assert.equal(typeof result.reason, "string");
    assert.equal(result.field, "value");
  }
});

test("check_contact results carry only the company's public facts", () => {
  for (const value of ["sender.example", "evil.example", "+447700900999", "EXSENDER", ""]) {
    const result = checkContact(value);
    for (const key of Object.keys(result)) {
      assert.ok(CONTACT_KEYS.includes(key) || (result.ok === false && ["reason", "field"].includes(key)), `unexpected key ${key}`);
    }
  }
});

test("check_contact can check against other facts, for each desk's own file", () => {
  const facts = { ...FACTS, domains: ["parcel.example"], phone_numbers: [], sms_sender_ids: [] };
  assert.equal(checkContact("parcel.example", facts).belongs, true);
  assert.equal(checkContact("sender.example", facts).belongs, false);
  assert.equal(checkContact("+447700900999", facts).belongs, false);
});

test("the desk's actions are reads with bounded input and a filled description", () => {
  assert.deepEqual(deskActions.map((action) => action.name), ["get_sender_facts", "check_contact"]);
  for (const action of deskActions) {
    assert.equal(action.effect, "read");
    assert.equal(action.inputSchema.additionalProperties, false);
    assert.ok(action.description.length > 40);
    assert.equal(typeof action.execute, "function");
  }
  const contact = deskActions[1];
  assert.deepEqual(contact.inputSchema.required, ["value"]);
  assert.equal(contact.inputSchema.properties.value.maxLength, 200);
  assert.deepEqual(contact.execute({ value: "sender.example" }), checkContact("sender.example"));
  assert.deepEqual(deskActions[0].execute({}), FACTS);
});
