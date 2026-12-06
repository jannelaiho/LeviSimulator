// Node unit checks for src/voice/speaking.ts (no browser): when a heard voice counts as speaking, so the mark
// over a player's name tag shows for speech, holds between words and does not flash for a click.
//   node tests/voicespeak-unit.mjs        Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import {
  newSpeakState,
  speakStep,
  SPEAK_LEVEL,
  SPEAK_ATTACK_MS,
  SPEAK_HOLD_MS,
  SPEAK_ARC2_LEVEL,
  SPEAK_ARC3_LEVEL,
  SPEAK_ARC_STEP_MS,
  SPEAK_GAP_MS,
} from "../src/voice/speaking.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

/** run a level function over [t0, t1) ms at a frame step; returns every (t, on) and the number of on/off changes */
function run(s, levelAt, t0, t1, step = 16) {
  const out = [];
  let flips = 0;
  let prev = s.on;
  for (let t = t0; t < t1; t += step) {
    const on = speakStep(s, levelAt(t), t);
    if (on !== prev) flips++;
    prev = on;
    out.push([t, on]);
  }
  return { out, flips };
}
const onAt = (r, t) => r.out.find(([tt]) => tt >= t)?.[1];
const VOICE = 0.05;

{
  const s = newSpeakState();
  const r = run(s, () => 0, 0, 3000);
  ok(r.flips === 0 && !s.on, "silence: never speaking");
}
{
  const s = newSpeakState();
  const r = run(s, () => SPEAK_LEVEL, 0, 2000);
  ok(r.flips === 0, `a level exactly at the threshold (${SPEAK_LEVEL}) is not voice`);
  const r2 = run(newSpeakState(), () => SPEAK_LEVEL * 0.9, 0, 2000);
  ok(r2.flips === 0, "hiss below the threshold is not voice");
}
{
  const s = newSpeakState();
  const r = run(s, () => VOICE, 0, 1000);
  const first = r.out.find(([, on]) => on)?.[0];
  ok(
    first !== undefined && first >= SPEAK_ATTACK_MS && first <= SPEAK_ATTACK_MS + 16,
    `steady voice: speaking after the ${SPEAK_ATTACK_MS} ms attack (at ${first} ms)`,
  );
  ok(r.flips === 1, "steady voice: one change, no flicker");
}
{
  // a click: one or two loud frames, then silence
  for (const len of [16, 32, SPEAK_ATTACK_MS - 1]) {
    const s = newSpeakState();
    const r = run(s, (t) => (t < len ? 0.4 : 0), 0, 2000, 8);
    ok(r.flips === 0, `a ${len} ms click never shows the mark`);
  }
}
{
  // speech: 350 ms words with 150-400 ms gaps between them, for 4 s, then silence
  const gaps = [150, 250, 400, 200, 300, 180, 380];
  const words = [];
  let t = 100;
  for (const g of gaps) {
    words.push([t, t + 350]);
    t += 350 + g;
  }
  const end = t;
  const s = newSpeakState();
  const lvl = (tt) => (words.some(([a, b]) => tt >= a && tt < b) ? VOICE : 0);
  const r = run(s, lvl, 0, end + 2000);
  ok(r.flips === 2, `speech with gaps up to 400 ms: shows once and goes once (${r.flips} changes)`);
  const lastWord = words.at(-1)[1];
  const offAt = r.out.find(([tt, on]) => tt > lastWord && !on)?.[0];
  ok(
    offAt !== undefined && offAt - lastWord >= SPEAK_HOLD_MS - 16 && offAt - lastWord <= SPEAK_HOLD_MS + 32,
    `goes ${offAt - lastWord} ms after the last word (hold ${SPEAK_HOLD_MS} ms)`,
  );
  ok(onAt(r, words[2][0] - 100) === true, "still showing in the middle of a 400 ms pause");
}
{
  // a pause longer than the hold ends the run; the next word needs the attack again
  const s = newSpeakState();
  const lvl = (t) => ((t >= 0 && t < 300) || (t >= 1200 && t < 1500) ? VOICE : 0);
  const r = run(s, lvl, 0, 2500);
  ok(r.flips === 4, `two phrases a long pause apart: on, off, on, off (${r.flips} changes)`);
  ok(onAt(r, 1200 + 20) === false && onAt(r, 1200 + SPEAK_ATTACK_MS + 20) === true, "the second phrase shows after its own attack");
}
{
  // slow frames (a phone at 15 fps) still give the same result
  const s = newSpeakState();
  const r = run(s, (t) => (t < 1500 ? VOICE : 0), 0, 3000, 66);
  ok(r.flips === 2, "15 fps: speech shows and goes once");
  const s2 = newSpeakState();
  const r2 = run(s2, (t) => (t < 66 ? 0.4 : 0), 0, 1500, 66);
  ok(r2.flips === 0, "15 fps: a one-frame click does not show");
}
{
  // a player who stops being heard (out of earshot, muted, connection gone): the caller passes 0
  const s = newSpeakState();
  run(s, () => VOICE, 0, 500);
  ok(s.on, "heard: speaking");
  const r = run(s, () => 0, 500, 500 + SPEAK_HOLD_MS + 50);
  ok(!s.on && r.flips === 1, "no longer heard: gone within the hold");
}

{
  // the sound arcs: 1 while not speaking, more for a louder voice, stepping no faster than SPEAK_ARC_STEP_MS
  const s = newSpeakState();
  run(s, () => 0, 0, 500);
  ok(s.arcs === 1, "silent: one arc");
  const s1 = newSpeakState();
  run(s1, () => (SPEAK_LEVEL + SPEAK_ARC2_LEVEL) / 2, 0, 800);
  ok(s1.on && s1.arcs === 1, "quiet voice: one arc");
  const s2 = newSpeakState();
  run(s2, () => (SPEAK_ARC2_LEVEL + SPEAK_ARC3_LEVEL) / 2, 0, 800);
  ok(s2.on && s2.arcs === 2, "normal voice: two arcs");
  const s3 = newSpeakState();
  run(s3, () => SPEAK_ARC3_LEVEL * 2, 0, 800);
  ok(s3.on && s3.arcs === 3, "loud voice: three arcs");
  const c = newSpeakState();
  run(c, (t) => (t < 30 ? 0.5 : 0), 0, 600, 8);
  ok(c.arcs === 1 && !c.on, "a loud click lights no arcs");
  // a level that flutters around the three-arc line every 40 ms
  const f = newSpeakState();
  const changes = [];
  let prev = f.arcs;
  for (let t = 0; t < 3000; t += 8) {
    speakStep(f, t % 80 < 40 ? SPEAK_ARC3_LEVEL + 0.01 : 0, t);
    if (f.arcs !== prev) changes.push(t);
    prev = f.arcs;
  }
  let minGap = Infinity;
  for (let i = 1; i < changes.length; i++) minGap = Math.min(minGap, changes[i] - changes[i - 1]);
  ok(
    changes.length >= 4 && changes.length <= 3000 / SPEAK_ARC_STEP_MS && minGap >= SPEAK_ARC_STEP_MS,
    `a jumpy level: arcs change at most every ${SPEAK_ARC_STEP_MS} ms (${changes.length} changes, min gap ${minGap} ms)`,
  );
  // in a pause inside the hold the arcs settle back to one; after the hold the mark is off with one arc
  const p = newSpeakState();
  run(p, (t) => (t < 600 ? 0.2 : 0), 0, 600 + SPEAK_HOLD_MS - 50);
  ok(p.on && p.arcs === 1, "a pause within the hold: still speaking, arcs settle to one");
  run(p, () => 0, 600 + SPEAK_HOLD_MS - 50, 600 + SPEAK_HOLD_MS + 100);
  ok(!p.on && p.arcs === 1, "after the hold: off, one arc");
}

{
  // separate clicks must not add up to an attack (a double key tap, a knock)
  const inClicks = (starts, len) => (t) => (starts.some((a) => t >= a && t < a + len) ? 0.4 : 0);
  for (const step of [8, 16]) {
    const r = run(newSpeakState(), inClicks([0, 80], 16), 0, 1500, step);
    ok(r.flips === 0, `two 16 ms clicks 80 ms apart show nothing (${step} ms frames)`);
    const r3 = run(newSpeakState(), inClicks([0, 150, 300], 16), 0, 1500, step);
    ok(r3.flips === 0, `three clicks spread over 300 ms show nothing (${step} ms frames)`);
    const rk = run(newSpeakState(), inClicks([0, 70, 140, 210, 280], 16), 0, 1500, step);
    ok(rk.flips === 0, `knocking (16 ms knocks every 70 ms, gaps over ${SPEAK_GAP_MS} ms) shows nothing (${step} ms frames)`);
  }
  // continuous speech still shows quickly, at 60 fps and at 15 fps
  for (const step of [16, 66]) {
    const r = run(newSpeakState(), () => VOICE, 0, 600, step);
    const first = r.out.find(([, on]) => on)?.[0];
    ok(
      first !== undefined && first >= SPEAK_ATTACK_MS && first <= Math.max(100, SPEAK_ATTACK_MS + step),
      `continuous speech shows at ${first} ms (${step} ms frames)`,
    );
  }
  // speech with natural 30 ms dips between syllables still shows, and stays on
  const dips = (t) => (t % 110 < 80 ? VOICE : 0);
  const rd = run(newSpeakState(), dips, 0, 1500);
  const firstD = rd.out.find(([, on]) => on)?.[0];
  ok(firstD !== undefined && firstD <= 100 && rd.flips === 1, `speech with 30 ms dips shows at ${firstD} ms and stays on (${rd.flips} changes)`);
  // once on, a pause longer than the gap but shorter than the hold keeps it on
  const rp = run(newSpeakState(), (t) => (t < 300 || (t >= 500 && t < 800) ? VOICE : 0), 0, 800);
  ok(rp.flips === 1, "once speaking, a 200 ms pause does not restart the attack");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
