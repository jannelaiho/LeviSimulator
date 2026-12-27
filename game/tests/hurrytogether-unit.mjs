import { installBrowserStubs } from "./helpers/browser.mjs";
import { friendState } from "./helpers/friend.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const g = await bundleWorld(`
export { HurryTogether } from "./src/friendBodies/hurryTogether.ts";
export { hurriesOnLift, SharedLift, riddenSince } from "./src/friendBodies/sharedLift.ts";
export { Lifts } from "./src/world/lifts.ts";
export { makeSimWorld } from "./src/player/worldAdapter.ts";
export { applyCommand } from "./src/sim/commands.ts";
export { default as feature } from "./src/friendBodies/hurryTogether.late.feature.ts";
export { stepLift, liftPace } from "./src/sim/physics.ts";
export { newState } from "./src/sim/state.ts";
export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts";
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
const KEEPALIVE_MS = 20_000;
const LOOK = { jacket: 1, pants: 1, hat: 1, skin: 1, gear: 1, scale: 1 };
const { world, f } = buildWorld(g);
const w = g.makeSimWorld({ ...world });
for (const l of f.lifts) liftTypes.set(l.id, l.type);
const liftOf = (type) => f.lifts.filter((l) => l.type === type).sort((a, b) => w.liftPath(b.id).total - w.liftPath(a.id).total)[0];

/**
 * Riders with a game each. `delay` is how old a message is when it arrives; `keys` maps seconds to what somebody does then.
 * `frozen(i, sec)`: whether the game of rider i stands still.
 * `comes(i, ms)`: instead, when what rider i sends at `ms` arrives. It gets the time of its arrival then, and the newest of a batch counts, as in the room.
 */
function ride(
  type,
  starts,
  { delay = 100, keys = {}, secs = 40, deaf = [], muted = [], quiet = () => false, offline = () => false, comes = null, frozen = () => false } = {},
) {
  const lift = liftOf(type);
  const kind = type === "gondola" ? "cabin" : type === "chair_lift" ? "chair" : "tow";
  const games = starts.map((liftS, i) => {
    const s = g.newState(0, 0);
    Object.assign(s.player, { mode: "lift", liftId: lift.id, liftS });
    g.stepLift(s, w, 0);
    const others = starts
      .map((_, k) => (comes ? new g.RemotePlayer(k + 1, "Aki", LOOK) : { id: k + 1, muted: muted.includes(i) && k !== i, samples: [] }))
      .filter((o) => o.id !== i + 1);
    return { id: i + 1, s, others, shared: new g.SharedLift(), together: new g.HurryTogether(), paces: [], apart: [], out: 0 };
  });
  const post = [];
  const lines = starts.map(() => []);
  for (let n = 0; n * DT < secs; n++) {
    const now = 1e6 + n * DT * 1000;
    keys[n]?.(games);
    for (const me of games) {
      if (frozen(me.id - 1, n * DT)) continue;
      if (n % Math.round(SEND_MS / (DT * 1000)) === me.id && !quiet(me.id - 1, n * DT)) {
        const wire = g.validState(g.Net.prototype.localWire.call({ serverFx: g.SERVER_FX, liftTypes }, me.s));
        if (deaf.includes(me.id - 1)) wire[7] &= ~g.F.hurriesLift;
        // the game says nothing while nothing changes
        const key = JSON.stringify(wire);
        if (key === me.said && now - me.saidAt < KEEPALIVE_MS) continue;
        me.said = key;
        me.saidAt = now;
        if (comes) {
          const line = lines[me.id - 1];
          line.push({ due: Math.max(line.at(-1)?.due ?? 0, 1e6 + comes(me.id - 1, now - 1e6)), wire });
        } else post.push({ due: now + delay, id: me.id, sample: g.sampleFrom(now, wire) });
      }
    }
    while (post.length && post[0].due <= now) {
      const { id, sample } = post.shift();
      for (const me of games) for (const o of me.others) if (o.id === id && !offline(me.id - 1, n * DT)) o.samples.push(sample);
    }
    lines.forEach((line, i) => {
      let newest = null;
      while (line.length && line[0].due <= now) newest = line.shift();
      if (newest) for (const me of games) for (const o of me.others) if (o.id === i + 1) o.hear(g.sampleFrom(now, newest.wire), now);
    });
    for (const me of games) {
      const p = me.s.player;
      if (frozen(me.id - 1, n * DT)) continue;
      if (!deaf.includes(me.id - 1))
        me.together.step(me.s, p.liftId ? w.liftPath(p.liftId) : null, !offline(me.id - 1, n * DT), me.others, me.shared, me.id, now, DT);
      const pace = g.liftPace(me.s);
      for (let k = 0; k < pace && p.mode === "lift"; k++) g.stepLift(me.s, w, DT);
      if (p.mode !== "lift") me.up ??= n;
      me.paces.push(pace);
      me.shared.begin(DT);
      if (p.mode === "lift") me.shared.place(me.id, kind, { x: p.x, y: p.y, z: p.z, yaw: p.yaw }, DT, world.heightAt);
      for (const o of me.others) {
        const seen = comes ? o.sampleAt(o.renderTime(now, DT)) : o.samples.findLast((c) => c.t <= now - delay - DRAWN_LATE_MS);
        if (seen?.mode === "lift")
          me.shared.place(
            o.id,
            kind,
            seen,
            DT,
            world.heightAt,
            g.riddenSince(o.samples, seen, now, (o.hurriedAt = g.hurriesOnLift(o.samples, kind, o.hurriedAt)) > 0),
          );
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
const press = (i, on) => (games) => g.applyCommand(games[i].s, { type: "fastForward", on }, w);
const most = (list, from = 0, to = list.length * DT) => Math.max(...list.slice(at(from), at(to)));
const share = (list, from, to) => list.slice(at(from), at(to)).every(Boolean);

{
  /** messages every 100 ms, but for one `gap`, when the game puts in a copy of the one before; `after`: how many have come since */
  const going = (mps, { flags = 0, gap = 100, secs = 1, after = 0 } = {}) => {
    const at = (t) => ({ t, x: 0, z: (-mps * t) / 1000, speed: mps, flags, mode: "lift" });
    const list = Array.from({ length: secs * 10 }, (_, i) => at(i * 100));
    const last = list.at(-1);
    if (gap > 200) list.push({ ...last, t: last.t + gap - 100 });
    return [...list, ...Array.from({ length: after + 1 }, (_, i) => at(last.t + gap + i * 100))];
  };
  ok(g.hurriesOnLift(going(5, { flags: g.F.hurriesLift }).slice(-1), "chair"), "who holds the key hurries from their first message on");
  ok(g.hurriesOnLift(going(25), "chair") && g.hurriesOnLift(going(15), "tow"), "so does who only follows, by their pace");
  ok(!g.hurriesOnLift(going(5), "cabin") && !g.hurriesOnLift(going(3), "tow") && !g.hurriesOnLift([], "chair"), "at the usual pace nobody does");
  ok(
    [250, 300, 500, 900, 2000].every((gap) =>
      Array.from({ length: 12 }, (_, after) => after).every(
        (after) => !g.hurriesOnLift(going(5, { gap, after }), "chair") && !g.hurriesOnLift(going(3, { gap, after }), "tow"),
      ),
    ),
    "also when a message comes late, and after it",
  );
}

{
  const STALL_AT = 4000;
  const LINE_MS = 50;
  /** A friend as the game hears them: `rode(t)` is how far they are at `t` ms, `comes(t)` when what they sent then gets here. Calls `seen` with the time and whether they hurry. */
  const listen = (kind, mps, rode, comes, ms, seen) => {
    const r = new g.RemotePlayer(2, "Aki", LOOK);
    const post = [];
    let hurriedAt = 0;
    for (let t = 0; t < ms; t += SEND_MS) post.push({ due: Math.max(post.at(-1)?.due ?? 0, comes(t)), x: rode(t) });
    for (let now = 0; now < ms; now += 20) {
      let newest = null;
      while (post.length && post[0].due <= now) newest = post.shift();
      if (newest) r.hear(g.sampleFrom(now, friendState({ mode: "lift", x: newest.x, speed: mps, flags: kind === "chair" ? g.F.seated : 0 })), now);
      r.sampleAt(r.renderTime(now, 0.02));
      hurriedAt = g.hurriesOnLift(r.samples, kind, hurriedAt);
      seen(now, hurriedAt > 0);
    }
  };
  const PACES = { chair: 5, tow: 3 };
  /** When a message gets here past a stall: what is sent until `olds` ms before it ends comes then, and the rest in batches of its own. */
  const stalled = (stall, olds, gaps) => (t) => {
    if (t + LINE_MS < STALL_AT) return t + LINE_MS;
    let end = STALL_AT + stall;
    for (let i = 0; i < olds.length; i++) {
      if (t + LINE_MS < end - olds[i]) return end;
      end += gaps[i];
    }
    return Math.max(t + LINE_MS, end);
  };
  for (const [kind, mps] of Object.entries(PACES)) {
    const fooled = (stall, olds, gaps) => {
      let is = false;
      const rode = (t) => (mps * t) / 1000;
      listen(kind, mps, rode, stalled(stall, olds, gaps), STALL_AT + stall + 3000, (_, hurries) => (is ||= hurries));
      return is;
    };
    const wrong = [];
    let tried = 0;
    for (const stall of [500, 1000, 1500, 2000])
      for (let old = 100; old <= stall; old += 200)
        for (const gap of [40, 100, 200, 400, 700])
          for (const more of [[], [Math.round(old / 2)]]) {
            tried++;
            const olds = [old, ...more];
            const gaps = olds.map(() => gap);
            if (fooled(stall, olds, gaps)) wrong.push(`${stall}/${olds}/${gap}`);
          }
    ok(
      wrong.length === 0,
      `${kind}: held-back messages in two or three batches are no hurry (${wrong.length} of ${tried} ways fool it${wrong.length ? `: ${wrong[0]}` : ""})`,
    );

    for (const jitter of [0, 150]) {
      const from = STALL_AT;
      let first = null;
      let last = null;
      const rode = (t) => (mps * (t + 4 * Math.max(0, Math.min(t, from + 4000) - from))) / 1000;
      const comes = (t) => t + LINE_MS + ((t / SEND_MS) % 3) * (jitter / 2);
      listen(kind, mps, rode, comes, from + 6000, (now, hurries) => {
        if (!hurries) return;
        first ??= now - from;
        last = now - from - 4000;
      });
      ok(first > 0 && first < 1000 && last < 600, `${kind}, ${jitter} ms uneven: a real hurry shows after ${first} ms and ends after ${last} ms`);
    }

    const beats = [
      [450, 700],
      [600, 800],
      [900, 1300],
      [1200, 1500],
      [2000, 2300],
    ].map(([silent, every]) => {
      let last = Infinity;
      const rode = (t) => (mps * (t + 4 * Math.min(t, STALL_AT))) / 1000;
      const comes = (t) => (t > 2000 && t % every < silent ? t - (t % every) + silent : t) + LINE_MS;
      listen(kind, mps, rode, comes, STALL_AT + 12_000, (now, hurries) => {
        if (hurries) last = now - STALL_AT;
      });
      return last;
    });
    ok(
      beats.every((ms) => ms > 0 && ms < 6000),
      `${kind}: a hurry that ends is seen to end on a line that stalls in a steady beat (${beats} ms)`,
    );

    const lapse = (comes) => {
      let longest = 0;
      let yesAt = null;
      const rode = (t) => (5 * mps * t) / 1000;
      listen(kind, mps, rode, comes, STALL_AT + 5000, (now, hurries) => {
        if (!hurries) return;
        longest = Math.max(longest, now - (yesAt ?? now));
        yesAt = now;
      });
      return yesAt > STALL_AT + 4900 ? longest : Infinity;
    };
    const FRAME = 20;
    const held = [500, 1000, 1500, 2000].map((stall) => lapse(stalled(stall, [], [])));
    ok(
      held.every((ms) => ms <= FRAME),
      `${kind}: a real hurry holds through a stall (${held} ms without at most)`,
    );
    const slow = lapse((t) => (t % 500 ? Math.ceil(t / 500) * 500 : t) + LINE_MS);
    ok(slow <= FRAME, `${kind}: and when they are heard only twice a second (${slow} ms)`);
    const batched = [500, 1000, 1500, 2000].flatMap((stall) => [0.2, 0.5, 0.9].map((k) => lapse(stalled(stall, [stall * k], [150]))));
    ok(
      batched.every((ms) => ms < 200),
      `${kind}: and when it ends in two batches it is soon seen again (${Math.max(...batched)} ms at most)`,
    );
  }
}

{
  /** a ride at 5 m/s that rises by `rise` a metre, heard every 100 ms; `stands` ms of it on a lift that stands still, when nothing is sent */
  const off = (rise, stands = 0) => {
    const level = Math.sqrt(1 - rise * rise);
    const at = (t, m, speed = 5) => ({ t, x: 0, y: m * rise, z: -m * level, yaw: 0, speed, flags: g.F.seated, mode: "lift" });
    const list = Array.from({ length: 10 }, (_, i) => at(i * 100, i / 2));
    let m = 4.5;
    if (stands) list.push(at(1000, m, 0), at(1000 + stands, m, 0));
    const from = list.at(-1).t;
    for (let i = 1; i <= 3; i++) list.push(at(from + i * 100, (m += 0.5)));
    return g.riddenSince(list, list[0], list.at(-1).t + 200) - (m + 1) * level;
  };
  ok(Math.abs(off(0)) < 0.01 && Math.abs(off(0.5)) < 0.01, `where a friend is by now is told right on a steep lift too (${off(0.5).toFixed(2)} m off)`);
  const hurried = [0, 100, 200].map((t) => ({ t, x: 0, y: 0, z: -t * 0.025, yaw: 0, speed: 5, flags: g.F.seated | g.F.hurriesLift, mode: "lift" }));
  const ahead = g.riddenSince(hurried, hurried[0], 400, true);
  ok(Math.abs(ahead - 10) < 0.01, `and on a hurried one (${ahead.toFixed(1)} of 10 m)`);
  /** heard for `ms` at 25 m/s, after a second at `before` m/s and then `silent` ms without a word, in which they stood still */
  const spedUp = (ms, before, silent = 0) => {
    const at = (t, m) => ({ t, x: 0, y: 0, z: -m, yaw: 0, speed: 5, flags: g.F.seated, mode: "lift" });
    const list = Array.from({ length: 11 }, (_, i) => at(i * 100, (before * i) / 10));
    if (silent) list.push(at(1000 + silent - 100, before));
    for (let t = silent ? 0 : 100; t <= ms; t += 100) list.push(at(1000 + silent + t, before + t * 0.025));
    return g.riddenSince(list, list[0], 1000 + silent + ms, true) - (before + ms * 0.025);
  };
  const early = [100, 200, 300, 500].map((ms) => spedUp(ms, 5));
  ok(
    early.every((m) => Math.abs(m) < 0.01),
    `and just after they have sped up (${early.map((m) => m.toFixed(1))} m off)`,
  );
  ok(Math.abs(spedUp(700, 25, 900)) < 0.01, `who fell back in a silence is believed 0.7 s after it (${spedUp(700, 25, 900).toFixed(1)} m off)`);
  ok(Math.abs(off(0, 5000)) < 0.01, `and when the lift has stood still (${off(0, 5000).toFixed(2)} m off)`);
}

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
  ok(a.s.player.mode !== "lift" && b.s.player.mode !== "lift", "both arrive at the top");
  ok(Math.abs(a.up - b.up) * DT < 0.5, `within half a second of each other (${(Math.abs(a.up - b.up) * DT).toFixed(2)} s)`);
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
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true), [at(5)]: stop(true), [at(30)]: stop(false) }, secs: 36 });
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

{
  const HURRY_AT = 3;
  const STALL_AT = 6;
  /** a line 60 to 200 ms late, on which what is sent in a stall comes in two batches: first what is older than `old` ms when the stall ends, the rest `gap` ms later */
  const line =
    (who, [stall, old, gap], from = STALL_AT * 1000) =>
    (i, t) => {
      const due = t + 60 + ((t * 7) % 140);
      const end = from + stall;
      if (!who.includes(i) || due < from) return due;
      return due < end - old ? end : Math.max(due, end + gap);
    };
  const STALLS = [500, 1000, 1500, 2000].flatMap((stall) => [0.1, 0.5, 0.95].flatMap((k) => [40, 150, 450].map((gap) => [stall, Math.round(stall * k), gap])));
  const changes = (list) => list.slice(at(2)).filter((is, i, all) => i && is !== all[i - 1]).length;
  const hurry = { [at(HURRY_AT)]: press(0, true) };
  const good = (_, t) => t + 100;
  for (const [what, who] of [
    ["who hurries", [0]],
    ["who follows", [1]],
    ["both", [0, 1]],
  ]) {
    const parted = [];
    let away = 0;
    let after = 0;
    for (const behind of [-1.5, 1.5])
      for (const stall of STALLS) {
        const [a, b] = ride("chair_lift", [10, 10 + behind], { keys: hurry, secs: 12, comes: line(who, stall) });
        if (changes(a.shares) + changes(b.shares)) parted.push(stall.join("/"));
        away = Math.max(away, most(a.apart));
        after = Math.max(after, most(a.apart, 11));
      }
    ok(
      !parted.length && away < 7 && after < 5,
      `we keep our seats in a hurry when the line of ${what} stalls (${parted.length} of ${2 * STALLS.length} stalls part us${parted.length ? `: ${parted[0]} ms` : ""}; ${away.toFixed(1)} m apart at the most, ${after.toFixed(1)} m after)`,
    );
  }
  for (const [what, i] of [
    ["who hurries", 0],
    ["who follows", 1],
  ]) {
    const [a, b] = ride("chair_lift", [10, 8.5], { keys: hurry, secs: 14, comes: good, frozen: (who, sec) => who === i && sec > 6 && sec < 6.9 });
    ok(!changes(a.shares) && !changes(b.shares) && a.apart.at(-1) < 5, `also when the game of ${what} stands still for 0.9 s (${a.apart.at(-1).toFixed(1)} m)`);
  }
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { ...hurry, [at(STALL_AT)]: press(0, false) }, secs: 28, comes: line([0], [2000, 1000, 450]) });
  ok(
    b.paces.at(-1) === 1 && a.apart.at(-1) < 1 && a.shares.at(-1) && b.shares.at(-1),
    `who lets go just as their line stalls has me back beside them in the end (${most(a.apart).toFixed(0)} m apart at the most)`,
  );
  const [c] = ride("chair_lift", [10, 40], { keys: hurry, secs: 12, comes: line([0], [2000, 500, 150], 3500) });
  const beside = c.shares.filter(Boolean).length * DT;
  ok(beside < 1, `and who hurries past from another chair on such a line is in mine only in passing (${beside.toFixed(2)} s)`);
}
{
  const stop = (on) => (games) => {
    for (const { s } of games) s.liftStall = on;
  };
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: stop(true), [at(12)]: press(0, true), [at(20)]: stop(false) }, secs: 26 });
  ok(b.paces.at(-1) === 5 && a.apart.at(-1) < 3, `also when the first starts to hurry while it stands (${a.apart.at(-1).toFixed(2)} m)`);
}
for (const [delay, behind] of [30, 100, 250].flatMap((ms) => [2, 4, 5.5].map((m) => [ms, m]))) {
  const [a, b] = ride("chair_lift", [10, 10 + behind], { delay, keys: { [at(5)]: press(0, true) }, secs: 15 });
  ok(b.paces.at(-1) === 5 && a.apart.at(-1) < 3, `who got on ${behind} m behind takes the one ahead along, ${delay} ms late (${a.apart.at(-1).toFixed(2)} m)`);
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(3)]: press(0, true) }, secs: 20, offline: (i, sec) => i === 1 && sec > 5 && sec < 8 });
  ok(b.paces[at(7)] === 1 && b.paces.at(-1) === 5 && a.apart.at(-1) < 3, `my own lost connection only makes me wait (${a.apart.at(-1).toFixed(2)} m)`);
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], { keys: { [at(5)]: press(0, true) }, secs: 20, quiet: (i, sec) => i === 0 && sec > 3 && sec < 9 });
  ok(b.paces.at(-1) === 5 && a.apart.at(-1) < 3, `nor does it part us when they start to hurry on a dead line (${a.apart.at(-1).toFixed(2)} m)`);
}
{
  const [a, b] = ride("chair_lift", [10, 8.5], { delay: 200, keys: { [at(3)]: press(0, true) }, secs: 25, quiet: (i, sec) => i === 1 && sec > 5 && sec < 9 });
  ok(share(a.shares, 20, 25) && share(b.shares, 20, 25), "on a slow line too, who comes back is beside the other again while they hurry");
}
{
  const [a] = ride("chair_lift", [10, 40], { keys: { [at(1)]: press(0, true) }, secs: 8 });
  const beside = a.shares.filter(Boolean).length * DT;
  ok(beside < 0.8, `whoever I hurry past is in my chair only in passing (${beside.toFixed(2)} s)`);
}
{
  const [a, b, c] = ride("chair_lift", [10, 9, 8], {
    keys: { [at(3)]: press(0, true), [at(3.3)]: press(2, true), [at(8)]: press(0, false), [at(12)]: press(2, false) },
    secs: 18,
  });
  ok(
    [a, b, c].every((o) => o.paces[at(10)] === 5 && o.paces.at(-1) === 1 && Math.abs(o.s.player.liftS - c.s.player.liftS) < 0.5),
    "of three, the last to let go keeps all going",
  );
}
{
  const [, b] = ride("chair_lift", [10, 8.5], {
    keys: {
      [at(3)]: press(0, true),
      [at(5)]: press(1, true),
      [at(5.1)]: press(1, false),
      [at(7)]: press(1, true),
      [at(8)]: press(1, false),
    },
    secs: 9,
  });
  ok(b.paces[at(6)] === 1 && b.paces[at(7.5)] === 5 && !b.s.player.keepsPace, "after a no I can still hurry myself");
  const { s } = b;
  const { points } = w.liftPath(liftOf("chair_lift").id);
  Object.assign(s.player, { mode: "walk", liftId: null, keepsPace: true, x: points[0].x, z: points[0].z });
  s.stats.hasLiftPass = true;
  g.applyCommand(s, { type: "rideLift", liftId: liftOf("chair_lift").id }, w);
  ok(s.player.mode === "lift" && !s.player.keepsPace, "and the next ride starts without it");
}
{
  const s = g.newState(0, 0);
  const lift = liftOf("chair_lift");
  Object.assign(s.player, { mode: "lift", liftId: lift.id, liftS: 100 });
  g.stepLift(s, w, 0);
  const { x, y, z, yaw } = s.player;
  const shared = new g.SharedLift();
  const friend = { id: 2, nick: "<b>Aki", muted: false, samples: [] };
  let now = 1e6;
  let tick = null;
  let note = null;
  let pulled = 0;
  g.feature.mount({
    get: () => ({
      selfId: 1,
      client: { isOnline: true },
      remotes: { list: [friend], map: new Map([[2, friend]]), lift: shared, serverNow: () => now },
    }),
    simWorld: w,
    world: { hurryLift: (id, sec) => (pulled += id === lift.id ? sec : NaN) },
    onTick: (_, fn) => (tick = fn),
    onPromptNote: (fn) => (note = fn),
  });
  const pass = (secs, flags, ahead) => {
    for (let n = 0; n < secs / DT; n++) {
      now += DT * 1000;
      const at = { x: x - Math.sin(yaw) * ahead, z: z - Math.cos(yaw) * ahead };
      friend.samples = [{ t: now, mode: "lift", flags, ...at, y, yaw, speed: 5 }];
      shared.begin(DT);
      shared.place(1, "chair", { x, y, z, yaw }, DT, world.heightAt);
      shared.place(2, "chair", { ...at, y, yaw }, DT, world.heightAt);
      tick({ state: s, dt: DT });
    }
  };
  pass(1, g.F.seated, 1);
  ok(note(s) === null && g.liftPace(s) === 1, "in the game nothing is said while nobody hurries");
  pass(1, g.F.seated | g.F.hurriesLift, 1);
  ok(g.liftPace(s) === 5 && note(s)?.startsWith("&lt;b&gt;Aki hurries the lift"), `then I hurry too and read who does it (${note(s)})`);
  ok(Math.abs(pulled * 5 - (s.player.liftS - 100)) < 1e-6 && pulled > 0, "the lift's own chairs move on with me");
  pass(5, g.F.seated | g.F.hurriesLift, 1);
  ok(note(s) === null && g.liftPace(s) === 5, "and it goes away after five seconds");
}

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
