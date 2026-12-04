// The demo desks are built from the kit: each keeps an unchanged copy of the kit's shared
// files, so a fix in the kit reaches every desk only when the copies are refreshed, and
// this test says when they drifted.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const KIT = new URL("../template/", import.meta.url);
const DESKS = ["../../../sites/marrow-point-parcel/", "../../../sites/marrow-point-savings/"];
const SHARED = ["js/desk.js", "js/desk-page.js", "site.js", "bridge/bridge-actions.js", "tests/desk.test.mjs", "tests/scripted_model.mjs"];

test("each demo desk keeps the kit's shared files unchanged", async () => {
  for (const desk of DESKS) {
    for (const file of SHARED) {
      const copy = await readFile(new URL(desk + file, KIT), "utf8");
      assert.equal(copy, await readFile(new URL(file, KIT), "utf8"), `${desk}${file} differs from the kit's copy.`);
    }
  }
});
