// Node unit checks for the character creator's look (src/profiles/look.ts): new options default to the old look for
// saves made before them, and every option reaches other players through the existing wire look.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-charlook-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      // flagSim first: entering the rig or the look module first meets an import cycle before FEAT exists
      `import "./src/render/flagSim.ts";`,
      `export { FEAT } from "./src/npc/rig.ts";`,
      `export { cleanCharLook, randomCharLook, featOf, toWire, effectiveLook, JACKET_STYLES, BOOT_STYLES, HAND_STYLES } from "./src/profiles/look.ts";`,
      `export { validLook } from "./src/net/protocol.ts";`,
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
// the bundle reads settings from storage while it loads
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const M = await import(pathToFileURL(outfile));
rmSync(dir, { recursive: true, force: true });
const { cleanCharLook, randomCharLook, featOf, toWire, effectiveLook, JACKET_STYLES, BOOT_STYLES, HAND_STYLES, FEAT, validLook } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// A save from before hands, boots, backpack, lift pass and stickers existed.
const old = { skin: 1, hair: 0x2a1c14, hairStyle: 0, face: 0, height: 1, build: 1.05, jacket: 0xc23a2c, jacketStyle: 0, accent: 0xe6e4de };
Object.assign(old, { pants: 0x141519, pantsStyle: 0, hat: 0xb0302c, hatType: 1, goggles: false, scarf: 0xb0302c, gear: 0xe8e8e6, wear: [] });
const oldL = cleanCharLook(old);
const OLD_BITS = FEAT.POCKETS | FEAT.MITTEN | FEAT.SMILE | FEAT.LACES | FEAT.HAIR;
ok(featOf(oldL) === OLD_BITS, "an old save keeps mittens, laced boots, no backpack, no pass and no stickers");

const with_ = (o) => featOf(cleanCharLook({ ...old, ...o }));
ok(!(with_({ hands: 1 }) & FEAT.MITTEN), "gloves drop the mitten bit (the rig draws gloves then)");
ok(with_({ boots: 1 }) & FEAT.BUCKLES && !(with_({ boots: 1 }) & FEAT.LACES), "ski boots have buckles instead of laces");
ok(with_({ boots: 2 }) & FEAT.GAITER && with_({ boots: 2 }) & FEAT.LACES, "gaiters sit over laced boots");
ok(with_({ pack: 1 }) & FEAT.BACKPACK, "backpack");
ok(with_({ pass: 1 }) & FEAT.PASS, "lift pass");
ok(with_({ stickers: 1 }) & FEAT.STICKERS, "stickers on a helmet");
ok(!(with_({ stickers: 1, hatType: 0 }) & FEAT.STICKERS), "no stickers without a helmet");
ok((with_({ jacketStyle: 5 }) & (FEAT.TWO_TONE | FEAT.REFLECT)) === (FEAT.TWO_TONE | FEAT.REFLECT), "Patrol jacket is two-tone and reflective");
ok((with_({ jacketStyle: 6 }) & (FEAT.TWO_TONE | FEAT.FUR_TRIM)) === (FEAT.TWO_TONE | FEAT.FUR_TRIM), "Expedition jacket is two-tone with a fur hood");
const wild = cleanCharLook({ ...old, boots: 9, hands: -3, pack: 7, pass: -1, stickers: 2.6 });
ok(wild.boots === BOOT_STYLES.length - 1, "boots out of range are clamped");
ok(wild.hands === 0, "hands out of range are clamped");
ok(wild.pack === 1 && wild.pass === 0 && wild.stickers === 1, "backpack, lift pass and stickers are clamped to 0 or 1");
ok(cleanCharLook({ ...old, jacketStyle: 99 }).jacketStyle === JACKET_STYLES.length - 1, "jacket style is clamped to the list");
ok(HAND_STYLES.length === 2, "two hand styles");

ok(oldL.suit === 0 && effectiveLook(oldL).pants === old.pants, "an old save keeps separate pants");
const suit = cleanCharLook({ ...old, suit: 1 });
ok(effectiveLook(suit).pants === old.jacket, "overalls are one colour");
ok(toWire(effectiveLook(suit))[1] === old.jacket, "other players see the overalls in one colour");
ok(effectiveLook(suit).pants === old.jacket && suit.pants === old.pants, "the chosen pants colour is kept for when overalls are taken off");
ok(effectiveLook({ ...suit, wear: ["leather"] }).pants === 0x1e1714, "a reward jacket worn as overalls colours the whole suit");
ok(effectiveLook({ ...suit, wear: ["gold_suit"] }).pants === 0xb8922f, "a reward suit keeps its own pants");

// Everything a player can pick must survive the old server's check and the 24-bit feat field.
let wireOk = true;
let featOk = true;
for (let i = 0; i < 400; i++) {
  const l = cleanCharLook({ ...randomCharLook(), hands: i % 2, boots: i % 3, pack: (i >> 1) % 2, pass: (i >> 2) % 2, stickers: 1, jacketStyle: i % 7 });
  const w = toWire(l);
  if (!validLook(w)) wireOk = false;
  if (featOf(l) > 0xffffff) featOk = false;
}
ok(wireOk, "every combination is a valid wire look");
ok(featOk, "every combination fits in the 24-bit wire feat field");

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
