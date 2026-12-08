// Node unit checks for reading the forest mask (src/world/grayPng.ts), which decides where the open-area dressing
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { readGrayPng, canDecodeGrayPng } from "./src/world/grayPng.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const W = ROOT + "public/world/";
const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const bytes = new Uint8Array(readFileSync(W + meta.forestMask));
const fromCanvas = { width: 4, height: 4, px: new Uint8Array(16).fill(200) };
let canvasReads = 0;
const canvas = () => {
  canvasReads++;
  return fromCanvas;
};

{
  ok(M.canDecodeGrayPng(), "Node has DecompressionStream, like current browsers");
  const g = await M.readGrayPng(bytes, canvas);
  ok(canvasReads === 0, `the canvas is not read (${canvasReads} reads)`);
  ok(
    g.width === 1024 && g.height === 1024 && g.px.length === 1024 * 1024 && g !== fromCanvas,
    `the pixels are decoded from the file (${g.width} x ${g.height})`,
  );
  let threw = "";
  try {
    const broken = bytes.slice(0, 4000);
    await M.readGrayPng(broken, canvas);
  } catch (e) {
    threw = String(e.message ?? e);
  }
  ok(threw !== "" && canvasReads === 0, `a broken file is an error, not a canvas read (${threw || "no error"})`);
}

{
  const DS = globalThis.DecompressionStream;
  delete globalThis.DecompressionStream;
  try {
    ok(!M.canDecodeGrayPng(), "without DecompressionStream the file is not decoded");
    const g = await M.readGrayPng(bytes, canvas);
    ok(canvasReads === 1 && g === fromCanvas, `the pixels come from the canvas read-back and the load goes on (${canvasReads} read)`);
  } finally {
    globalThis.DecompressionStream = DS;
  }
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
