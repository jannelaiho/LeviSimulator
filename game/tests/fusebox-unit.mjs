import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/fusebox/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const seen = new Set();
for (let i = 0; i < 100; i++) {
  const b = M.blownFuse(i / 100);
  if (!(b >= 0 && b < M.FUSES.length)) ok(false, `roll ${i / 100} gives a valid fuse`);
  seen.add(b);
}
ok(seen.size === M.FUSES.length, "every fuse can be the blown one");
ok(M.blownFuse(0.9999999) === M.FUSES.length - 1 && M.blownFuse(0) === 0, "rolls at the edges stay in range");
ok(M.payFor(0) === M.BASE_PAY, "a clean fix pays the full fee");
ok(M.payFor(1) < M.payFor(0) && M.payFor(2) < M.payFor(1), "each wrong fuse cuts the fee");
ok(M.payFor(99) === M.MIN_PAY && M.MIN_PAY > 0, "the fee never drops below the floor");
const clues = M.FUSES.map((_, i) => M.LINES.clue(i));
ok(new Set(clues).size === M.FUSES.length, "each fuse has its own clue");
ok(
  clues.every((c, i) => !c.includes(M.FUSES[i])),
  "a clue describes the circuit without naming it",
);
ok(M.LINES.fixed(65).includes("65"), "the thank-you names the payout");
ok(M.decodeFixed("done", M.encodeFixed("3:blackout:0")) === "3:blackout:0", "a fix message round-trips the happening id");
ok(M.decodeFixed("open", ["3:blackout:0"]) === null, "other quest ops are ignored");
ok(
  M.decodeFixed("done", []) === null && M.decodeFixed("done", [5]) === null && M.decodeFixed("done", ["a b"]) === null,
  "a missing or malformed id is ignored",
);
ok(M.decodeFixed("done", undefined) === null, "a message with no data keeps the old behaviour");
process.exit(bad ? 1 : 0);
