import { fp, hillWorld, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";`);

const venues = [
  { id: "bar", kind: "bar", name: "Kuppila", door: [10, 10], x: 10, z: 10 },
  { id: "arena", kind: "club", name: "Areena", door: [14, 10], x: 14, z: 10 },
  { id: "club", kind: "club", name: "Neon Club", door: [18, 10], x: 18, z: 10 },
  { id: "shop", kind: "shop", name: "Kauppa", door: [22, 10], x: 22, z: 10 },
];
const interiors = {
  shop: {
    door: { x: 22, z: 10, yaw: 1 },
    spawn: { x: 1, z: 2, yaw: 0 },
    greeting: "Terve",
    floorAt: (x, z) => x * 0.1 + z * 0.01,
    seats: [
      { x: 1, z: 2 },
      { x: 5, z: 5 },
    ],
  },
  bar: { door: { x: 10, z: 10, yaw: 2 }, spawn: { x: 0, z: 0, yaw: 0 }, greeting: "Moi", floorAt: () => 0.2, seats: [{ x: 0, z: 1 }] },
};
const world = {
  ...hillWorld,
  features: { ...hillWorld.features, venues },
  interior: (id) => interiors[id] ?? null,
  liftPath: (id) =>
    id === "L1"
      ? {
          type: "gondola",
          total: 100,
          points: [
            { x: 12, y: 0, z: 12 },
            { x: 40, y: 20, z: 40 },
          ],
        }
      : null,
};
const w = new Proxy(world, { get: (t, k) => (k in t ? t[k] : () => 0) });

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const s = shared.newState(11, 11, seed);
  s.stats.hasSkis = seed % 2 === 0;
  s.stats.money = 500;
  const log = [];
  const pk = (a) => a[Math.floor(rnd() * a.length)];
  for (let t = 0; t < 1500; t++) {
    s.time += 3;
    s.stats.intox = pk([0, 30, 90]);
    s.stats.hasLiftPass = rnd() < 0.7;
    s.stats.xcSkis = rnd() < 0.2 ? pk(["skate", "classic"]) : undefined;
    const p = s.player;
    if (rnd() < 0.1) {
      p.x = 8 + rnd() * 20;
      p.z = 8 + rnd() * 6;
    }
    if (rnd() < 0.1) p.mode = pk(["walk", "ski", "inside", "walk"]);
    if (rnd() < 0.1) p.butt = false;
    const cmds = [
      { type: "enter", venueId: pk(["bar", "arena", "club", "shop", "nowhere"]) },
      { type: "leave" },
      { type: "interiorWarp", x: rnd() * 5, z: rnd() * 5, yaw: rnd() },
      { type: "sit", seat: pk([-1, 0, 1, 2]) },
      { type: "toggleSkis", butt: rnd() < 0.3 },
      { type: "rideLift", liftId: pk(["L1", "L2"]) },
      { type: "teleport", x: rnd() * 30, z: rnd() * 30 },
      { type: "fastForward", on: rnd() < 0.5 },
    ];
    const c = pk(cmds);
    try {
      M.applyCommand(s, c, w);
    } catch (e) {
      log.push(`e,${t},${c.type},${String(e).slice(0, 80)}`);
    }
    log.push(
      `t,${t},${c.type},${fp([p.mode, p.x, p.z, p.vx, p.yaw, p.butt, p.steer, p.liftId, p.venueId, p.fastForward])},${fp(s.interior)},${s.venueLine},${fp(s.events)},${fp(s.brawl)}`,
    );
    s.events.length = 0;
  }
  return log;
};
