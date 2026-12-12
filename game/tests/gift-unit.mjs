// Node unit checks for the gift code (src/gift/gift.ts): the hash accepts the code however it is typed, rejects
// others, and the Founding Tester skis keep their colour through a three.js Color and the wire look.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-gift-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/gift/gift.ts";`,
      `export { cleanCharLook, randomCharLook, effectiveLook, GEAR_COLOURS, PANTS_COLOURS, toWire } from "./src/profiles/look.ts";`,
      `export { REWARDS } from "./src/sim/progress.ts";`,
      `export { Color } from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
ok(!(await g.codeValid("")) && !(await g.codeValid("hello-world-1234")), "wrong codes are rejected");
ok(!(await g.codeValid("AAAA-AAAA-AAAA")), "a code of the right shape but wrong value is rejected");
ok(g.normaliseCode("ab-cd 12") === "ABCD12", "case, dashes and spaces are ignored");
ok(!g.GEAR_COLOURS.includes(g.FOUNDER_GEAR), "the skis' colour is in no picker palette");
ok(new g.Color(g.FOUNDER_GEAR).getHex() === g.FOUNDER_GEAR, "the skis' colour survives a three.js Color");
const base = g.cleanCharLook({ ...g.randomCharLook(), wear: g.GIFT_IDS });
const eff = g.effectiveLook(base, g.GIFT_IDS);
ok(eff.gear === g.FOUNDER_GEAR, "wearing the gift sets the skis' colour");
ok(g.toWire(eff)[4] === g.FOUNDER_GEAR, "the colour reaches other players in the wire look");
ok(g.effectiveLook(base, []).gear !== g.FOUNDER_GEAR, "without the unlock the gift items show nothing");
const fe = g.effectiveLook(g.cleanCharLook({ ...g.randomCharLook(), wear: g.GIFT_IDS }), g.GIFT_IDS);
ok(fe.pants === g.FIRE_PANTS && fe.jacket !== g.FIRE_PANTS, "the overalls' trouser colour marks them for the flame decals");
ok(!g.PANTS_COLOURS.includes(g.FIRE_PANTS), "that colour is in no picker palette");
ok(
  g.GIFT_IDS.every((id) => g.REWARDS.some((r) => r.id === id)),
  "both items are listed in the wardrobe",
);
process.exit(bad ? 1 : 0);
