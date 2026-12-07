// Node unit checks for hot-tub sitter seats and their sauna-style appearance.
//   node tests/hottub-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { kindOf } from "./src/npc/sitSchedule.ts";
export { lookForSeat, playerLook } from "./src/npc/look.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "rig-stub",
      setup(b) {
        b.onResolve({ filter: /^\.\/rig$/ }, (a) => (a.importer.endsWith("/npc/look.ts") ? { path: "rig", namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
          contents: `
export const FEAT = {
  BEARD: 1 << 1, MUSTACHE: 1 << 2, BRAIDS: 1 << 3, PONYTAIL: 1 << 4,
  HAIR: 1 << 5, SMILE: 1 << 6, MOUTH_O: 1 << 7, FLAT: 1 << 8,
  POCKETS: 1 << 10, MITTEN: 1 << 15, STRIPE: 1 << 20, LACES: 1 << 23,
};
`,
          loader: "ts",
        }));
      },
    },
  ],
});
const temp = mkdtempSync(join(tmpdir(), "levi-hottub-"));
const modulePath = join(temp, "check.mjs");
writeFileSync(modulePath, out.outputFiles[0].text);
let M;
try {
  M = await import(pathToFileURL(modulePath).href);
} finally {
  rmSync(temp, { recursive: true });
}

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(M.kindOf("y:hotTubs:oy3:120:340") === "tub", "a hot-tub stool is scheduled as a tub seat");
ok(M.kindOf("y:hideBenches:oy3:120:340") === "hide", "other yard stools keep the yard-seat kind");

const dressed = M.playerLook();
const tub = M.lookForSeat(dressed, "tub");
const bench = M.lookForSeat(dressed, "bench");
ok(tub !== dressed && tub.bare && tub.jacket.equals(dressed.skin), "a hot-tub sitter gets the sauna bare-skin look");
ok(bench === dressed && !bench.bare, "an ordinary sitter keeps the winter outfit");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
