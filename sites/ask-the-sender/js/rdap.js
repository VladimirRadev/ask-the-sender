// When was a domain registered? Asks the public RDAP registry (the successor of WHOIS).
// The page calls this only when the visitor presses the button, because it sends the
// domain to a third party (spec section 5, "Consent before contact"). It is not an agent tool.

/**
 * Looks up a domain's registration date through IANA's RDAP bootstrap file.
 */
export class Rdap {
  /**
   * IANA's list of which RDAP registry serves each top-level name.
   */
  static BOOTSTRAP = "https://data.iana.org/rdap/dns.json";

  /**
   * Give the registered domain of a host.
   *
   * :param host: A host, such as track.parcel-help.com.
   * :return: Its last two labels, such as parcel-help.com.
   */
  static registeredDomain(host) {
    // shortcut: the last two labels, so a.b.co.uk gives co.uk and x.github.io gives github.io; upgrade to the Public Suffix List if those cases matter.
    return host.split(".").slice(-2).join(".");
  }

  /**
   * Ask the registry when a host's domain was registered.
   *
   * :param host: The host from a message's link.
   * :param now: Today, for the age in days.
   * :return: A promise of {ok: true, domain, date, days} or {ok: false, domain, reason}.
   */
  static async registration(host, now = new Date()) {
    const domain = Rdap.registeredDomain(host);
    const tld = domain.split(".").pop();
    try {
      const bootstrap = await (await fetch(Rdap.BOOTSTRAP)).json();
      const service = bootstrap.services.find((entry) => entry[0].includes(tld));
      if (!service) {
        return {ok: false, domain: domain, reason: `No public registry answers for names ending in .${tld}.`};
      }
      const response = await fetch(new URL(`domain/${domain}`, service[1][0]).href);
      if (response.status === 404) {
        return {ok: false, domain: domain, reason: `The registry has no record of ${domain}.`};
      }
      const registered = ((await response.json()).events || []).find((event) => event.eventAction === "registration");
      if (!registered) {
        return {ok: false, domain: domain, reason: `The registry gave no registration date for ${domain}.`};
      }
      const date = registered.eventDate.slice(0, 10);
      return {ok: true, domain: domain, date: date, days: Math.floor((now - new Date(date)) / 86400000)};
    } catch (error) {
      return {ok: false, domain: domain, reason: `The registry could not be reached (${error.message}).`};
    }
  }
}
