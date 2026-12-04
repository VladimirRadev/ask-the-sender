// Rebuild the Sender Desk directory (design section 5).
//
// Usage, from the repository root:
//   node crawler/crawl.mjs [--desks crawler/desks.txt] [--curated crawler/curated.json]
//        [--directory sites/ask-the-sender/data/directory.json]
//        [--discover <URL or file of docs/agentic_websites.md>]
//        [--map <production URL prefix>=<local URL prefix>]... [--today YYYY-MM-DD] [--strict]
//
// Each desk from the reviewed list and from discovery is checked with validate.mjs (rules
// V1-V14). Passing desks enter the directory with their facts; failing desks enter without
// facts. The curated real brands are copied in from curated.json. The file is written only
// when its content changes, so a nightly run that finds nothing new leaves it untouched.
// --map serves production URLs from local servers, for the local proof. --strict exits 1
// when a desk fails.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { validateDesk } from "./validate.mjs";

export const CURATED_LABEL = "community-curated, not published by the brand";
const PUBLISHED_LABEL = "published by the company: its own Sender Desk passed every check";
const FAILED_LABEL = "not verified: the desk failed the Sender Desk checks, so none of its facts are used";
const ABOUT = "Sender Desk directory of Ask the Sender, rebuilt every night by crawler/crawl.mjs. trust \"published-by-company\": the company's own desk passed rules V1-V14. trust \"community-curated\": official domains copied by hand from the brand's own website (see sources), not published by the brand and not a complete list, so a domain missing from it does not prove a message is fake. trust \"not-verified\": the desk failed; its facts are left out.";
const TIMEOUT_MS = 15000;

/**
 * Check every desk and build the directory.
 *
 * :param options: desks: desk URLs; curated: the parsed curated.json; previous: the last
 *   directory or null; fetch; today: the date to stamp on changed entries; log: called with
 *   each validation result.
 * :return: The directory object.
 */
export async function crawl({ desks, curated, previous, fetch, today, log = () => {} }) {
  const old = previous && Array.isArray(previous.entries) ? previous.entries : [];
  const entries = [];
  for (const desk of new Set(desks)) {
    const before = old.find((entry) => entry.desk === desk) || null;
    const result = await validateDesk(desk, { fetch, previous: before });
    log(result);
    entries.push(deskEntry(result, before, today));
  }
  for (const brand of (curated && curated.entries) || []) {
    entries.push(curatedEntry(brand));
  }
  return { version: 1, about: ABOUT, entries };
}

/** Build a directory entry from one validation result. A failing desk keeps none of its facts. */
function deskEntry(result, previous, today) {
  const facts = result.ok ? result.facts : {};
  const entry = {
    organisation: result.ok ? facts.organisation : null,
    trust: result.ok ? "published-by-company" : "not-verified",
    label: result.ok ? PUBLISHED_LABEL : FAILED_LABEL,
    verified: result.ok,
    domains: facts.domains || [],
    sms_sender_ids: facts.sms_sender_ids || [],
    phone_numbers: facts.phone_numbers || [],
    never_asks: facts.never_asks || [],
    desk: result.desk,
    report: facts.report || null,
    facts_url: result.ok ? result.factsUrl : null,
    facts_sha256: result.ok ? result.sha256 : null,
    status_since: today,
    problems: result.findings.filter((f) => f.level !== "note").map((f) => `${f.rule} ${f.level}: ${f.message}`),
  };
  // Keep the old date while the result stays the same, so an unchanged night writes nothing.
  if (previous && sameExceptDate(previous, entry)) {
    entry.status_since = previous.status_since;
  }
  return entry;
}

function sameExceptDate(a, b) {
  return JSON.stringify({ ...a, status_since: null }) === JSON.stringify({ ...b, status_since: null });
}

/** Build a directory entry for a curated real brand: domains and sources only. */
function curatedEntry(brand) {
  return {
    organisation: brand.organisation,
    trust: "community-curated",
    label: CURATED_LABEL,
    verified: false,
    domains: brand.domains,
    sms_sender_ids: [],
    phone_numbers: [],
    never_asks: [],
    desk: null,
    report: null,
    facts_url: null,
    facts_sha256: null,
    status_since: brand.added,
    problems: [],
    sources: brand.sources,
  };
}

/**
 * Find Sender Desks among the sites of the official list (docs/agentic_websites.md): every
 * listed agent URL whose folder's manifest declares sender_facts.
 *
 * :param markdown: The list's text.
 * :param fetch: The fetch to use.
 * :return: The desk URLs the facts files name, https only.
 */
export async function discover(markdown, fetch) {
  const agentUrls = new Set([...markdown.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)].map((match) => match[1]));
  const found = await Promise.all([...agentUrls].map(async (agentUrl) => {
    const folder = new URL("./", agentUrl).href;
    const manifest = await getJson(fetch, `${folder}agent-manifest.json`);
    if (!manifest || typeof manifest.sender_facts !== "string") {
      return null;
    }
    const facts = await getJson(fetch, new URL(manifest.sender_facts, folder).href);
    const desk = facts && typeof facts.desk === "string" ? facts.desk : "";
    // Only public https hosts: a listed site must not point the crawler at a private address.
    return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*\//i.test(desk) ? desk : null;
  }));
  return [...new Set(found.filter(Boolean))];
}

async function getJson(fetch, url) {
  try {
    const response = await fetch(url, { redirect: "manual" });
    return response.status === 200 ? JSON.parse(await response.text()) : null;
  } catch (error) {
    return null;
  }
}

/** Parse desks.txt: one desk URL per line; blank lines and # comments are skipped. */
export function parseDeskList(text) {
  return text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
}

/**
 * Return a fetch that serves URLs under each production prefix from a local prefix.
 *
 * :param pairs: [production prefix, local prefix] pairs, such as
 *   ["https://marrow-point-parcel.github.io/", "http://127.0.0.1:8081/"].
 * :param fetch: The fetch that does the request.
 */
export function mapFetch(pairs, fetch) {
  return (input, init) => {
    const href = String(input);
    for (const [from, to] of pairs) {
      if (href.startsWith(from)) {
        return fetch(to + href.slice(from.length), init);
      }
    }
    return fetch(input, init);
  };
}

/** Parse the command line. */
function parseArgs(argv) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const options = {
    desks: `${root}crawler/desks.txt`,
    curated: `${root}crawler/curated.json`,
    directory: `${root}sites/ask-the-sender/data/directory.json`,
    discover: null,
    map: [],
    today: new Date().toISOString().slice(0, 10),
    strict: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--strict") {
      options.strict = true;
      continue;
    }
    const key = arg.replace(/^--/, "");
    const value = argv[index + 1];
    if (!(key in options) || !arg.startsWith("--") || value === undefined) {
      throw new Error(`Unknown option or missing value: ${arg}`);
    }
    index += 1;
    if (key === "map") {
      const split = value.indexOf("=");
      if (split < 1) {
        throw new Error(`--map needs <production prefix>=<local prefix>, not ${value}`);
      }
      options.map.push([value.slice(0, split), value.slice(split + 1)]);
    } else {
      options[key] = value;
    }
  }
  return options;
}

async function readOptional(file) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    return null;
  }
}

async function main(argv) {
  const options = parseArgs(argv);
  const timed = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const net = mapFetch(options.map, timed);
  const desks = parseDeskList(await readFile(options.desks, "utf8"));
  if (options.discover) {
    const markdown = /^https:/.test(options.discover) ? await (await timed(options.discover)).text() : await readFile(options.discover, "utf8");
    const found = await discover(markdown, net);
    console.log(`Discovery: ${found.length} desk(s) among the listed sites${found.length ? `: ${found.join(", ")}` : ""}.`);
    desks.push(...found);
  }
  const before = await readOptional(options.directory);
  const directory = await crawl({
    desks,
    curated: JSON.parse(await readFile(options.curated, "utf8")),
    previous: before ? JSON.parse(before) : null,
    fetch: net,
    today: options.today,
    log: (result) => {
      console.log(`${result.ok ? "VERIFIED" : "FAILED  "} ${result.desk}`);
      for (const f of result.findings) {
        console.log(`  ${f.rule} ${f.level}: ${f.message}`);
      }
    },
  });
  const desksOk = directory.entries.filter((entry) => entry.verified).length;
  const desksAll = directory.entries.filter((entry) => entry.trust !== "community-curated").length;
  console.log(`${desksOk} of ${desksAll} desk(s) verified; ${directory.entries.length - desksAll} curated brand(s).`);
  const text = `${JSON.stringify(directory, null, 2)}\n`;
  if (text === before) {
    console.log(`${options.directory} unchanged.`);
  } else {
    await writeFile(options.directory, text);
    console.log(`${options.directory} written.`);
  }
  return options.strict && desksOk < desksAll ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
