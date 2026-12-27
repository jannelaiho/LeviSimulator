import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { friendState } from "./helpers/friend.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installBrowserStubs();
globalThis.matchMedia ??= () => ({ matches: false });
const out = await buildArt({
  contents: `
    export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts";
    export { F } from "./src/net/protocol.ts";
    export { InteriorSystem } from "./src/interiors/index.ts";
    export { RoomSitter } from "./src/interiors/roomSitter.ts";
    export { JK, joinToWire } from "./src/bus/wire.ts";
    export { newPose } from "./src/npc/rig.ts";
    export { toLook } from "./src/net/identity.ts";
    export { initSnowDepth } from "./src/fx/snowDepth.ts";
    export { TiledMask } from "./src/world/tiledMask.ts";
    export { emoteToBits } from "./src/player/emotes.ts";
    export { REKI, REKI_GUEST, SLED, SLEIGH, SLEIGH_GUEST } from "../places/levi/content/tours/dims.ts";
    export { cargoSledGeo, sleighGeo } from "../places/levi/content/tours/models.ts";
    export { ToursView } from "../places/levi/content/tours/view.ts";
    export { HIP_ON_SEAT } from "./src/player/sit.ts";
    export { HIP_H, SHIN, THIGH } from "./src/npc/legs.ts";
    export * as THREE from "three";`,
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { F, InteriorSystem, JK, RemotePlayer, RoomSitter, THREE, joinToWire, newPose, sampleFrom } = M;

const LOOK = [1, 1, 1, 1, 1, 0, 0];
const FRAME_S = 1 / 60;
const LAG_MS = 60;
/** A jog: nobody walks to a chair faster. */
const MOST_M_S = 6.5;
const world = { heightAt: () => 0, features: { lifts: [] } };
const cam = new THREE.Vector3(0, 2, 6);

/** The friend's own simulation: walks up, sits at 1 s, is up again at 4 s and walks off at 5 s. `at` puts them somewhere at once, as sitting down does. */
const story =
  ({ from, seat, up }) =>
  (t) => {
    if (t < 1000) return { ...from, flags: 0 };
    if (t < 4000) return { ...seat, flags: F.seated };
    const gone = Math.max(0, t - 5000) / 1000;
    return { x: up.x, z: up.z - gone * 1.4, yaw: up.yaw, flags: 0, speed: gone ? 1.4 : 0 };
  };

const batch = { groundAt: null, add: noop };

/** The real drawing of friends in a room, on its own; `drawn` is what goes to the figures' batch. */
function roomOf(r, seats, floor) {
  const drawn = {};
  const system = Object.create(InteriorSystem.prototype, {
    cur: { value: "v1" },
    remoteBatch: { value: { begin: noop, end: noop, add: (x, y, z, yaw, pose) => Object.assign(drawn, { x, y, z, yaw, crouch: pose.crouch }) } },
    remotePoses: { value: new Map() },
    remotes: { value: () => [r] },
    scene: { value: new THREE.Scene() },
    camPos: { value: cam },
    life: { value: {} },
    fight: { value: { remoteHook: noop } },
  });
  const lay = { kind: "bar", seats, props: [], points: [], rooms: [] };
  return (time) => {
    system.updateRemotes(FRAME_S, time, 0, { lay, col: { floorAt: () => floor } });
    return { ...drawn, told: { ...system.remoteAt(r.id) } };
  };
}

function watch(tell, { inside = false, gapMs = 100, flags = () => 0, vcol = 0, seats = [], floor = 0 } = {}) {
  const r = new RemotePlayer(2, "x", LOOK);
  const room = inside ? roomOf(r, seats, floor) : null;
  const mail = [];
  const frames = [];
  let nextSend = 0;
  for (let t = 0; t < 7000; t += FRAME_S * 1000) {
    if (t >= nextSend) {
      nextSend += gapMs;
      const s = tell(t);
      const { x, z, yaw, y = floor, speed = 0, off = 0 } = s;
      const place = inside ? { mode: "inside", interior: "v1" } : { mode: "walk" };
      mail.push({ at: t + LAG_MS, t, wire: friendState({ ...place, x, y, z, yaw, speed, flags: (s.flags | F.grounded | flags(t)) & ~off, vcol }) });
    }
    while (mail.length && mail[0].at <= t) {
      const m = mail.shift();
      r.hear(sampleFrom(m.t, m.wire), t);
    }
    r.update(r.renderTime(t, FRAME_S), FRAME_S, t / 1000, world, cam, batch, false, null);
    const c = r.cur;
    if (!c) continue;
    const at = room ? room(t / 1000) : { x: r.held.x, y: r.held.y, z: r.held.z, yaw: r.held.yaw, crouch: r.drawnPose.crouch };
    frames.push({ t, ...at, cur: { x: c.x, z: c.z }, seated: (c.flags & F.seated) !== 0, benchSat: r.benchSat });
  }
  return frames;
}
/** The most of `of(previous, this)` between two frames. */
const mostBetween = (frames, of, from = 500, to = Infinity) =>
  frames.reduce((most, f, i) => (i && f.t > from && f.t < to ? Math.max(most, of(frames[i - 1], f)) : most), 0);
const turned = (a, b) => Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) / FRAME_S;
const bent = (a, b) => Math.abs(b.crouch - a.crouch) / FRAME_S;
/** Radians and crouch metres a second: a change in one frame is above both. */
const MOST_TURN = 9;
const MOST_BEND = 3;
const smooth = (seen, label, to = Infinity) => {
  const v = fastest(seen, 500, to);
  ok(v < MOST_M_S, `${label}: no jump (fastest ${v.toFixed(1)} m/s)`);
  const turn = mostBetween(seen, turned, 500, to);
  ok(turn < MOST_TURN, `${label}: turns round, and does not flip (${turn.toFixed(1)} rad/s)`);
  const bend = mostBetween(seen, bent, 500, to);
  ok(bend > 0.3 && bend < MOST_BEND, `${label}: goes down and up bit by bit (${bend.toFixed(2)} m/s)`);
};
const fastest = (frames, from, to) => mostBetween(frames, (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / FRAME_S, from, to);
const near = (f, p, m = 0.02) => Math.hypot(f.x - p.x, f.z - p.z) < m;
const at = (frames, t) => frames.find((f) => f.t >= t);

const bench = { from: { x: 0.4, z: -1.1, yaw: 2.6 }, seat: { x: 0, z: 0, yaw: 0 }, up: { x: 0, z: -0.75, yaw: 0 } };
for (const gapMs of [100, 500]) {
  const seen = watch(story(bench), { gapMs });
  const label = `a friend on a bench, a pose every ${gapMs} ms`;
  // far friends' walking off is remotepace-unit's
  smooth(seen, label, gapMs > 100 ? 5000 : Infinity);
  ok(near(at(seen, 3500), bench.seat) && at(seen, 3500).crouch > 0.2, `${label}: ends up seated on it`);
  ok(near(at(seen, 4950 + gapMs), bench.up, 0.1) && at(seen, 4950 + gapMs).crouch < 0.1, `${label}: stands beside it afterwards`);
  ok(
    seen.every((f) => near(f.cur, f.seated ? bench.seat : f.cur)),
    `${label}: whoever asks which seats are taken still gets the seat itself`,
  );
  ok(near(seen.at(-1), seen.at(-1).cur, 0.05), `${label}: walks on where they really are`);
}
{
  const seen = watch(story(bench), { flags: () => F.bathing });
  const step = seen.findIndex((f) => f.seated);
  ok(near(seen[step], bench.seat), "into a hot tub nobody walks backwards: they are in it at once, as before");
}

const chair = { x: 0, z: 0, y: 0.47, yaw: 0, type: "chair" };
const ledge = { x: 0, z: 0, y: 1.3, yaw: 0, type: "bench", feet: 0.46, lauteet: 0 };
for (const [name, seat, floor] of [
  ["a chair", chair, 0],
  ["a chair on a platform", { ...chair, y: 0.77, feet: 0.3 }, 0.3],
  ["the upper sauna bench", ledge, 0],
]) {
  const tell = story({ from: { x: 0.8, z: -0.3, yaw: 1 }, seat: { x: 0, z: 0, y: seat.y, yaw: 0 }, up: { x: 0, z: -0.6, yaw: 0 } });
  const seen = watch(tell, { inside: true, seats: [seat], floor });
  smooth(seen, `a friend on ${name}`);
  ok(Math.abs(at(seen, 3500).y - (seat.feet ?? 0)) < 1e-6, `a friend on ${name}: sits with the feet where the seat wants them`);
  const { y } = at(seen, 1300);
  ok(y >= floor - 1e-6 && y <= Math.max(floor, seat.feet ?? 0) + 1e-6, `a friend on ${name}: on the way there the feet are on the floor (${y.toFixed(2)} m)`);
  ok(Math.abs(seen.at(-1).y - floor) < 1e-6, `a friend on ${name}: stands on the floor afterwards`);
  ok(
    seen.every((f) => near(f.told, f, 1e-6)),
    `a friend on ${name}: a throw aims at the figure`,
  );
}
for (const [name, flag] of Object.entries({ "is thrown out": 32, "is knocked down": F.down, "falls asleep": 1024 })) {
  const seen = watch(story(bench), { inside: true, seats: [chair], flags: (t) => (t >= 1300 && t < 3900 ? flag : 0) });
  const off = flag === 32 ? 0.35 : 0.1;
  ok(near(at(seen, 1550), chair, off), `whoever ${name} half way to a chair is at once where they really are`);
}
{
  const knocked = watch(story(bench), { flags: (t) => (t >= 1300 && t < 3900 ? F.down : 0) });
  ok(near(at(knocked, 1550), bench.seat), "whoever is knocked down half way to a bench is at once where they really are");
  const bus = watch(story(bench), { vcol: joinToWire(JK.bus) });
  ok(
    near(
      bus.find((f) => f.seated),
      bench.seat,
      0.6,
    ) && near(at(bus, 1400), bench.seat),
    "a bus passenger is where the bus puts them",
  );
  smooth(watch(story(bench), { vcol: joinToWire(JK.torch) }), "a friend with a torch in the hand");
}
{
  const tell = story(bench);
  const hop = watch((t) => (t >= 4130 && t < 4600 ? { ...tell(t), y: 1.2 * (1 - ((t - 4365) / 235) ** 2), off: F.grounded } : tell(t)));
  const v = mostBetween(hop, (a, b) => Math.hypot(b.x - a.x, b.z - a.z) / FRAME_S);
  ok(v < MOST_M_S, `getting up with a jump: no jump sideways (fastest ${v.toFixed(1)} m/s)`);
}
{
  const bed = { x: 0, z: 0, y: 0.5, yaw: 0, type: "bed" };
  const seen = watch(story(bench), { inside: true, seats: [bed] });
  const step = seen.findIndex((f) => f.seated);
  ok(near(seen[step], bed, 0.1), "a bed is got into at once, as the player does");
}
{
  const sitter = new RoomSitter();
  const col = { floorAt: () => 0 };
  sitter.step(FRAME_S, true, { x: 0, y: 0.47, z: 0, yaw: 0 }, [chair], col);
  ok(Math.hypot(sitter.at.x, sitter.at.z) < 0.06, "whoever sits already when I come in is on the seat from the first frame");
  sitter.reset();
  ok(!sitter.step(FRAME_S, false, { x: 0.4, y: 0, z: -0.5, yaw: 0 }, [chair], col), "after a reset they stand at once");
}
{
  const sitter = new RoomSitter();
  const col = { floorAt: () => 0 };
  const p = newPose();
  sitter.step(FRAME_S, false, { x: 0, y: 0, z: -0.6, yaw: 0 }, [chair], col);
  p.hipL = 0.6;
  sitter.ease(p, FRAME_S);
  sitter.step(FRAME_S, true, { x: 0, y: 0.47, z: 0, yaw: 0 }, [chair], col);
  sitter.pose(p, 1, 2, 5, false, M.toLook(LOOK));
  sitter.ease(p, FRAME_S);
  ok(p.hipL > 0.3 && p.hipL < 0.6, `the legs carry over from the walk (${p.hipL.toFixed(2)})`);
}

{
  const sitter = new RoomSitter();
  const col = { floorAt: () => 0 };
  const standing = { x: 0, y: 0, z: -0.6, yaw: 0 };
  const sat = { x: 0, y: 0.47, z: 0, yaw: 0 };
  sitter.step(FRAME_S, false, standing, [chair], col);
  ok(sitter.settled === null, "a friend on their feet has settled on no seat");
  sitter.step(FRAME_S, true, sat, [chair], col);
  ok(sitter.settled === null, "nor one still on the way down to it");
  for (let i = 0; i < 180; i++) sitter.step(FRAME_S, true, sat, [chair], col);
  ok(sitter.settled === chair, "once they are down, the seat is theirs");
  sitter.step(FRAME_S, false, standing, [chair], col);
  ok(sitter.settled === null, "and no longer when they get up");

  const seen = watch(story(bench));
  const down = seen.findIndex((f) => f.seated);
  const rest = seen.findIndex((f, i) => i > down && f.benchSat > 0);
  ok(seen[down].benchSat === 0 && rest > down, "a friend on the way down to a bench has not settled on it");
  ok(near(seen[rest], bench.seat) && Math.abs(seen[rest].benchSat - 0.48) < 0.2, `once down, the bench's height is known (${seen[rest].benchSat})`);
  ok(seen.at(-1).benchSat === 0, "and nothing once they have left");
  const tub = watch(story(bench), { flags: (t) => (t >= 1300 && t < 3900 ? F.bathing : 0) });
  ok(
    tub.every((f) => f.benchSat === 0),
    "a hot tub is no bench",
  );
}

{
  const away = watch((t) => ({ x: t < 1000 ? 5 : 3000, z: 0, yaw: 0, flags: 0 }));
  ok(near(away.at(-1), { x: 3000, z: 0 }), "a friend too far away to be drawn is not left behind for throws to hit");
}

{
  const N = 32;
  const mask = (stride, level) => new Uint8Array(N * N * stride).fill(level);
  const open = { value: { image: { data: mask(1, 0), width: N } } };
  M.initSnowDepth({
    pistesAndRoads: new M.TiledMask(
      mask(4, 0).map((_, i) => (i % 4 < 2 ? 128 : 0)),
      N,
    ),
    uniforms: { uYard: open, uLake: open },
    hf: { half: 100 },
  });
  const feetOf = (emote) => {
    const r = new RemotePlayer(2, "x", LOOK);
    let feet = Number.NaN;
    const drawn = { groundAt: null, add: (_x, y, _z, _yaw, pose) => (feet = y + pose.rootY) };
    for (let t = 0; t < 4000; t += FRAME_S * 1000) {
      r.hear(sampleFrom(t, friendState({ mode: "walk", x: 0, y: 0, z: 0, yaw: 0, speed: 0, flags: F.grounded | M.emoteToBits(emote) })), t);
      r.update(r.renderTime(t, FRAME_S), FRAME_S, t / 1000, world, cam, drawn, false, null);
    }
    return feet;
  };
  const [walker, musher, guest] = [0, 13, 14].map(feetOf);
  ok(walker < -0.1, `a friend on foot sinks into deep snow (${walker.toFixed(2)} m)`);
  ok(Math.abs(musher - M.SLED.footY) < 0.01, `one on a husky sled stands on its runners (${musher.toFixed(2)} m)`);
  ok(Math.abs(guest) < 0.01, `and a sleigh guest rides at the bench's height (${guest.toFixed(2)} m)`);
}

{
  /** A straight trail past x = `x`. */
  const trail = (x) => ({ xs: [x, x, x], zs: [-50, 0, 50], cum: [0, 50, 100], len: 100, closed: false });
  const sites = { husky: { loop: trail(900) }, reindeer: { loop: trail(0) }, aurora: { route: trail(300) } };
  /** The highest thing right under (0, 0) of a sled's seat, from the model itself. */
  const cushion = (geo, z) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const [hit] = new THREE.Raycaster(new THREE.Vector3(0, 3, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh);
    return hit.point.y + 0.01;
  };
  for (const [name, x, seat, seatTop] of [
    ["reindeer sleigh", 0, M.SLEIGH_GUEST, cushion(M.sleighGeo(), M.SLEIGH.guestZ)],
    ["aurora sled", 300, M.REKI_GUEST, cushion(M.cargoSledGeo(), M.REKI.seatZ)],
  ])
    for (const scale of [0.9, 1, 1.1]) {
      const r = new RemotePlayer(2, "x", LOOK);
      r.look.scale = scale;
      const view = Object.create(M.ToursView.prototype, {
        o: { value: { sites, net: { remotes: { map: new Map([[2, r]]) } } } },
        rm: { value: { mush: [], sleigh: [], reki: [] } },
        rmSpeed: { value: new Map() },
      });
      let settled = false;
      let hip = Number.NaN;
      let [low, high] = [Infinity, -Infinity];
      const drawn = {
        groundAt: null,
        add: (_x, y, _z, _yaw, p) => {
          hip = y + p.rootY + (M.HIP_H - p.crouch) * scale;
          for (const ankle of [
            M.THIGH * Math.cos(p.hipL) + M.SHIN * Math.cos(p.hipL - p.kneeL),
            M.THIGH * Math.cos(p.hipR) + M.SHIN * Math.cos(p.hipR - p.kneeR),
          ]) {
            const sole = hip - (ankle + M.HIP_H - M.THIGH - M.SHIN) * scale;
            if (settled) [low, high] = [Math.min(low, sole), Math.max(high, sole)];
          }
        },
      };
      for (let t = 0; t < 18000; t += FRAME_S * 1000) {
        settled = t > 3000;
        r.hear(sampleFrom(t, friendState({ mode: "walk", x, y: 0, z: 0, yaw: 0, speed: 0, flags: F.grounded | M.emoteToBits(14) })), t);
        r.update(r.renderTime(t, FRAME_S), FRAME_S, t / 1000, world, cam, drawn, false, null);
        view.scanRemotes(FRAME_S);
      }
      const over = hip - seatTop - M.HIP_ON_SEAT;
      ok(Math.abs(over) < 0.02, `a friend of size ${scale} sits on the ${name}'s seat (${(over * 100).toFixed(1)} cm over it)`);
      ok(
        low > seat.floorY - 0.02 && high < seat.floorY + 0.02,
        `with the boots on its floor all the time (${[low, high].map((y) => ((y - seat.floorY) * 100).toFixed(1)).join(" to ")} cm over it)`,
      );
    }
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
