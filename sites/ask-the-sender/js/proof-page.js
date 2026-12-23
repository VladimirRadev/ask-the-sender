// The Proof page: the numbers and the mistakes of data/proof.json, which proof/show.mjs writes.
// The texts come from strangers, so they are only ever added as text.

/**
 * The page object: one per page, created when the module loads in a page.
 */
export class ProofPage {
  /**
   * The groups of the run, in order, with their labels.
   */
  static GROUPS = [
    ["scam-delivery", "Scam texts about a parcel"],
    ["scam-bank", "Scam texts about a bank account"],
    ["real-delivery", "Real texts about a parcel or an order"],
    ["real-bank", "Real texts from a bank"],
  ];

  /**
   * Find the page's elements and connect the two answers of the question.
   *
   * :param doc: The page's document.
   */
  constructor(doc) {
    this.doc = doc;
    this.answer = doc.getElementById("quiz-answer");
    doc.getElementById("quiz-left").addEventListener("click", this.guess.bind(this, true));
    doc.getElementById("quiz-right").addEventListener("click", this.guess.bind(this, false));
  }

  /**
   * Answer the visitor's guess.
   *
   * :param right: Whether the visitor chose the scam.
   */
  guess(right) {
    this.answer.textContent = `${right ? "Yes, the first one is the scam." : "No, the first one is the scam."} The second is real: it came from a shop's registered sender name. Our checker got both wrong.`;
  }

  /**
   * Read the results and show them.
   *
   * :return: A promise that settles once the page is filled.
   */
  async show() {
    const response = await fetch(new URL("../data/proof.json", import.meta.url));
    const { groups, mistakes } = await response.json();
    this.doc.getElementById("dots").replaceChildren(...ProofPage.GROUPS.map(([key, label]) => {
      const { texts, right } = groups[key];
      const group = this.element("div", "");
      const dots = this.element("div", "", "dots");
      dots.setAttribute("aria-hidden", "true");
      dots.append(...Array.from({ length: texts }, (unused, index) => this.element("i", "", index < texts - right ? "wrong" : "")));
      group.append(this.element("h3", label), this.element("p", `${texts - right} of ${texts} wrong`), dots);
      return group;
    }));
    const list = (id, kind) => this.doc.getElementById(id).replaceChildren(...mistakes.filter((mistake) => mistake.group.startsWith(kind)).map((mistake) => this.element("li", mistake.text)));
    list("missed", "scam");
    list("suspected", "real");
  }

  /**
   * Make an element with text.
   *
   * :param tag: The tag.
   * :param text: The text.
   * :param className: The class, or "".
   * :return: The element.
   */
  element(tag, text, className = "") {
    const element = this.doc.createElement(tag);
    element.textContent = text;
    element.className = className;
    return element;
  }
}

// Fill the page only in a browser; tests import the class.
if (typeof document !== "undefined") {
  new ProofPage(document).show();
}
