// Node unit checks for the nameplate title ladder (src/titles/ladder.ts): the rung survives the hair colour on the
// wire, a creator hair colour never reads as a title, and a short or unmarked look shows none.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-titles-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/titles/ladder.ts";`,
      `export { HAIR_COLOURS, toWire, randomCharLook } from "./src/profiles/look.ts";`,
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
globalThis.localStorage ??= {
  getItem: () => null,
  setItem() {},
  removeItem() {},
};
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const look = (hair) => [
  0xe8412c,
  0x15171c,
  0xd62828,
  0xd62828,
  0xf2f2f2,
  0,
  0,
  hair,
  0x2020,
  128,
  111,
  0xe6e4de,
];

for (const [id, name] of [
  ["regular", "Regular"],
  ["local", "Local"],
  ["legend", "Legend of Levi"],
]) {
  const w = g.withTitle(look(0x4a3426), id);
  ok(g.titleOfLook(w) === name, `${id} reads back as ${name}`);
  ok(g.validLook(w) !== null, `${id}: the look is still valid on the wire`);
  const h = w[7],
    h0 = 0x4a3426;
  const off = [16, 8, 0].every(
    (s) => Math.abs(((h >> s) & 255) - ((h0 >> s) & 255)) <= 3,
  );
  ok(
    off && h <= 0xffffff,
    `${id}: the hair colour moves by at most 3 counts a channel`,
  );
}
ok(
  g.titleOfLook(g.withTitle(look(0x4a3426), "daytripper")) === null,
  "the first rung shows no title",
);
ok(
  g.withTitle(look(0x4a3426), "daytripper")[7] === 0x4a3426,
  "the first rung leaves the look alone",
);
const short = [1, 2, 3, 4, 5, 0, 0];
ok(
  g.withTitle(short, "legend") === short && g.titleOfLook(short) === null,
  "a 7-number look carries no title",
);
ok(
  g.HAIR_COLOURS.every((c) => g.titleOfLook(look(c)) === null),
  "no creator hair colour reads as a title",
);
ok(
  g.HAIR_COLOURS.every(
    (c) => g.titleOfLook(g.withTitle(look(c), "local")) === "Local",
  ),
  "every creator hair colour carries a rung",
);
let stray = 0;
for (let i = 0; i < 4000; i++)
  if (g.titleOfLook(g.toWire(g.randomCharLook()))) stray++;
ok(stray === 0, "random characters never read as titled");
process.exit(bad ? 1 : 0);
