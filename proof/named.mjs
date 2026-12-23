// Counts the scam texts of both sets that name one of the ten real companies of the directory, in any spelling seen, and
// how many of their links go to an address on that company's list. Prints one line per text; opens nothing.
//   node proof/named.mjs <source folder>
import { readFileSync } from "node:fs";
import { Checker } from "../sites/ask-the-sender/js/checker.js";

const texts = JSON.parse(readFileSync(`${process.argv[2]}/texts.json`, "utf8"));
const { entries } = JSON.parse(readFileSync(new URL("../sites/ask-the-sender/data/directory.json", import.meta.url), "utf8"));
const SPELLINGS = {
  "DHL": /D[\s-]?H[\s-]?L\b/i, "UPS": /\bU\.?P\.?S\b/i, "FedEx": /fed ?ex/i, "USPS": /\bU[\s.-]*S[\s.-]*P[\s.-]*S\b/i,
  "Royal Mail": /royal ?mail|rylm/i, "Barclays": /barclay/i, "Chase": /\bchase\b/i, "Bank of America": /\bb ?of ?a\b|bank of america|\bboa\b/i,
  "Wells Fargo": /wells ?fargo/i, "Citi": /\bciti\b/i,
};
let named = 0;
let official = 0;
for (const [id, text] of Object.entries(texts)) {
  // Only the words count: a company's name inside a link names nobody.
  const words = text.replace(/\S+[./]\S+/g, (word) => (Checker.hostOf(word.replace(/^[^a-z]+|[^a-z0-9/]+$/gi, "")) ? " " : word));
  const companies = Object.keys(SPELLINGS).filter((name) => SPELLINGS[name].test(words));
  if (!id.includes("-scam-") || !companies.length) {
    continue;
  }
  const domains = entries.filter((entry) => companies.includes(Checker.nameOf(entry))).flatMap((entry) => entry.facts.domains);
  const links = Checker.extract(text).links.map((link) => link.host);
  named += 1;
  official += Number(links.some((host) => Checker.isOfficial(domains, host)));
  console.log(id, companies.join(" + "), links.length);
}
console.log(`${named} scam texts name a listed company; ${official} of them link to its own address`);
