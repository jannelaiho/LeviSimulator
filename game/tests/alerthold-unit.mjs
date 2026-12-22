import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/ui/alertHold.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failed++;
};

const told = [];
const hold = new m.AlertHold();

hold.add("lost", { title: "Lost tourist", still: () => false }, 100, () => told.push("lost"));
hold.add("santa", { title: "Fake Santa", still: () => true }, 200, () => told.push("santa"));
hold.add("tree", { title: "Fallen tree", still: () => true }, 300, () => told.push("tree"));
hold.add("yeti", { title: "Rumour" }, 300, () => told.push("yeti"));
hold.release(400);
ok(told.join() === "santa", "the first surprise that is still going is told, a finished one is not");
hold.release(400 + m.RELEASE_GAP_S - 1);
ok(told.length === 1, "the next one waits");
hold.release(400 + m.RELEASE_GAP_S);
ok(told.join() === "santa,tree", "and comes after a pause");
hold.release(300 + m.STALE_S + 1);
ok(told.length === 2, "one that cannot say whether it is still going is dropped when it is old");
hold.release(1e6);
ok(told.length === 2, "nothing is told twice");

hold.add("a", { title: "A", still: () => true }, 0, () => told.push("a"));
hold.clear();
hold.release(2e6);
ok(told.length === 2, "switching notifications off forgets what waited");

process.exit(failed ? 1 : 0);
