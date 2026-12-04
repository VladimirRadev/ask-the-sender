// Unit tests for the crawl: directory entries, unchanged reruns, discovery, origin mapping and the curated brands.
// Runs in the merged repository: it imports kit/sender-desk (lane B) and sites/ask-the-sender/js (lane A).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Checker, Directory } from "../../sites/ask-the-sender/js/checker.js";
import { crawl, discover, mapFetch, parseDeskList } from "../crawl.mjs";
import { folderFetch } from "./helpers.mjs";

const GOOD = "https://parcel.example/parcel_desk";
const BROKEN = "https://broken.example/parcel_desk";
const ROUTES = {
  "https://parcel.example": ["good"],
  "https://parcel-mail.example": ["good-proof"],
  "https://broken.example": ["bad-v3", "good"],
  "https://shop.example": ["shop"],
};
const CURATED = { entries: [{ organisation: "Example Post", domains: ["post.example"], added: "2026-12-01", sources: [{ domains: ["post.example"], url: "https://www.post.example/scams" }] }] };
const curatedFile = JSON.parse(await readFile(new URL("../curated.json", import.meta.url), "utf8"));

function run(previous, now) {
  return crawl({ desks: [GOOD, BROKEN], curated: CURATED, previous, fetch: folderFetch(ROUTES), now });
}

test("a passing desk is published with its facts; a failing desk stays out", async () => {
  const directory = await run(null, "2026-12-04T03:00:00Z");
  assert.deepEqual(Object.keys(directory), ["version", "generated", "entries"]);
  assert.equal(directory.version, 1);
  assert.equal(directory.generated, "2026-12-04T03:00:00Z");
  assert.equal(directory.entries.length, 2);
  const [good, curated] = directory.entries;
  assert.deepEqual(Object.keys(good), ["trust", "desk", "facts", "sha256", "checked"]);
  assert.equal(good.trust, "published");
  assert.equal(good.desk, GOOD);
  assert.equal(good.facts.organisation, "Fixture Parcel (test fixture)");
  assert.deepEqual(good.facts.domains, ["parcel.example", "parcel-mail.example"]);
  assert.match(good.sha256, /^[0-9a-f]{64}$/);
  assert.equal(good.checked, "2026-12-04");
  assert.ok(!directory.entries.some((entry) => entry.desk === BROKEN));
  assert.deepEqual(Object.keys(curated), ["trust", "desk", "facts", "sources", "checked"]);
  assert.equal(curated.trust, "community-curated");
  assert.equal(curated.desk, null);
  assert.deepEqual(curated.facts, { version: 1, organisation: "Example Post", domains: ["post.example"], sms_sender_ids: [], phone_numbers: [], never_asks: [] });
  assert.deepEqual(curated.sources, ["https://www.post.example/scams"]);
  assert.equal(curated.checked, "2026-12-01");
});

test("a rerun that finds the same results changes nothing, not even dates", async () => {
  const first = await run(null, "2026-12-04T03:00:00Z");
  const second = await run(first, "2026-12-05T03:00:00Z");
  assert.equal(JSON.stringify(second), JSON.stringify(first));
});

test("changed facts get a new date and a new generated time", async () => {
  const first = await run(null, "2026-12-04T03:00:00Z");
  first.entries[0].sha256 = "0".repeat(64);
  const second = await run(first, "2026-12-05T03:00:00Z");
  assert.equal(second.entries[0].checked, "2026-12-05");
  assert.equal(second.generated, "2026-12-05T03:00:00Z");
});

test("the published directory.json loads with the Ask the Sender loader and drives its checker", async () => {
  const text = await readFile(new URL("../../sites/ask-the-sender/data/directory.json", import.meta.url), "utf8");
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, Directory.URL);
    return new Response(text, { headers: { "Content-Type": "application/json" } });
  };
  let entries = null;
  try {
    entries = await Directory.load();
  } finally {
    globalThis.fetch = saved;
  }
  assert.ok(entries.length >= 12);
  const scam = Checker.check("Marrow Point Parcel: your parcel MP-48213 is on hold. Pay the 1.99 EUR redelivery fee within 24 hours: https://marrowpoint-parcel-help.example/pay", entries);
  assert.equal(scam.verdict, "not_from");
  const genuine = Checker.check("DHL: your parcel is on its way. Track it at https://www.dhl.com/track", entries);
  assert.equal(genuine.verdict, "matches");
  assert.equal(genuine.company.trust, "community-curated");
  const lookalike = Checker.check("DHL: pay the customs fee at https://dhl-customs-fee.example/pay", entries);
  assert.notEqual(lookalike.verdict, "matches");
  assert.equal(Checker.findSender("Barclays", entries).ok, true);
});

test("discovery finds the listed sites whose manifest declares sender_facts", async () => {
  const markdown = await readFile(new URL("./fixtures/agentic_websites.md", import.meta.url), "utf8");
  assert.deepEqual(await discover(markdown, folderFetch(ROUTES)), [GOOD]);
});

test("the desk list skips comments and blank lines", () => {
  assert.deepEqual(parseDeskList("# reviewed desks\n\nhttps://a.example/a_desk\n  https://b.example/b_desk  \n"), ["https://a.example/a_desk", "https://b.example/b_desk"]);
});

test("mapFetch serves a production prefix from a local one", async () => {
  const seen = [];
  const fetch = mapFetch([["https://parcel.example/", "http://127.0.0.1:8081/"]], async (url) => {
    seen.push(String(url));
    return new Response("{}");
  });
  await fetch("https://parcel.example/agent-manifest.json");
  await fetch("https://other.example/x.json");
  assert.deepEqual(seen, ["http://127.0.0.1:8081/agent-manifest.json", "https://other.example/x.json"]);
});

test("every curated brand domain has a source page on the brand's own site", () => {
  assert.ok(curatedFile.entries.length >= 8);
  for (const brand of curatedFile.entries) {
    assert.ok(brand.organisation && /^\d{4}-\d{2}-\d{2}$/.test(brand.added), brand.organisation);
    const sourced = new Set();
    for (const source of brand.sources) {
      const host = new URL(source.url).hostname;
      assert.equal(new URL(source.url).protocol, "https:");
      assert.ok(brand.domains.some((d) => host === d || host.endsWith(`.${d}`)), `${source.url} is not on ${brand.organisation}'s own domains`);
      source.domains.forEach((d) => sourced.add(d));
    }
    for (const domain of brand.domains) {
      assert.match(domain, /^[a-z0-9.-]+\.[a-z]{2,}$/);
      assert.ok(sourced.has(domain), `${domain} of ${brand.organisation} has no source`);
    }
  }
});
