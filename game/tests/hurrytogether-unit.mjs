import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const g = await bundleWorld(`
export { HurryTogether } from "./src/friendBodies/hurryTogether.ts";
export { SharedLift } from "./src/friendBodies/sharedLift.ts";
export { Lifts } from "./src/world/lifts.ts";
export { makeSimWorld } from "./src/player/worldAdapter.ts";
export { stepLift, liftPace, setLiftHurry } from "./src/sim/physics.ts";
export { newState } from "./src/sim/state.ts";
export { sampleFrom } from "./src/net/remotes.ts";
export { Net } from "./src/net/index.ts";
export { F, SERVER_FX, validState } from "./src/net/protocol.ts";
export * as THREE from "three";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const liftTypes = new Map();
const DT = 1 / 60;
const SEND_MS = 100;
const DRAWN_LATE_MS = 120;
const { world, f } = buildWorld(g);
const w = g.makeSimWorld({ ...world });
for (const l of f.lifts) liftTypes.set(l.id, l.type);
const liftOf = (type) => f.lifts.filter((l) => l.type === type).sort((a, b) => w.liftPath(b.id).total - w.liftPath(a.id).total)[0];

/** Riders with a game each. `delay` is how old a message is when it arrives; `keys` maps seconds to what somebody does then. */
function ride(type, starts, { delay = 100, keys = {}, secs = 40, deaf = [], muted = [], quiet = () => false } = {}) {
  const lift = liftOf(type);
  const kind = type === "gondola" ? "cabin" : type === "chair_lift" ? "chair" : "tow";
  const games = starts.map((liftS, i) => {
    const s = g.newState(0, 0);
    Object.assign(s.player, { mode: "lift", liftId: lift.id, liftS });
    g.stepLift(s, w, 0);
    const others = starts.map((_, k) => ({ id: k + 1, muted: muted.includes(i) && k !== i, samples: [] })).filter((o) => o.id !== i + 1);
    return { id: i + 1, s, others, shared: new g.SharedLift(), together: new g.HurryTogether(), paces: [], apart: [], out: 0 };
  });
  const post = [];
  for (let n = 0; n * DT < secs; n++) {
    const now = 1e6 + n * DT * 1000;
    keys[n]?.(games);
    for (const me of games) {
      const p = me.s.player;
      if (n % Math.round(SEND_MS / (DT * 1000)) === me.id && !quiet(me.id - 1, n * DT)) {
        const wire = g.validState(g.Net.prototype.localWire.call({ serverFx: g.SERVER_FX, liftTypes }, me.s));
        if (deaf.includes(me.id - 1)) wire[7] &= ~g.F.hurriesLift;
        post.push({ due: now + delay, id: me.id, sample: g.sampleFrom(now, wire) });
      }
    }
    while (post.length && post[0].due <= now) {
      const { id, sample } = post.shift();
      for (const me of games) for (const o of me.others) if (o.id === id) o.samples.push(sample);
    }
    for (const me of games) {
      const p = me.s.player;
      if (!deaf.includes(me.id - 1)) me.together.step(me.s, p.liftId ? w.liftPath(p.liftId) : null, me.others, me.shared, me.id, now, DT);
      const pace = g.liftPace(me.s);
      for (let k = 0; k < pace && p.mode === "lift"; k++) g.stepLift(me.s, w, DT);
      me.paces.push(pace);
      me.shared.begin(DT);
      if (p.mode === "lift") me.shared.place(me.id, kind, { x: p.x, y: p.y, z: p.z, yaw: p.yaw }, DT, world.heightAt);
      for (const o of me.others) {
        const seen = o.samples.findLast((c) => c.t <= now - delay - DRAWN_LATE_MS);
        if (seen?.mode === "lift") me.shared.place(o.id, kind, seen, DT, world.heightAt);
      }
      me.with = me.others.map((o) => me.shared.together(me.id, o.id));
    }
    const [a, b] = games;
    const gap = Math.hypot(a.s.player.x - b.s.player.x, a.s.player.y - b.s.player.y, a.s.player.z - b.s.player.z);
    a.apart.push(gap);
    a.shares = (a.shares ?? []).concat(a.with[0]);
    b.shares = (b.shares ?? []).concat(b.with[0]);
  }
  return games;
}
/** how far the first one gets before the second one can know: 20 m/s faster than the usual pace, for as long as the news takes */
const reactionM = (delay) => 2 + 20 * ((delay + SEND_MS / 4) / 1000);
const at = (sec) => Math.round(sec / DT);
const press = (i, on) => (games) => g.setLiftHurry(games[i].s.player, on);
const most = (list, from = 0, to = list.length * DT) => Math.max(...list.slice(at(from), at(to)));
const share = (list, from, to) => list.slice(at(from), at(to)).every(Boolean);

for (const type of ["chair_lift", "gondola"])
  for (const delay of [30, 100, 250]) {
    const [a, b] = ride(type, [10, 8.5], { delay, keys: { [at(5)]: press(0, true), [at(15)]: press(0, false) }, secs: 25 });
    const apart = most(a.apart);
    ok(a.s.player.liftS > 300 && apart < reactionM(delay), `${type}, ${delay} ms: two in one stay together through a hurry (${apart.toFixed(2)} m at most)`);
    ok(share(a.shares, 2, 25) && share(b.shares, 2, 25), "and each sees the other in the same one all the way");
    ok(b.paces.at(-1) === 1 && most(a.apart, 20) < 0.5, `and when the first stops hurrying so does the second (${most(a.apart, 20).toFixed(2)} m)`);
    ok(b.s.player.fastForward === false, "who never pressed anything");
  }

{
  const long = liftOf("chair_lift");
  const { total } = w.liftPath(long.id);
  const [a, b] = ride("chair_lift", [total - 300, total - 301.5], { keys: { [at(3)]: press(0, true) }, secs: 20 });
  const arrival = (me) => me.paces.lastIndexOf(5);
  ok(a.s.player.mode !== "lift" && b.s.player.mode !== "lift", "both arrive at the top");
  ok(Math.abs(arrival(a) - arrival(b)) * DT < 0.5, `within half a second of each other (${(Math.abs(arrival(a) - arrival(b)) * DT).toFixed(2)} s)`);
}
{
  const [a, b, c] = ride("chair_lift", [10, 9, 8], { keys: { [at(5)]: press(0, true), [at(12)]: press(0, false) }, secs: 18 });
  ok(
    [b, c].every((o) => Math.abs(o.s.player.liftS - a.s.player.liftS) < 0.5 && o.paces.at(-1) === 1),
    "three in a chair hurry and slow down as one",
  );
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(5)]: press(0, true), [at(7)]: press(1, true), [at(7.1)]: press(1, false) }, secs: 12 });
  ok(b.paces.at(-1) === 1 && a.paces.at(-1) === 5 && a.apart.at(-1) > 60, "a tap of my own says no: I go on at the usual pace");
}
{
  const [, b] = ride("chair_lift", [10, 8.5], {
    keys: { [at(5)]: press(0, true), [at(7)]: press(1, true), [at(7.1)]: press(1, false), [at(7.6)]: press(0, false), [at(9)]: press(0, true) },
    secs: 11,
  });
  ok(
    b.paces.slice(at(7.2)).every((p) => p === 1),
    "and the no holds when they hurry again",
  );
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], {
    keys: { [at(5)]: press(0, true), [at(5.4)]: press(1, true), [at(8)]: press(0, false), [at(10)]: press(1, false) },
    secs: 16,
  });
  ok(a.paces[at(9)] === 5 && b.paces[at(9)] === 5, "both tap at once: that is no refusal, and the last to let go keeps both going");
  ok(a.paces.at(-1) === 1 && b.paces.at(-1) === 1 && a.apart.at(-1) < 6 && share(b.shares, 2, 16), `then both slow down (${a.apart.at(-1).toFixed(2)} m)`);
}
{
  const [, b] = ride("chair_lift", [10, 30], { keys: { [at(1)]: press(0, true) }, secs: 8 });
  ok(
    b.paces.every((p) => p === 1),
    "somebody who hurries past from another chair takes nobody along",
  );
}
{
  const [, b] = ride("t-bar", [10, 8.5], { keys: { [at(3)]: press(0, true) }, secs: 8 });
  ok(
    b.paces.every((p) => p === 1),
    "nor does somebody on another bar of a drag lift",
  );
}
{
  const [, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true) }, secs: 8, muted: [1] });
  ok(
    b.paces.every((p) => p === 1),
    "nor somebody I have muted",
  );
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true) }, secs: 8, deaf: [0] });
  ok(a.paces.at(-1) === 5 && b.paces.every((p) => p === 1), "an older game that hurries leaves me at my own pace");
}
{
  const stop = (on) => (games) => {
    for (const { s } of games) s.liftStall = on;
  };
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true), [at(5)]: stop(true), [at(8)]: stop(false) }, secs: 12 });
  ok(
    b.paces[at(6)] === 1 && b.paces.at(-1) === 5 && most(a.apart) < reactionM(100),
    `a lift that stands still holds both, and they hurry on after it (${most(a.apart).toFixed(2)} m)`,
  );
}
{
  const drop = (games) => {
    for (const o of games[1].others) o.samples.length = 0;
    games[0].s.player.mode = "walk";
    games[0].s.player.liftId = null;
  };
  const [, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true), [at(5)]: drop }, secs: 9 });
  ok(b.paces[at(4.9)] === 5 && b.paces.at(-1) === 1, "when they jump off half way I slow down");
}

{
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true) }, secs: 20, quiet: (i, sec) => i === 0 && sec > 5 && sec < 9 });
  ok(
    b.paces[at(8)] === 1 && b.paces.at(-1) === 5 && a.apart.at(-1) < 3,
    `when their line is dead for four seconds I wait, and then catch up (${a.apart.at(-1).toFixed(2)} m)`,
  );
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], {
    keys: { [at(3)]: press(0, true), [at(8.5)]: press(0, false) },
    secs: 25,
    quiet: (i, sec) => i === 0 && sec > 5 && sec < 9,
  });
  ok(b.paces.at(-1) === 1 && a.apart.at(-1) < 0.5, `also when they had stopped hurrying meanwhile (${a.apart.at(-1).toFixed(2)} m)`);
}
{
  const [, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true) }, secs: 20, quiet: (i, sec) => i === 0 && sec > 5 });
  ok(b.paces.slice(at(8)).every((p) => p === 1) && b.together.leader === -1, "and I go on alone when they never come back");
}

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
