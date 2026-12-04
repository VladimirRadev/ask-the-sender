// Tests for the kit's checker (validate.mjs): the sender-facts.json schema, the domain
// proof, and that the kit template and both demo desks pass it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { validateDesk, validateFacts } from "../validate.mjs";

const KIT = new URL("../", import.meta.url);
const FACTS = JSON.parse(await readFile(new URL("template/sender-facts.json", KIT), "utf8"));
const DESKS = ["template/", "../../sites/marrow-point-parcel/", "../../sites/marrow-point-savings/"];

test("the kit template and both demo desks pass every check", async () => {
  for (const folder of DESKS) {
    assert.deepEqual(await validateDesk(fileURLToPath(new URL(folder, KIT))), [], folder);
  }
});

test("each schema rule refuses a bad value", () => {
  const bad = [
    { version: 2 },
    { organisation: "" },
    { domains: [] },
    { domains: ["Sender.Example"] },
    { domains: ["https://sender.example"] },
    { domains: ["sender.example", "sender.example"] },
    { sms_sender_ids: ["TWELVE-CHARS"] },
    { phone_numbers: ["07700900999"] },
    { phone_numbers: ["+44 7700 900999"] },
    { never_asks: [""] },
    { never_asks: "card number" },
    { desk: "http://sender.example/sender_desk" },
    { desk: "https://sender.example/sender_desk/" },
    { report: "javascript:alert(1)" },
    { domains: Array.from({ length: 21 }, (unused, index) => `d${index}.sender.example`) },
    { sms_sender_ids: Array.from({ length: 11 }, (unused, index) => `SENDER${index}`) },
    { phone_numbers: Array.from({ length: 21 }, (unused, index) => `+4477009001${String(index).padStart(2, "0")}`) },
    { never_asks: Array.from({ length: 13 }, (unused, index) => `thing ${index}`) },
    { extra: true },
  ];
  for (const change of bad) {
    assert.notDeepEqual(validateFacts({ ...FACTS, ...change }), [], JSON.stringify(change));
  }
  const missing = { ...FACTS };
  delete missing.never_asks;
  assert.match(validateFacts(missing).join("\n"), /never_asks/);
  assert.notDeepEqual(validateFacts(null), []);
});

test("the desk and report must be on one of the listed domains", () => {
  assert.match(validateFacts({ ...FACTS, desk: "https://evil.example/sender_desk" }).join("\n"), /desk/);
  assert.match(validateFacts({ ...FACTS, report: "https://evil.example/report.html" }).join("\n"), /report/);
});

test("a desk whose proof names another desk, or whose network differs, fails", async () => {
  const folder = fileURLToPath(new URL("template/", KIT));
  const read = async (name) => JSON.parse(await readFile(new URL(name, new URL("template/", KIT)), "utf8"));
  const files = {
    manifest: await read("agent-manifest.json"),
    facts: await read("sender-facts.json"),
    proof: await read(".well-known/sender-desk.json"),
  };
  assert.deepEqual(await validateDesk(folder, files), []);
  assert.match((await validateDesk(folder, { ...files, proof: { version: 1, desk: "https://evil.example/sender_desk" } })).join("\n"), /sender-desk\.json/);
  assert.match((await validateDesk(folder, { ...files, manifest: { ...files.manifest, sender_facts: undefined } })).join("\n"), /sender_facts/);
  const renamed = { ...files.manifest, networks: [{ ...files.manifest.networks[0], name: "other_desk" }] };
  assert.match((await validateDesk(folder, { ...files, manifest: renamed })).join("\n"), /network/);
});
