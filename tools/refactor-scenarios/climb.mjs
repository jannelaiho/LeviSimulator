import { fp, hillWorld, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";`);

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

const BOXES = [
  { id: 1, x: 4, z: 0, hw: 2, hd: 2, base: 0, h: 1.0, ck: 7 },
  { id: 2, x: -4, z: 0, hw: 3, hd: 3, base: 0, h: 2.6, ck: 6 },
  { id: 3, x: 0, z: 5, hw: 0.3, hd: 0.3, base: 0, h: 3.2, ck: 9 },
  { id: 4, x: 0, z: -5, hw: 1, hd: 2.4, base: 0, h: 1.5, ck: 1 },
  { id: 5, x: 8, z: 5, hw: 1.5, hd: 1.5, base: 0, h: 1.9, ck: 7, slick: 0.8 },
];

const world = {
  ...flat,
  climbShapes: (x, z, r, out) => {
    let n = 0;
    for (const b of BOXES) {
      if (Math.abs(b.x - x) > r + b.hw + 2 || Math.abs(b.z - z) > r + b.hd + 2) continue;
      out[n++] = { c: 1, s: 0, circle: false, poly: null, pitch: 0, rise: 0, cop: false, grid: null, slick: 0, ...b };
    }
    return n;
  },
};
const w = new Proxy(world, { get: (t, k) => (k in t ? t[k] : () => 0) });

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const pk = (a) => a[Math.floor(rnd() * a.length)];
  const s = shared.newState(0, 0, seed);
  s.stats.energy = 90;
  const p = s.player;
  Object.assign(p, { x: 0, z: 0, y: 0, mode: "walk", grounded: true });
  const log = [];
  let inp = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  for (let t = 0; t < 4000; t++) {
    s.time += 0.5;
    if (t % 25 === 0) {
      inp = { forward: pk([1, 1, 0, -1, 0.5]), right: pk([0, 0, 0.5, -0.5]), run: rnd() < 0.5, jump: rnd() < 0.2, camYaw: rnd() * 6.28 };
      s.stats.intox = pk([0, 0, 50, 90]);
    }
    if (t % 90 === 0) {
      p.x = (rnd() - 0.5) * 20;
      p.z = (rnd() - 0.5) * 20;
      p.vx = (rnd() - 0.5) * 8;
      p.vz = (rnd() - 0.5) * 8;
      p.yaw = rnd() * 6.28;
      p.jumpGo = rnd() < 0.5 ? 1 : undefined;
      if (!p.clm && rnd() < 0.5) {
        const k = Math.floor(rnd() * 8);
        const nx = pk([-1, 0, 1]),
          nz = nx === 0 ? pk([-1, 1]) : 0;
        p.clm = {
          k,
          t: 0,
          dur: 0.4 + rnd() * 1.5,
          x0: p.x,
          y0: p.y,
          z0: p.z,
          x1: p.x + nx * 0.6,
          y1: p.y + (rnd() < 0.5 ? 1.1 : -0.3),
          z1: p.z + nz * 0.6,
          ey: p.y + 1.4,
          fx: p.x,
          fz: p.z,
          nx,
          nz,
          id: 1 + Math.floor(rnd() * 5),
          fail: rnd() < 0.3,
          sv: rnd() < 0.5 ? 2.5 : undefined,
          vy: 0,
        };
      }
    }
    if (p.mode !== "walk") {
      p.mode = "walk";
      p.grounded = true;
    }
    const ret = M.climbStep(s, inp, w, 1 / 60);
    if (!ret) {
      p.x += p.vx / 60;
      p.z += p.vz / 60;
      p.vx *= 0.97;
      p.vz *= 0.97;
    }
    log.push(
      `t,${t},${ret},${fp([p.x, p.y, p.z, p.vx, p.vy, p.vz, p.grounded, p.wobble])},${fp(p.clm)},${fp(p.perch)},${s.stats.fun},${fp(s.brawl)},${fp(s.events)}`,
    );
    s.events.length = 0;
  }
  return log;
};
