import { fp, hillWorld, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";\nexport { newDriveState } from "./src/sim/vehicleBase.ts";`);

const flat = {
  ...hillWorld,
  heightAt: () => 0,
  normalAt: (_x, _z, o) => {
    o.x = 0;
    o.y = 1;
    o.z = 0;
    return o;
  },
};

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const pk = (a) => a[Math.floor(rnd() * a.length)];
  const features = {
    ...flat.features,
    lakes: [
      {
        id: "lakeA",
        name: "A",
        kind: "lake",
        level: 0,
        area: 160000,
        outline: [
          [-200, -200],
          [200, -200],
          [200, 200],
          [-200, 200],
        ],
        inlets: [[0, 200]],
      },
      {
        id: "pondB",
        name: "B",
        kind: "pond",
        level: 0,
        area: 9000,
        outline: [
          [250, 0],
          [300, 0],
          [300, 50],
          [250, 50],
        ],
        inlets: [],
      },
    ],
  };
  const w = new Proxy({ ...flat, features }, { get: (t, k) => (k in t ? t[k] : () => 0) });
  const s = shared.newState(0, 0, seed);
  s.time = 900 + seed * 40;
  s.stats.hasSkis = true;
  s.drive = shared.newDriveState();
  const p = s.player;
  Object.assign(p, { x: 190, z: 0, y: 0, grounded: true, mode: "walk" });
  const log = [];
  let inp = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  const dt = 1 / 60;
  const vehicle = {
    id: 7,
    kind: "car",
    name: "Car",
    color: "#999999",
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    vx: 0,
    vz: 0,
    steer: 0,
    speed: 0,
    damage: 0,
    propId: -1,
    stuckT: 0,
    braking: false,
    drift: 0,
    stolen: false,
  };
  s.drive.vehicles.push(vehicle);
  for (let t = 0; t < 6000; t++) {
    s.time += dt * 0.5;
    if (s.blackout) s.blackout = null;
    if (t % 60 === 0) {
      inp = { forward: 1, right: 0, run: false, jump: false, camYaw: 0 };
      p.vx = pk([-1, 0, 1]) * (2 + rnd() * 8);
      p.vz = (rnd() - 0.5) * 6;
      p.speed = Math.hypot(p.vx, p.vz);
      if (p.mode === "inside" || p.mode === "crashed" || rnd() < 0.1) p.mode = pk(["walk", "ski", "ski", "drive", "walk"]);
      s.stats.intox = pk([0, 60]);
      s.stats.warmth = 100;
      s.stats.energy = 90;
    }
    if (rnd() < 0.003) p.grounded = false;
    else if (!p.grounded && rnd() < 0.1) p.grounded = true;
    if (p.mode === "drive") {
      s.drive.current = 7;
      vehicle.x = p.x;
      vehicle.z = p.z;
      vehicle.kind = pk(["car", "pickup", "snowmobile", "snowcat"]);
    } else s.drive.current = -1;
    if (p.mode === "walk" || p.mode === "ski" || p.mode === "drive") {
      p.x += (p.vx * dt) % 1000;
      p.z += (p.vz * dt) % 1000;
      if (Math.abs(p.x) > 400) p.x = -p.x * 0.9;
      if (Math.abs(p.z) > 400) p.z = -p.z * 0.9;
    }
    if (s.ice && rnd() < 0.004) s.ice.wet = 40;
    M.tickIce(s, inp, w, dt);
    if (s.ice?.swim) {
      s.ice.swim = null;
    }
    log.push(`t,${t},${p.mode},${fp([p.x, p.z, p.vx, p.vz, p.grounded])},${fp(s.ice)},${s.stats.fun},${fp(s.events)},${s.stats.hasSkis}`);
    s.events.length = 0;
  }
  return log;
};
