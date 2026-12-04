# Sender Desk kit

A Sender Desk lets anyone check whether a text, call or link that uses your company's name
really comes from you. You publish it on your own website, so your own domain proves that
the facts are yours. There is no central registry and no server: the desk is a few static
files and an agent network that runs in the visitor's browser, following the
[Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

A desk answers three kinds of question, from your own facts only:

- **What are your official contacts?** `get_sender_facts` returns your web domains, SMS
  sender names, phone numbers, what you never ask for by message, and your report page.
- **Is this link, number or sender name yours?** `check_contact` compares one value with
  your facts by exact match. Lookalike domains, `brand.example@evil.example` links and
  other country codes never match.
- **Is this reference real?** Optional reads of your own, such as a tracking number or a
  notice code (see step 6).

Your page and your assistant use these reads, and your action bridge shares them with every
other agentic website. So an assistant such as Ask the Sender can ask your desk, after its
visitor agrees, "does MP-48213 exist, and is that link yours?", and your own agent answers.

The two demo desks in this repository, `sites/marrow-point-parcel/` (a courier with
`check_reference`) and `sites/marrow-point-savings/` (a bank with `check_notice`), are built
from this kit.

## What is in the kit

| Path | What it is |
| --- | --- |
| `template/` | A complete desk to copy into your site |
| `template/sender-facts.json` | Your facts. The only file with your domains and desk URL |
| `template/.well-known/sender-desk.json` | The domain proof (step 4) |
| `template/js/desk.js` | The two reads, `get_sender_facts` and `check_contact`. Copy unchanged |
| `template/js/desk-page.js` | Fills the page's facts and runs its check box. Copy unchanged |
| `template/site.js` | Mounts the assistant. Copy unchanged |
| `template/site-actions.js` | The list of reads your assistant gets (`ACTIONS`) |
| `template/bridge/bridge-actions.js` | Shares the same reads with every site (`"*"`). Copy unchanged |
| `template/sender_desk.hocon` | The agent network: one agent, `sender_desk_agent` |
| `template/agent-manifest.json` | The manifest; `"sender_facts": "./sender-facts.json"` marks the site as a desk |
| `template/index.html`, `report.html`, `styles.css` | The desk page and the "report a message" page |
| `template/tests/` | Node tests with a scripted model; no AI key needed |
| `sender-facts.schema.json` | The JSON Schema of `sender-facts.json` |
| `validate.mjs` | Checks a desk folder against the schema and the domain proof |

## Steps

The commands assume a clone of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
next to your site; `SKILL_DIR` is its `skills/agentify-website` folder. You need Node 22 or newer.

1. **Copy the template** into your site, at the root or as its own folder, such as
   `sender-desk/`. The desk's network URL is the URL of the folder that holds
   `agent-manifest.json`, then the network name, for example
   `https://www.company.example/sender-desk/sender_desk`.

   ```shell
   cp -R kit/sender-desk/template <your site>/sender-desk
   ```

2. **Copy the browser runtime** into it, unchanged (Apache-2.0, its `LICENSE.txt` included):

   ```shell
   cp -R SKILL_DIR/runtime <your site>/sender-desk/runtime
   ```

3. **Write your facts** in `sender-facts.json` (schema: `sender-facts.schema.json`):

   | Field | What to put |
   | --- | --- |
   | `version` | `1` |
   | `organisation` | Your name as customers know it |
   | `domains` | Every domain you send messages or links from, lowercase, exact host names. The desk's own host must be one of them |
   | `sms_sender_ids` | Your alphanumeric SMS sender names, up to 11 characters |
   | `phone_numbers` | The numbers you call or text from, in E.164 form, such as `+447700900123` |
   | `never_asks` | Short phrases, such as `card number` or `PIN or one-time code` |
   | `desk` | The desk's network URL from step 1, on https |
   | `report` | The https page where people report a fake message |

   This file is the one place that holds your domains and the desk URL; the page, the
   assistant and the tests read it. Only `.well-known/sender-desk.json` repeats the desk URL.

4. **Prove every other domain.** For each domain in `domains` other than the desk's own
   host, serve `.well-known/sender-desk.json` at the root of that domain, with exactly:

   ```json
   {"version": 1, "desk": "<the desk URL from sender-facts.json>"}
   ```

   This proves that you control each domain you list, so a fake desk cannot claim yours.
   Put the same file in the desk folder too.

5. **Put in your name.** Replace "Example Sender" and `EXSENDER` in `sender_desk.hocon`
   (`site_name`, the descriptions and `sample_queries`), `agent-manifest.json` (`brand`,
   the description, `sample_queries`, `theme.primary`), `index.html`, `report.html` and
   `tests/samples.mjs`, and set `--brand` in `styles.css`. Keep `sample_queries` the same in
   the `.hocon` and the manifest. If you rename the network, rename the `.hocon` file and
   change the name in the manifest, `links.json` and the `desk` URL.

6. **Add your own reads (optional).** A courier can add a tracking-number check, a bank a
   notice-code check (see `js/parcels.js` and `js/notices.js` in the demo desks). Write the
   function in `js/`, add its action definition with `effect: "read"` to `ACTIONS` in
   `site-actions.js`, its name to `actions.agentTools` in the manifest, and one valid call
   to `tests/samples.mjs`. Every site can call it, so it must return only what your public
   page shows: never a name, address, account, balance or phone number of a customer.
   Refuse empty input with `{ok: false, reason, field}`.

7. **Build and check:**

   ```shell
   cd <your site>/sender-desk
   node SKILL_DIR/scripts/build_network.mjs sender_desk.hocon --manifest agent-manifest.json
   node SKILL_DIR/scripts/build_network.mjs sender_desk.hocon --manifest agent-manifest.json --check
   node --test "tests/*.test.mjs"
   node <this kit>/validate.mjs .
   ```

   The build prints one warning, `No "cruse" block`, on purpose: without it each agent
   has at most three tools, which small models handle best, and the desk answers in a
   few plain sentences.

8. **Try it locally.** Serve the folder and check it the way another site sees it:

   ```shell
   node SKILL_DIR/scripts/serve_site.mjs . --port 8080
   node SKILL_DIR/scripts/check_partner.mjs http://127.0.0.1:8080/sender_desk
   ```

   Open http://127.0.0.1:8080/. The check boxes work without an AI key. To chat, open
   **AI model settings** and select **Connect with OpenRouter** (free model) or paste your
   own key. Afterwards, delete the saved setup and close the tab.

9. **Host it** on https. Serve `agent-manifest.json`, the network file, `links.json`,
   `agent-mcp.json`, `sender-facts.json` and the `.well-known` files with
   `Access-Control-Allow-Origin: *`, and do not block framing of `bridge/` (details in
   `SKILL_DIR/references/bundle_and_hosting.md`, "Static hosting"). GitHub Pages sends the
   CORS header; keep the empty `.nojekyll` file, or Pages will not serve `.well-known/`.

10. **Get listed.** Ask the Sender rebuilds its directory every night. Ask for your desk
    URL to be added to `desks.txt` in the Ask the Sender repository by a pull request. If
    your site is in the [list of agentic websites](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md),
    the crawler prints it as a candidate by the `sender_facts` line in your manifest, but
    lists it only once a reviewer adds it to `desks.txt`. It checks your desk against the
    specification and this format before listing it, and refuses it when your organisation
    name, an SMS sender name or the network name has fewer than 5 letters and digits or is
    already used by another entry in the directory.

## What a desk does not do

- It never says a message is safe. It says only whether the message's details match your
  published facts, and what you never ask for.
- It never sees the visitor's message unless the visitor or a calling assistant sends it,
  and it keeps nothing: there is no server.
- Its checks are exact. Keep `sender-facts.json` current when you add a domain, a number or
  a sender name, or the desk will call your own new contact "not ours".
