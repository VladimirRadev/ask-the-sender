// The first screen without a browser: what goes to the company, what the card may say, and
// that silence or a refusal never turns into an answer.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";

const HTML = await readFile(new URL("../index.html", import.meta.url), "utf8");
const DIRECTORY = await readFile(new URL("./fixtures/directory.json", import.meta.url), "utf8");
let trackPage = 200;
globalThis.fetch = async (url) => (String(url).includes("track.html") ? new Response("", { status: trackPage }) : new Response(DIRECTORY, { status: 200 }));
globalThis.document = StubDocument.fromHtml(HTML);
const { App } = await import("../js/page.js");
const { AskScene } = await import("../js/ask.js");
AskScene.TRAVEL = 0;

// The text on the phone as a browser reads it: the markup without its tags.
const MESSAGE = HTML.match(/id="ask-message">(.*?)<\/p>/s)[1].replace(/<[^>]+>/g, "");
const SCAM = "marrowpoint-parcel-help.example";
const NO = { ok: true, belongs: false, official: ["marrow-point-parcel.github.io"] };
const TODAY = { ok: true, exists: true, status: "Out for delivery today", fee_due: false };

/**
 * Press the button with a stand-in for the company's desk.
 *
 * :param ask: What stands in for App.ask().
 * :return: The scene after the answer, and everything it says.
 */
async function press(ask) {
  const original = App.ask;
  App.ask = ask;
  const scene = new AskScene(StubDocument.fromHtml(HTML));
  scene.message.textContent = MESSAGE;
  try {
    await scene.ask();
  } finally {
    App.ask = original;
  }
  const words = (element) => [element.textContent, ...element.children.map(words)].filter(Boolean).join(" ");
  return { scene, said: words(scene.reply) };
}

test("the text on the phone is the parcel fee sample of the checker", () => {
  assert.equal(MESSAGE, App.SAMPLES["sample-scam"]);
});

test("the button sends only the parcel number and the link's domain, and the card says what the desk said", async () => {
  let sent;
  const { scene, said } = await press(async (question) => {
    sent = question;
    return [[SCAM, NO], ["MP-48213", TODAY]];
  });
  assert.deepEqual(sent, { name: "Marrow Point Parcel", base: "https://marrow-point-parcel.github.io/", references: ["MP-48213"], contacts: [SCAM] });
  assert.equal(scene.scene.dataset.state, "answered");
  assert.match(said, /Marrow Point Parcel answers from marrow-point-parcel\.github\.io/);
  assert.match(said, /This link is not ours\./);
  assert.match(said, /MP-48213: Out for delivery today\. No fee is due\./);
  assert.equal(scene.companyPage.src, "https://marrow-point-parcel.github.io/track.html?ref=MP-48213");
  assert.equal(scene.passOn.hidden, false);
  assert.match(scene.passOnText.textContent, /It says: "This link is not ours\." .* So don't tap the link\.$/);
  assert.equal(scene.button.getAttribute("aria-disabled"), "false");
});

test("a missing tracking page leaves the picture in place and the answer on the phone", async () => {
  trackPage = 404;
  const { scene, said } = await press(async () => [[SCAM, NO], ["MP-48213", TODAY]]);
  trackPage = 200;
  assert.equal(scene.scene.dataset.state, "answered");
  assert.match(said, /This link is not ours\./);
  assert.equal(scene.companyPage.src, undefined);
});

test("a company that does not answer gets no words put in its mouth", async () => {
  for (const ask of [async () => { throw new Error("The company's website did not answer."); }, async () => [[SCAM, null], ["MP-48213", null]], async () => [[SCAM, "yes"], ["MP-48213", { ok: false, reason: "Busy." }]]]) {
    const { scene, said } = await press(ask);
    assert.equal(scene.scene.dataset.state, "unanswered");
    assert.match(said, /Marrow Point Parcel did not answer\./);
    assert.match(said, /No answer is not a yes/);
    assert.doesNotMatch(said, /ours|safe|No fee/i);
    assert.equal(scene.passOn.hidden, true);
  }
});

test("an answer about the parcel alone does not speak about the link", async () => {
  const { scene, said } = await press(async () => [[SCAM, null], ["MP-48213", TODAY]]);
  assert.equal(scene.scene.dataset.state, "unanswered");
  assert.match(said, /No answer about the link\./);
  assert.equal(scene.passOnText.textContent, "I asked Marrow Point Parcel on its own website, marrow-point-parcel.github.io. It did not say whether the link is its own, so leave the link alone. MP-48213: Out for delivery today. No fee is due.");
});

test("the stamp and the struck-out link belong to a no, never to a yes", async () => {
  const yes = await press(async () => [[SCAM, { ok: true, belongs: true }], ["MP-48213", TODAY]]);
  assert.equal(yes.scene.scene.dataset.ours, "true");
  assert.match(yes.said, /This link is ours\./);
  const no = await press(async () => [[SCAM, NO]]);
  assert.equal(no.scene.scene.dataset.ours, "false");
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  const stamped = css.split("\n").filter((rule) => /NOT OURS|line-through/.test(rule));
  assert.equal(stamped.length, 2);
  for (const rule of stamped) {
    assert.match(rule, /\[data-ours="false"\]/);
  }
});

test("ours needs an answer for every link, and one foreign link is enough for not ours", () => {
  const question = { name: "X", references: [], contacts: ["a.example", "b.example"] };
  const read = (...replies) => AskScene.read(question, replies).belongs;
  assert.equal(read(["a.example", { belongs: true }], ["b.example", { belongs: true }]), true);
  assert.equal(read(["a.example", { belongs: true }], ["b.example", null]), null);
  assert.equal(read(["a.example", { belongs: true }], ["b.example", { belongs: false }]), false);
  assert.equal(read(["a.example", { belongs: "true" }], ["b.example", { belongs: 1 }]), null);
});

test("no script of the page writes markup from a message or a desk", async () => {
  for (const file of ["ask.js", "page.js", "directory-page.js", "proof-page.js"]) {
    assert.doesNotMatch(await readFile(new URL(`../js/${file}`, import.meta.url), "utf8"), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, file);
  }
});
