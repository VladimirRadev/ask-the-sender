// Unit tests for the Sender Desk validator: one passing desk and one failing desk per rule V1-V14.
// Run from crawler/: node --test
// Runs in the merged repository: validate.mjs imports kit/sender-desk/validate.mjs (lane B).
import assert from "node:assert/strict";
import test from "node:test";
import { findKeys, scanPublished, validateDesk } from "../validate.mjs";
import { deskRoutes, folderFetch } from "./helpers.mjs";

const DESK = "https://parcel.example/parcel_desk";

/** Validate the fixture desk with an overlay and return the result. */
function check(overlay = null, { proof = null, url = DESK, previous = null, missing, noCors } = {}) {
  return validateDesk(url, { fetch: folderFetch(deskRoutes(overlay, proof), { missing, noCors }), previous });
}

/** Return the findings of one rule and level, as messages. */
function found(result, rule, level = "error") {
  return result.findings.filter((f) => f.rule === rule && f.level === level).map((f) => f.message);
}

test("the good desk passes every rule", async () => {
  const result = await check();
  assert.deepEqual(result.findings, []);
  assert.equal(result.ok, true);
  assert.equal(result.desk, DESK);
  assert.equal(result.facts.organisation, "Fixture Parcel (test fixture)");
  assert.equal(result.factsUrl, "https://parcel.example/sender-facts.json");
  assert.match(result.sha256, /^[0-9a-f]{64}$/);
});

test("V1: the manifest must load and send Access-Control-Allow-Origin", async () => {
  const gone = await check(null, { missing: ["/agent-manifest.json"] });
  assert.equal(gone.ok, false);
  assert.ok(found(gone, "V1").length);
  const noCors = await check(null, { noCors: ["/agent-manifest.json"] });
  assert.equal(noCors.ok, false);
  assert.match(found(noCors, "V1").join(" "), /Access-Control-Allow-Origin/);
});

test("V2: every manifest network needs name, front_man and hocon", async () => {
  const result = await check("bad-v2");
  assert.equal(result.ok, false);
  assert.match(found(result, "V2").join(" "), /front_man/);
});

test("V3: the desk URL must name a network of the manifest exactly", async () => {
  const result = await check("bad-v3");
  assert.equal(result.ok, false);
  assert.match(found(result, "V3").join(" "), /no network named "parcel_desk"/);
});

test("V4: the network file must parse", async () => {
  const result = await check("bad-v4");
  assert.equal(result.ok, false);
  assert.match(found(result, "V4").join(" "), /does not parse/);
});

test("V5: the network must pass the runtime's validator", async () => {
  const result = await check("bad-v5");
  assert.equal(result.ok, false);
  assert.match(found(result, "V5").join(" "), /missing tool 'tracking_specialist'/);
});

test("V6: no substitutions, includes, local paths or environment variables", async () => {
  const result = await check("bad-v6");
  assert.equal(result.ok, false);
  const messages = found(result, "V6").join(" ");
  assert.match(messages, /substitution/);
  assert.match(messages, /local file path/);
  assert.deepEqual(scanPublished('{"a": "fine text with https://x.example/path and 50%"}'), []);
  assert.equal(scanPublished('include "common.hocon"\n{}').length, 1);
  assert.equal(scanPublished('{"a": "C:\\\\Users\\\\bob\\\\key.txt"}').length, 1);
  assert.equal(scanPublished('{"a": "uses process.env.OPENAI_KEY"}').length, 1);
});

test("V7: production files must be served over https", async () => {
  const report = await check("bad-v7");
  assert.equal(report.ok, false);
  assert.match(found(report, "V7").join(" "), /http:\/\/parcel\.example\/report\.html/);
  const desk = await check(null, { url: "http://parcel.example/parcel_desk" });
  assert.equal(desk.ok, false);
  assert.ok(found(desk, "V7").length);
});

test("V8: links.json, when present, has version 1 and a networks map", async () => {
  const result = await check("bad-v8");
  assert.equal(result.ok, false);
  assert.ok(found(result, "V8").length);
  const absent = await check(null, { missing: ["/links.json"] });
  assert.equal(absent.ok, true);
});

test("V9: a coded-tool bundle without an SRI digest is a warning", async () => {
  const result = await check("bad-v9");
  assert.equal(result.ok, true);
  assert.match(found(result, "V9", "warning").join(" "), /integrity/);
});

test("V10: no key-like strings in public files", async () => {
  const result = await check("bad-v10");
  assert.equal(result.ok, false);
  assert.match(found(result, "V10").join(" "), /site-actions\.js/);
  assert.deepEqual(findKeys("see /.well-known/sender-desk.json and the task-runner"), []);
  assert.equal(findKeys("AIza" + "A".repeat(35)).length, 1);
  assert.equal(findKeys("otk_" + "a1".repeat(10)).length, 1);
});

test("V11: no shared reads is a warning; a broken bridge is an error", async () => {
  const none = await check("bad-v11");
  assert.equal(none.ok, true);
  assert.match(found(none, "V11", "warning").join(" "), /shares no actions/);
  const broken = await check("bad-v11-bridge");
  assert.equal(broken.ok, false);
  assert.match(found(broken, "V11").join(" "), /bridge page/);
});

test("V12: sender-facts.json must match the kit's schema", async () => {
  const result = await check("bad-v12");
  assert.equal(result.ok, false);
  const messages = found(result, "V12").join(" ");
  for (const field of ["version", "organisation", "domains", "sms_sender_ids", "phone_numbers", "never_asks", "report"]) {
    assert.match(messages, new RegExp(field));
  }
  const unreadable = await check(null, { missing: ["/sender-facts.json"] });
  assert.equal(unreadable.ok, false);
  assert.ok(found(unreadable, "V12").length);
});

test("V13: the desk proves its own host and every other domain, each with the exact proof", async () => {
  const host = await check("bad-v13");
  assert.equal(host.ok, false);
  assert.match(found(host, "V13").join(" "), /on parcel\.example, which is not in domains/);
  const lookalike = await check(null, { proof: "bad-v13-proof" });
  assert.equal(lookalike.ok, false);
  assert.match(found(lookalike, "V13").join(" "), /parcel-mail\.example\/\.well-known\/sender-desk\.json holds .*lookalike\.example/);
  const noProof = await check(null, { missing: ["/.well-known/sender-desk.json"] });
  assert.equal(noProof.ok, false);
  const missing = found(noProof, "V13").join(" ");
  assert.match(missing, /https:\/\/parcel\.example\/\.well-known\/sender-desk\.json/);
  assert.match(missing, /https:\/\/parcel-mail\.example\/\.well-known\/sender-desk\.json/);
});

test("V14: a changed facts file is recorded as a note", async () => {
  const first = await check();
  const same = await check(null, { previous: { sha256: first.sha256 } });
  assert.deepEqual(same.findings, []);
  const changed = await check(null, { previous: { sha256: "0".repeat(64) } });
  assert.equal(changed.ok, true);
  assert.match(found(changed, "V14", "note").join(" "), /changed/);
});
