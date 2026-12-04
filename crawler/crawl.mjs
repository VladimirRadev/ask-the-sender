// Rebuild the Sender Desk directory (design section 5).
//
// Usage, from the repository root:
//   node crawler/crawl.mjs [--desks crawler/desks.txt] [--curated crawler/curated.json]
//        [--directory sites/ask-the-sender/data/directory.json]
//        [--discover <URL or file of docs/agentic_websites.md>]
//        [--map <production URL prefix>=<local URL prefix>]... [--now <ISO time>] [--strict]
//
// Each desk from the reviewed list (desks.txt) is checked with validate.mjs (rules V1-V14).
// Only passing desks enter the directory, with their facts, and only when none of their names
// clashes with another entry; the findings of every desk are printed. Discovery only prints
// candidates: a desk is listed after a reviewer adds it to desks.txt. The curated real brands are copied in from curated.json. "generated" and
// "checked" move only when an entry changes, and the file is written only when its content
// changes, so a nightly run that finds nothing new leaves it untouched.
// --map serves production URLs from local servers, for the local proof. --strict exits 1
// when a desk fails.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { validateDesk } from "./validate.mjs";

const TIMEOUT_MS = 15000;

/**
 * Check every desk and build the directory in the layout the Ask the Sender checker reads
 * (sites/ask-the-sender/js/checker.js): {version, generated, entries}, each entry
 * {trust, desk, facts, sha256, checked} for a published desk, or {trust, desk, facts,
 * sources, checked} for a curated brand.
 *
 * :param options: desks: desk URLs; curated: the parsed curated.json; previous: the last
 *   directory or null; fetch; now: the ISO time of this run; log: called with each
 *   validation result.
 * :return: The directory object.
 */
export async function crawl({ desks, curated, previous, fetch, now, log = () => {} }) {
  const old = previous && Array.isArray(previous.entries) ? previous.entries : [];
  const entries = [];
  for (const desk of new Set(desks)) {
    const before = old.find((entry) => entry.trust === "published" && entry.desk === desk) || null;
    const result = await validateDesk(desk, { fetch, previous: before });
    log(result);
    // Fail closed: a desk that fails any check is not listed, so none of its facts are used.
    if (result.ok) {
      const entry = { trust: "published", desk: result.desk, facts: result.facts, sha256: result.sha256, checked: now.slice(0, 10) };
      // checked is the date the current facts first passed: an unchanged night writes nothing.
      if (before && before.sha256 === entry.sha256 && JSON.stringify(before.facts) === JSON.stringify(entry.facts)) {
        entry.checked = before.checked;
      }
      entries.push(entry);
    }
  }
  for (const brand of (curated && curated.entries) || []) {
    entries.push({
      trust: "community-curated",
      desk: null,
      facts: { version: 1, organisation: brand.organisation, domains: brand.domains, sms_sender_ids: [], phone_numbers: [], never_asks: [] },
      sources: brand.sources.map((source) => source.url),
      checked: brand.added,
    });
  }
  const listed = refuseClashes(entries, log);
  const unchanged = previous && JSON.stringify(previous.entries) === JSON.stringify(listed);
  return { version: 1, generated: unchanged ? previous.generated : now, entries: listed };
}

/**
 * Refuse every published desk with a name the checker could take for another company: an
 * organisation name, SMS sender name or network name of fewer than 5 letters and digits, or
 * one that another entry, a curated brand included, already uses. Two desks with the same
 * network name are both refused, so the network never gets two tools of one name.
 *
 * :param entries: The directory entries, published and curated.
 * :param log: Called with a failed result for each refused desk.
 * :return: The entries without the refused desks.
 */
export function refuseClashes(entries, log = () => {}) {
  const key = (name) => String(name).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const namesOf = (entry) => [
    String(entry.facts.organisation).replace(/\s*\(.*\)\s*$/, ""),
    ...(entry.facts.sms_sender_ids || []),
    ...(entry.desk ? [new URL(entry.desk).pathname.split("/").pop()] : []),
  ];
  return entries.filter((entry) => {
    if (entry.trust !== "published") {
      return true;
    }
    const taken = new Set(entries.filter((other) => other !== entry).flatMap(namesOf).map(key));
    const short = namesOf(entry).find((name) => key(name).length < 5);
    const used = namesOf(entry).find((name) => taken.has(key(name)));
    if (short === undefined && used === undefined) {
      return true;
    }
    const message = short !== undefined
      ? `The name "${short}" has fewer than 5 letters and digits, so it would match ordinary messages.`
      : `The name "${used}" is already used by another entry, so the checker could take this desk for that company.`;
    log({ ok: false, desk: entry.desk, findings: [{ rule: "names", level: "error", message }] });
    return false;
  });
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
    now: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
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
    // Discovery never lists a desk by itself: anyone can add a site to the official list.
    const found = (await discover(markdown, net)).filter((desk) => !desks.includes(desk));
    console.log(`Discovery: ${found.length} candidate desk(s) not in desks.txt${found.length ? `: ${found.join(", ")}. They are listed only after a reviewer adds them to desks.txt` : ""}.`);
  }
  const before = await readOptional(options.directory);
  const directory = await crawl({
    desks,
    curated: JSON.parse(await readFile(options.curated, "utf8")),
    previous: before ? JSON.parse(before) : null,
    fetch: net,
    now: options.now,
    log: (result) => {
      console.log(`${result.ok ? "VERIFIED" : "FAILED  "} ${result.desk}`);
      for (const f of result.findings) {
        console.log(`  ${f.rule} ${f.level}: ${f.message}`);
      }
    },
  });
  const desksOk = directory.entries.filter((entry) => entry.trust === "published").length;
  const desksAll = new Set(desks).size;
  console.log(`${desksOk} of ${desksAll} desk(s) verified and listed; ${directory.entries.length - desksOk} curated brand(s).`);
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
