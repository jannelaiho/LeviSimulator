// (sled) sledhill, part 4 of 5: the hill's NPCs flow for 90 game minutes (1 sim s = 1 game minute), watched at the
// debug time scale 4 (__levi.timeScale: whole extra frames, the NPCs take the same steps as at real time): runs, through
// the trap, no jam in the run-out, loose sleds picked up.
// (The parts of the old tests/sledhill.mjs: sledhill-run, sledhill-tube, sledhill-kids, sledhill-flow, sledhill-mp;
// shared setup in helpers/sledhill.mjs. Without SLEDHILL_ENABLED every part is skipped.)
import { check, finish, until, shot, sleep, simWait } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openSled } from "../helpers/sledhill.mjs";
const { browser, page, ev, tp } = await openSled({ empty: false });

// ---- the hill's NPCs flow for a while (1 real s = 1 game minute): runs, spills, no jam in the run-out
await ev(() => {
  const L = window.__levi;
  L.state.time = 11 * 60;
  L.sled.npc.stats.jamT = 0;
});
// (sled2) the hill must have its full NPC count before the camera cut (this part never empties it; a part that does
// restores maxN first). Watched for >= 90 real s (= 90 game minutes, inside 10:00-15:00), counted on stats.trap
const maxN = await ev(() => {
  const n = window.__levi.sled.npc;
  if (window.__maxN !== undefined) n.maxN = window.__maxN;
  return n.maxN;
});
await tp(700, 700); // away and back: the camera cut fills the hill (as on arrival). (freeze) 400, 400 was only 530 m
await until(page, () => !window.__levi.sled.npc.list.some((s) => s.on) || null, null, 8000); // from the hill (it empties beyond 650 m)
await sleep(500);
await tp(112, -14);
// t is sim time (ms of sim steps), not wall time: the watch runs at four times real time
await ev(() => window.__levi.timeScale(4));
const n0 = await ev(() => ({
  ...window.__levi.sled.npc.stats,
  at: window.__levi.state.time % 1440,
  t: window.__levi.simClock.ticks * window.__levi.simClock.dt * 1000,
}));
let maxJam = 0,
  maxLoose = 0;
for (let i = 0; i < 18; i++) {
  await simWait(page, 5);
  const st = await ev(() => ({ jam: window.__levi.sled.npc.stats.jamT, loose: window.__levi.sled.npc.loose.length }));
  maxJam = Math.max(maxJam, st.jam);
  maxLoose = Math.max(maxLoose, st.loose);
}
const n1 = await ev(() => ({
  ...window.__levi.sled.npc.stats,
  at: window.__levi.state.time % 1440,
  t: window.__levi.simClock.ticks * window.__levi.simClock.dt * 1000,
}));
await ev(() => window.__levi.timeScale(1));
console.log(
  "npc flow",
  JSON.stringify(await ev(() => window.__levi.sled.debug().npc)),
  `maxN ${maxN}, game ${(n0.at / 60).toFixed(2)}h -> ${(n1.at / 60).toFixed(2)}h over ${((n1.t - n0.t) / 1000).toFixed(0)} sim s`,
);
check(
  n1.trap - n0.trap >= 5 && n1.t - n0.t >= 90000 && n0.at >= 600 && n1.at <= 900,
  `NPC sledders keep riding (${n1.trap - n0.trap} through the trap in ${((n1.t - n0.t) / 1000).toFixed(0)} s, ${(n0.at / 60).toFixed(1)}-${(n1.at / 60).toFixed(1)} h; ${n1.runs - n0.runs} runs)`,
);
check(maxJam < 12, `no jam in the run-out (longest crowd ${maxJam.toFixed(1)} s)`);
check(maxLoose < 12, `loose sleds get picked up (max ${maxLoose})`);
await shot(page, "npc_flow");

errorsOk("offline", page, false);
await finish(browser);
