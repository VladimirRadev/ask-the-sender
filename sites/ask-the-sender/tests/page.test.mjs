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

/**
 * A stand-in for the desk's action bridge that answers with the parcel desk's real reads.
 */
async function parcelBridge() {
  const { ACTIONS } = await import("../../marrow-point-parcel/site-actions.js");
  const sent = [];
  const client = {
    disposed: false,
    async request(type, payload) {
      sent.push({type, ...payload});
      if (type === "catalog") {
        return ACTIONS.map(({name, inputSchema, effect}) => ({name, inputSchema, effect}));
      }
      return ACTIONS.find((action) => action.name === payload.name).execute(payload.args);
    },
    dispose() {
      client.disposed = true;
    },
  };
  return {client, sent};
}

test("a published desk gets an Ask button whose consent names every value it sends", async () => {
  page.box.value = Messages.PARCEL_SCAM;
  await pressCheck();
  assert.equal(page.desk.hidden, false);
  assert.equal(page.deskAsk.textContent, "Ask Marrow Point Parcel");
  assert.equal(page.deskConsent.textContent, "Pressing the button sends only MP-48213 and marrowpoint-parcel-help.example to Marrow Point Parcel's own Sender Desk at https://marrow-point-parcel.github.io, through its action bridge. Nothing else of the message leaves this page.");
});

test("Ask sends only the reference and the link domain, and shows the desk's answers", async () => {
  const {client, sent} = await parcelBridge();
  const original = App.connectDesk;
  let base = null;
  App.connectDesk = async (url) => {
    base = url;
    return client;
  };
  try {
    page.box.value = `${Messages.VISITOR_PRIVATE}\n${Messages.PARCEL_SCAM}`;
    await pressCheck();
    await page.deskAsk.handlers.click[0]();
  } finally {
    App.connectDesk = original;
  }
  assert.equal(base, "https://marrow-point-parcel.github.io/");
  assert.deepEqual(sent.map(({type, name, args}) => [type, name, args]), [
    ["catalog", undefined, undefined],
    ["execute", "check_contact", {value: "marrowpoint-parcel-help.example"}],
    ["execute", "check_reference", {reference: "MP-48213"}],
  ]);
  assert.ok(!JSON.stringify(sent).includes("900777"), "The visitor's own number must never reach the desk.");
  const lines = page.deskAnswers.children.map((item) => item.textContent);
  assert.equal(lines[0], "marrowpoint-parcel-help.example: Marrow Point Parcel says this is not its own. Its own: marrow-point-parcel.github.io.");
  assert.equal(lines[1], "MP-48213: Marrow Point Parcel says: Out for delivery today. No fee is due.");
  assert.equal(client.disposed, true);
  assert.equal(page.deskAsk.getAttribute("aria-disabled"), "false");
});

test("one failed desk read keeps the answers that already arrived", async () => {
  const {client, sent} = await parcelBridge();
  const request = client.request;
  client.request = async (type, payload) => {
    if (payload?.name === "check_reference") {
      sent.push({type, ...payload});
      throw new Error("Timed out");
    }
    return request(type, payload);
  };
  const original = App.connectDesk;
  App.connectDesk = async () => client;
  try {
    page.box.value = Messages.PARCEL_SCAM;
    await pressCheck();
    await page.deskAsk.handlers.click[0]();
  } finally {
    App.connectDesk = original;
  }
  assert.deepEqual(page.deskAnswers.children.map((item) => item.textContent), [
    "marrowpoint-parcel-help.example: Marrow Point Parcel says this is not its own. Its own: marrow-point-parcel.github.io.",
    "MP-48213: the desk could not check it.",
  ]);
  assert.equal(client.disposed, true);
});

test("the Ask button is described by the line that names what it sends", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<button [^>]*id="verdict-desk-ask"[^>]*aria-describedby="verdict-desk-consent"/);
});

test("connectDesk turns a missing manifest or bridge into a plain sentence", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("<html>Not found</html>", {status: 404});
    await assert.rejects(App.connectDesk("https://desk.example/"), {message: "The company's website did not answer."});
    globalThis.fetch = async () => new Response(JSON.stringify({brand: "Desk"}), {status: 200});
    await assert.rejects(App.connectDesk("https://desk.example/"), {message: "This desk shares no action bridge."});
  } finally {
    globalThis.fetch = original;
  }
});

test("a desk with nothing to ask in the message is offered only through the assistant", async () => {
  page.box.value = Messages.BANK_CODE;
  await pressCheck();
  assert.equal(page.desk.hidden, true);
  assert.match(page.company.textContent, /Its facts come from its own Sender Desk: ask it through the assistant\.$/);
});

test("a desk that cannot be reached leaves the verdict standing", async () => {
  const original = App.connectDesk;
  App.connectDesk = async () => {
    throw new Error("Action bridge unavailable.");
  };
  try {
    page.box.value = Messages.PARCEL_SCAM;
    await pressCheck();
    await page.deskAsk.handlers.click[0]();
  } finally {
    App.connectDesk = original;
  }
  assert.deepEqual(page.deskAnswers.children.map((item) => item.textContent), ["The desk did not answer: Action bridge unavailable. The verdict above still stands."]);
  assert.equal(page.label.textContent, "Not from Marrow Point Parcel");
});

test("a company without a published desk, or a message with nothing to ask, shows no Ask button", async () => {
  page.box.value = Messages.CURATED_SCAM;
  await pressCheck();
  assert.equal(page.desk.hidden, true);
  page.box.value = Messages.CARD_NO_LINK;
  await pressCheck();
  assert.equal(page.desk.hidden, true);
});

test("deskAnswer shows a fee, a missing record and a refusal in plain sentences", () => {
  assert.equal(App.deskAnswer("Marrow Point Parcel", "MP-51990", {ok: true, exists: true, status: "Held at the depot", fee_due: true, fee: "3.20 EUR import duty", how_to_pay: "Pay at the counter."}),
    "MP-51990: Marrow Point Parcel says: Held at the depot. Due: 3.20 EUR import duty. Pay at the counter.");
  assert.equal(App.deskAnswer("Marrow Point Parcel", "MP-99999", {ok: true, exists: false, note: "No such parcel"}), "MP-99999: No such parcel.");
  assert.equal(App.deskAnswer("Marrow Point Parcel", "x", {ok: false, reason: "Give a value"}), "x: the desk could not check it. Give a value.");
  assert.equal(App.deskAnswer("Marrow Point Parcel", "x", null), "x: the desk could not check it.");
  assert.equal(App.deskAnswer("Marrow Point Parcel", "x", {ok: true}), "x: the desk gave no answer this page can read.");
});

test("a real company that gives no answers is said to have confirmed and denied nothing", async () => {
  page.box.value = Messages.CURATED_GENUINE;
  await pressCheck();
  assert.match(page.company.textContent, /Example Post does not answer questions here yet, so nobody has confirmed this message or denied it\. Type \S+ into your browser yourself/);
  page.box.value = Messages.PLAIN;
  await pressCheck();
  assert.match(page.company.textContent, /nobody to ask\. Nobody has confirmed it or denied it\.$/);
});

test("a desk that is too slow is given up, and asked nothing afterwards", async () => {
  const original = App.connectDesk;
  let connect;
  let asked = 0;
  let disposed = 0;
  App.connectDesk = () => new Promise((resolve) => { connect = resolve; });
  App.PATIENCE = 20;
  try {
    await assert.rejects(App.ask({ name: "X", base: "https://desk.example/", references: [], contacts: ["a.example"] }), {message: "There was no answer within 0.02 seconds."});
    connect({ request: async () => { asked += 1; }, dispose: () => { disposed += 1; } });
    await new Promise((resolve) => setTimeout(resolve, 5));
  } finally {
    App.connectDesk = original;
    App.PATIENCE = 15000;
  }
  assert.deepEqual([asked, disposed], [0, 1]);
});

test("an answer that is already in survives the time limit", async () => {
  const original = App.connectDesk;
  App.connectDesk = async () => ({
    request: (method, call) => {
      if (method === "catalog") {
        return Promise.resolve([{name: "check_contact", effect: "read", inputSchema: {required: ["value"]}}, {name: "check_reference", effect: "read", inputSchema: {required: ["reference"]}}]);
      }
      return call.name === "check_contact" ? Promise.resolve({ok: true, belongs: false}) : new Promise(() => {});
    },
    dispose() {},
  });
  App.PATIENCE = 30;
  try {
    assert.deepEqual(await App.ask({name: "X", base: "https://desk.example/", references: ["MP-1"], contacts: ["a.example"]}), [["a.example", {ok: true, belongs: false}], ["MP-1", null]]);
  } finally {
    App.connectDesk = original;
    App.PATIENCE = 15000;
  }
});
