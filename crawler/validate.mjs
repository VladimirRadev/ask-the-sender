// Check one Sender Desk against rules V1-V14 of the Ask the Sender design, section 6.
//
// V1-V5, V7 for the desk URL and V11 for a broken bridge come from the official
// check_partner.mjs (tools/agentify-website, copied unchanged). The other rules are our own.
// The validator only reads public files and parses them as JSON or HOCON text: it never
// runs code fetched from a desk.

import { createHash } from "node:crypto";
import { PartnerCheck } from "../tools/agentify-website/scripts/check_partner.mjs";

/** Which rule each official check_partner message belongs to. The first match wins. */
const OFFICIAL_RULES = [
  [/^The manifest's actions|^The manifest has actions|^actions\.bridge|^The bridge/, "V11"],
  [/^links\.json|link slot/, "V8"],
  [/coded-tool bundle/, "V9"],
  [/lists no network named|is not a full http|must end in the network name/, "V3"],
  [/uses http\. Use https/, "V7"],
  [/fails the runtime's validation/, "V5"],
  [/names no network file|^The manifest at \S+ is not (valid JSON|a JSON object)/, "V2"],
  [/^The network file/, "V4"],
  [/^The manifest/, "V1"],
];

/** Key-like strings that must never appear in a public file (spec section 4, credential handling). */
const KEY = /(?<![A-Za-z0-9_-])(?:sk-(?:or-(?:v1-)?)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|otk_[A-Za-z0-9]{16,})/g;

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
const E164 = /^\+[1-9]\d{6,14}$/;
const SRI = /^sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}$/;

/**
 * Validate one desk.
 *
 * :param deskUrl: The desk's network URL, such as https://marrow-point-parcel.github.io/parcel_desk.
 * :param options: fetch: the fetch to use; previous: the desk's entry from the last directory, or null.
 * :return: {desk, ok, findings: [{rule, level, message}], facts, factsUrl, sha256}. ok is false
 *   when any finding has level "error"; "warning" and "note" findings do not fail the desk.
 */
export async function validateDesk(deskUrl, { fetch = globalThis.fetch, previous = null } = {}) {
  const findings = [];
  const result = { desk: deskUrl, ok: false, findings, facts: null, factsUrl: null, sha256: null };
  const add = (rule, level, message) => findings.push({ rule, level, message });
  const secure = (rule, url, what) => {
    if (isInsecure(url)) {
      add(rule, "error", `${what} ${url} uses http. Serve it over https.`);
    }
  };
  const scanKeys = (file) => {
    for (const key of findKeys(file.text)) {
      // Never print the key itself, only enough to find it.
      add("V10", "error", `${file.url} holds a key-like string starting "${key.slice(0, 6)}…". Remove it and revoke the key.`);
    }
  };

  // The official check reads the desk exactly as another site's browser would.
  const official = new PartnerCheck({ url: deskUrl, origin: null }, fetch, () => {});
  await official.run();
  for (const message of official.errors) {
    add(ruleOf(message), "error", message);
  }
  for (const message of official.warnings) {
    add(ruleOf(message), "warning", message);
  }

  let url = null;
  try {
    url = new URL(deskUrl);
  } catch (error) {
    return finish(result);
  }
  const folder = new URL("./", url).href;
  const manifestFile = await get(fetch, new URL("agent-manifest.json", folder).href);
  const manifest = manifestFile && manifestFile.status === 200 ? parseObject(manifestFile.text) : null;
  if (manifest === null) {
    // The official check already reported why (V1 or V2).
    return finish(result);
  }
  scanKeys(manifestFile);

  // V2: each network entry names itself, its front agent and its file.
  const networks = Array.isArray(manifest.networks) ? manifest.networks : [];
  if (!networks.length) {
    add("V2", "error", "The manifest lists no networks.");
  }
  networks.forEach((entry, index) => {
    for (const field of ["name", "front_man", "hocon"]) {
      if (!entry || typeof entry[field] !== "string" || !entry[field]) {
        add("V2", "error", `The manifest's networks[${index}] has no "${field}".`);
      }
    }
  });

  // V6 and V10 on the published network file.
  const name = url.pathname.split("/").pop();
  const entry = networks.find((item) => item && item.name === name);
  if (entry && typeof entry.hocon === "string" && entry.hocon) {
    const networkUrl = new URL(entry.hocon, folder).href;
    secure("V7", networkUrl, "The network file");
    const networkFile = await get(fetch, networkUrl);
    if (networkFile && networkFile.status === 200) {
      for (const problem of scanPublished(networkFile.text)) {
        add("V6", "error", `The network file ${networkUrl}, ${problem}.`);
      }
      scanKeys(networkFile);
    }
  }

  // V8: links.json, when present.
  const linksFile = await get(fetch, new URL("links.json", folder).href);
  if (linksFile && linksFile.status === 200) {
    for (const problem of checkLinks(parseObject(linksFile.text))) {
      add("V8", "error", `links.json at ${linksFile.url}: ${problem}.`);
    }
    scanKeys(linksFile);
  }

  // V9: a coded-tool bundle carries an SRI digest.
  const coded = manifest.coded_tools;
  if (coded && typeof coded.bundle === "string" && coded.bundle && !SRI.test(String(coded.integrity || ""))) {
    add("V9", "warning", `The manifest declares the coded-tool bundle ${coded.bundle} without an SRI digest in coded_tools.integrity, such as "sha384-…".`);
  }

  // V11: the desk shares reads through its bridge. A broken bridge is an error from the official check.
  if (!manifest.actions || typeof manifest.actions !== "object") {
    add("V11", "warning", "The desk shares no actions through an action bridge, so a calling site's agent gets none of its reads and answers only from its instructions.");
  } else if (typeof manifest.actions.module === "string" && manifest.actions.module) {
    const moduleFile = await get(fetch, new URL(manifest.actions.module, folder).href);
    if (moduleFile && moduleFile.status === 200) {
      scanKeys(moduleFile);
    }
  }

  // V12: the facts file.
  if (typeof manifest.sender_facts !== "string" || !manifest.sender_facts) {
    add("V12", "error", "The manifest declares no sender_facts file.");
    return finish(result);
  }
  const factsUrl = new URL(manifest.sender_facts, folder).href;
  result.factsUrl = factsUrl;
  secure("V7", factsUrl, "The facts file");
  const factsFile = await get(fetch, factsUrl);
  const facts = factsFile && factsFile.status === 200 ? parseObject(factsFile.text) : null;
  if (facts === null) {
    add("V12", "error", `The facts file ${factsUrl} ${factsFile ? `answered ${factsFile.status} or is not a JSON object` : "cannot be fetched"}.`);
    return finish(result);
  }
  scanKeys(factsFile);
  result.facts = facts;
  result.sha256 = createHash("sha256").update(factsFile.text).digest("hex");
  for (const problem of checkFacts(facts)) {
    add("V12", "error", `sender-facts.json: ${problem}.`);
  }
  for (const field of ["desk", "report"]) {
    if (isHttpUrl(facts[field])) {
      secure("V7", facts[field], `The facts' ${field}`);
    }
  }

  // V13: the desk proves every domain it lists.
  if (facts.desk !== deskUrl) {
    add("V13", "error", `sender-facts.json names the desk ${JSON.stringify(facts.desk)}, not this desk ${deskUrl}.`);
  }
  const domains = Array.isArray(facts.domains) ? facts.domains.filter((d) => typeof d === "string" && HOSTNAME.test(d)) : [];
  if (!domains.includes(url.hostname)) {
    add("V13", "error", `The desk's host ${url.hostname} is not in its own domains.`);
  }
  for (const domain of domains) {
    if (domain === url.hostname) {
      continue;
    }
    const proofUrl = `https://${domain}/.well-known/sender-desk.json`;
    const proofFile = await get(fetch, proofUrl);
    const proof = proofFile && proofFile.status === 200 ? parseObject(proofFile.text) : null;
    if (proof === null) {
      add("V13", "error", `${domain} is listed, but ${proofUrl} ${proofFile ? `answered ${proofFile.status} or is not a JSON object` : "cannot be fetched"}.`);
      continue;
    }
    scanKeys(proofFile);
    if (proof.desk !== deskUrl) {
      add("V13", "error", `${proofUrl} names the desk ${JSON.stringify(proof.desk)}, not ${deskUrl}.`);
    }
  }

  // V14: record a changed facts file.
  if (previous && previous.facts_sha256 && previous.facts_sha256 !== result.sha256) {
    add("V14", "note", `The facts file changed since the last run: sha256 ${previous.facts_sha256.slice(0, 12)}… is now ${result.sha256.slice(0, 12)}….`);
  }
  return finish(result);
}

/** Set result.ok from the findings and return the result. */
function finish(result) {
  result.ok = !result.findings.some((finding) => finding.level === "error");
  return result;
}

/** Return the rule of one official check_partner message. */
function ruleOf(message) {
  for (const [pattern, rule] of OFFICIAL_RULES) {
    if (pattern.test(message)) {
      return rule;
    }
  }
  // MCP and other network-level warnings.
  return "V5";
}

/**
 * Fetch one file as text. Network errors become null, so one bad file never stops a crawl.
 *
 * :return: {url, status, text}, or null when the request failed.
 */
async function get(fetch, url) {
  try {
    // No redirects: a desk must not send the crawler to another address.
    const response = await fetch(url, { redirect: "manual" });
    return { url, status: response.status, text: await response.text() };
  } catch (error) {
    return null;
  }
}

/** Parse text as a JSON object, or return null. */
function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return isPlainObject(value) ? value : null;
  } catch (error) {
    return null;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isHttpUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(String(value)).protocol) && typeof value === "string";
  } catch (error) {
    return false;
  }
}

/** True for an http URL on any host but loopback, where the spec allows http for local checks. */
function isInsecure(value) {
  const url = new URL(value);
  return url.protocol === "http:" && !PartnerCheck.LOOPBACK_HOSTS.includes(url.hostname);
}

function isStringList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim());
}

/**
 * List what in a published network file a server-side resolver would have had to fill in (V6).
 *
 * :param text: The network file's text.
 * :return: One message per problem line.
 */
export function scanPublished(text) {
  const problems = [];
  text.split("\n").forEach((line, index) => {
    if (/^\s*(#|\/\/)/.test(line)) {
      return;
    }
    const where = `line ${index + 1}`;
    if (/^\s*include\s/.test(line)) {
      problems.push(`${where}: unresolved include`);
    }
    if (line.includes("${")) {
      problems.push(`${where}: unresolved substitution "\${...}"`);
    }
    if (/file:\/\/|(?:^|[\s"'(=])(?:\/(?:home|Users|root|tmp|mnt|var|etc)\/|~\/|[A-Za-z]:\\)/.test(line)) {
      problems.push(`${where}: local file path`);
    }
    if (/process\.env|\$[A-Z][A-Z0-9_]{2,}\b|%[A-Z][A-Z0-9_]+%/.test(line)) {
      problems.push(`${where}: environment variable`);
    }
  });
  return problems;
}

/** Return the key-like strings in a text (V10). */
export function findKeys(text) {
  return String(text).match(KEY) || [];
}

/** List the problems of a links.json document (V8). */
function checkLinks(doc) {
  if (doc === null) {
    return ["it is not a JSON object"];
  }
  const problems = [];
  if (doc.version !== 1) {
    problems.push(`version is ${JSON.stringify(doc.version)}, not 1`);
  }
  if (!isPlainObject(doc.networks)) {
    problems.push("networks must be an object from network name to its links");
    return problems;
  }
  for (const [name, links] of Object.entries(doc.networks)) {
    if (!isPlainObject(links)) {
      problems.push(`networks.${name} must be an object from link name to URL`);
      continue;
    }
    for (const [ref, target] of Object.entries(links)) {
      if (!isHttpUrl(target)) {
        problems.push(`networks.${name}.${ref} must be an http or https URL`);
      }
    }
  }
  return problems;
}

/**
 * List the problems of a sender-facts.json document against design section 3.4 (V12).
 * Extra fields are allowed.
 */
export function checkFacts(facts) {
  const problems = [];
  if (facts.version !== 1) {
    problems.push(`version is ${JSON.stringify(facts.version)}, not 1`);
  }
  if (typeof facts.organisation !== "string" || !facts.organisation.trim()) {
    problems.push("organisation must be a non-empty string");
  }
  if (!Array.isArray(facts.domains) || !facts.domains.length || !facts.domains.every((d) => typeof d === "string" && HOSTNAME.test(d))) {
    problems.push("domains must be a non-empty list of lower-case host names, such as example.com, without scheme or path");
  }
  if (!isStringList(facts.sms_sender_ids)) {
    problems.push("sms_sender_ids must be a list of strings");
  }
  if (!Array.isArray(facts.phone_numbers) || !facts.phone_numbers.every((p) => typeof p === "string" && E164.test(p))) {
    problems.push("phone_numbers must be a list of numbers in E.164 form, such as +447700900123");
  }
  if (!isStringList(facts.never_asks)) {
    problems.push("never_asks must be a list of strings");
  }
  for (const field of ["desk", "report"]) {
    if (!isHttpUrl(facts[field])) {
      problems.push(`${field} must be an http or https URL`);
    }
  }
  return problems;
}
