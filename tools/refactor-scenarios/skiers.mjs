import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  const world = buildWorld(M).world;
  world.liftNear ??= () => null;
  world.venueNear ??= () => null;
  return world;
};

export default (M, seed, THREE, world) => {
  const sk = new M.Skiers(world, seed);
  const piste = world.features.pistes.find((p) => p.type === "downhill" && !p.area && p.points.length > 4);
  const cam = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  for (const pl of frustum.planes) pl.constant = 1e9;
  const log = [];
  const batch = {
    h: 0,
    n: 0,
    add(x, y, z, yaw, pose, look, lod) {
      this.n++;
      this.h += x + y * 3 + z * 5 + yaw * 7 + lod * 11 + Object.values(pose).reduce((a, v, i) => a + (typeof v === "number" ? v * (i + 1) : v ? i : 0), 0);
    },
    addCounter() {},
    drawnNear: () => false,
  };
  for (let t = 0; t < 2500; t++) {
    const k = Math.min(piste.points.length - 1, Math.floor(t / 40));
    const [px, pz] = piste.points[k];
    cam.set(px, 5, pz);
    const c = {
      world,
      rng: sk.rng,
      batch,
      time: t * 0.2,
      dt: 0.2,
      hour: 11,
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
    sk.update(c);
    if (t % 10 === 0) {
      batch.h = 0;
      batch.n = 0;
      sk.render(c);
      log.push(`render,${batch.n},${batch.h.toFixed(3)}`);
    }
    let n = 0,
      sx = 0,
      sz = 0,
      sv = 0;
    for (const s of sk.skiers) {
      if (!s.active) continue;
      n++;
      sx += s.x;
      sz += s.z;
      sv += s.yaw + s.v + s.out * 3 + s.phase + s.fallT;
    }
    log.push(`skier,${n},${sx.toFixed(3)},${sz.toFixed(3)},${sv.toFixed(3)},${c.bodies.length}`);
  }
  return log;
};
