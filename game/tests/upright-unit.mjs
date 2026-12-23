import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export { heldUpright } from "./src/ui/device.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const code = "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64");

let upright = true;
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.window = globalThis;
globalThis.matchMedia = (query) => ({
  get matches() {
    return query === "(orientation:portrait)" && upright;
  },
});
async function on(name, search, width, height) {
  globalThis.location = { search };
  globalThis.screen = { width, height };
  return (await import(`${code}#${name}`)).heldUpright;
}

const phone = await on("phone", "?touch", 390, 844);
assert.equal(phone(), true, "a phone held upright shows only the note to turn it");
upright = false;
assert.equal(phone(), false, "turned on its side it shows the game");
upright = true;
assert.equal(phone(), true, "and turned back it does not");
assert.equal((await on("tablet", "?touch", 768, 1024))(), false, "a tablet held upright shows the game");
assert.equal((await on("computer", "?notouch", 500, 900))(), false, "so does a narrow window on a computer");

console.log("UPRIGHT PASSED");
