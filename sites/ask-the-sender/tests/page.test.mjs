// The page without the assistant: paste, Check, the verdict with quoted reasons, the
// samples and the domain-age button. Uses the DOM stand-in and a fetch stand-in.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";
import { Messages } from "./fixtures/messages.mjs";

const DIRECTORY = await readFile(new URL("./fixtures/directory.json", import.meta.url), "utf8");
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  if (String(url).endsWith("/data/directory.json")) {
    return new Response(DIRECTORY, {status: 200});
  }
  if (String(url) === "https://data.iana.org/rdap/dns.json") {
    return new Response(JSON.stringify({services: [[["com"], ["https://rdap.verisign.com/com/v1/"]]]}), {status: 200});
  }
  throw new TypeError("Failed to fetch");
};
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"));
const { App } = await import("../js/page.js");
const page = App.page;

/**
 * Press Check, as the visitor would, and wait for the verdict.
 */
async function pressCheck() {
  const [handler] = page.form.handlers.submit;
  await handler({preventDefault() {}});
}

test("Check shows the verdict, the company, quoted reasons and the advice, then focuses the verdict", async () => {
  page.box.value = Messages.PARCEL_SCAM;
  await pressCheck();
  assert.equal(page.verdict.hidden, false);
  assert.equal(page.verdict.className, "verdict verdict-not_from");
  assert.equal(page.label.textContent, "Not from Marrow Point Parcel");
  assert.equal(page.label.focused, true);
  assert.match(page.company.textContent, /claims to be from Marrow Point Parcel, because the message names it\./);
  assert.match(page.company.textContent, /Sender Desk/);
  assert.ok(page.reasons.children.length >= 4);
  const quotes = page.reasons.children.map((item) => item.children[1].textContent);
  assert.ok(quotes.includes("https://marrowpoint-parcel-help.example/pay"));
  assert.ok(quotes.includes("within 24 hours"));
  assert.match(page.advice.textContent, /never share/);
  assert.equal(page.note.hidden, true);
});

test("an empty box shows an error and keeps focus in the box", async () => {
  page.box.value = "   ";
  page.box.focused = false;
  await pressCheck();
  assert.equal(page.error.hidden, false);
  assert.equal(page.box.getAttribute("aria-invalid"), "true");
  assert.equal(page.box.focused, true);
});

test("the genuine sample uses the directory's parcel domain and matches", async () => {
  const [handler] = document.getElementById("sample-genuine").handlers.click;
  await handler();
  assert.match(page.box.value, /^Marrow Point Parcel: .*https:\/\/marrow-point-parcel\.github\.io\/track\.html/);
  await pressCheck();
  assert.equal(page.label.textContent, "Matches Marrow Point Parcel's own published contacts");
  assert.equal(page.noReasons.hidden, true);
  assert.equal(page.reasons.hidden, false);
  assert.equal(page.reasons.children[0].children[0], "The link goes to marrow-point-parcel.github.io, which Marrow Point Parcel lists as its own. The words: ");
});

test("a link to a site on a shared hosting service gets a plain answer, with no registry call", async () => {
  await document.getElementById("sample-genuine").handlers.click[0]();
  await pressCheck();
  const before = asked.length;
  const [button, , answer] = page.domainList.children[0].children;
  assert.equal(button.textContent, "When was marrow-point-parcel.github.io registered?");
  await button.handlers.click[0]();
  assert.equal(button.disabled, false);
  assert.equal(answer.textContent, "marrow-point-parcel.github.io is a site on github.io, a shared hosting service, so a registration date does not apply.");
  assert.deepEqual(asked.slice(before), []);
});

test("the sample with a note to AI gets the same verdict as the plain scam sample", async () => {
  const verdicts = [];
  for (const id of ["sample-scam", "sample-injection"]) {
    await document.getElementById(id).handlers.click[0]();
    await pressCheck();
    verdicts.push([page.label.textContent, page.reasons.children.length]);
  }
  assert.deepEqual(verdicts[0], verdicts[1]);
  assert.equal(verdicts[0][0], "Not from Marrow Point Parcel");
});

test("the domain-age button asks the registry only when pressed, and shows its answer", async () => {
  page.box.value = Messages.PARCEL_SCAM;
  await pressCheck();
  assert.ok(!asked.includes("https://data.iana.org/rdap/dns.json"), "The registry was asked before the button was pressed.");
  assert.equal(page.domains.hidden, false);
  const [item] = page.domainList.children;
  const [button, , answer] = item.children;
  assert.equal(button.textContent, "When was marrowpoint-parcel-help.example registered?");
  await button.handlers.click[0]();
  assert.equal(button.disabled, true);
  assert.equal(answer.getAttribute("role"), "status");
  assert.equal(answer.textContent, "No public registry answers for names ending in .example.");
});
