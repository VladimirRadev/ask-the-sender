// The directory page: every company in data/directory.json, its facts, and where they come
// from. It reads the same file as the checker, from this site's own origin only.
import { Directory } from "./checker.js";

/**
 * The page object: one per page, created when the module loads in a page.
 */
export class DirectoryPage {
  /**
   * The page's one instance, and the promise of its first rendering.
   */
  static page = null;
  static shown = null;

  /**
   * The fact lists an entry shows, in order, with their labels.
   */
  static FIELDS = [
    ["domains", "Web domains"],
    ["sms_sender_ids", "SMS sender names"],
    ["phone_numbers", "Phone numbers"],
    ["never_asks", "Never asks for by message"],
  ];

  /**
   * Find the page's elements.
   *
   * :param doc: The page's document.
   */
  constructor(doc) {
    this.doc = doc;
    this.status = doc.getElementById("directory-status");
    this.list = doc.getElementById("directory-list");
  }

  /**
   * Read the directory and show one list item per company.
   *
   * :return: A promise that settles once the list is shown.
   */
  async show() {
    const entries = await Directory.entries();
    this.list.replaceChildren(...entries.map((entry) => this.entry(entry)));
    this.list.hidden = entries.length === 0;
    this.status.textContent = entries.length
      ? `${entries.length} ${entries.length === 1 ? "company" : "companies"} listed.`
      : "The directory is empty or could not be read.";
  }

  /**
   * Make one company's list item: its name, where its facts come from, and the facts.
   *
   * :param entry: A directory entry.
   * :return: The list item.
   */
  entry(entry) {
    const facts = entry.facts || {};
    const published = entry.trust === "published";
    const item = this.element("li", "", "directory-entry");
    item.append(this.element("h3", facts.organisation));
    item.append(this.element("p", published
      ? `Published by the company: its own Sender Desk has passed every nightly check since ${entry.checked}.`
      : "Community-curated, not published by the brand.", published ? "trust trust-published" : "trust trust-curated"));
    const list = this.element("dl");
    for (const [key, label] of DirectoryPage.FIELDS) {
      if (Array.isArray(facts[key]) && facts[key].length) {
        list.append(this.element("dt", label), this.element("dd", facts[key].join(", ")));
      }
    }
    if (published) {
      list.append(this.element("dt", "Sender Desk"), this.links([entry.desk]));
      list.append(this.element("dt", "Report a fake message"), this.links([facts.report]));
    } else {
      list.append(this.element("dt", "Copied from"), this.links(entry.sources || []));
    }
    item.append(list);
    return item;
  }

  /**
   * Make a description that links each https URL. Directory facts come from crawled sites,
   * so any other URL is shown as plain text and never becomes a link.
   *
   * :param urls: The URLs.
   * :return: The dd element.
   */
  links(urls) {
    const dd = this.element("dd");
    urls.forEach((url, index) => {
      if (index > 0) {
        dd.append(", ");
      }
      let safe = false;
      try {
        safe = new URL(url).protocol === "https:";
      } catch (error) {
        safe = false;
      }
      if (safe) {
        const link = this.element("a", url);
        link.href = url;
        dd.append(link);
      } else {
        dd.append(String(url));
      }
    });
    return dd;
  }

  /**
   * Make an element with text and a class.
   *
   * :param tag: The tag name.
   * :param text: Its text, or "".
   * :param className: Its class, or "".
   * :return: The element.
   */
  element(tag, text = "", className = "") {
    const element = this.doc.createElement(tag);
    if (text) {
      element.textContent = text;
    }
    if (className) {
      element.className = className;
    }
    return element;
  }
}

if (typeof document !== "undefined") {
  DirectoryPage.page = new DirectoryPage(document);
  DirectoryPage.shown = DirectoryPage.page.show();
}
