import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/impostor/rules.ts"; export * from "./src/impostor/model.ts";`,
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
let stable = true;
for (let seed = 1000; seed < 1400; seed++) {
  const i = M.impostorOf(seed);
  seen.add(i);
  if (i !== M.impostorOf(seed) || i < 0 || i >= M.SANTA_COUNT) stable = false;
}
ok(stable, "the impostor is a valid slot and the same for the same seed");
ok(seen.size === M.SANTA_COUNT, "every slot is the impostor for some seed");

const sq = [100, 200];
const spots = M.layout(7, sq, () => true);
ok(spots.length === M.SANTA_COUNT, "there is a spot for every Santa");
let apart = true;
for (let i = 0; i < spots.length; i++)
  for (let j = i + 1; j < spots.length; j++) if (Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) < 7) apart = false;
ok(apart, "Santas stand at least the gap apart");
ok(JSON.stringify(spots) === JSON.stringify(M.layout(7, sq, () => true)), "the layout is the same on every client");
const noWhere = M.layout(7, sq, () => false);
ok(noWhere.length === M.SANTA_COUNT, "a crowded square still gets all the Santas");
const blocked = M.layout(7, sq, (x) => x > sq[0]);
ok(
  blocked.every((p) => p.x > sq[0]),
  "spots obey the free-ground check",
);

ok(M.caughtPay() === M.CATCH_FEE + M.LOOT_FEE && M.caughtPay() > 0, "catching him pays the fee and the wallets");
ok(M.lineFor(true, 0) !== M.lineFor(false, 0), "the fake sounds different");
ok(M.MAX_WRONG >= 2, "a player gets more than one wrong guess");

const has = (g, hex) => {
  const c = g.getAttribute("color");
  const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  for (let i = 0; i < c.count; i++) if (want.every((v, k) => Math.abs(c.array[i * 3 + k] - v) < 1e-3)) return true;
  return false;
};
const real = M.santaGeometry(false, 1);
const fake = M.santaGeometry(true, 1);
ok(real.groups.length === 0 && fake.groups.length === 0, "a Santa is one draw call");
ok(has(real, "#16130f") && !has(real, "#e9edf0"), "a real Santa wears black boots");
ok(has(fake, "#e9edf0") && has(fake, "#2f6fc0") && !has(fake, "#16130f"), "the fake wears white trainers with a stripe");
process.exit(bad ? 1 : 0);
