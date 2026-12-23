import { build } from "./helpers/build.mjs";
import fs from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/minigames/registry.ts";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { defineMinigame, collectMinigames } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const dir = `${ROOT}../places/levi/content/minigames/`;
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".game.ts"))
  .sort();
const ids = files.map((f) => fs.readFileSync(dir + f, "utf8").match(/defineMinigame\("([^"]+)"/)?.[1]);
ok(JSON.stringify(ids) === JSON.stringify(["ice", "molkky"]), `ice fishing and molkky both register themselves (${ids})`);
ok(/import\.meta\.glob[^;]*\.game\.ts/.test(fs.readFileSync(`${ROOT}src/minigames/games.ts`, "utf8")), "games.ts finds game files by glob, no fixed list");

const a = defineMinigame("a", () => ({}));
const b = defineMinigame("b", () => ({}));
ok(
  collectMinigames({ "./z.game.ts": a, "./y.game.ts": b })
    .map((s) => s.id)
    .join() === "b,a",
  "specs are ordered by file path",
);
let dup = false;
try {
  collectMinigames({ "./a.game.ts": a, "./b.game.ts": a });
} catch {
  dup = true;
}
ok(dup, "a duplicate id fails loudly");
process.exit(bad ? 1 : 0);
