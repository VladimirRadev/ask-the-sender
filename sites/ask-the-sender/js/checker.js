// The deterministic message checker of Ask the Sender (design section 2.3) and the Sender
// Desk directory look-up. Code, not a language model, gives the verdict, so text inside a
// message, such as a note to AI assistants, cannot change it. This module reads no page,
// so the page, its actions and the action bridge all share it.
import { Rdap } from "./rdap.js";

/**
 * Checks a message against the companies in the Sender Desk directory.
 *
 * A directory entry is {trust, desk, facts, sources, checked}, where facts is the
 * company's sender-facts.json (design section 3.4) and trust is "published" (the company's
 * own desk) or "community-curated" (official domains copied from the brand's website).
 */
export class Checker {
  /**
   * The four verdicts. None of them says a message is safe.
   */
  static VERDICTS = ["not_from", "warning", "matches", "cannot_tell"];

  /**
   * Shown with every verdict, because a match only means the contacts are the company's own.
   */
  static ADVICE = "Whatever the verdict, never share a PIN, a one-time code or card details by message, "
    + "and reach the company through the address you know, not through a link in the message.";

  /**
   * Top-level names reserved for examples and tests (RFC 2606), so no real site uses them.
   */
  static RESERVED_TLDS = ["example", "test", "invalid", "localhost"];

  /**
   * Link shorteners hide where a link really goes.
   */
  static SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "t.ly", "goo.gl", "is.gd", "ow.ly", "cutt.ly", "rebrand.ly", "shorturl.at", "tiny.cc", "rb.gy"];

  /**
   * What a message can ask for. "never" finds the matching line in a company's never_asks.
   */
  static REQUESTS = [
    // Cash at the door is how real couriers are paid, so "pay ... by cash" is not counted.
    {kind: "payment", text: "asks you to pay", pattern: /\b(?:pay(?!(?:[^.!?\n]|\.(?=\d)){0,40}(?:\b(?:by|in) cash\b|\(cash\b))|make (?:a|the|your|this) payment|(?:unpaid|outstanding|overdue|pending|remaining) (?:\w+ ){0,2}(?:fees?|charges?|amount|balance|payment|duty|tax)|fees?|(?:customs|shipping|delivery|redelivery|service) (?:charges?|costs?|payment)|settle(?:ment)?)\b/i, never: /pay/i},
    // The word alone is a receipt as often as a request, so it counts only beside an unknown link.
    {kind: "payment", text: "speaks of a payment and gives you a link", link: true, pattern: /\bpayments?\b/i, never: /pay/i},
    {kind: "card", text: "asks for card details", pattern: /\b(?:card (?:number|details)|cvv|cvc|expiry date|bank details)\b/i, never: /card/i},
    // Only when the message wants the code from you: "Your PIN is 4821" gives one, "Reply with your PIN" asks for one.
    {kind: "code", text: "asks for a PIN, a password or a one-time code", pattern: /(?<=\b(?:reply|respond|send|text|enter|type|insert|give|provide|share|confirm|verify|tell|forward|submit|update|what|need|needs|require|requires|want)\b[^.!?\n]{0,60})\b(?:pin|one[- ]time (?:code|password|passcode)|otp|verification code|security code|passcode|password)\b|\b(?:pin|one[- ]time (?:code|password|passcode)|otp|verification code|security code|passcode|password)(?= (?:is |are )?(?:required|needed|necessary)\b)/i, never: /\b(?:pin|code|password)\b/i},
    // Harmless without a link, so check() counts it only beside a link that is not the company's own.
    {kind: "details", text: "asks you to enter or confirm your details through a link", link: true, pattern: /\b(?:updat\w+|confirm\w*|verify|validate|provide|complete|fill(?:ing)?(?: in)?|correct)\b[^.!?\n]{0,40}\b(?:address|details|informations?|identity|account|activity|profile|kyc|pan ?card)\b/i, never: /\b(?:details|address)\b/i},
    {kind: "app", text: "asks you to install an app", pattern: /\b(?:install|download)\b[^.\n]{0,40}?\b(?:app|application|apk)\b|\.apk\b/i, never: /\bapp\b|install/i},
  ];

  /**
   * Pressure to act before thinking.
   */
  static URGENCY = /\b(?:within \d+ (?:minutes?|hours?|days?)|immediately|urgent(?:ly)?|final (?:notice|warning|reminder)|last chance|act now|as soon as possible|asap|suspended|locked|blocked|deactivated|will be (?:returned|cancelled|canceled|closed|suspended|deleted|blocked))\b/i;

  /**
   * Bad news about a parcel or an account. Together with a link that is not known to be the
   * company's own, it is the shape of most scam texts, and of some real ones.
   */
  static PROBLEM = /\b(?:missed (?:you|our|your)|(?:could|did|was|were) ?n[o'’]t (?:be |able |deliver|make |request |authori[sz]e )|attempted to deliver|(?:no ?one|nobody) was (?:at )?home|can ?not|can['’]t|unable|fail(?:ed|ure)|unsuccessful|incorrect|wrong|incomplete|invalid|on hold|hold (?:was|has been) placed|(?:be|been|will) (?:return|block)(?:ed)?|return to sender|suspended|locked|frozen|restricted|disabled|deactivated|unusual|suspicious|unauthori[sz]ed|fraud\w*|expired|not you|(?:was|were|did) ?n[o'’]t (?:you|authori[sz]ed)|not (?:made|done|authori[sz]ed|recogni[sz]ed?) by you|do not recogni[sz]e)\b/i;

  /**
   * A word with a capital I for an l, or a 0 or 1 for a letter, such as "parceI" or
   * "del1vered": a way past spam filters that no company needs.
   */
  static DISGUISED = /(?<![\w./@-])(?:[A-Za-z][a-z]*[a-z]I+(?:[aeiouy][a-z]*)?|[A-Z]I[aeiouy][a-z]{2,}|[a-z]{2,}[01][a-z]{2,})(?![\w/@-]|\.\w)/;

  /**
   * A request after one of these words in the same clause is a statement, such as "we will
   * never ask for your PIN" or "nothing to pay", not a request.
   */
  static NEGATION = /\b(?:never|not|no|nothing|don['’]t|won['’]t)\b/i;

  /**
   * Digits that stand in for letters in lookalike domains.
   */
  static LOOKALIKE_DIGITS = {0: "o", 1: "l", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b"};

  /**
   * Input of check_message, shared by the page's action and the bridge's.
   */
  static CHECK_INPUT = {
    type: "object",
    additionalProperties: false,
    properties: {
      text: {
        type: "string",
        minLength: 1,
        maxLength: 5000,
        description: "The whole message, as received. Required in practice: without it the check is refused, and the page's paste box is never read.",
      },
    },
  };

  /**
   * Input of find_sender, shared by the page's action and the bridge's.
   */
  static FIND_INPUT = {
    type: "object",
    additionalProperties: false,
    required: ["name_or_domain"],
    properties: {
      name_or_domain: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "A company name, an SMS sender name or a web domain, such as the company or a link from website_check_message.",
      },
    },
  };

  /**
   * Check a message and give one of four verdicts, each reason with the words that caused it.
   *
   * :param text: The message.
   * :param entries: The directory entries.
   * :return: {verdict, label, company, reasons, found, advice} and a note without a directory.
   */
  static check(text, entries) {
    const found = Checker.extract(text);
    const reasons = [];
    // What matched the company's facts: shown only under a Matches verdict, so it can say why.
    const matched = [];
    const claimed = Checker.claimedCompany(text, found.links, entries);
    const entry = claimed?.entry;
    const unknown = found.links.some((link) => !entry || !Checker.isOfficial(entry.facts.domains || [], link.host));
    let compared = 0;
    let contradictions = 0;
    if (entry) {
      const name = Checker.nameOf(entry);
      const curated = entry.trust !== "published";
      const facts = entry.facts;
      const owned = curated ? `is one of the official domains listed for ${name} (community-curated, not published by the brand)` : `${name} lists as its own`;
      const notOwned = curated ? `is not on the community-curated list of ${name}'s official domains. That list is not complete and not published by the brand` : `is not one of ${name}'s own published domains`;
      if (facts.domains?.length) {
        for (const link of found.links) {
          compared += 1;
          if (!Checker.isOfficial(facts.domains, link.host)) {
            contradictions += 1;
            reasons.push({rule: "link_not_official", text: `The link goes to ${link.host}, which ${notOwned}.`, evidence: link.raw});
          } else {
            matched.push({rule: "link_official", text: `The link goes to ${link.host}, which ${owned}.`, evidence: link.raw});
          }
        }
      }
      if (facts.phone_numbers?.length) {
        for (const phone of found.phones) {
          compared += 1;
          if (!facts.phone_numbers.some((own) => Checker.samePhone(own, phone))) {
            contradictions += 1;
            reasons.push({rule: "phone_not_official", text: `The number ${phone} is not one of ${name}'s own published numbers.`, evidence: phone});
          } else {
            matched.push({rule: "phone_official", text: `The number ${phone} is one of ${name}'s own published numbers.`, evidence: phone});
          }
        }
      } else {
        // A number nobody can compare blocks a match. Every entry lists domains, so links are always compared.
        for (const phone of found.phones) {
          reasons.push({rule: "phone_unchecked", text: `The number ${phone} cannot be checked: ${name}'s entry lists no phone numbers.`, evidence: phone});
        }
      }
      for (const asked of found.requests) {
        const line = (facts.never_asks || []).find((never) => asked.request.never.test(never));
        if (line && (unknown || !asked.request.link)) {
          contradictions += 1;
          asked.contradicted = true;
          reasons.push({rule: "never_asks", text: `The message ${asked.request.text}, but ${name} says it never asks for "${line}".`, evidence: asked.evidence});
        }
      }
    }
    for (const link of found.links) {
      const imitated = Checker.lookalike(link.host, entries);
      if (imitated) {
        reasons.push({rule: "lookalike", text: `${link.host} looks like ${imitated.domain}, the domain of ${Checker.nameOf(imitated.entry)}, but it is not that domain.`, evidence: link.raw});
      }
      const tld = link.host.split(".").pop();
      if (Checker.RESERVED_TLDS.includes(tld)) {
        reasons.push({rule: "reserved_domain", text: `${link.host} ends in .${tld}, a name reserved for examples, so no real company's website can use it.`, evidence: link.raw});
      }
      if (Checker.SHORTENERS.includes(link.host)) {
        reasons.push({rule: "shortener", text: `${link.host} is a link shortener, which hides where the link really goes.`, evidence: link.raw});
      }
    }
    for (const asked of found.requests) {
      if (!asked.contradicted && (unknown || !asked.request.link)) {
        reasons.push({rule: "request", text: `The message ${asked.request.text}.`, evidence: asked.evidence});
      }
    }
    const problem = unknown && Checker.PROBLEM.exec(text);
    if (problem) {
      reasons.push({rule: "problem_and_link", text: "The message tells you about a problem and gives you a link for it. Scam texts work like that, and some real ones do too.", evidence: problem[0].trim()});
    }
    const disguised = Checker.DISGUISED.exec(text);
    if (disguised) {
      reasons.push({rule: "disguised_word", text: "A word is written with a look-alike letter or digit, a trick to get past spam filters.", evidence: disguised[0]});
    }
    const urgency = Checker.URGENCY.exec(text);
    if (urgency) {
      reasons.push({rule: "urgency", text: "The message pushes you to act fast, a common pressure trick.", evidence: urgency[0]});
    }
    const verdict = Checker.verdictOf(entry, contradictions, compared, reasons.length);
    if (verdict === "matches") {
      reasons.unshift(...matched);
    }
    const result = {
      verdict: verdict,
      label: Checker.labelOf(verdict, entry),
      company: entry ? {name: Checker.nameOf(entry), trust: entry.trust, desk: entry.desk || null, domains: entry.facts.domains || [], found_by: claimed.how} : null,
      reasons: reasons,
      found: {
        links: found.links.map((link) => link.host),
        phones: found.phones,
        amounts: found.amounts,
        references: found.references,
        asks: found.requests.map((asked) => asked.request.kind),
      },
      advice: Checker.ADVICE,
    };
    if (!entries.length) {
      result.note = "The Sender Desk directory could not be read, so only the pattern checks ran.";
    }
    return result;
  }

  /**
   * Pick the verdict. A company's own word (its published facts) outranks patterns. A match
   * needs every contact compared and no other sign at all: no request, no urgency.
   *
   * :param entry: The claimed company's entry, or undefined.
   * :param contradictions: Contacts or requests that contradict its facts.
   * :param compared: Contacts compared with its published lists.
   * :param signs: All reasons found.
   * :return: One of VERDICTS.
   */
  static verdictOf(entry, contradictions, compared, signs) {
    if (entry && contradictions) {
      // Only a company's own desk can say what is not from it.
      return entry.trust === "published" ? "not_from" : "warning";
    }
    if (entry && compared && !signs) {
      return "matches";
    }
    return signs ? "warning" : "cannot_tell";
  }

  /**
   * Word a verdict for the visitor.
   *
   * :param verdict: One of VERDICTS.
   * :param entry: The claimed company's entry, or undefined.
   * :return: The label.
   */
  static labelOf(verdict, entry) {
    const name = entry ? Checker.nameOf(entry) : "";
    if (verdict === "not_from") {
      return `Not from ${name}`;
    }
    if (verdict === "matches") {
      return entry.trust === "published"
        ? `Matches ${name}'s own published contacts`
        : `Matches the official domains listed for ${name} (community-curated)`;
    }
    return verdict === "warning" ? "Warning signs" : "Cannot tell";
  }

  /**
   * Find the links, email domains, phone numbers, amounts, references and requests.
   *
   * :param text: The message.
   * :return: The findings; each link is {raw, host} and each request {request, evidence}.
   */
  static extract(text) {
    // Full links anywhere, even glued to a word ("here:https://…"); bare domains word by word.
    const candidates = [];
    for (const match of text.matchAll(/https?:\/\/[^\s<>"'\])]+/gi)) {
      candidates.push({index: match.index, raw: match[0].replace(/[.,;:!?]+$/, "")});
    }
    for (const match of text.matchAll(/\S+/g)) {
      if (!match[0].includes("://")) {
        // A colon before a letter glues words together, as in "visit:help.example/x" or "real.example:fake.example".
        for (const word of match[0].split(/:(?=[\p{L}])/u)) {
          candidates.push({index: match.index, raw: word.replace(/^[("'<[]+|[)"'>\].,;:!?]+$/g, "")});
        }
      }
    }
    const links = [];
    for (const {raw} of candidates.sort((a, b) => a.index - b.index)) {
      const host = Checker.hostOf(raw);
      if (host && !links.some((link) => link.host === host)) {
        links.push({raw: raw, host: host});
      }
    }
    const phones = [];
    for (const match of text.matchAll(/(?<![\w+])\+?\d[\d ().-]{7,18}\d(?!\w)/g)) {
      const digits = match[0].replace(/\D/g, "").length;
      // Dates such as 05.12.2026 and times such as 10:00 are not numbers to call.
      const dated = /^\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/.test(match[0]) || text[match.index + match[0].length] === ":";
      if (digits >= 9 && digits <= 15 && !dated) {
        phones.push(match[0]);
      }
    }
    const requests = [];
    for (const request of Checker.REQUESTS) {
      if (requests.some((found) => found.request.kind === request.kind)) {
        continue;
      }
      for (const match of text.matchAll(new RegExp(request.pattern, "gi"))) {
        // The clause before the match: a full stop or comma inside a number does not end it.
        if (!Checker.NEGATION.test(text.slice(0, match.index).split(/[.,;:!?](?!\d)|\n/).pop())) {
          requests.push({request: request, evidence: match[0]});
          break;
        }
      }
    }
    return {
      links: links,
      phones: phones,
      amounts: [...text.matchAll(/[€$£]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:EUR|USD|GBP|BGN)\b/g)].map((match) => match[0]),
      references: [...new Set(text.match(/\b[A-Z]{2,4}-?\d{4,10}\b/g) || [])],
      requests: requests,
    };
  }

  /**
   * Read the host of a link, a bare domain or an email address in one word of a message.
   *
   * :param word: The word, without surrounding punctuation.
   * :return: The lowercase host, or "" when the word is none of these.
   */
  static hostOf(word) {
    if (/^https?:\/\//i.test(word)) {
      try {
        return new URL(word).hostname;
      } catch {
        return "";
      }
    }
    // Any case and any script: new URL lowercases the host and writes other scripts as punycode (xn--).
    const bare = /^(?:[^\s@]+@)?((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,24})(?:[/:?#]\S*)?$/u.exec(word);
    const tld = bare ? bare[1].split(".").pop() : "";
    // shortcut: a top-level name in mixed case, such as "hold.Pay" or "EUR.Thanks", is a missing space after a full stop, not a link; a typo such as "now.see" still reads as one.
    if (!bare || (tld !== tld.toLowerCase() && tld !== tld.toUpperCase())) {
      return "";
    }
    try {
      return new URL(`http://${bare[1]}`).hostname;
    } catch {
      return "";
    }
  }

  /**
   * Find the company a message claims to be from: the one it names first, else the one
   * whose domain a link uses, else the one a link imitates.
   *
   * :param text: The message.
   * :param links: The links from extract().
   * :param entries: The directory entries.
   * :return: {entry, how}, or null.
   */
  static claimedCompany(text, links, entries) {
    let first = null;
    for (const entry of entries) {
      for (const name of Checker.namesOf(entry)) {
        // A curated brand's name only in its own case, so "follow-ups" does not name UPS.
        const match = new RegExp(`(?<![\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`, entry.trust === "published" ? "i" : "").exec(text);
        if (match && (!first || match.index < first.index)) {
          first = {entry: entry, how: "the message names it", index: match.index};
        }
      }
    }
    if (first) {
      return {entry: first.entry, how: first.how};
    }
    for (const link of links) {
      const owner = entries.find((entry) => Checker.isOfficial(entry.facts.domains || [], link.host));
      if (owner) {
        return {entry: owner, how: "a link goes to its domain"};
      }
    }
    for (const link of links) {
      const imitated = Checker.lookalike(link.host, entries);
      if (imitated) {
        return {entry: imitated.entry, how: "a link imitates its domain"};
      }
    }
    return null;
  }

  /**
   * Find the official domain a host imitates, if any.
   *
   * :param host: A host that a message links to.
   * :param entries: The directory entries.
   * :return: {entry, domain}, or null when the host is official or imitates nothing.
   */
  static lookalike(host, entries) {
    if (entries.some((entry) => Checker.isOfficial(entry.facts.domains || [], host))) {
      return null;
    }
    const labels = host.split(".").slice(0, -1);
    // The top-level name is left out, so "prize.example" does not imitate example.com.
    const tokens = labels.flatMap((label) => label.split("-")).map(Checker.squash);
    // Each label from its start and from after each hyphen, so "purchase" does not imitate "chase".
    const starts = labels.flatMap((label) => label.split("-").map((part, index, parts) => Checker.squash(parts.slice(index).join(""))));
    const own = Rdap.registeredDomain(host).split(".")[0];
    for (const entry of entries) {
      for (const domain of entry.facts.domains || []) {
        const label = domain.replace(/^www\./, "").split(".")[0];
        const brand = Checker.squash(label);
        // A curated list is not complete: the brand's own name under another ending, such as dhl.de, is only unlisted.
        if (brand.length < 3 || (entry.trust !== "published" && own === label && !Rdap.hostingService(host))) {
          continue;
        }
        // Short brands only as a whole word, so "groups" does not imitate "ups".
        const long = brand.length >= 5 && (starts.some((start) => start.startsWith(brand))
          || labels.some((part) => Checker.distance(Checker.squash(part), brand) === 1));
        if (tokens.includes(brand) || long) {
          return {entry: entry, domain: domain};
        }
      }
    }
    return null;
  }

  /**
   * Lowercase a domain part, turn lookalike digits into letters and drop the rest.
   *
   * :param text: A label or several.
   * :return: Letters only.
   */
  static squash(text) {
    return text.toLowerCase().replace(/[0134578]/g, (digit) => Checker.LOOKALIKE_DIGITS[digit]).replace(/[^a-z]/g, "");
  }

  /**
   * Count the single-letter edits between two words (Levenshtein distance).
   *
   * :param a: One word.
   * :param b: The other.
   * :return: The number of edits.
   */
  static distance(a, b) {
    let row = Array.from({length: b.length + 1}, (unused, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      const next = [i];
      for (let j = 1; j <= b.length; j += 1) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      row = next;
    }
    return row[b.length];
  }

  /**
   * Say whether a host is one of the domains or below one of them.
   *
   * :param domains: Official domains.
   * :param host: A host.
   * :return: True when the host is official.
   */
  static isOfficial(domains, host) {
    return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  }

  /**
   * Compare two phone numbers written in any format.
   *
   * :param a: One number.
   * :param b: The other.
   * :return: True when they are the same number.
   */
  static samePhone(a, b) {
    // shortcut: compares the last 9 digits, so +44 7700 900123 and 07700 900123 match; upgrade to full E.164 parsing if desks list numbers from many countries.
    const tail = (number) => number.replace(/\D/g, "").slice(-9);
    return tail(a) === tail(b);
  }

  /**
   * Give a company's display name: its organisation without the part in brackets.
   *
   * :param entry: A directory entry.
   * :return: The name.
   */
  static nameOf(entry) {
    return entry.facts.organisation.replace(/\s*\(.*\)\s*$/, "");
  }

  /**
   * Give the names a message may use for a company: its name and its SMS sender names.
   *
   * :param entry: A directory entry.
   * :return: The names.
   */
  static namesOf(entry) {
    return [Checker.nameOf(entry), ...(entry.facts.sms_sender_ids || [])];
  }

  /**
   * Find a company in the directory by name, SMS sender name, domain or link.
   *
   * :param query: What the visitor or the agent has.
   * :param entries: The directory entries.
   * :return: The company's entry as plain facts, or {ok: false, reason}.
   */
  static findSender(query, entries) {
    const wanted = String(query).trim().toLowerCase();
    const host = Checker.hostOf(wanted);
    const exact = (entry) => (host && Checker.isOfficial(entry.facts.domains || [], host))
      || Checker.namesOf(entry).some((name) => name.toLowerCase() === wanted);
    const partial = (entry) => wanted.length >= 3 && Checker.namesOf(entry).some((name) => name.toLowerCase().includes(wanted));
    const entry = entries.find(exact) || entries.find(partial);
    if (!entry) {
      return {ok: false, reason: `No company in the Sender Desk directory matches "${String(query).trim()}". That says nothing about whether a message is real.`};
    }
    const facts = entry.facts;
    return {
      ok: true,
      organisation: facts.organisation,
      trust: entry.trust === "published" ? "published by the company" : "community-curated, not published by the brand",
      domains: facts.domains || [],
      sms_sender_ids: facts.sms_sender_ids || [],
      phone_numbers: facts.phone_numbers || [],
      never_asks: facts.never_asks || [],
      desk: entry.desk || null,
      report: facts.report || null,
      sources: entry.sources || [],
      checked: entry.checked || null,
    };
  }
}

/**
 * Loads the Sender Desk directory from this site's own origin, once per page.
 */
export class Directory {
  /**
   * The directory file, next to the page.
   */
  static URL = new URL("../data/directory.json", import.meta.url).href;

  /**
   * The entries, once loaded.
   */
  static loading = null;

  /**
   * Give the directory's entries, or none when it cannot be read.
   *
   * :return: A promise of the entries.
   */
  static entries() {
    Directory.loading ??= Directory.load();
    return Directory.loading;
  }

  /**
   * Fetch and read the directory.
   *
   * :return: A promise of the entries, or [] when the file is missing or broken.
   */
  static async load() {
    try {
      const response = await fetch(Directory.URL);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const directory = await response.json();
      return Array.isArray(directory.entries) ? directory.entries : [];
    } catch (error) {
      // The pattern checks still run; check() says the directory is missing.
      console.warn("The Sender Desk directory could not be read:", error.message);
      return [];
    }
  }
}
