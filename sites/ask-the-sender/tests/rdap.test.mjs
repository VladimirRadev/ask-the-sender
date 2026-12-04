// The registration-date look-up (RDAP), with a stand-in for fetch: no request leaves.
import assert from "node:assert/strict";
import test from "node:test";
import { Rdap } from "../js/rdap.js";

const BOOTSTRAP = {
  services: [
    [["com", "net"], ["https://rdap.verisign.com/com/v1/"]],
    [["io"], ["https://rdap.identitydigital.services/rdap/"]],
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
