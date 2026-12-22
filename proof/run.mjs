// Runs the checker of the page over the frozen real texts and writes the numbers and the mistakes of the Proof page.
//   python3 -I proof/pick_texts.py <source folder>      (once; writes <source folder>/texts.json)
//   node proof/run.mjs <source folder> <A|B> <out.json> [checker.js]
//
// Scoring, fixed before the first run:
//   scam text: right when the verdict is "not_from" or "warning"; wrong when it is "cannot_tell" or "matches".
//   real text: right when the verdict is "cannot_tell" or "matches"; wrong (a false alarm) when it is "warning" or "not_from".
// No text is opened, called or answered: links are only read as words, and every text is checked on this machine.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [folder, set, out, checker = new URL("../sites/ask-the-sender/js/checker.js", import.meta.url).pathname] = process.argv.slice(2);
if (!out || !["A", "B"].includes(set)) {
  console.error("usage: node proof/run.mjs <source folder> <A|B> <out.json> [checker.js]");
  process.exit(2);
}
const { Checker } = await import(pathToFileURL(resolve(checker)).href);
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const entries = read(new URL("../sites/ask-the-sender/data/directory.json", import.meta.url)).entries;
const texts = read(`${folder}/texts.json`);
const rows = read(new URL("./texts.json", import.meta.url)).filter((row) => row.id.startsWith(set));

const groups = {};
const results = [];
for (const row of rows) {
  const text = texts[row.id];
  if (createHash("sha256").update(text).digest("hex") !== row.sha256) {
    throw new Error(`${row.id} is not the frozen text`);
  }
  const { verdict, company, reasons } = Checker.check(text, entries);
  const scam = row.id.includes("-scam-");
  const flagged = verdict === "not_from" || verdict === "warning";
  const group = groups[row.id.slice(2, -3)] ??= { texts: 0, right: 0 };
  group.texts += 1;
  group.right += Number(scam === flagged);
  results.push({
    id: row.id, right: scam === flagged, verdict, rules: [...new Set(reasons.map((reason) => reason.rule))],
    ...(company && { company: company.name, link_not_official: reasons.some((reason) => reason.rule === "link_not_official") }),
  });
}
writeFileSync(out, `${JSON.stringify({ set, groups, results }, null, 1)}\n`);
console.log(set, JSON.stringify(groups));
