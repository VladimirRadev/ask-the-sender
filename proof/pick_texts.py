"""Picks the real texts of the Proof page and freezes them as ids and hashes in proof/texts.json.

Run it before any run of the checker, from any folder:  python3 -I proof/pick_texts.py <folder with the source files>

Sources (put the three files in the folder under these names):
  ncsu.csv    phishing_messages.csv, github.com/wspr-ncsu/sms-phishing @ a4f18ced (MIT). Texts that arrived at public
              SMS gateways and that VirusTotal or APWG marked as phishing. Nahapetyan et al., IEEE S&P 2024.
  imc25.csv   final_dataset_output.csv, github.com/reportsmishing/Smishing-Dataset-IMC25 @ a6175560 (CC BY 4.0). Scam texts
              reported by the people who got them. Agarwal et al., ACM IMC 2025. Nearly all of them had lost
              their link, so no text of this file ended up in the two sets.
  inbox.csv   SMS-Data.csv, kaggle.com/datasets/dshah1612/sms-data (CC0 1.0). Real inboxes of delivery riders in India,
              May 2022. Only texts whose registered sender header belongs to a bank or a parcel or shop service are used.

The rules, fixed on 22 December 2026 before the first run:
  - English only; near-copies (more than half of the word pairs shared) count once; order shuffled with one seed.
  - A scam text must still hold a link: many reports lost theirs, and a text without its link is not the text people got.
  - The AI assistant that built this read through the texts once before the run. EXCLUDED lists what it took out: no
    parcel scam (casino and loan adverts, real notices caught by the phishing lists), or no parcel or bank notice (shop
    adverts, a festival greeting). Adverts from banks stayed in.
  - Set A is for finding mistakes and may change the checker. Set B is run once, after the last change, and shares no
    link domain with set A.
"""
import collections
import csv
import hashlib
import json
import pathlib
import random
import re
import sys

SEED = 20261222
SIZES = {"scam-delivery": 55, "scam-bank": 45, "real-delivery": 49, "real-bank": 51}
EXCLUDED = {
    "scam-delivery": {19, 31, 40, 46, 61, 62, 74, 83, 91, 97, 100, 102, 106, 114, 175, 176, 185, 243, 246},
    "scam-bank": set(),
    "real-delivery": {30, 33, 34, 38, 40, 74, 84, 88, 97, 98, 99, 102, 108},
    "real-bank": {103},
}
ENGLISH = set("the your you is has been to of for on and with from please are will be not this that was our we at by in it "
              "if have can any call click visit here dear customer account".split())
LINK = re.compile(r"https?://\S+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/\S*)?\b", re.I)
FULL_LINK = re.compile(r"https?://[a-z0-9-]+\.[a-z]|\b[a-z0-9-]+\.(?:com|net|org|info|co|me|top|xyz|online)\b", re.I)
DELIVERY = re.compile(r"\b(parcel|package|shipment|shipping|courier|redeliver\w*|usps|u ?s ?p ?s|ups|fed ?ex|d-?h-?l|"
                      r"royal ?mail|evri|hermes|dpd|post office|auspost|canada post|deliver\w*|tracking)\b", re.I)
BANK = re.compile(r"\b(bank\w*|chase|wells ?fargo|barclays|citi\w*|hsbc|natwest|lloyds|halifax|santander|monzo|tsb|"
                  r"nationwide|credit union|debit card|sbi|hdfc|icici|kotak|amex|american express|capital one|boa|bofa|anz|"
                  r"commbank|westpac|nab)\b", re.I)
BANK_HEADERS = set("CANBNK BOBTXN KOTAKB SBIUPI HDFCBK BOBSMS KVBANK PSBANK ICICIB PNBSMS UNIONB IDBIBK KBLBNK SBIINB "
                   "INDBNK KTKBKK CENTBK IDFCFB ATMSBI SBIPSG AUBANK YESBNK AXISBK TMBANK JKBANK CBSSBI CUBANK AIRBNK "
                   "SBICRD HDFCBN INDUSB".split())
PARCEL_HEADERS = set("FLPKRT EKARTL DLHVRY ECOMEX BLUDRT XPBEES MYNTRA MEESHO".split())
ORDER = re.compile(r"\b(deliver\w*|shipment|shipped|order|awb|tracking|parcel|package|packed|refund|pickup)\b", re.I)


def squash(text):
    """One line, single spaces, no control characters: how a phone would show it."""
    text = re.sub(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\ufeff]", " ", text or "").replace("ï»¿", "")
    return re.sub(r"\s+", " ", text).strip()


def english(text):
    if sum(ord(char) > 127 for char in text) > 0.05 * len(text):
        return False
    words = re.findall(r"[a-z']+", re.sub(r"\S+[./]\S+", " ", text.lower()))
    return len(words) >= 5 and sum(word in ENGLISH for word in words) >= max(2, 0.15 * len(words))


def distinct(rows):
    """Keep the first of every group of near-copies."""
    kept, seen = [], []
    for row in rows:
        words = re.findall(r"[a-z]+", re.sub(r"https?://\S+|\S*\d\S*|\S+\.\S+/\S*", " ", row["text"].lower()))
        pairs = set(zip(words, words[1:])) or set(words)
        if not any(len(pairs & other) > 0.5 * min(len(pairs), len(other)) for other in seen if pairs and other):
            kept.append(row)
            seen.append(pairs)
    return kept


def read(folder):
    """The candidate texts of the four groups, in file order."""
    csv.field_size_limit(10**9)
    pools = collections.defaultdict(list)

    def rows(name):
        with open(folder / name, encoding="utf-8", errors="replace", newline="") as file:
            yield from enumerate(csv.DictReader(file))

    for index, row in rows("ncsu.csv"):
        text = squash(row["message"])
        if text and english(text) and LINK.search(text):
            group = "scam-delivery" if DELIVERY.search(text) else "scam-bank" if BANK.search(text) else None
            if group:
                pools[group].append({"source": "ncsu", "row": index, "text": text})
    for index, row in rows("imc25.csv"):
        text = squash(row["text"])
        if row["language"] == "English" and row["scam_type"] in ("delivery", "banking") and len(text) > 30 \
                and not re.search(r"<[A-Z_]+>", text) and english(text):
            group = "scam-delivery" if row["scam_type"] == "delivery" else "scam-bank"
            pools[group].append({"source": "imc25", "row": index, "text": text})
    for index, row in rows("inbox.csv"):
        header, text = row["senderAddress"].split("-")[-1].upper(), squash(row["text"])
        if len(text) > 30 and english(text):
            if header in BANK_HEADERS:
                pools["real-bank"].append({"source": "inbox", "row": index, "text": text})
            elif header in PARCEL_HEADERS and ORDER.search(text):
                pools["real-delivery"].append({"source": "inbox", "row": index, "text": text})
    return pools


def main(folder):
    picked, out, texts = {}, [], {}
    for group, rows in sorted(read(folder).items()):
        random.Random(SEED).shuffle(rows)
        rows = [row for index, row in enumerate(distinct(rows)) if index not in EXCLUDED[group]]
        if group.startswith("scam"):
            rows = [row for row in rows if FULL_LINK.search(row["text"])]
        picked[group] = rows
    hosts = set()
    for name in "AB":
        for group, size in SIZES.items():
            rows, taken = picked[group], []
            while len(taken) < size:
                if not rows:
                    raise SystemExit(f"not enough texts for {name} {group}")
                row = rows.pop(0)
                own = {match.group(0).lower().split("//")[-1].split("/")[0] for match in LINK.finditer(row["text"])}
                if name == "B" and group.startswith("scam") and own & hosts:
                    continue
                if name == "A" and group.startswith("scam"):
                    hosts |= own
                taken.append(row)
            for number, row in enumerate(taken, 1):
                texts[f"{name}-{group}-{number:02d}"] = row["text"]
                out.append({"id": f"{name}-{group}-{number:02d}", "source": row["source"], "row": row["row"],
                            "sha256": hashlib.sha256(row["text"].encode()).hexdigest()})
        print(name, collections.Counter(item["id"][2:-3] for item in out if item["id"][0] == name))
    # The texts themselves stay in the source folder: real inboxes hold names, numbers and balances.
    (folder / "texts.json").write_text(json.dumps(texts, ensure_ascii=False, indent=0))
    target = pathlib.Path(__file__).with_name("texts.json")
    target.write_text("[\n" + ",\n".join(json.dumps(item) for item in out) + "\n]\n")


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
