// The directory page and the kit page: the directory's entries with where their facts come
// from, and the links and landmarks every page of the site shares.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";

const fixture = JSON.parse(await readFile(new URL("./fixtures/directory.json", import.meta.url), "utf8"));
// A crawled desk's facts are third-party text, so a non-https link must never become a link.
fixture.entries.push({
  trust: "community-curated",
  desk: null,
  facts: {version: 1, organisation: "Bad Link Post", domains: ["bad.example"], sms_sender_ids: [], phone_numbers: [], never_asks: []},
  sources: ["javascript:alert(1)"],
  checked: "2026-12-04",
});
let answer = () => new Response(JSON.stringify(fixture), {status: 200});
globalThis.fetch = async (url) => {
  assert.ok(String(url).endsWith("/data/directory.json"), `The page asked ${url}.`);
  return answer();
};
const PAGES = {};
for (const name of ["index.html", "directory.html", "kit.html"]) {
  PAGES[name] = await readFile(new URL(`../${name}`, import.meta.url), "utf8");
}
globalThis.document = StubDocument.fromHtml(PAGES["directory.html"]);
const { DirectoryPage } = await import("../js/directory-page.js");
const { Directory } = await import("../js/checker.js");
await DirectoryPage.shown;
const page = DirectoryPage.page;

/** The entry whose heading is a company's name. */
function entry(name) {
  return page.list.children.find((item) => item.children[0].textContent === name);
}

/** The description list of an entry, as {term: description element}. */
function terms(item) {
  const found = {};
  const list = item.children.find((child) => child.tag === "dl");
  for (let index = 0; index < list.children.length; index += 2) {
    found[list.children[index].textContent] = list.children[index + 1];
  }
  return found;
}

test("the directory lists every entry and says how many", () => {
  assert.equal(page.list.hidden, false);
  assert.equal(page.list.children.length, 4);
  assert.equal(page.status.textContent, "4 companies listed.");
});

test("a company's own desk shows its check date, its facts, its desk and its report page", () => {
  const item = entry("Marrow Point Parcel (fictional demo company)");
  assert.equal(item.children[1].textContent, "Published by the company: its own Sender Desk has passed every nightly check since 2026-12-04.");
  const facts = terms(item);
  assert.equal(facts["Web domains"].textContent, "marrow-point-parcel.github.io");
  assert.equal(facts["SMS sender names"].textContent, "MPPARCEL");
  assert.equal(facts["Phone numbers"].textContent, "+447700900123");
  assert.match(facts["Never asks for by message"].textContent, /card number/);
  const [desk] = facts["Sender Desk"].children;
  assert.equal(desk.tag, "a");
  assert.equal(desk.href, "https://marrow-point-parcel.github.io/parcel_desk");
  assert.equal(facts["Report a fake message"].children[0].href, "https://marrow-point-parcel.github.io/report.html");
});

test("a curated brand says it is not published by the brand and links its sources", () => {
  const item = entry("Example Post");
  assert.equal(item.children[1].textContent, "Community-curated, not published by the brand.");
  const facts = terms(item);
  assert.equal(facts["Sender Desk"], undefined);
  assert.equal(facts["Never asks for by message"], undefined);
  const [source] = facts["Copied from"].children;
  assert.equal(source.tag, "a");
  assert.equal(source.href, "https://example.com/");
});

test("a link that is not https is shown as text, not as a link", () => {
  const facts = terms(entry("Bad Link Post"));
  assert.deepEqual(facts["Copied from"].children, ["javascript:alert(1)"]);
});

test("an unreadable directory says so and hides the empty list", async () => {
  answer = () => new Response("Not found", {status: 404});
  Directory.loading = null;
  await page.show();
  assert.equal(page.list.hidden, true);
  assert.equal(page.status.textContent, "The directory is empty or could not be read.");
});

test("every page has a language, a working skip link, one h1 and the same three-page menu", () => {
  for (const [name, html] of Object.entries(PAGES)) {
    assert.match(html, /<html lang="en">/, name);
    const skip = html.match(/class="skip-link" href="#([\w-]+)"/);
    assert.ok(skip && html.includes(`id="${skip[1]}"`), `${name} has no skip link to an id in the page.`);
    assert.equal(html.match(/<h1[\s>]/g).length, 1, name);
    for (const target of ["./", "directory.html", "kit.html"]) {
      assert.ok(html.includes(`<a href="${target}"`), `${name} does not link ${target}.`);
    }
    const current = html.match(/<a href="([^"]+)" aria-current="page">/);
    assert.equal(current && current[1], name === "index.html" ? "./" : name, `${name} does not mark itself in the menu.`);
  }
});

test("the directory asks companies to add themselves with the kit, and the kit page offers the folder", () => {
  assert.match(PAGES["directory.html"], /<section id="add"[\s\S]*<a href="kit.html">[\s\S]*<\/section>/);
  assert.ok(PAGES["kit.html"].includes('href="https://github.com/VladimirRadev/ask-the-sender/tree/main/kit/sender-desk"'));
  assert.ok(PAGES["kit.html"].includes('href="https://github.com/VladimirRadev/ask-the-sender/archive/refs/heads/main.zip"'));
});
