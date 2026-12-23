import { build } from "./helpers/build.mjs";
import { installStorageStub } from "./helpers/browser.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installStorageStub();
const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }),
  addEventListener: noop,
  documentElement: { classList: { add: noop } },
};
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
globalThis.screen = { width: 1920, height: 1080 };
const out = await build({
  stdin: {
    contents: `
      export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts";
      export { F, MODES, yawToWire } from "./src/net/protocol.ts";
      export { RoomSitter } from "./src/interiors/roomSitter.ts";
      export { newPose } from "./src/npc/rig.ts";
      export { toLook } from "./src/net/identity.ts";
      export * as THREE from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { F, MODES, RemotePlayer, RoomSitter, THREE, newPose, sampleFrom, yawToWire } = M;

const LOOK = [1, 1, 1, 1, 1, 0, 0];
const FRAME_S = 1 / 60;
const LAG_MS = 60;
/** A jog: nobody walks to a chair faster. */
const MOST_M_S = 6.5;
const world = { heightAt: () => 0, features: { lifts: [] } };
const cam = new THREE.Vector3(0, 2, 6);
const batch = { groundAt: null, add: noop };

/** The friend's own simulation: walks up, sits at 1 s, is up again at 4 s and walks off at 5 s. `at` puts them somewhere at once, as sitting down does. */
const story =
  ({ from, seat, up }) =>
  (t) => {
    if (t < 1000) return { ...from, flags: 0 };
    if (t < 4000) return { ...seat, flags: F.seated };
    const gone = Math.max(0, t - 5000) / 1000;
    return { x: up.x, z: up.z - gone * 1.4, yaw: up.yaw, flags: 0, speed: gone ? 1.4 : 0 };
  };

function watch(tell, { inside = false, gapMs = 100, flags = 0, seats = [], col = { floorAt: () => 0 } } = {}) {
  const r = new RemotePlayer(2, "x", LOOK);
  const sitter = new RoomSitter();
  const pose = newPose();
  const mail = [];
  const frames = [];
  let nextSend = 0;
  for (let t = 0; t < 7000; t += FRAME_S * 1000) {
    if (t >= nextSend) {
      nextSend += gapMs;
      const s = tell(t);
      const mode = MODES.indexOf(inside ? "inside" : "walk");
      const wire = [Math.round(s.x * 100), Math.round((s.y ?? 0) * 100), Math.round(s.z * 100), yawToWire(s.yaw), mode, (s.speed ?? 0) * 100, 0];
      mail.push({ at: t + LAG_MS, t, wire: [...wire, s.flags | F.grounded | flags, 0, 0, 0, inside ? "v1" : ""] });
    }
    while (mail.length && mail[0].at <= t) {
      const m = mail.shift();
      r.hear(sampleFrom(m.t, m.wire), t);
    }
    r.update(r.renderTime(t, FRAME_S), FRAME_S, t / 1000, world, cam, batch, false, null);
    const c = r.cur;
    if (!c) continue;
    if (inside) {
      const sits = sitter.step(FRAME_S, (c.flags & F.seated) !== 0, c, seats, col);
      if (sits) sitter.pose(pose, t / 1000, 2, 5, false, r.look);
      const at = sits ? sitter.at : c;
      frames.push({ t, x: at.x, y: at.y, z: at.z, yaw: at.yaw, sits, crouch: pose.crouch, seated: (c.flags & F.seated) !== 0 });
    } else
      frames.push({
        t,
        x: r.held.x,
        y: r.held.y,
        z: r.held.z,
        yaw: r.held.yaw,
        crouch: r.drawnPose.crouch,
        cur: { x: c.x, z: c.z },
        seated: (c.flags & F.seated) !== 0,
      });
  }
  return frames;
}
const fastest = (frames, from = 500, to = Infinity) => {
  let most = 0;
  frames.forEach((f, i) => {
    if (i && f.t > from && f.t < to) most = Math.max(most, Math.hypot(f.x - frames[i - 1].x, f.y - frames[i - 1].y, f.z - frames[i - 1].z) / FRAME_S);
  });
  return most;
};
const near = (f, p, m = 0.02) => Math.hypot(f.x - p.x, f.z - p.z) < m;
const at = (frames, t) => frames.find((f) => f.t >= t);

const bench = { from: { x: 0.4, z: -1.1, yaw: 2.6 }, seat: { x: 0, z: 0, yaw: 0 }, up: { x: 0, z: -0.75, yaw: 0 } };
for (const gapMs of [100, 500]) {
  const seen = watch(story(bench), { gapMs });
  const label = `a friend on a bench, a pose every ${gapMs} ms`;
  // far friends' walking off is remotepace-unit's
  const most = fastest(seen, 500, gapMs > 100 ? 5000 : Infinity);
  ok(most < MOST_M_S, `${label}: no jump (fastest ${most.toFixed(1)} m/s)`);
  ok(near(at(seen, 3500), bench.seat) && at(seen, 3500).crouch > 0.2, `${label}: ends up seated on it`);
  ok(near(at(seen, 4950 + gapMs), bench.up, 0.1) && at(seen, 4950 + gapMs).crouch < 0.1, `${label}: stands beside it afterwards`);
  ok(
    seen.every((f) => near(f.cur, f.seated ? bench.seat : f.cur)),
    `${label}: whoever asks which seats are taken still gets the seat itself`,
  );
  ok(near(seen.at(-1), seen.at(-1).cur, 0.05), `${label}: walks on where they really are`);
}
{
  const seen = watch(story(bench), { flags: F.bathing });
  const step = seen.findIndex((f) => f.seated);
  ok(near(seen[step], bench.seat), "into a hot tub nobody walks backwards: they are in it at once, as before");
}

const chair = { x: 0, z: 0, y: 0.47, yaw: 0, type: "chair" };
const ledge = { x: 0, z: 0, y: 1.3, yaw: 0, type: "bench", feet: 0.46, lauteet: 0 };
for (const [name, seat] of Object.entries({ "a chair": chair, "the upper sauna bench": ledge })) {
  const tell = story({ from: { x: 0.8, z: -0.3, yaw: 1 }, seat: { x: 0, z: 0, y: seat.y, yaw: 0 }, up: { x: 0, z: -0.6, yaw: 0 } });
  const seen = watch(tell, { inside: true, seats: [seat] });
  ok(fastest(seen) < MOST_M_S, `a friend on ${name}: no jump (fastest ${fastest(seen).toFixed(1)} m/s)`);
  ok(Math.abs(at(seen, 3500).y - (seat.feet ?? 0)) < 1e-6 && at(seen, 3500).sits, `a friend on ${name}: sits with the feet where the seat wants them`);
  ok(!seen.at(-1).sits && seen.at(-1).y === 0, `a friend on ${name}: stands on the floor afterwards`);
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

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
