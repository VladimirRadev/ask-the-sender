// Compile the Sender Desk directory into Ask the Sender's network (design section 4.3).
//
// Usage, from the repository root, after the crawl:
//   node tools/compile_directory.mjs [--directory sites/ask-the-sender/data/directory.json]
//        [--site sites/ask-the-sender] [--runtime <runtime folder>]
//
// Only desks with trust "published" (they passed every check of crawler/validate.mjs) on
// https become reachable. The script rewrites the four places that name them, and nothing
// else: link_labels, the sender_liaison agent's "tools" and its "For <company>, call <desk>."
// instruction line in ask_the_sender.hocon, and allowed_peers in agent-manifest.json. Every other desk is refused by the runtime, so it
// fails closed. Then it rebuilds ask_the_sender.network.json with the official
// build_network.mjs and runs build_network.mjs --check. It exits 1 when either fails.

import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseHocon } from "./agentify-website/runtime/hocon.js";

const NETWORK = "ask_the_sender";
const LIAISON = "sender_liaison";
// The liaison's instruction line that names the desks, as deskLine writes it.
const DESK_LINE = /^- (?:For |No company ).*call nothing\.$/m;
// A desk name goes into the liaison's instructions: plain words on one line, at most 80 characters.
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} &.,'-]{0,79}$/u;
const BUILD = fileURLToPath(new URL("./agentify-website/scripts/build_network.mjs", import.meta.url));

/**
 * Pick the desks the liaison may call.
 *
 * :param directory: The parsed directory.json.
 * :return: {desks: [network URL], labels: {network URL: company name}, peers: [origin],
 *   skipped: [{desk, reason}]} for desks left out because of their name or network name.
 */
export function compileDirectory(directory) {
  const compiled = { desks: [], labels: {}, peers: [], skipped: [] };
  const networks = new Set();
  for (const entry of directory.entries || []) {
    let url = null;
    try {
      url = new URL(entry.desk);
    } catch (error) {
      continue;
    }
    if (entry.trust !== "published" || url.protocol !== "https:" || compiled.desks.includes(entry.desk)) {
      continue;
    }
    // The consent card's name: the organisation without a note in brackets, as the checker names it.
    const name = String(entry.facts.organisation).replace(/\s*\(.*\)\s*$/, "");
    const network = url.pathname.split("/").pop();
    const reason = !NAME.test(name)
      ? `The name ${JSON.stringify(name)} is not plain letters, digits, spaces and . , ' & - on one line of at most 80 characters.`
      : networks.has(network) ? `Another desk already uses the network name ${network}.` : null;
    if (reason) {
      compiled.skipped.push({ desk: entry.desk, reason });
      continue;
    }
    networks.add(network);
    compiled.desks.push(entry.desk);
    compiled.labels[entry.desk] = name;
    if (!compiled.peers.includes(url.origin)) {
      compiled.peers.push(url.origin);
    }
  }
  return compiled;
}

/**
 * Write the liaison's instruction line that says which desk to call for which company.
 *
 * :param compiled: The result of compileDirectory.
 * :return: The line; the runtime names each desk tool by the last part of its URL.
 */
export function deskLine(compiled) {
  const calls = compiled.desks.map((url) => `For ${compiled.labels[url]}, call ${new URL(url).pathname.split("/").pop()}.`);
  return calls.length ? `- ${calls.join(" ")} Any other company has no desk: say so and call nothing.` : "- No company has a desk yet: say so and call nothing.";
}

/**
 * Write the compiled desks into the network's HOCON text and the manifest's text.
 *
 * :param hocon: The text of ask_the_sender.hocon.
 * :param manifest: The text of agent-manifest.json.
 * :param compiled: The result of compileDirectory.
 * :return: {hocon, manifest}, the new texts.
 * :raises Error: When a place cannot be found, or the edit would change anything else.
 */
export function applyCompiled(hocon, manifest, compiled) {
  const labels = Object.entries(compiled.labels).map(([url, name]) => `${JSON.stringify(url)}: ${JSON.stringify(name)}`);
  let text = replaceBlock(hocon, /^([ \t]*)"link_labels"\s*[:=]?\s*\{/m, 0, labels, "{", "}");
  const liaison = text.search(new RegExp(`"name"\\s*[:=]\\s*"${LIAISON}"`));
  if (liaison < 0) {
    throw new Error(`The network has no agent named ${LIAISON}.`);
  }
  const old = DESK_LINE.exec(text.slice(liaison));
  if (old === null) {
    throw new Error(`The ${LIAISON} agent has no desk line ("- For <company>, call <desk>. ... call nothing.").`);
  }
  const line = deskLine(compiled);
  text = text.slice(0, liaison + old.index) + line + text.slice(liaison + old.index + old[0].length);
  text = replaceBlock(text, /^([ \t]*)"tools"\s*[:=]\s*\[/m, liaison, compiled.desks.map((url) => JSON.stringify(url)), "[", "]");

  // Self-check: the parsed network must differ only in the places just written.
  const expected = parseHocon(hocon);
  const agent = expected.tools.find((tool) => tool.name === LIAISON);
  expected.link_labels = compiled.labels;
  agent.tools = compiled.desks;
  agent.instructions = agent.instructions.replace(old[0], () => line);
  if (JSON.stringify(parseHocon(text)) !== JSON.stringify(expected)) {
    throw new Error("The rewrite would change more than link_labels and the liaison's tools and desk line. Check the HOCON layout.");
  }
  const doc = JSON.parse(manifest);
  doc.allowed_peers = compiled.peers;
  return { hocon: text, manifest: `${JSON.stringify(doc, null, 2)}\n` };
}

/**
 * Replace the contents of the first object or array that a key opens after a position.
 *
 * :param text: The HOCON text.
 * :param key: A multiline regex for the key line, ending at the opening bracket; group 1 is the indent.
 * :param from: Where to start looking.
 * :param items: The new items, as HOCON text.
 * :param open: "{" or "[".
 * :param close: "}" or "]".
 * :return: The new text.
 */
function replaceBlock(text, key, from, items, open, close) {
  const match = key.exec(text.slice(from));
  if (match === null) {
    throw new Error(`Cannot find ${key} in the network.`);
  }
  const indent = match[1];
  const start = from + match.index + match[0].length - 1;
  const end = closingBracket(text, start);
  const body = items.length ? `${open}\n${items.map((item) => `${indent}    ${item}`).join(",\n")}\n${indent}${close}` : `${open}${close}`;
  return text.slice(0, start) + body + text.slice(end + 1);
}

/** Return the index of the bracket that closes the one at start, skipping strings and comments. */
function closingBracket(text, start) {
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text.startsWith('"""', index)) {
      const quote = text.indexOf('"""', index + 3);
      index = quote < 0 ? -1 : quote + 2;
    } else if (text[index] === '"') {
      index += 1;
      while (index < text.length && text[index] !== '"') {
        index += text[index] === "\\" ? 2 : 1;
      }
    } else if (text[index] === "#" || text.startsWith("//", index)) {
      index = text.indexOf("\n", index);
    } else if (text[index] === "[" || text[index] === "{") {
      depth += 1;
    } else if (text[index] === "]" || text[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
    if (index < 0) {
      break;
    }
  }
  throw new Error("Unbalanced brackets in the network.");
}

async function main(argv) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const options = { directory: `${root}sites/ask-the-sender/data/directory.json`, site: `${root}sites/ask-the-sender`, runtime: null };
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index].replace(/^--/, "");
    if (!(key in options) || argv[index + 1] === undefined) {
      throw new Error(`Unknown option or missing value: ${argv[index]}`);
    }
    options[key] = argv[index + 1];
  }
  const hoconFile = path.join(options.site, `${NETWORK}.hocon`);
  const manifestFile = path.join(options.site, "agent-manifest.json");
  const compiled = compileDirectory(JSON.parse(await readFile(options.directory, "utf8")));
  for (const skip of compiled.skipped) {
    console.log(`SKIPPED ${skip.desk}: ${skip.reason}`);
  }
  const out = applyCompiled(await readFile(hoconFile, "utf8"), await readFile(manifestFile, "utf8"), compiled);
  await writeFile(hoconFile, out.hocon);
  await writeFile(manifestFile, out.manifest);
  console.log(`${compiled.desks.length} published desk(s) reachable: ${compiled.desks.join(", ") || "none"}.`);
  const args = [BUILD, hoconFile, "--manifest", manifestFile, ...(options.runtime ? ["--runtime", options.runtime] : [])];
  for (const extra of [[], ["--check"]]) {
    const run = spawnSync(process.execPath, [...args, ...extra], { encoding: "utf8" });
    process.stdout.write(run.stdout + run.stderr);
    if (run.status !== 0) {
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
