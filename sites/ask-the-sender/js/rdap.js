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

  // shortcut: two small built-in lists, not the full Public Suffix List; upgrade to the PSL if a common ending is missing.
  /**
   * Shared hosting services: anyone can open a site under these, so a site there has no
   * registration of its own.
   */
  static HOSTING_SUFFIXES = [
    "github.io", "gitlab.io", "netlify.app", "pages.dev", "workers.dev", "vercel.app", "web.app",
    "firebaseapp.com", "appspot.com", "herokuapp.com", "onrender.com", "fly.dev", "azurewebsites.net",
    "amplifyapp.com", "blogspot.com", "wixsite.com", "weebly.com", "000webhostapp.com", "glitch.me",
    "surge.sh", "r2.dev", "ngrok-free.app", "ngrok.io", "replit.app",
  ];

  /**
   * Country endings of two labels, under which the company's own name is the third label.
   */
  static MULTI_PART_SUFFIXES = [
    "co.uk", "org.uk", "me.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp",
    "co.in", "co.za", "co.kr", "com.br", "com.mx", "com.ar", "com.tr", "com.sg", "com.hk", "com.cn",
    "com.tw", "com.my",
  ];

  /**
   * Give the registered domain of a host: the label before its public ending.
   *
   * :param host: A host, such as track.parcel-help.com.
   * :return: Such as parcel-help.com, barclays.co.uk, or a whole site on a hosting service,
   *   such as marrow-point-parcel.github.io.
   */
  static registeredDomain(host) {
    const ending = [...Rdap.HOSTING_SUFFIXES, ...Rdap.MULTI_PART_SUFFIXES].find((suffix) => host.endsWith(`.${suffix}`));
    return host.split(".").slice(-(ending ? ending.split(".").length + 1 : 2)).join(".");
  }

  /**
   * Give the shared hosting service a host is a site on.
   *
   * :param host: A host.
   * :return: The service's ending, such as github.io, or null.
   */
  static hostingService(host) {
    return Rdap.HOSTING_SUFFIXES.find((suffix) => host.endsWith(`.${suffix}`)) || null;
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
    const hosting = Rdap.hostingService(host);
    if (hosting) {
      return {ok: false, domain: domain, reason: `${domain} is a site on ${hosting}, a shared hosting service, so a registration date does not apply.`};
    }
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
