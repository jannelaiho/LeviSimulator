import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  return buildWorld(M).world;
};

export default (M, seed, THREE, world) => {
  const peds = new M.Pedestrians(world, seed);
  const cam = new THREE.Vector3(-1450, 5, -1800);
  const frustum = new THREE.Frustum();
  for (const pl of frustum.planes) pl.constant = 1e9;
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
    if (t % 5 === 0) {
      let h = 0;
      let n = 0;
      c.batch = {
        add(x, y, z, yaw, pose, look, lod) {
          n++;
          h += x + y * 3 + z * 5 + yaw * 7 + lod * 11 + Object.values(pose).reduce((a, v, i) => a + (typeof v === "number" ? v * (i + 1) : v ? i : 0), 0);
        },
        addCounter(x, y, z, yaw) {
          n++;
          h += x + y + z + yaw;
        },
      };
      peds.render(c);
      log.push(`render,${n},${h.toFixed(4)}`);
    }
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
