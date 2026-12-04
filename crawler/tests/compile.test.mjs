// Unit tests for tools/compile_directory.mjs on a copy of Ask the Sender's network files
// (fixtures/ask-site, copied from sites/ask-the-sender on 4 Dec 2026).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyCompiled, compileDirectory } from "../../tools/compile_directory.mjs";
import { parseHocon } from "../../tools/agentify-website/runtime/hocon.js";

const SITE = fileURLToPath(new URL("./fixtures/ask-site/", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../../tools/compile_directory.mjs", import.meta.url));
const RUNTIME = fileURLToPath(new URL("../../tools/agentify-website/runtime/", import.meta.url));
const PARCEL = "https://marrow-point-parcel.github.io/parcel_desk";
const SAVINGS = "https://marrow-point-savings.github.io/savings_desk";
const hocon = await readFile(path.join(SITE, "ask_the_sender.hocon"), "utf8");
const manifest = await readFile(path.join(SITE, "agent-manifest.json"), "utf8");
const published = JSON.parse(await readFile(new URL("../../sites/ask-the-sender/data/directory.json", import.meta.url), "utf8"));

function desk(url, organisation) {
  return { trust: "published", desk: url, facts: { organisation }, sha256: "0".repeat(64), checked: "2026-12-04" };
}

function liaisonTools(text) {
  return parseHocon(text).tools.find((agent) => agent.name === "sender_liaison").tools;
}

test("only published https desks are compiled, labelled by the company name", () => {
  const compiled = compileDirectory({
    entries: [
      desk(PARCEL, "Marrow Point Parcel (fictional demo company)"),
      { trust: "community-curated", desk: null, facts: { organisation: "DHL" }, sources: [] },
      desk("http://plain.example/plain_desk", "Plain Desk"),
      { ...desk("https://unchecked.example/desk", "Unchecked"), trust: "not-published" },
      desk(PARCEL, "Marrow Point Parcel (fictional demo company)"),
    ],
  });
  assert.deepEqual(compiled, {
    desks: [PARCEL],
    labels: { [PARCEL]: "Marrow Point Parcel" },
    peers: ["https://marrow-point-parcel.github.io"],
  });
});

test("compiling the published directory leaves the current network files unchanged", () => {
  const out = applyCompiled(hocon, manifest, compileDirectory(published));
  assert.equal(out.hocon, hocon);
  assert.equal(out.manifest, manifest);
});

test("a desk that left the directory is removed from all three places", () => {
  const out = applyCompiled(hocon, manifest, compileDirectory({ entries: [desk(PARCEL, "Marrow Point Parcel (fictional demo company)")] }));
  assert.deepEqual(liaisonTools(out.hocon), [PARCEL]);
  assert.deepEqual(parseHocon(out.hocon).link_labels, { [PARCEL]: "Marrow Point Parcel" });
  assert.deepEqual(JSON.parse(out.manifest).allowed_peers, ["https://marrow-point-parcel.github.io"]);
  assert.ok(!out.hocon.includes(SAVINGS));
  // Nothing else in the network changes.
  const before = parseHocon(hocon);
  before.link_labels = { [PARCEL]: "Marrow Point Parcel" };
  before.tools.find((agent) => agent.name === "sender_liaison").tools = [PARCEL];
  assert.deepEqual(parseHocon(out.hocon), before);
});

test("with no published desk the liaison can call nobody", () => {
  const out = applyCompiled(hocon, manifest, compileDirectory({ entries: [] }));
  assert.deepEqual(liaisonTools(out.hocon), []);
  assert.deepEqual(parseHocon(out.hocon).link_labels, {});
  assert.deepEqual(JSON.parse(out.manifest).allowed_peers, []);
});

test("a network without a sender_liaison is refused", () => {
  assert.throws(() => applyCompiled(hocon.replaceAll("sender_liaison", "other_agent"), manifest, compileDirectory(published)), /sender_liaison/);
});

test("the script rewrites a site copy and the official build_network.mjs passes on it", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ats-compile-"));
  try {
    await cp(SITE, dir, { recursive: true });
    const directory = path.join(dir, "directory.json");
    await writeFile(directory, JSON.stringify({ version: 1, generated: "2026-12-04T03:00:00Z", entries: [desk(PARCEL, "Marrow Point Parcel (fictional demo company)")] }));
    const run = spawnSync(process.execPath, [SCRIPT, "--directory", directory, "--site", dir, "--runtime", RUNTIME], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /1 published desk/);
    assert.deepEqual(liaisonTools(await readFile(path.join(dir, "ask_the_sender.hocon"), "utf8")), [PARCEL]);
    const network = JSON.parse(await readFile(path.join(dir, "ask_the_sender.network.json"), "utf8"));
    assert.deepEqual(network.tools.find((agent) => agent.name === "sender_liaison").tools, [PARCEL]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
