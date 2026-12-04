// Unit tests for the crawl: directory entries, unchanged reruns, discovery, origin mapping and the curated brands.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CURATED_LABEL, crawl, discover, mapFetch, parseDeskList } from "../crawl.mjs";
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

function run(previous, today) {
  return crawl({ desks: [GOOD, BROKEN], curated: CURATED, previous, fetch: folderFetch(ROUTES), today });
}

test("a passing desk is published with its facts; a failing desk carries no facts", async () => {
  const directory = await run(null, "2026-12-04");
  assert.equal(directory.version, 1);
  const [good, broken, curated] = directory.entries;
  assert.equal(good.verified, true);
  assert.equal(good.trust, "published-by-company");
  assert.equal(good.organisation, "Fixture Parcel (test fixture)");
  assert.deepEqual(good.domains, ["parcel.example", "parcel-mail.example"]);
  assert.deepEqual(good.sms_sender_ids, ["FXPARCEL"]);
  assert.equal(good.desk, GOOD);
  assert.match(good.facts_sha256, /^[0-9a-f]{64}$/);
  assert.equal(good.status_since, "2026-12-04");
  assert.deepEqual(good.problems, []);
  assert.equal(broken.verified, false);
  assert.equal(broken.trust, "not-verified");
  assert.equal(broken.organisation, null);
  assert.deepEqual(broken.domains, []);
  assert.equal(broken.desk, BROKEN);
  assert.ok(broken.problems.some((p) => p.startsWith("V3 error")));
  assert.equal(curated.trust, "community-curated");
  assert.equal(curated.label, CURATED_LABEL);
  assert.equal(curated.verified, false);
  assert.equal(curated.desk, null);
  assert.deepEqual(curated.never_asks, []);
  assert.deepEqual(curated.domains, ["post.example"]);
  assert.equal(curated.sources[0].url, "https://www.post.example/scams");
});

test("a rerun that finds the same results changes nothing, not even dates", async () => {
  const first = await run(null, "2026-12-04");
  const second = await run(first, "2026-12-05");
  assert.equal(JSON.stringify(second), JSON.stringify(first));
});

test("a changed desk result gets a new date", async () => {
  const first = await run(null, "2026-12-04");
  first.entries[0].facts_sha256 = "0".repeat(64);
  const second = await run(first, "2026-12-05");
  assert.equal(second.entries[0].status_since, "2026-12-05");
  assert.equal(second.entries[1].status_since, "2026-12-04");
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
