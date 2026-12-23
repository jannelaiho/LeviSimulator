import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export * from "./src/interiors/dance.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";
export { InteriorLife } from "./src/interiors/life.ts";
export { newPose } from "./src/npc/rig.ts";
export { HIP_H, HIP_X, THIGH, SHIN } from "./src/npc/skeleton.ts";
export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const FPS = 60;
const offBeat = (steps, beats) => Math.abs(beats - steps - Math.round(beats - steps));

for (const [bpm, pace] of [
  [72, 1],
  [126, 1],
  [190, 0.5],
]) {
  const clock = new M.DanceClock();
  let most = 0,
    last = 0,
    bar = 0;
  for (let f = 0; f < 20 * FPS; f++) {
    bar = 7.3 + ((f / FPS) * bpm) / 240;
    const steps = clock.tick(bar, 1 / FPS, bpm, 0);
    most = Math.max(most, steps - last);
    ok(steps >= last, `${bpm} bpm: the count never goes back`);
    last = steps;
  }
  ok(offBeat(last, bar * 4 * pace) < 0.03, `${bpm} bpm: steps land on the beat (${offBeat(last, bar * 4 * pace).toFixed(3)} off)`);
  ok(most < 0.12, `${bpm} bpm: no leap in the count (${most.toFixed(3)})`);
}

{
  const clock = new M.DanceClock();
  let last = 0,
    most = 0;
  const go = (from, bpm, seconds) => {
    let bar = from;
    for (let f = 0; f < seconds * FPS; f++) {
      bar = from + ((f / FPS) * bpm) / 240;
      const steps = clock.tick(bar, 1 / FPS, bpm, 0);
      most = Math.max(most, Math.abs(steps - last));
      last = steps;
    }
    return bar;
  };
  go(0, 126, 10);
  const bar = go(0.37, 104, 10);
  ok(most < 0.12, `a new song makes nobody jump (${most.toFixed(3)} steps in a frame)`);
  ok(offBeat(last, bar * 4) < 0.03, "and everybody finds its beat");
  clock.tick(bar, 0, 104, 0);
  ok(Number.isFinite(clock.tick(bar, 1 / FPS, 104, 0)), "a frame without time does no harm");
}

for (const [fps, audioMs, bpm, pace] of [
  [60, 20, 126, 1],
  [60, 23, 100, 1],
  [120, 10, 126, 1],
  [144, 10, 126, 1],
  [60, 46, 190, 0.5],
  [7, 10, 126, 1],
]) {
  const clock = new M.DanceClock();
  let worst = 0;
  for (let f = 0; f < 20 * fps; f++) {
    const heard = Math.floor((f / fps) * (1000 / audioMs)) * (audioMs / 1000);
    const steps = clock.tick((heard * bpm) / 240, Math.min(0.1, 1 / fps), bpm, 0);
    if (f > 6 * fps) worst = Math.max(worst, offBeat(steps, ((f / fps) * bpm * pace) / 60));
  }
  ok(worst < 0.12, `${bpm} bpm at ${fps} frames a second with sound in ${audioMs} ms pieces stays on the beat (${worst.toFixed(2)} off)`);
}

/** Where an ankle is: metres to the right of the spot, ahead of it, and over its height when standing. */
function ankle(p, left) {
  const side = left ? -1 : 1;
  const [hip, knee, out] = left ? [p.hipL, p.kneeL, p.legOutL] : [p.hipR, p.kneeR, p.legOutR];
  const ahead = M.THIGH * Math.sin(hip) + M.SHIN * Math.sin(hip - knee);
  const down = M.THIGH * Math.cos(hip) + M.SHIN * Math.cos(hip - knee);
  return {
    lat: M.danceSway() + side * (M.HIP_X + down * Math.sin(out)),
    ahead,
    y: M.HIP_H - p.crouch + p.rootY - down * Math.cos(out) - (M.HIP_H - M.THIGH - M.SHIN),
  };
}

const pose = M.newPose();
let raised = 0,
  arms = 0;
for (let style = 0; style <= 6; style++) {
  let slid = 0,
    sunk = 0,
    beatDip = 0,
    offDip = 0;
  for (let who = 0; who < 24; who++) {
    const seed = who * 1.37 + 0.2;
    const last = [null, null];
    for (let f = 0; f < 24 * 30; f++) {
      const steps = 40 + f / 30;
      M.dancePose(pose, steps, seed, style);
      for (const [i, left] of [true, false].entries()) {
        const a = ankle(pose, left);
        sunk = Math.min(sunk, a.y);
        const standing = a.y < 0.002;
        if (standing && last[i]) slid = Math.max(slid, Math.hypot(a.lat - last[i].lat, a.ahead - last[i].ahead));
        last[i] = standing ? a : null;
        if (style !== 6) {
          arms++;
          if ((left ? pose.shL : pose.shR) > 1.6) raised++;
        }
      }
      if (f % 30 === 3) beatDip += pose.crouch;
      if (f % 30 === 18) offDip += pose.crouch;
    }
  }
  ok(slid < 0.004, `style ${style}: a foot on the floor stays where it is (${(slid * 100).toFixed(1)} cm in a frame)`);
  ok(sunk > -0.01, `style ${style}: feet stay over the floor (${(sunk * 100).toFixed(1)} cm)`);
  ok(beatDip > offDip * 1.5, `style ${style}: knees bend on the beat`);
}
ok(raised / arms > 0.02 && raised / arms < 0.2, `most arms are low (${((100 * raised) / arms).toFixed(0)}% raised)`);

{
  let high = 0;
  for (let who = 0; who < 60; who++) {
    M.dancePose(pose, 100.2, who * 1.37, who % 3, 1);
    if (Math.max(pose.shL, pose.shR) > 1.6) high++;
  }
  const clock = new M.DanceClock();
  for (let f = 0; f < 60; f++) clock.tick(12.5, 1 / FPS, 126, M.handsUp(12.5));
  ok(clock.up === 1, "arms are up");
  let most = 0;
  const was = M.newPose();
  M.dancePose(was, 100.2, 5, 0, clock.up);
  for (let f = 0; f < 40; f++) {
    clock.tick(0, 1 / FPS, 104, M.handsUp(0));
    M.dancePose(pose, 100.2, 5, 0, clock.up);
    most = Math.max(most, Math.abs(pose.shL - was.shL), Math.abs(pose.shR - was.shR));
    Object.assign(was, pose);
  }
  ok(clock.up === 0 && most < 0.5, `a new song lets raised arms down gently (${most.toFixed(2)} rad in a frame)`);
  ok(high > 35, `hands go up together when the song builds up (${high} of 60)`);
  ok(M.handsUp(4) === 0 && M.handsUp(13) === 1 && M.handsUp(-1.5) === 1 && M.handsUp(16) === 0, "in the last four bars of sixteen");
}

{
  const lay = M.makeLayout({ id: "v40", kind: "club", name: "Hullu Porsas Areena", area: 0 });
  const life = new M.InteriorLife();
  life.setLayout(lay);
  life.setHour(23);
  const crowd = life.active.filter((n) => n.spot.act === "dance");
  const moods = () => [...new Set(crowd.map((n) => n.mood))].sort().join();
  life.bandPlaying = true;
  life.update(40, 0, 80, 0);
  ok(crowd.length > 20 && moods() === "dance", `the crowd dances to the song (${moods()})`);
  life.bandPlaying = false;
  life.breakS = 2;
  life.update(42, 0, 84, 0);
  ok(moods() === "clap", `claps after it (${moods()})`);
  life.breakS = 12;
  life.update(52, 0, 104, 0);
  ok(moods() === "wait", `and waits for the next one (${moods()})`);
  life.breakS = -1;
  life.bandPlaying = true;
  life.update(62, 0, 124, 0);
  ok(moods() === "dance", `which gets it dancing again (${moods()})`);
}

if (bad) process.exit(1);
console.log("dance: ok");
