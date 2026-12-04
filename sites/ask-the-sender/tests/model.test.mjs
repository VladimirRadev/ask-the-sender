// The default model: one line per site (llm_config.model_name in the network), which the
// runtime's Connect with OpenRouter button must also save, or it overrides that line.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const ROOT = new URL("../../../", import.meta.url);
const NETWORKS = [
  "sites/ask-the-sender/ask_the_sender.network.json",
  "sites/marrow-point-parcel/parcel_desk.network.json",
  "sites/marrow-point-savings/savings_desk.network.json",
  "kit/sender-desk/template/sender_desk.network.json",
];

/** The default model a network file names. */
async function modelOf(file) {
  return JSON.parse(await readFile(new URL(file, ROOT), "utf8")).llm_config.model_name;
}

test("the three sites and the kit template default to the same free model", async () => {
  const models = await Promise.all(NETWORKS.map(modelOf));
  assert.equal(new Set(models).size, 1, models.join(", "));
  assert.match(models[0], /:free$/);
});

test("Connect with OpenRouter saves the network's own model, on Ask the Sender and on a desk", async () => {
  globalThis.fetch = async (url) => new Response(await readFile(new URL(url)));
  for (const [site, network] of [["sites/ask-the-sender/", NETWORKS[0]], ["sites/marrow-point-parcel/", NETWORKS[1]]]) {
    const base = new URL(site, ROOT);
    const { AssistantMount } = await import(new URL("site.js", base));
    const { OpenRouterConnect } = await import(new URL("runtime/openrouter-connect.js", base));
    OpenRouterConnect.MODEL = "a-model-of-the-runtime:free";
    assert.equal(await AssistantMount.useNetworkModel(base.href), await modelOf(network), site);
    assert.equal(OpenRouterConnect.MODEL, await modelOf(network), site);
  }
});
