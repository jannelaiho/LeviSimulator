// Node unit checks for encounter alerts: the queue keeps the alert through merging, and the direction words.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/ui/notifQueue.ts"; export * from "./src/ui/alertDirection.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { enqueue, compassWord } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const q = new Map();
const it = enqueue(q, { app: "maps", key: "x", text: "t", alert: { title: "A", x: 1, z: 2 } }, 0, 1);
ok(it.alert?.title === "A" && it.alert.x === 1, "an alert survives enqueue");
enqueue(q, { app: "maps", key: "x", text: "t2", alert: { title: "B" } }, 10, 2);
ok(q.get("x").alert.title === "B", "a later alert with the same key replaces it");
enqueue(q, { app: "maps", key: "x", text: "t3" }, 20, 3);
ok(q.get("x").alert.title === "B", "a plain arrival keeps the alert");

ok(compassWord(0, -420) === "north, 420 m", "north is negative z");
ok(compassWord(300, 300) === "south-east, 420 m", "south-east");
ok(compassWord(-1500, 0) === "west, 1.5 km", "far away in km");
ok(compassWord(5, 5) === "right here", "close by");

process.exit(bad ? 1 : 0);
