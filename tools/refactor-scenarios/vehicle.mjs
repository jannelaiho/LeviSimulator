import { fp, rng } from "./sim-lib.mjs";
import { loadSim } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";\nexport { addHeat } from "./src/sim/wanted.ts";`);

const KINDS = ["car", "taxi", "van", "pickup", "snowmobile", "kicksled", "snowcat", "police"];

const base = {
  features: {
    spawns: [
      { id: "village", x: 5, z: 5 },
      { id: "lift23480535", x: 40, z: 5 },
      { id: "lift378960321", x: 80, z: -20 },
    ],
    venues: [{ id: "v", door: [60, 60], x: 60, z: 60 }],
    roads: [],
    buildings: [],
    pistes: [],
    lifts: [],
    lakes: [],
  },
  heightAt: (x, z) => 0.03 * z + Math.sin(x * 0.04) * 1.2,
  normalAt: (x, z, o) => {
    const gx = 1.2 * 0.04 * Math.cos(x * 0.04),
      gz = 0.03;
    const l = Math.hypot(gx, 1, gz);
    o.x = -gx / l;
    o.y = 1 / l;
    o.z = -gz / l;
    return o;
  },
  isOnRoad: (x, z) => Math.abs(x - 30) < 5,
  isOnPath: () => false,
  pisteAt: (x, z) => (x < -20 ? { id: "p" } : null),
  collide: (p) => {
    if (p.z > 200) {
      p.z = 200;
      return true;
    }
    return false;
  },
  isWater: () => false,
  liftPath: () => null,
};
const world = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => 0) });

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const s = shared.newState(5, 5, seed);
  s.time = 12 * 60 + seed * 13;
  const log = [];
  let inp = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  const dt = 1 / 60;
  const cmd = (c) => M.applyDriveCommand(s, c, world);
  for (let t = 0; t < 7000; t++) {
    if (t % 40 === 0) {
      inp = {
        forward: (seed % 2 ? [1, 1, 0.5, 0, -1] : [1, 1, 1, 1, 0.4, 0, -1])[Math.floor(rnd() * (seed % 2 ? 5 : 7))],
        right: (rnd() - 0.5) * 2,
        run: false,
        jump: false,
        camYaw: 0,
        handbrake: rnd() < 0.15,
      };
    }
    if (t % 300 === 0 && rnd() < 0.7) {
      const r = rnd();
      const p = s.player;
      if (p.mode === "drive") {
        if (r < (seed % 2 ? 0.4 : 0.08)) cmd({ a: "exit" });
        else if (r < (seed % 2 ? 0.6 : 0.1)) cmd({ a: "hopOut" });
        else if (seed % 2 === 0 && r > 0.8) shared.addHeat(s, 25, "x", true);
      } else {
        p.mode = "walk";
        const kind = KINDS[Math.floor(rnd() * KINDS.length)];
        if (r < 0.4) cmd({ a: "enterNpc", kind, x: p.x + 2, z: p.z + 1, yaw: rnd() * 6, color: "#aa2222" });
        else if (r < 0.6) cmd({ a: "enterProp", propId: t, kind, x: p.x + 2, z: p.z + 1, yaw: rnd() * 6, color: "#2222aa" });
        else if (r < 0.7) cmd({ a: "claimProp", propId: t + 1, kind, x: p.x + 1, z: p.z, yaw: 1, color: "#999999", mound: rnd() < 0.5 });
        else if (r < 0.8) cmd({ a: "hopIn", driver: "d", nick: "n", kind, seat: 1, x: p.x + 1, y: 0, z: p.z, yaw: 0 });
        else if (r < 0.9) cmd({ a: "callTaxi", name: "Taxi", x: p.x, z: p.z });
        else cmd({ a: "boardTaxi" });
        if (r > 0.3 && r < 0.6 && s.stats) s.stats.intox = rnd() < 0.5 ? 40 : 0;
        if (rnd() < 0.4) shared.addHeat(s, 30 + rnd() * 40, "x", true);
        if (rnd() < 0.3) cmd({ a: "enterOwn", id: Math.floor(rnd() * 5) });
      }
    }
    if (s.player.mode === "drive") M.stepDrive(s, inp, world, dt);
    M.tickDrive(s, inp, world, dt);
    s.time += dt * 0.5;
    const d = M.driveOf(s);
    const v = M.currentVehicle(s);
    const c = d.police;
    log.push(
      `t,${t},${s.player.mode},${s.player.x},${s.player.z},${v ? fp([v.x, v.z, v.yaw, v.speed, v.damage, v.sink]) : "-"},${c ? fp([c.x, c.z, c.yaw, c.speed, c.phase, c.idx, c.t, c.stopT, c.nearT]) : "-"},${s.stats.money},${d.taxi ? fp([d.taxi.phase, d.taxi.x, d.taxi.z]) : "-"},${fp(s.events.length)}`,
    );
    if (t % 500 === 0) log.push(`s,${fp(d.vehicles.map((q) => [q.id, q.kind, q.x, q.z, q.yaw, q.damage]))}`);
    s.events.length = 0;
  }
  return log;
};
