import { fp, rng } from "./sim-lib.mjs";

const world = {
  heightAt: (x, z) => 0.3 * z + 1.2 * Math.sin(x * 0.07) * Math.sin(z * 0.05) + (z > 40 && z < 44 ? 1.5 : 0) - (z < 20 && z > 10 ? 2.5 : 0),
  normalAt: (x, z, o) => {
    const gx = 1.2 * 0.07 * Math.cos(x * 0.07) * Math.sin(z * 0.05),
      gz = 0.3 + 1.2 * 0.05 * Math.sin(x * 0.07) * Math.cos(z * 0.05);
    const l = Math.hypot(gx, 1, gz);
    o.x = -gx / l;
    o.y = 1 / l;
    o.z = -gz / l;
    return o;
  },
  collide: (p) => {
    if (Math.abs(p.x) > 14) {
      p.x = Math.sign(p.x) * 14;
      return true;
    }
    return false;
  },
  pisteAt: (x) => (x < 0 ? { id: "p" } : null),
  isOnRoad: (x, z) => z > 100,
};

export default (M, seed) => {
  const rnd = rng(seed);
  let a = (seed * 7919) | 1;
  const sr = () => {
    a = (a * 1103515245 + 12345) & 0x7fffffff;
    return a / 0x7fffffff;
  };
  const b = { kind: seed % 2, x: (rnd() - 0.5) * 10, y: 0, z: 100, vx: 0, vy: 0, vz: 0, heading: rnd() * 6, spin: 0, spinRate: 0, grounded: true, air: 0 };
  const ev = { spill: 0, spillWhy: "", hit: 0, hitNx: 0, hitNz: 0, took: false, landed: 0 };
  let c = { lean: 0, brake: 0, push: 0, flat: false, load: 1 };
  const log = [];
  for (let t = 0; t < 4000; t++) {
    if (t % 40 === 0) c = { lean: (rnd() - 0.5) * 2, brake: rnd() < 0.3 ? rnd() : 0, push: rnd() < 0.3 ? 1 : 0, flat: rnd() < 0.2, load: 0.5 + rnd() * 1.5 };
    M.stepSled(b, c, world, 1 / 60, ev, sr);
    if (b.z < -100 || (ev.spill > 0 && rnd() < 0.5)) {
      b.vx = b.vz = 0;
      b.x = (rnd() - 0.5) * 20;
      b.z = 60 + rnd() * 60;
      b.grounded = true;
    }
    log.push(`t,${t},${fp([b.x, b.y, b.z, b.vx, b.vy, b.vz, b.heading, b.spin, b.spinRate, b.grounded, b.air])},${fp(ev)}`);
  }
  return log;
};
