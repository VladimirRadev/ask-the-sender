// Unit tests for the crawl: directory entries, unchanged reruns, discovery, origin mapping and the curated brands.
// Runs in the merged repository: it imports kit/sender-desk (lane B) and sites/ask-the-sender/js (lane A).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Checker, Directory } from "../../sites/ask-the-sender/js/checker.js";
import { crawl, discover, mapFetch, parseDeskList, refuseClashes } from "../crawl.mjs";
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

/** A published directory entry, as the crawl writes it. */
function published(desk, organisation, sms = []) {
  const host = new URL(desk).hostname;
  return { trust: "published", desk, facts: { version: 1, organisation, domains: [host], sms_sender_ids: sms, phone_numbers: [], never_asks: [], desk, report: `https://${host}/report.html` }, sha256: "0".repeat(64), checked: "2026-12-04" };
}

const PARCEL_DESK = published("https://marrow-point-parcel.github.io/parcel_desk", "Marrow Point Parcel (fictional demo company)", ["MPPARCEL"]);
const SAVINGS_DESK = published("https://marrow-point-savings.github.io/savings_desk", "Marrow Point Savings (fictional demo company)", ["MPSAVINGS"]);
const ROYAL_MAIL = { trust: "community-curated", desk: null, facts: { version: 1, organisation: "Royal Mail", domains: ["royalmail.com"], sms_sender_ids: [], phone_numbers: [], never_asks: [] }, sources: ["https://www.royalmail.com/"], checked: "2026-12-04" };

/** Run refuseClashes and collect what it refuses. */
function clashes(entries) {
  const refused = [];
  const kept = refuseClashes(entries, (result) => refused.push(result));
  return { kept, refused };
}

test("a desk that takes a curated brand's name is refused, and the brand stays", () => {
  const fake = published("https://evil-desk.github.io/mail_desk", "Royal Mail");
  const { kept, refused } = clashes([PARCEL_DESK, fake, ROYAL_MAIL]);
  assert.deepEqual(kept, [PARCEL_DESK, ROYAL_MAIL]);
  assert.deepEqual(refused.map((result) => [result.ok, result.desk, result.findings[0].rule]), [[false, fake.desk, "names"]]);
  assert.match(refused[0].findings[0].message, /Royal Mail/);
  // Spacing and case do not hide a clash.
  assert.deepEqual(clashes([published("https://evil-desk.github.io/mail_desk", "Mail Desk Ltd", ["ROYALMAIL"]), ROYAL_MAIL]).kept, [ROYAL_MAIL]);
});

test("a desk with a name of fewer than 5 characters, such as the SMS sender Your, is refused", () => {
  const your = published("https://your-desk.github.io/your_desk", "Your Parcel Service", ["Your"]);
  const { kept, refused } = clashes([PARCEL_DESK, your]);
  assert.deepEqual(kept, [PARCEL_DESK]);
  assert.match(refused[0].findings[0].message, /"Your"/);
});

test("two desks with the same network name are both refused, so no tool name repeats", () => {
  const twin = published("https://other-parcel.github.io/parcel_desk", "Other Parcel Company", ["OTHERPARCEL"]);
  const { kept, refused } = clashes([PARCEL_DESK, SAVINGS_DESK, twin, ROYAL_MAIL]);
  assert.deepEqual(kept, [SAVINGS_DESK, ROYAL_MAIL]);
  assert.deepEqual(refused.map((result) => result.desk), [PARCEL_DESK.desk, twin.desk]);
});

test("the published directory has no clashes", async () => {
  const entries = JSON.parse(await readFile(new URL("../../sites/ask-the-sender/data/directory.json", import.meta.url), "utf8")).entries;
  assert.deepEqual(clashes(entries).refused, []);
});

test("the crawl refuses a verified desk whose name a curated brand already uses", async () => {
  const logged = [];
  const curated = { entries: [{ ...CURATED.entries[0], organisation: "Fixture Parcel" }] };
  const directory = await crawl({ desks: [GOOD], curated, previous: null, fetch: folderFetch(ROUTES), now: "2026-12-04T03:00:00Z", log: (result) => logged.push(result) });
  assert.ok(!directory.entries.some((entry) => entry.trust === "published"));
  assert.ok(logged.some((result) => !result.ok && result.desk === GOOD && result.findings.some((finding) => finding.rule === "names")));
});

test("discovery only prints candidates: a desk is listed only from desks.txt", async () => {
  const server = http.createServer(async (request, response) => {
    const [, host, ...rest] = request.url.split("/");
    const answer = await folderFetch(ROUTES)(`https://${host}/${rest.join("/")}`);
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const local = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(path.join(os.tmpdir(), "ats-crawl-"));
  try {
    await writeFile(path.join(dir, "desks.txt"), "# Nothing reviewed yet.\n");
    await writeFile(path.join(dir, "curated.json"), JSON.stringify(CURATED));
    const maps = ["parcel.example", "shop.example", "gone.example"].flatMap((host) => ["--map", `https://${host}/=${local}/${host}/`]);
    const { stdout } = await promisify(execFile)(process.execPath, [
      fileURLToPath(new URL("../crawl.mjs", import.meta.url)),
      "--desks", path.join(dir, "desks.txt"), "--curated", path.join(dir, "curated.json"), "--directory", path.join(dir, "directory.json"),
      "--discover", fileURLToPath(new URL("./fixtures/agentic_websites.md", import.meta.url)), ...maps,
    ]);
    assert.match(stdout, /Discovery: 1 candidate desk\(s\) not in desks\.txt: https:\/\/parcel\.example\/parcel_desk\./);
    assert.match(stdout, /0 of 0 desk\(s\) verified and listed/);
    const directory = JSON.parse(await readFile(path.join(dir, "directory.json"), "utf8"));
    assert.deepEqual(directory.entries.map((entry) => entry.trust), ["community-curated"]);
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
