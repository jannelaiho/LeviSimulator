// Node unit checks for ski grabs (src/sim/tricks.ts): Space held in the air grabs once it has been let go since
// take-off, the grab is named by the rotation it starts in, a long one is tweaked, it slows rotation, a grab held
// into the landing is a crash, and a clean one scores on its own or with a flip.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export { trickAir, trickLand, liveChain } from "./src/sim/tricks.ts";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "grabs-on",
      setup(b) {
        b.onLoad({ filter: /src[\\/]flags\.ts$/ }, (a) => ({
          contents: readFileSync(a.path, "utf8").replace(/TRICK_GRABS_ENABLED: boolean = false/, "TRICK_GRABS_ENABLED: boolean = true"),
          loader: "ts",
        }));
      },
    },
  ],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const state = () => ({
  player: { trick: null, jumpCharge: undefined, airTime: 0 },
  stats: { intox: 0, fun: 0, energy: 50 },
  record: { crashes: 0 },
  events: [],
  time: 0,
  rng: 7,
});
const input = (o = {}) => ({ forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: !!o.jumpHeld, camYaw: 0, ...o });
/** steps of air: each [seconds, input] */
const fly = (s, steps) => {
  for (const [secs, inp] of steps)
    for (let t = 0; t < secs; t += DT) {
      M.trickAir(s, inp, DT, true);
      s.time += DT;
      s.player.airTime += DT;
    }
};
const said = (s) => s.events.map((e) => e.text).join(" | ");

{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.6, input({ jumpHeld: true })],
    [0.6, input()],
  ]);
  const bad = M.trickLand(s, true);
  ok(bad === null && /Mute grab!/.test(said(s)), `a straight air with Space held is a mute grab (${said(s)})`);
  ok(s.stats.fun > 0 && M.liveChain(s) > 0, "a clean grab gives fun and style points");
}
{
  const s = state();
  fly(s, [[1.0, input({ jumpHeld: true })]]);
  M.trickLand(s, true);
  ok(s.events.length === 0, "Space held since the take-off does not grab");
}
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.08, input({ jumpHeld: true })],
    [0.5, input()],
  ]);
  M.trickLand(s, true);
  ok(s.events.length === 0, "a tap too short to reach the skis scores nothing");
}
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [1.4, input({ jumpHeld: true })],
    [0.3, input()],
  ]);
  M.trickLand(s, true);
  ok(/Tweaked mute grab!/.test(said(s)), `a long grab is tweaked (${said(s)})`);
}
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.8, input({ jumpHeld: true })],
  ]);
  const bad = M.trickLand(s, true);
  ok(typeof bad === "string" && /YARD SALE|face/.test(bad), `landing while still grabbing is a crash (${bad})`);
}
{
  const s = state();
  s.player.jumpCharge = { t: 0, mode: "ski" };
  fly(s, [
    [0.1, input()],
    [0.5, input({ jumpHeld: true })],
  ]);
  ok(s.player.jumpCharge === undefined, "the grab takes the held Space from the jump charge");
}
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.25, input({ jumpHeld: true })],
  ]);
  s.player.jumpCharge = { t: 0.1, mode: "ski" };
  M.trickAir(s, input({ jumpHeld: true }), DT, true);
  const bad = M.trickLand(s, true);
  ok(bad === null && s.player.jumpCharge !== undefined, "a press just before touchdown is still the buffered jump, not a crash");
}
{
  const s = state();
  fly(s, [
    [0.05, input()],
    [0.6, input({ jumpHeld: true })],
    [0.1, input()],
  ]);
  M.trickLand(s, true);
  ok(s.events.length === 0, `a grab on a short hop scores nothing (${said(s)})`);
}
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.3, input({ jumpHeld: true, jumpCharge: false })],
  ]);
  ok(!s.player.trick.grabbing, "Space given to a menu or a dodge does not grab");
}
{
  const s = state();
  s.player.butt = true;
  fly(s, [
    [0.1, input()],
    [0.6, input({ jumpHeld: true })],
  ]);
  ok(!s.player.trick.grabbing, "no grab on a bum slide");
}
// a backflip started first, then a grab: a safety grab, named with the flip
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.5, input({ forward: -1 })],
    [0.6, input({ forward: -1, jumpHeld: true })],
    [0.6, input()],
  ]);
  const bad = M.trickLand(s, true);
  ok(bad === null && /flip with a safety grab/i.test(said(s)), `a grab in a flip is a safety grab named with the flip (${bad ?? said(s)})`);
}
// the same keys turn the flip slower while grabbing
{
  const spin = (grab) => {
    const s = state();
    fly(s, [
      [0.1, input()],
      [0.4, input({ forward: -1, jumpHeld: grab })],
    ]);
    return Math.abs(s.player.trick.flip);
  };
  const free = spin(false),
    held = spin(true);
  ok(held < free * 0.85, `grabbing slows the flip (${held.toFixed(2)} rad vs ${free.toFixed(2)})`);
}
// spinning first: japan
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.4, input({ right: 1 })],
    [0.4, input({ right: 1, jumpHeld: true })],
    [0.6, input()],
  ]);
  M.trickLand(s, true);
  ok(/japan grab/i.test(said(s)), `a grab in a spin is a japan (${said(s)})`);
}

// a flip let go far from a clean landing is not straightened for you: a quarter flip ends on your head
{
  const flipFor = (hold) => {
    const s = state();
    fly(s, [
      [0.1, input()],
      [hold, input({ forward: -1 })],
      [2, input()],
    ]);
    const flip = s.player.trick.flip;
    return { s, flip, bad: M.trickLand(s, true) };
  };
  const quarter = flipFor(0.5);
  ok(typeof quarter.bad === "string", `a quarter flip let go lands badly and falls (${quarter.flip.toFixed(2)} rad, ${quarter.bad})`);
  const nearly = flipFor(0.9);
  ok(nearly.bad === null && /flip/i.test(said(nearly.s)), `a flip let go near the end is pulled round to a clean landing (${nearly.bad ?? said(nearly.s)})`);
  const tap = flipFor(0.3);
  ok(tap.bad === null, `a tap of the flip key that barely tilts you settles back upright (${tap.bad})`);
}
// a spin let go near a clean half turn lands, one landed square sideways falls
{
  const s = state();
  fly(s, [
    [0.1, input()],
    [0.55, input({ right: -1 })],
    [1.5, input()],
  ]);
  ok(M.trickLand(s, true) === null, `a 180 let go just short is pulled round (${said(s)})`);
  const side = state();
  fly(side, [[0.1, input()]]);
  side.player.trick.spin = Math.PI / 2;
  ok(typeof M.trickLand(side, true) === "string", "landing square sideways falls");
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
