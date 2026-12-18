import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  const world = buildWorld(M).world;
  world.liftNear ??= () => null;
  world.venueNear ??= () => null;
  return world;
};

export default (M, seed, THREE, world) => {
  let rs = seed * 977 + 1;
  Math.random = () => (rs = (Math.imul(rs, 1103515245) + 12345) >>> 0) / 4294967296;
  const r = new M.Reindeer(world, seed);
  const cam = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  for (const pl of frustum.planes) pl.constant = 1e9;
  const log = [];
  const batch = { add() {}, addCounter() {}, drawnNear: () => false };
  const px0 = -1450,
    pz0 = -1800;
  for (let t = 0; t < 3000; t++) {
    const px = px0 + 50 * Math.cos(t / 150);
    const pz = pz0 + 50 * Math.sin(t / 190);
    cam.set(px, 5, pz);
    const c = {
      world,
      rng: r.rng,
      batch,
      time: t * 0.1,
      dt: 0.1,
      hour: 12,
      px,
      py: 0,
      pz,
      pyaw: 0,
      pmode: t % 700 > 500 ? "drive" : "walk",
      cam,
      frustum,
      bodies: [],
      obstacles: [],
      budget: 1,
      fill: t === 0,
      say: (s) => log.push(`say,${s}`),
    };
    r.update(c);
    if (t % 150 === 100) {
      const d = r.deer.find((q) => q.active && !q.crash);
      if (d) {
        const res = r.hit(d, { ux: Math.cos(t), uz: Math.sin(t), rel: 1.2 + (t % 9), carMass: 1400, hb: 0 }, d.x - 3, d.z - 3, c.time);
        log.push(`hit,${res ? [res.J, res.down, res.vx, res.vy, res.vz].map((v) => (typeof v === "number" ? v.toFixed(4) : v)).join(",") : "none"}`);
      }
    }
    let n = 0,
      sx = 0,
      sz = 0,
      sv = 0;
    for (const d of r.deer) {
      if (!d.active) continue;
      n++;
      sx += d.x;
      sz += d.z;
      sv += d.yaw + d.v + d.phase + (d.crash ? d.crash.t + d.crash.p.y + d.crash.q.x : 0) + d.graze;
    }
    log.push(
      `deer,${n},${sx.toFixed(3)},${sz.toFixed(3)},${sv.toFixed(3)},${c.bodies.length},${r.deer
        .filter((d) => d.crash)
        .map((d) => d.crash.phase)
        .join("/")}`,
    );
  }
  return log;
};
