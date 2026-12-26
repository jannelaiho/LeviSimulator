import assert from "node:assert/strict";
import { test } from "node:test";
import { typedOn } from "./e2e/helpers/layouts.mjs";
import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installStorageStub();
const out = await build({ entryPoints: ["src/ui/keyLayout.ts"], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const { layoutAfter } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0].text)}`);

test("the letters are the ones the game knows the layouts by", () => {
  for (const [name, game, codes] of [
    ["fr", "azerty", ["KeyQ", "KeyA", "KeyW", "KeyZ"]],
    ["de", "qwertz", ["KeyY", "KeyZ"]],
  ])
    for (const code of codes) assert.equal(layoutAfter("", code, typedOn(name, code)), game, `${name} ${code}`);
});

test("shift and the keys an American keyboard shares", () => {
  assert.equal(typedOn("fr", "KeyW"), "z");
  assert.equal(typedOn("fr", "KeyW", true), "Z");
  assert.equal(typedOn("fr", "KeyE"), null);
  assert.equal(typedOn("fr", "KeyE", true), "E");
  assert.equal(typedOn("fr", "Digit1"), "&");
  assert.equal(typedOn("fr", "Digit1", true), "1");
  assert.equal(typedOn("fr", "Period", true), "/");
  assert.equal(typedOn("de", "Digit7"), null);
  assert.equal(typedOn("de", "Digit7", true), "/");
  assert.equal(typedOn("de", "Semicolon", true), "Ö");
  assert.equal(typedOn("de", "Backquote", true), "°");
  assert.equal(typedOn("de", "Space"), null);
});
