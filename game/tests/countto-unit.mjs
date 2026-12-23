import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/countTo.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { CountTo, Readable } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

const c = new CountTo();
ok(c.value(2500, 1000, false) === 2500, "the first sum is there at once");
ok(c.value(2535, 2000, false) === 2500, "a new sum starts from the old one");
const mid = c.value(2535, 2100, false);
ok(mid > 2500 && mid < 2535, `and is on its way after a tenth of a second (${mid})`);
ok(c.value(2400, 2100, false) === mid, "a change on the way goes on from the number shown");
ok(c.value(2400, 2600, false) === 2400, "half a second later it is exact");
ok(c.value(90, 2700, true) === 90, "with calmer motion it changes at once");
ok(c.value(90, 2701, false) === 90, "and does not run afterwards");

const r = new Readable();
ok(r.value(3, 0) === 3, "a speed shows as soon as something moves");
ok(r.value(4, 50) === 3 && r.value(5, 100) === 3, "it is held long enough to read");
ok(r.value(6, 130) === 6, "then the latest one shows");
ok(r.value(0, 140) === 0, "a stop shows at once");

process.exit(failed ? 1 : 0);
