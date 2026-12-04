// The registration-date look-up (RDAP), with a stand-in for fetch: no request leaves.
import assert from "node:assert/strict";
import test from "node:test";
import { Rdap } from "../js/rdap.js";

const BOOTSTRAP = {
  services: [
    [["com", "net"], ["https://rdap.verisign.com/com/v1/"]],
    [["io"], ["https://rdap.identitydigital.services/rdap/"]],
    [["uk"], ["https://rdap.nominet.uk/uk/"]],
  ],
};

/**
 * Replace fetch with answers by URL and record what was asked.
 *
 * :param answers: URL to {status, body}.
 * :return: The list of requested URLs.
 */
function fakeFetch(answers) {
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const answer = answers[String(url)];
    if (!answer) {
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify(answer.body), {status: answer.status});
  };
  return asked;
}

test("the registration date comes from the registry that IANA names for the domain's ending", async () => {
  const asked = fakeFetch({
    [Rdap.BOOTSTRAP]: {status: 200, body: BOOTSTRAP},
    "https://rdap.verisign.com/com/v1/domain/parcel-help.com": {status: 200, body: {events: [
      {eventAction: "last changed", eventDate: "2026-12-02T10:00:00Z"},
      {eventAction: "registration", eventDate: "2026-11-30T08:15:00Z"},
    ]}},
  });
  const result = await Rdap.registration("track.parcel-help.com", new Date("2026-12-04T12:00:00Z"));
  assert.deepEqual(result, {ok: true, domain: "parcel-help.com", date: "2026-11-30", days: 4});
  assert.deepEqual(asked, [Rdap.BOOTSTRAP, "https://rdap.verisign.com/com/v1/domain/parcel-help.com"]);
});

test("an ending with no public registry, such as .example, sends the domain nowhere", async () => {
  const asked = fakeFetch({[Rdap.BOOTSTRAP]: {status: 200, body: BOOTSTRAP}});
  const result = await Rdap.registration("marrowpoint-parcel-help.example");
  assert.equal(result.ok, false);
  assert.match(result.reason, /\.example/);
  assert.deepEqual(asked, [Rdap.BOOTSTRAP]);
});

test("a domain the registry does not know, and an unreachable registry, give a plain reason", async () => {
  fakeFetch({[Rdap.BOOTSTRAP]: {status: 200, body: BOOTSTRAP}, "https://rdap.verisign.com/com/v1/domain/nobody-here.com": {status: 404, body: {}}});
  const unknown = await Rdap.registration("nobody-here.com");
  assert.equal(unknown.ok, false);
  assert.match(unknown.reason, /no record/);
  fakeFetch({});
  const down = await Rdap.registration("parcel-help.com");
  assert.equal(down.ok, false);
  assert.match(down.reason, /could not be reached/);
});

test("the registered domain keeps two-part country endings and sites on hosting services whole", () => {
  assert.equal(Rdap.registeredDomain("www.barclays.co.uk"), "barclays.co.uk");
  assert.equal(Rdap.registeredDomain("barclays.co.uk"), "barclays.co.uk");
  assert.equal(Rdap.registeredDomain("marrow-point-parcel.github.io"), "marrow-point-parcel.github.io");
  assert.equal(Rdap.registeredDomain("track.marrow-point-parcel.github.io"), "marrow-point-parcel.github.io");
  assert.equal(Rdap.registeredDomain("marrowpoint-parcel-help.example"), "marrowpoint-parcel-help.example");
  assert.equal(Rdap.registeredDomain("www.dhl.com"), "dhl.com");
  assert.equal(Rdap.registeredDomain("dhl.com"), "dhl.com");
});

test("barclays.co.uk is asked as barclays.co.uk, not co.uk", async () => {
  const asked = fakeFetch({
    [Rdap.BOOTSTRAP]: {status: 200, body: BOOTSTRAP},
    "https://rdap.nominet.uk/uk/domain/barclays.co.uk": {status: 200, body: {events: [{eventAction: "registration", eventDate: "1996-08-01T00:00:00Z"}]}},
  });
  const result = await Rdap.registration("www.barclays.co.uk", new Date("2026-12-04T12:00:00Z"));
  assert.equal(result.domain, "barclays.co.uk");
  assert.equal(result.date, "1996-08-01");
  assert.deepEqual(asked, [Rdap.BOOTSTRAP, "https://rdap.nominet.uk/uk/domain/barclays.co.uk"]);
});

test("dhl.com is asked at the .com registry", async () => {
  const asked = fakeFetch({
    [Rdap.BOOTSTRAP]: {status: 200, body: BOOTSTRAP},
    "https://rdap.verisign.com/com/v1/domain/dhl.com": {status: 200, body: {events: [{eventAction: "registration", eventDate: "1993-02-23T05:00:00Z"}]}},
  });
  const result = await Rdap.registration("www.dhl.com", new Date("2026-12-04T12:00:00Z"));
  assert.deepEqual([result.ok, result.domain, result.date], [true, "dhl.com", "1993-02-23"]);
  assert.deepEqual(asked, [Rdap.BOOTSTRAP, "https://rdap.verisign.com/com/v1/domain/dhl.com"]);
});

test("a site on a shared hosting service gets a plain answer and sends nothing anywhere", async () => {
  const asked = fakeFetch({[Rdap.BOOTSTRAP]: {status: 200, body: BOOTSTRAP}});
  for (const host of ["marrow-point-parcel.github.io", "parcel-fee.netlify.app", "pay.parcel-fee.pages.dev"]) {
    assert.ok(Rdap.hostingService(host), host);
    const result = await Rdap.registration(host);
    assert.equal(result.ok, false);
    assert.match(result.reason, /is a site on \S+, a shared hosting service, so a registration date does not apply\.$/);
  }
  assert.equal((await Rdap.registration("marrow-point-parcel.github.io")).reason, "marrow-point-parcel.github.io is a site on github.io, a shared hosting service, so a registration date does not apply.");
  assert.deepEqual(asked, []);
  assert.equal(Rdap.hostingService("dhl.com"), null);
  assert.equal(Rdap.hostingService("github.io"), null);
});
