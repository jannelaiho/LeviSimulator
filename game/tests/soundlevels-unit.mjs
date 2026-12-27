// Renders every sound effect and holds its loudness, its peak and its end. `node tests/soundlevels-unit.mjs --table` prints them.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { ending, loudness } from "./helpers/loudness.mjs";
import { MiniContext, Param } from "./helpers/miniAudio.mjs";

installBrowserStubs();
globalThis.AudioParam = Param;
const GAME = fileURLToPath(new URL("..", import.meta.url));
const out = await build({
  stdin: {
    contents: `
      import "./src/audio/encounterSfx.ts";
      import "./src/season/fireworksAudio.ts";
      import "./src/foundphone/sounds.ts";
      import "../places/levi/content/streetlife/sound.ts";
      export { audio } from "./src/audio/index.ts";
      export { Bank } from "./src/audio/bank.ts";
      export { SFX_NAMES, hasSfx, playRecipe } from "./src/audio/sfx.ts";
      export { Engine, noiseBuffer } from "./src/audio/engine.ts";`,
    resolveDir: GAME,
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
  if (!c) bad++;
  if (!c || !m.startsWith("  ")) console.log(`${c ? "PASS" : "FAIL"} ${m.trim()}`);
};

let state = 1;
const seed = (n) => (state = n);
Math.random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const noiseCtx = new MiniContext(0);
const white = M.noiseBuffer(noiseCtx, 4, "white");
const brown = M.noiseBuffer(noiseCtx, 4, "brown");
const START = 0.05;

const SPEAKER_HZ = 400;
function smallSpeaker(x, rate) {
  const w = (2 * Math.PI * SPEAKER_HZ) / rate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0;
  const b1 = -(1 + cos) / a0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let y = x;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(y.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = y[i];
      y2 = y1;
      y1 = v;
      out[i] = v;
    }
    y = out;
  }
  return y;
}

function render(name, variant) {
  const e = Object.assign(Object.create(M.Engine.prototype), { ctx: new MiniContext(10.5), white, brown, claimed: 0 });
  e.claim = (n, dur) => {
    Object.assign(e, { claimed: n, claimedFor: dur });
    return true;
  };
  M.audio.bank = new M.Bank(e.ctx);
  seed(77);
  M.playRecipe(e, name, START, e.ctx.destination, { variant });
  // the noise and the tones run on a little after the sound has faded, so give the page what they need and no more
  e.ctx.length = Math.ceil(Math.max(...e.ctx.sources.map((s) => s.until), 0.4) * e.ctx.sampleRate) + 2000;
  const x = [e.ctx.render()];
  const { loud, peak } = loudness(x, e.ctx.sampleRate, 0.4);
  const small = loudness([smallSpeaker(x[0], e.ctx.sampleRate)], e.ctx.sampleRate, 0.4).loud;
  const end = ending(x, e.ctx.sampleRate);
  return {
    name,
    variant,
    loud,
    small,
    peak,
    length: end.end - START,
    cut: end.cut,
    voices: e.claimed,
    claimedFor: e.claimedFor,
    runsOut: e.ctx.sources.some((s) => s.buffer && !s.loop),
  };
}

const VARIANTS = {
  step: 5,
  horn: 3,
  toast: 4,
  beep: 2,
  gunshot: 4,
  gunAction: 3,
  crunch: 3,
  fwBoom: 3,
  fwBoomFar: 3,
  toot: 3,
  bleat: 4,
  wingWhirr: 3,
  dogBark: 5,
  bandNote: 3,
};
const TWO = ["breath", "door", "glass", "grunt", "hoho", "foxBark", "jayCall"];
const rows = M.SFX_NAMES().flatMap((name) => Array.from({ length: VARIANTS[name] ?? (TWO.includes(name) ? 2 : 1) }, (_, v) => render(name, v)));
rows.sort((a, b) => b.loud - a.loud);

if (process.argv.includes("--table")) {
  console.log("effect             loudness   peak  seconds  voices   (dB at gain 1, before the sliders)");
  for (const r of rows)
    console.log(
      `${r.name}${r.variant ? ` ${r.variant}` : ""}`.padEnd(18),
      r.loud.toFixed(1).padStart(8),
      r.peak.toFixed(1).padStart(6),
      r.length.toFixed(2).padStart(8),
      String(r.voices).padStart(7),
    );
}

const LOUDEST = -11.5;
const QUIETEST = -45;
const label = (r) => `${r.name} (variant ${r.variant})`;
for (const r of rows) {
  ok(r.loud <= LOUDEST && r.loud >= QUIETEST, `  ${label(r)} is ${r.loud.toFixed(1)} dB, outside ${QUIETEST} to ${LOUDEST}`);
  ok(r.peak <= 6, `  ${label(r)} peaks at ${r.peak.toFixed(1)} dB`);
  ok(r.cut < -10, `  ${label(r)} stops dead at ${r.length.toFixed(2)} s, only ${(-r.cut).toFixed(0)} dB under its peak`);
  ok(!r.runsOut, `  ${label(r)} can run out of noise before it ends`);
  ok(r.length <= r.claimedFor + 0.3, `  ${label(r)} sounds for ${r.length.toFixed(2)} s but holds its voices for ${r.claimedFor} s`);
  ok(r.voices <= 12, `  ${label(r)} asks for ${r.voices} of the 24 voices, so it is dropped whenever something else sounds`);
}
ok(!bad, `${rows.length} effects are heard, none far louder than the rest, and each fades out`);

const loudOf = (name, variant = 0) => rows.find((r) => r.name === name && r.variant === variant).loud;
for (const name of ["click", "open", "close", "toast", "beep", "jingle", "cash"])
  ok(loudOf(name) < loudOf("horn") - 8, `  the menu sound ${name} is close to a car horn`);
const outdoors = [0, 1, 3, 4].map((v) => loudOf("step", v));
ok(Math.max(...outdoors) - Math.min(...outdoors) < 8, "footsteps are about as loud on road, piste and deep snow");
const row = (name, variant = 0) => rows.find((r) => r.name === name && r.variant === variant);
for (const v of [0, 1, 2]) {
  const r = row("fwBoom", v);
  ok(r.loud - r.small < 12, `  a phone speaker plays the firework bang ${v} at ${(r.small - r.loud).toFixed(1)} dB of its level`);
}
ok(loudOf("fwCrackle") > loudOf("fwBoom", 2) - 10, "  the crackle of a shell is lost under its bang");
for (const v of [0, 1, 2]) {
  const far = row("fwBoomFar", v);
  ok(Math.abs(far.loud - loudOf("fwBoom", v)) < 1.5, `  the far firework bang ${v} is ${(far.loud - loudOf("fwBoom", v)).toFixed(1)} dB off the near one`);
  ok(far.loud - far.small < 12, `  a phone speaker plays the far firework bang ${v} at ${(far.small - far.loud).toFixed(1)} dB of its level`);
}
ok(Math.abs(loudOf("fwCrackleFar") - loudOf("fwCrackle")) < 2, "  the far crackle is not as loud as the near one");
const held = (name) => row(name).voices * row(name).claimedFor;
const FINALE_SHELLS_A_SECOND = 4;
const SHOW_MAY_HOLD = 24 - 8;
const finaleHolds = FINALE_SHELLS_A_SECOND * (held("fwBoomFar") + held("fwCrackleFar") / 3);
ok(finaleHolds <= SHOW_MAY_HOLD, `  the finale's far bangs want ${finaleHolds.toFixed(1)} voices, more than the ${SHOW_MAY_HOLD} the show may hold`);
const pool = Object.assign(Object.create(M.Engine.prototype), { ctx: { currentTime: 0 }, voices: [], maxVoices: 24 });
let bangs = 0;
while (pool.claim(2, 1.2, 8)) bangs++;
ok(bangs === 8 && pool.claim(row("step").voices, 0.35) && !pool.claim(1, 1), "a full sky of bangs leaves a footstep its voices");

const files = [`${GAME}src`, `${GAME}../places`].flatMap((dir) =>
  readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => `${dir}/${f}`),
);
const unknown = files.flatMap((f) =>
  [...readFileSync(f, "utf8").matchAll(/\baudio\??\.play(?:Outdoors)?\(\s*"(\w+)"/g)]
    .filter((m) => !M.hasSfx(m[1]))
    .map((m) => `${m[1]} in ${f.slice(GAME.length)}`),
);
ok(!unknown.length, `every sound that is asked for exists ${unknown.join(", ")}`);

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
