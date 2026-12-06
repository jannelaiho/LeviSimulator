// Node unit checks for how often the game talks about the bladder (src/sim/pee.ts, src/player/peeOffer.ts): the labels
// of the two "Pee" E actions, when they first show, the one hint per fill, the accident, and the early offer: on E now
// and then (counted only while it is the E prompt on screen, given up after a while), off E in between.
//   node tests/pee-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/sim/pee.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export * from "./src/player/peeOffer.ts";`,
      `export { registerAction, available } from "./src/player/actions.ts";`,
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
const { stepPee, newState, PEE_URGENT, peeOfferLabel, peeUrgentLabel, PeeOffer, OFFER_SHOW_S, OFFER_WAIT_S, OFFER_REST_S, AWAY_S, registerAction, available } =
  M;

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
    if (at.show < 0 && peeOfferLabel(s, true) === "Pee") at.show = t;
    if (at.urgent < 0 && peeUrgentLabel(s) === "Pee") at.urgent = t;
    if (s.player.pee?.auto) at.accident = t;
  }
  return at;
}

// ---- the labels of the two registered "Pee" actions (src/player/pee.ts registers exactly these)
{
  const s = newState(0, 0, 1);
  const at = (b) => ((s.stats.bladder = b), JSON.stringify([peeOfferLabel(s, true), peeOfferLabel(s, false), peeUrgentLabel(s)]));
  ok(at(49.9) === "[null,null,null]", `just under half full: no "Pee" at all (${at(49.9)})`);
  ok(at(50) === '["Pee",null,null]', `half full: the early "Pee" while offered, not on E at all while it rests (${at(50)})`);
  ok(at(60) === '["Pee",null,null]', `60: the same (${at(60)})`);
  ok(at(69.9) === '["Pee",null,null]', `just under 70: still the early one (${at(69.9)})`);
  ok(at(70) === '[null,null,"Pee"]' && at(95) === '[null,null,"Pee"]', `70 and up: only the urgent one, always labelled (${at(70)})`);
  s.stats.bladder = 60;
  s.interior = { id: "test" };
  ok(peeOfferLabel(s, true) === null && peeUrgentLabel(s) === null, "indoors neither (the WC is the room's own action)");
}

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

// ---- the early offer: on E now and then, off E in between, whatever else holds the prompt line
{
  const s = newState(0, 0, 1);
  s.stats.bladder = 60;
  const o = new PeeOffer();
  // the same registration as src/player/pee.ts, and a lower E action (like the shovelling hint) to see past it
  registerAction({ id: "pee", priority: 110, label: (st) => peeOfferLabel(st, o.shown), run: () => {} });
  registerAction({ id: "low", priority: 40, label: () => "Admire the view", run: () => {} });
  const topE = () => available("E", s)[0]?.a.id ?? null;
  let now = 0;
  /** steps 0.1 s at a time with pee focused when it is the top E action, unless `held` (another target holds E);
   *  returns [seconds on E, times it came onto E] */
  const walk = (secs, held = false) => {
    let on = 0,
      n = 0,
      was = false;
    for (const end = now + secs - 1e-9; now < end; now += 0.1) {
      o.update(s, now, !held && topE() === "pee");
      if (o.shown) on += 0.1;
      if (o.shown && !was) n++;
      was = o.shown;
    }
    return [Math.round(on * 10) / 10, n];
  };
  const [on10, n10] = walk(600);
  ok(
    n10 === Math.ceil(600 / (OFFER_SHOW_S + OFFER_REST_S)) && Math.abs(on10 - n10 * OFFER_SHOW_S) < 0.3,
    `ten minutes walking about at 60: offered ${n10} times, ${on10} s in all (${OFFER_SHOW_S} s every ${OFFER_SHOW_S + OFFER_REST_S} s)`,
  );
  walk(20);
  ok(!o.shown && topE() === "low", "resting at 60: pee is not on E at all, the lower prompt shows and E does that");
  const offered = () => (o.update(s, now, false), o.shown);
  s.player.mode = "crashed";
  walk(AWAY_S / 2);
  s.player.mode = "walk";
  ok(!offered(), "a tumble is no change of situation: it stays off E");
  s.interior = { id: "test" };
  walk(AWAY_S + 1);
  s.interior = null;
  ok(offered() && topE() === "pee", "out of a building: on E again at once");
  walk(20, true);
  ok(o.shown, "a door or a person holding E for 20 s: the offer waits, unseen time does not count");
  walk(OFFER_SHOW_S - 0.5);
  ok(o.shown, "then it still gets its seconds on screen");
  walk(1);
  ok(!o.shown, "and rests after them");
  s.player.mode = "ski";
  walk(60);
  s.player.mode = "walk";
  ok(offered(), "off the skis: on E again at once");
  walk(OFFER_WAIT_S - 1, true);
  ok(o.shown, `behind another target it waits up to ${OFFER_WAIT_S} s`);
  walk(1.1, true);
  ok(!o.shown && topE() === "low", "then gives up and rests, off E");
  walk(OFFER_REST_S - 5);
  ok(!o.shown, "and stays off E through the rest");
  s.stats.bladder = PEE_URGENT;
  ok(peeUrgentLabel(s) === "Pee" && peeOfferLabel(s, o.shown) === null, "turning urgent shows the urgent one at once, rest or not");
  s.stats.bladder = 0;
  o.update(s, now, false);
  s.stats.bladder = 55;
  ok(offered(), "after a pee the next fill gets a fresh offer");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
