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
ok(M.LINES.clue(2).includes(M.FUSES[2].toLowerCase()), "the clue names the blown fuse");
ok(M.LINES.fixed(65).includes("65"), "the thank-you names the payout");
process.exit(bad ? 1 : 0);
