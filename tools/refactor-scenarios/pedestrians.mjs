import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  return buildWorld(M).world;
};

export default (M, seed, THREE, world) => {
  const peds = new M.Pedestrians(world, seed);
  const cam = new THREE.Vector3(-1450, 5, -1800);
  const frustum = new THREE.Frustum();
  const log = [];
  for (let t = 0; t < 1500; t++) {
    const px = -1450 + 60 * Math.cos(t / 200);
    const pz = -1800 + 60 * Math.sin(t / 260);
    cam.set(px, 5, pz);
    const c = {
      world,
      rng: peds.rng,
      batch: null,
      time: t * 0.1,
      dt: 0.1,
      hour: t < 700 ? 1 : 12,
      px,
      py: 0,
      pz,
      pyaw: 0,
      pmode: "walk",
      cam,
      frustum,
      bodies: [],
      obstacles: [],
      budget: 1,
      fill: t === 0,
      say: (s) => log.push(`say,${s}`),
    };
    peds.update(c);
    let n = 0;
    let sx = 0;
    let sz = 0;
    let sy = 0;
    for (const b of peds.peds) {
      if (!b.active) continue;
      n++;
      sx += b.x;
      sz += b.z;
      sy += b.yaw + b.phase + b.mode;
    }
    log.push(`ped,${n},${sx.toFixed(3)},${sz.toFixed(3)},${sy.toFixed(3)}`);
  }
  return log;
};
