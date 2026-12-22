// Writes the Proof page's data: the numbers of set B and every text the checker got wrong, without personal data and
// with links that cannot be opened.
//   node proof/show.mjs <source folder>
// <source folder>/names.json lists, per text id, the names of people to hide. Digits, codes and link paths are hidden here.
import { readFileSync, writeFileSync } from "node:fs";

const folder = process.argv[2];
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const texts = read(`${folder}/texts.json`);
const names = read(`${folder}/names.json`);
const run = read(new URL("./results-B.json", import.meta.url));

/** The text as the page may show it. */
function shown(id) {
  let text = texts[id];
  for (const name of names[id] ?? []) {
    if (!text.includes(name)) {
      throw new Error(`${id}: "${name}" is not in the text`);
    }
    text = text.replaceAll(name, "[name]");
  }
  return text
    .replace(/\S+@\S+/g, "[address]")
    .replace(/(?:https?:\/\/\s*)?((?:[a-z0-9-]+\.)+[a-z]{2,})(\/\S*)?/gi, (all, host, path) => (/\d\.\d/.test(host) ? all : `${host.replaceAll(".", "[.]")}${path ? "/…" : ""}`))
    .replace(/\d[\d,]*,[\d,]*(?:\.\d+)?/g, "###")
    .replace(/\b(?=\w*\d\w*\d\w*\d)[\w-]{4,}\b/g, "###")
    .replace(/\d{3,}/g, "###");
}

const mistakes = run.results.filter((result) => !result.right).map((result) => ({ group: result.id.slice(2, -3), said: result.verdict, text: shown(result.id) }));
const out = { groups: run.groups, mistakes };
writeFileSync(new URL("../sites/ask-the-sender/data/proof.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(mistakes.length, "mistakes shown");
