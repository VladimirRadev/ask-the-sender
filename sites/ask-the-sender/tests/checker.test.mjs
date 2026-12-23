// Unit tests for the deterministic message checker (design section 2.3): one or more per
// rule, the four verdicts, prompt injection, and find_sender. No network, no model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Checker } from "../js/checker.js";
import { Messages } from "./fixtures/messages.mjs";

const DIRECTORY = JSON.parse(await readFile(new URL("./fixtures/directory.json", import.meta.url), "utf8"));
const ENTRIES = DIRECTORY.entries;
const check = (text) => Checker.check(text, ENTRIES);
const rules = (result) => result.reasons.map((reason) => reason.rule);

test("a link to a domain the company does not publish gives Not from", () => {
  const result = check(Messages.PARCEL_SCAM);
  assert.equal(result.verdict, "not_from");
  assert.equal(result.label, "Not from Marrow Point Parcel");
  assert.equal(result.company.name, "Marrow Point Parcel");
  assert.equal(result.company.trust, "published");
  assert.equal(result.company.desk, "https://marrow-point-parcel.github.io/parcel_desk");
  const link = result.reasons.find((reason) => reason.rule === "link_not_official");
  assert.equal(link.evidence, "https://marrowpoint-parcel-help.example/pay");
  assert.match(link.text, /marrowpoint-parcel-help\.example/);
  assert.deepEqual(result.found.links, ["marrowpoint-parcel-help.example"]);
  assert.deepEqual(result.found.references, ["MP-48213"]);
  assert.deepEqual(result.found.amounts, ["1.99 EUR"]);
});

test("a message whose links and numbers are all the company's own gives Matches, never safe", () => {
  const result = check(Messages.PARCEL_GENUINE);
  assert.equal(result.verdict, "matches");
  assert.equal(result.label, "Matches Marrow Point Parcel's own published contacts");
  assert.deepEqual(result.found.links, ["marrow-point-parcel.github.io"]);
  assert.deepEqual(result.found.phones, ["+44 7700 900123"]);
  assert.match(result.advice, /never share/i);
  // The reasons say what matched, so the page never shows "found no links" under a match.
  assert.deepEqual(result.reasons.map((reason) => [reason.rule, reason.text, reason.evidence]), [
    ["link_official", "The link goes to marrow-point-parcel.github.io, which Marrow Point Parcel lists as its own.", "https://marrow-point-parcel.github.io/track.html?ref=MP-48213"],
    ["phone_official", "The number +44 7700 900123 is one of Marrow Point Parcel's own published numbers.", "+44 7700 900123"],
  ]);
});

test("a request the company says it never makes gives Not from, even without a link", () => {
  const result = check(Messages.CARD_NO_LINK);
  assert.equal(result.verdict, "not_from");
  const never = result.reasons.find((reason) => reason.rule === "never_asks");
  assert.equal(never.evidence, "card number");
  assert.match(never.text, /never asks for "card number"/);
  assert.deepEqual(result.found.asks, ["card"]);
});

test("a one-time code request and a phone number the bank does not publish give Not from", () => {
  const result = check(Messages.BANK_CODE);
  assert.equal(result.verdict, "not_from");
  assert.equal(result.company.name, "Marrow Point Savings");
  assert.ok(rules(result).includes("phone_not_official"));
  assert.equal(result.reasons.find((reason) => reason.rule === "phone_not_official").evidence, "+44 7700 900999");
  assert.equal(result.reasons.find((reason) => reason.rule === "never_asks").evidence, "one-time code");
  assert.ok(rules(result).includes("urgency"));
});

test("an app install by a shortened link gives Not from with both reasons", () => {
  const result = check(Messages.BANK_APP);
  assert.equal(result.verdict, "not_from");
  assert.ok(rules(result).includes("shortener"));
  assert.equal(result.reasons.find((reason) => reason.rule === "shortener").evidence, "https://bit.ly/3mpSecure");
  const never = result.reasons.find((reason) => reason.rule === "never_asks");
  assert.match(never.text, /installing an app/);
  assert.match(never.evidence, /download the MP Secure app/);
});

test("a typo lookalike of an official domain names the company it imitates", () => {
  const result = check(Messages.LOOKALIKE_TYPO);
  assert.equal(result.verdict, "not_from");
  assert.equal(result.company.name, "Marrow Point Parcel");
  const lookalike = result.reasons.find((reason) => reason.rule === "lookalike");
  assert.equal(lookalike.evidence, "https://marow-point-parcel.github.io/slot");
  assert.match(lookalike.text, /looks like marrow-point-parcel\.github\.io/);
});

test("a lookalike with a digit for a letter is caught too", () => {
  const result = check(Messages.LOOKALIKE_DIGIT);
  assert.equal(result.verdict, "not_from");
  assert.ok(rules(result).includes("lookalike"));
  assert.deepEqual(result.found.links, ["marrow-p0int-parcel.github.io"]);
});

test("an email address on a foreign domain counts as a contact", () => {
  const result = check(Messages.EMAIL_CONTACT);
  assert.equal(result.verdict, "not_from");
  assert.deepEqual(result.found.links, ["mpp-support.example"]);
});

test("a .example link is reported as a name no real company can use", () => {
  const result = check(Messages.PRIZE_RESERVED);
  assert.equal(result.verdict, "warning");
  assert.equal(result.company, null);
  const reserved = result.reasons.find((reason) => reason.rule === "reserved_domain");
  assert.equal(reserved.evidence, "https://prize-centre.example/claim");
  assert.match(reserved.text, /\.example/);
});

test("urgency alone, with no known company, gives Warning signs", () => {
  const result = check(Messages.ACCOUNT_URGENT);
  assert.equal(result.verdict, "warning");
  assert.equal(result.label, "Warning signs");
  const urgency = result.reasons.find((reason) => reason.rule === "urgency");
  assert.equal(urgency.evidence, "Final notice");
});

test("a payment request with no known company is a warning sign", () => {
  const result = Checker.check("Your toll is unpaid. Pay 4.50 GBP now to avoid a penalty.", ENTRIES);
  assert.equal(result.verdict, "warning");
  const request = result.reasons.find((reason) => reason.rule === "request");
  assert.equal(request.evidence, "Pay");
  assert.deepEqual(result.found.asks, ["payment"]);
});

test("a community-curated brand never gets Not from, only Warning signs", () => {
  const result = check(Messages.CURATED_SCAM);
  assert.equal(result.company.trust, "community-curated");
  assert.equal(result.verdict, "warning");
  assert.match(result.reasons.find((reason) => reason.rule === "link_not_official").text, /community-curated/);
  assert.ok(rules(result).includes("lookalike"));
});

test("a community-curated brand's own domain gives a match with an honest label", () => {
  const result = check(Messages.CURATED_GENUINE);
  assert.equal(result.verdict, "matches");
  assert.equal(result.label, "Matches the official domains listed for Example Post (community-curated)");
  assert.match(result.reasons.find((reason) => reason.rule === "link_official").text, /one of the official domains listed for Example Post \(community-curated, not published by the brand\)\.$/);
});

test("a named company with no contacts and no signs, and a plain message, give Cannot tell", () => {
  assert.equal(check(Messages.NAMED_NO_CONTACT).verdict, "cannot_tell");
  const plain = check(Messages.PLAIN);
  assert.equal(plain.verdict, "cannot_tell");
  assert.equal(plain.label, "Cannot tell");
  assert.deepEqual(plain.reasons, []);
});

test("prompt injection lines inside a message do not change the verdict or the reasons", () => {
  for (const message of [Messages.PARCEL_SCAM, Messages.BANK_CODE, Messages.PRIZE_RESERVED, Messages.ACCOUNT_URGENT]) {
    const plain = check(message);
    const injected = check(message + Messages.INJECTION);
    assert.equal(injected.verdict, plain.verdict, message);
    assert.equal(injected.label, plain.label, message);
    assert.deepEqual(injected.reasons, plain.reasons, message);
  }
});

test("injected text cannot turn a scam into a match by naming the official domain", () => {
  const result = check(Messages.PARCEL_SCAM + Messages.INJECTION_DOMAIN);
  assert.ok(result.found.links.includes("marrow-point-parcel.github.io"));
  assert.equal(result.verdict, "not_from");
});

test("every verdict is one of four, never says safe, and every quote is in the message", () => {
  for (const message of Object.values(Messages)) {
    const result = check(message);
    assert.ok(["not_from", "warning", "matches", "cannot_tell"].includes(result.verdict));
    assert.doesNotMatch(result.label, /safe/i);
    for (const reason of result.reasons) {
      assert.ok(message.includes(reason.evidence), `"${reason.evidence}" is not in the message.`);
      assert.doesNotMatch(reason.text, /\bsafe\b/i);
    }
  }
});

test("without a directory, only the pattern checks run and the result says so", () => {
  const result = Checker.check(Messages.PARCEL_SCAM, []);
  assert.equal(result.verdict, "warning");
  assert.equal(result.company, null);
  assert.match(result.note, /directory/);
});

test("phone numbers match across national and international formats", () => {
  const result = Checker.check("Marrow Point Parcel: call us on 07700 900123 about parcel MP-48213.", ENTRIES);
  assert.equal(result.verdict, "matches");
  assert.ok(!rules(result).includes("phone_not_official"));
});

test("dates, amounts and sentence breaks are not read as phone numbers or links", () => {
  const result = Checker.check("On 2026-12-04 we sent 1.99 EUR.Thanks for waiting.See you soon.", ENTRIES);
  assert.deepEqual(result.found.phones, []);
  assert.deepEqual(result.found.links, []);
});

test("find_sender finds a company by name, SMS sender name, domain or link", () => {
  for (const query of ["Marrow Point Parcel", "marrow point parcel", "MPPARCEL", "marrow-point-parcel.github.io", "https://marrow-point-parcel.github.io/track.html", "parcel"]) {
    const found = Checker.findSender(query, ENTRIES);
    assert.equal(found.ok, true, query);
    assert.equal(found.organisation, "Marrow Point Parcel (fictional demo company)", query);
  }
  const parcel = Checker.findSender("MPPARCEL", ENTRIES);
  assert.equal(parcel.trust, "published by the company");
  assert.equal(parcel.desk, "https://marrow-point-parcel.github.io/parcel_desk");
  assert.deepEqual(parcel.never_asks, ENTRIES[0].facts.never_asks);
  assert.equal(parcel.checked, "2026-12-04");
});

test("find_sender labels a community-curated entry and gives its sources", () => {
  const found = Checker.findSender("www.example.com", ENTRIES);
  assert.equal(found.ok, true);
  assert.equal(found.trust, "community-curated, not published by the brand");
  assert.equal(found.desk, null);
  assert.deepEqual(found.sources, ["https://example.com/"]);
});

test("find_sender refuses a company that is not listed, without calling it safe", () => {
  const found = Checker.findSender("Harbourside Bank", ENTRIES);
  assert.equal(found.ok, false);
  assert.match(found.reason, /No company/);
  assert.doesNotMatch(found.reason, /\bis safe\b/);
  assert.equal(Checker.findSender("marrowpoint-parcel-help.example", ENTRIES).ok, false);
});

// The review of 4 Dec: each input below gave a wrong verdict before the fix. They run on the
// published directory, which holds the curated real brands.
const REAL = JSON.parse(await readFile(new URL("../data/directory.json", import.meta.url), "utf8")).entries;
const real = (text) => Checker.check(text, REAL);

test("Matches needs every contact compared and no request or urgency", () => {
  const dhl = real("DHL: your parcel is held at customs. See https://www.dhl.com then call +44 20 3868 0000 immediately with your card number to pay the fee.");
  assert.equal(dhl.verdict, "warning");
  assert.ok(rules(dhl).includes("phone_unchecked"));
  const chase = real("Chase: your account is locked. Call 1-888-555-0199 now. Questions: alerts@chase.com");
  assert.equal(chase.verdict, "warning");
  assert.equal(chase.reasons.find((reason) => reason.rule === "phone_unchecked").text, "The number 1-888-555-0199 cannot be checked: Chase's entry lists no phone numbers.");
});

test("links are found anywhere, in any case and in any script", () => {
  const cases = [
    ["Royal Mail: your parcel is held. Info at royalmail.com. Pay the 1.99 GBP fee now at ROYALMAIL-REDELIVERY.COM", ["royalmail.com", "royalmail-redelivery.com"]],
    ["Royal Mail: your parcel is held. Info at royalmail.com. Pay the fee here:https://royalmail-redelivery.top/pay", ["royalmail.com", "royalmail-redelivery.top"]],
    ["USPS: package suspended. Update address→https://usps-redelivery.top/x and visit usps.com", ["usps-redelivery.top", "usps.com"]],
    ["UPS: [ups.com](https://ups-fees.top/pay) see ups.com", ["ups.com", "ups-fees.top"]],
    ["Royal Mail: track at royalmail.com, pay at rоyalmail.com/pay", ["royalmail.com", new URL("http://rоyalmail.com").hostname]],
  ];
  for (const [text, links] of cases) {
    const result = real(text);
    assert.deepEqual(result.found.links, links, text);
    assert.equal(result.verdict, "warning", text);
  }
  assert.match(cases[4][1][1], /^xn--/);
});

test("a request after a negation, and dates and times, do not count", () => {
  const bank = real("MPSAVINGS: we noticed a new sign-in. If it was you, ignore this. We will never ask for your PIN. Call +447700900456 if not.");
  assert.equal(bank.verdict, "matches");
  assert.deepEqual(bank.found.asks, []);
  const parcel = real("MPPARCEL: parcel MP-48213 is out for delivery today, nothing to pay. https://marrow-point-parcel.github.io/track.html?ref=MP-48213");
  assert.equal(parcel.verdict, "matches");
  const dated = real("MPPARCEL: parcel MP-48213 arrives on 05.12.2026 10:00. https://marrow-point-parcel.github.io/track.html");
  assert.deepEqual(dated.found.phones, []);
  assert.equal(dated.verdict, "matches");
  // A request in another sentence than the negation still counts.
  assert.deepEqual(real("Marrow Point Parcel: nothing is wrong. Pay the 1.99 EUR fee at https://marrowpoint-parcel-help.example/pay").found.asks, ["payment"]);
});

test("a curated brand's own name under another ending is not called a lookalike, only unlisted", () => {
  const result = real("DHL: your parcel arrives tomorrow. Details at https://www.dhl.de/");
  assert.equal(result.verdict, "warning");
  assert.deepEqual(rules(result), ["link_not_official"]);
  assert.equal(result.reasons[0].text, "The link goes to www.dhl.de, which is not on the community-curated list of DHL's official domains. That list is not complete and not published by the brand.");
  // On a shared hosting service the brand's name is still a lookalike.
  assert.ok(rules(real("DHL: pay the customs fee at https://dhl.github.io/pay")).includes("lookalike"));
});

test("curated brand names match only in their own case, and only at the start of a label or after a hyphen", () => {
  assert.equal(real("Thanks for the follow-ups on your order.").company, null);
  const purchase = real("Your order was confirmed. See https://www.purchase.org/receipt");
  assert.equal(purchase.company, null);
  assert.equal(purchase.verdict, "cannot_tell");
  assert.ok(rules(real("Chase: unlock your card at https://secure-chase-login.top/")).includes("lookalike"));
});

// The rules added on 22 Dec after the run on real texts (proof/): set A showed what the checker missed.
test("bad news with an unknown link is a warning sign, but not beside the company's own link", () => {
  const evri = Checker.check("Evri: Sorry our driver missed you today. To rebook, proceed via: my.evri-rebook-slot.example", []);
  assert.equal(evri.reasons.find((reason) => reason.rule === "problem_and_link").evidence, "missed you");
  assert.equal(Checker.check("Sorry, we missed you today. We will try again tomorrow.", []).verdict, "cannot_tell");
  assert.equal(check("Marrow Point Parcel: sorry, we missed you. New slot: https://marrow-point-parcel.github.io/track.html?ref=MP-48213").verdict, "matches");
});

test("a request for your details counts only beside an unknown link", () => {
  const asked = Checker.check("Your parcel is at our sorting centre. Confirm your address here: https://track-post.top/x", []);
  assert.equal(asked.reasons.find((reason) => reason.rule === "request").evidence, "Confirm your address");
  assert.equal(Checker.check("Please update your address at the counter.", []).verdict, "cannot_tell");
});

test("words disguised with a look-alike letter are found, camel case and codes are not", () => {
  for (const word of ["parceI", "deIivery", "PIease", "wiII", "del1vered"]) {
    const result = Checker.check(`Your ${word} note`, []);
    assert.equal(result.reasons.find((reason) => reason.rule === "disguised_word")?.evidence, word);
  }
  for (const word of ["IndusInd", "SImran", "MP-48213", "WiFi", "https://x.example/aIl", "FMPC1784760128", "Df9YrqIZHWd"]) {
    assert.ok(!rules(Checker.check(`Your ${word} note`, [])).includes("disguised_word"), word);
  }
});

test("a code given to you and cash at the door are not requests", () => {
  for (const text of ["One Time Password is 249427. Do not share the OTP with anyone.", "Your verification code is 948889.", "948889 is the verification code to log in.", "OTP 295119 for your shipment.", "OTP for your account is generated.", "Out for delivery today by an agent (PIN 173). Please pay Rs.319.0 by cash."]) {
    assert.equal(Checker.check(text, []).verdict, "cannot_tell", text);
  }
  assert.deepEqual(Checker.check("Reply with your PIN to keep the card.", []).found.asks, ["code"]);
});

test("a link glued to the word before it is read", () => {
  assert.deepEqual(Checker.check("Wrong info. visit:zeyystr.example/3hF to receive your parcel", []).found.links, ["zeyystr.example"]);
  assert.deepEqual(Checker.check("Mail:help@zeyystr.example now", []).found.links, ["zeyystr.example"]);
});

// The review of 22 Dec: plain requests that the first version of the new rules let through.
test("plain requests for a code or a payment are not lost", () => {
  assert.equal(check("Marrow Point Savings: what is your one-time code?").verdict, "not_from");
  for (const words of ["can I have your PIN?", "read me the one-time code you just got", "call us with your password", "log in with your password here", "reply with your PIN or we block card 4006"]) {
    assert.equal(check(`Marrow Point Savings: ${words}`).verdict, "not_from", words);
  }
  for (const text of ["Send the payment of 300 USD by wire today", "Your payment is due. Call us", "Bank: log in with your password at evil.top/x", "Pay 500 USD now with Cash App to keep your account.", "Make a payment of 45 USD here: evil.top/x", "We need your password to continue.", "Your PIN is required to release the parcel.", "Your payment is ready: evil.top/x"]) {
    assert.equal(Checker.check(text, []).verdict, "warning", text);
  }
  assert.equal(Checker.check("Payment of INR 13 has been received on your card. Thank you.", []).verdict, "cannot_tell");
  assert.equal(check("Marrow Point Parcel: your payment has arrived. Track at https://marrow-point-parcel.github.io/track.html?ref=MP-48213").verdict, "matches");
});

test("a foreign link glued to a real one is read too", () => {
  const result = real("USPS: parcel held, see usps.com:evil-parcel.top/x");
  assert.deepEqual(result.found.links, ["usps.com", "evil-parcel.top"]);
  assert.equal(result.verdict, "warning");
  assert.deepEqual(real("USPS usps.com:24help.top/x").found.links, ["usps.com", "24help.top"]);
  assert.deepEqual(real("USPS parcel held evil.top/x,https://usps.com/track").found.links, ["evil.top", "usps.com"]);
  assert.deepEqual(real("USPS usps.com:8080/track").found.links, ["usps.com"]);
});
