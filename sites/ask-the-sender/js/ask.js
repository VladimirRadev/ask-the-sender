// The first screen: one text, one button, and the answer of the company the text names. The
// question goes from this page to the company's own website, over the same action bridge as
// the checker below; no AI, no key and no server of ours is involved.
import { App } from "./page.js";
import { Checker, Directory } from "./checker.js";

/**
 * The scene of phone, button and company page.
 */
export class AskScene {
  /**
   * How long the question stays on its way at least, in milliseconds, so that the eye can
   * follow it. The desk usually answers sooner.
   */
  static TRAVEL = 900;

  /**
   * How long the page waits for the company, in milliseconds.
   */
  static PATIENCE = 15000;

  /**
   * Find the scene's elements and connect its two buttons.
   *
   * :param doc: The page's document.
   */
  constructor(doc) {
    this.doc = doc;
    this.scene = doc.getElementById("scene");
    this.message = doc.getElementById("ask-message");
    this.button = doc.getElementById("ask-button");
    this.question = doc.getElementById("ask-question");
    this.reply = doc.getElementById("ask-reply");
    this.companyPage = doc.getElementById("company-page");
    this.passOn = doc.getElementById("pass-on");
    this.passOnText = doc.getElementById("pass-on-text");
    this.passOnDone = doc.getElementById("pass-on-done");
    this.button.addEventListener("click", this.ask.bind(this));
    doc.getElementById("pass-on-copy").addEventListener("click", this.copy.bind(this));
  }

  /**
   * Turn the desk's replies into the card's sentences. A sentence is only written when the
   * desk's reply says it; a missing or refused reply never becomes a "yes" or a "no".
   *
   * :param question: The question from App.questionFor().
   * :param answers: The [value, reply] pairs from App.ask().
   * :return: {headline, details, belongs}, where belongs is true, false or null (no answer about the link).
   */
  static read(question, answers) {
    const about = (values) => answers.filter(([value, reply]) => values.includes(value) && reply && typeof reply === "object" && reply.ok !== false);
    const links = about(question.contacts).filter(([, reply]) => typeof reply.belongs === "boolean");
    const details = about(question.references).map(([value, reply]) => App.deskAnswer(question.name, value, reply).replace(`${question.name} says: `, ""));
    // One link that is not the company's own is enough; "ours" needs an answer for every link.
    const denied = links.some(([, reply]) => !reply.belongs);
    const belongs = denied ? false : links.length > 0 && links.length === question.contacts.length ? true : null;
    const headline = belongs === false ? "This link is not ours." : belongs ? "This link is ours." : "No answer about the link.";
    return { headline, details, belongs };
  }

  /**
   * Word the answer for the person who got the text.
   *
   * :param name: The company's name.
   * :param domain: The company's own web address.
   * :param answer: The answer from read().
   * :return: The text.
   */
  static passOnWords(name, domain, answer) {
    return [`I asked ${name} on its own website, ${domain}. It says: "${answer.headline}"`, ...answer.details, ...(answer.belongs === false ? ["So don't tap the link."] : [])].join(" ");
  }

  /**
   * Ask the company about the text on the phone, because the visitor pressed the button.
   *
   * :return: A promise that settles once the card shows the answer, or that there is none.
   */
  async ask() {
    if (this.scene.dataset.state === "asking") {
      return;
    }
    this.scene.dataset.state = "asking";
    // aria-disabled, not disabled, so the button keeps keyboard focus while it asks.
    this.button.setAttribute("aria-disabled", "true");
    this.passOn.hidden = true;
    this.passOnDone.textContent = "";
    this.reply.replaceChildren();
    const started = performance.now();
    let name = "The company";
    let patience = null;
    try {
      const result = Checker.check(this.message.textContent, await Directory.entries());
      const question = App.questionFor(result);
      if (!question) {
        throw new Error("The list of companies did not load.");
      }
      name = question.name;
      const [link] = question.contacts;
      const [reference] = question.references;
      this.question.textContent = `Question from Ask the Sender: is ${link} yours? What about ${reference}?`;
      this.question.hidden = false;
      const [answers] = await Promise.all([
        Promise.race([App.ask(question), new Promise((resolve, reject) => {
          patience = setTimeout(() => reject(new Error(`There was no answer within ${AskScene.PATIENCE / 1000} seconds.`)), AskScene.PATIENCE);
        })]).finally(() => {
          this.took = performance.now() - started;
        }),
        new Promise((resolve) => setTimeout(resolve, AskScene.TRAVEL)),
      ]);
      const answer = AskScene.read(question, answers);
      if (answer.belongs === null && !answer.details.length) {
        throw new Error("It gave no answer this page can read.");
      }
      const [domain] = result.company.domains;
      this.openCompanyPage(new URL(`track.html?ref=${encodeURIComponent(reference)}`, question.base).href);
      this.show(name, domain, answer, answers);
      this.scene.dataset.state = answer.belongs === null ? "unanswered" : "answered";
      this.passOnText.textContent = AskScene.passOnWords(name, domain, answer);
      this.passOn.hidden = false;
    } catch (error) {
      this.show(name, "", { headline: `${name} did not answer.`, details: [`${error.message} No answer is not a yes: leave the link alone, and ask again.`], belongs: null }, null);
      this.scene.dataset.state = "unanswered";
    }
    clearTimeout(patience);
    this.question.hidden = true;
    this.button.setAttribute("aria-disabled", "false");
    this.button.textContent = "Ask again";
    this.reply.scrollIntoView?.({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  /**
   * Open the company's own page, at the parcel it was asked about, over the picture of it. When that page
   * is missing or the site is slow, the picture stays: the answer on the phone does not depend on it.
   *
   * :param url: The page.
   * :return: A promise that settles once the page is loading, or is given up.
   */
  async openCompanyPage(url) {
    const response = await fetch(url).catch(() => null);
    if (response?.ok) {
      this.companyPage.addEventListener("load", () => {
        this.companyPage.dataset.open = "true";
      }, { once: true });
      this.companyPage.src = url;
    }
  }

  /**
   * Put the answer card on the phone. Everything the desk said is added as text, never as markup.
   *
   * :param name: The company's name.
   * :param domain: The company's own web address, or "" when it did not answer.
   * :param answer: {headline, details}.
   * :param raw: The desk's replies, shown word for word on request, or null.
   */
  show(name, domain, answer, raw) {
    const line = (tag, className, text) => {
      const element = this.doc.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    const card = line("div", "card", "");
    if (domain) {
      const from = line("p", "card-from", "");
      from.append(line("b", "", name), line("span", "", `answers from ${domain}`));
      card.append(from);
    }
    card.append(line("p", "card-headline", answer.headline), ...answer.details.map((text) => line("p", "card-detail", text)));
    if (domain) {
      const time = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      card.append(line("p", "card-stamp", `Answered at ${time} in ${(this.took / 1000).toFixed(1)} seconds`));
      const exact = line("details", "card-exact", "");
      exact.append(line("summary", "", "The exact data it sent"), line("pre", "", JSON.stringify(raw.map(([, reply]) => reply), null, 1).slice(0, 2000)));
      card.append(exact);
    }
    this.reply.replaceChildren(card);
  }

  /**
   * Copy the text for the person who got the message.
   *
   * :return: A promise that settles once the page says whether it worked.
   */
  async copy() {
    try {
      await navigator.clipboard.writeText(this.passOnText.textContent);
      this.passOnDone.textContent = "Copied.";
    } catch {
      this.passOnDone.textContent = "Your browser did not allow it. Select the text and copy it.";
    }
  }
}

// Build the scene only in a page; tests import the class.
if (typeof document !== "undefined") {
  AskScene.page = new AskScene(document);
}
