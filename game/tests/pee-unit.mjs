// Node unit checks for how often the game talks about the bladder (src/sim/pee.ts, src/player/promptFade.ts): when the
// "Pee" action first shows, the one hint per fill, the accident, and the desktop prompt line fading the early "Pee".
//   node tests/pee-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/sim/pee.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { PromptFade, isStandingE, SHOW_S, FIRST_S } from "./src/player/promptFade.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { stepPee, newState, PEE_SHOW, PEE_URGENT, PEE_BURST, PromptFade, isStandingE, SHOW_S, FIRST_S } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const STILL = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
const HINT_RE = /You need to pee/;

/** Fills the bladder from empty on foot outdoors: a drink every `every` s (0 = none). Returns the crossing times (s). */
function fill(every = 0) {
  const s = newState(0, 0, 1);
  s.stats.intox = 0;
  s.stats.bladder = 0;
  const dt = 0.1;
  const at = { show: -1, urgent: -1, hint: -1, accident: -1, hints: 0 };
  for (let i = 0; i < 30000 && at.accident < 0; i++) {
    const t = i * dt;
    if (every && i % Math.round(every / dt) === 0) s.record.drinks++;
    s.cooldown.quip = 0;
    const n = s.events.length;
    stepPee(s, STILL, dt);
    for (let k = n; k < s.events.length; k++) if (HINT_RE.test(s.events[k].text)) at.hints++, at.hint < 0 && (at.hint = t);
    const b = s.stats.bladder;
    if (at.show < 0 && b >= PEE_SHOW) at.show = t;
    if (at.urgent < 0 && b >= PEE_URGENT) at.urgent = t;
    if (s.player.pee?.auto) at.accident = t;
  }
  return at;
}

// ---- thresholds
ok(PEE_SHOW === 50, `the "Pee" action shows from half full (${PEE_SHOW})`);
ok(PEE_URGENT === 70 && PEE_BURST === 88, "the urgent prompt and hint at 70, bursting at 88: unchanged");

// ---- sober, no drinks: 0.08 a second (a game minute a second)
const sober = fill();
ok(Math.abs(sober.show - 625) < 2, `sober: "Pee" first offered after ~625 s (${sober.show.toFixed(0)} s; was ~438 s at 35)`);
ok(Math.abs(sober.hint - 875) < 2 && sober.hint === sober.urgent, `sober: the hint comes once the urgent prompt does, ~875 s (${sober.hint.toFixed(0)} s)`);
ok(sober.hints === 1, `sober: one hint per fill, not repeated while you hold it (${sober.hints})`);
ok(Math.abs(sober.accident - 1250) < 2, `sober: the accident at 100 is still ~1250 s (${sober.accident.toFixed(0)} s)`);

// ---- drinking: +15 a drink on top of the slow rise
const night = fill(60);
ok(Math.abs(night.show - 180) < 2 && Math.abs(night.hint - 240) < 2, `a drink a minute: "Pee" at ~180 s, the hint at ~240 s (${night.show}, ${night.hint})`);
ok(night.hints === 1 && night.accident > 0 && night.accident < 320, `a drink a minute: one hint, then the accident by ~300 s (${night.accident.toFixed(0)} s)`);

// ---- the hint re-arms only once the bladder has really gone down
{
  const s = newState(0, 0, 1);
  s.stats.bladder = PEE_URGENT;
  s.cooldown.quip = 0;
  stepPee(s, STILL, 0.1);
  ok(s.pee.hinted === true, "the hint fires at the urgent level");
  s.stats.bladder = 60;
  s.cooldown.quip = 0;
  stepPee(s, STILL, 0.1);
  ok(s.pee.hinted === true, "dropping a little does not re-arm it");
  s.stats.bladder = 10;
  stepPee(s, STILL, 0.1);
  ok(s.pee.hinted === false, "after a pee it re-arms for the next fill");
}

// ---- desktop prompt line: the early "Pee" says itself and steps aside, the urgent one stays
{
  const E = "<b>E</b>: Pee";
  ok(isStandingE("pee", E), `the early "Pee" fades like a standing control`);
  ok(!isStandingE("pee:urgent", E), `the urgent "Pee" stays on the prompt line`);
  const f = new PromptFade();
  // the line is composed every frame; a part missing for over 1.5 s is a new state when it comes back
  let now = 100;
  const shown = (id, from, to) => {
    let n = 0;
    for (now = from; now < to; now += 0.1) if (f.compose([{ id, html: E, standing: isStandingE(id, E) }], now) === E) n++;
    return n / 10;
  };
  const first = shown("pee", 100, 160);
  ok(Math.abs(first - FIRST_S) < 0.15, `a minute on foot with the early "Pee" on offer: shown ${first} s (the first time ${FIRST_S} s), then gone`);
  f.compose([], 170);
  const again = shown("pee", 180, 240);
  ok(Math.abs(again - SHOW_S) < 0.15, `back after a break (skis, a car, a building): ${again} s of the next minute`);
  const urgent = shown("pee:urgent", 300, 360);
  ok(Math.abs(urgent - 60) < 0.15, `the urgent one stays the whole minute (${urgent} s)`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
