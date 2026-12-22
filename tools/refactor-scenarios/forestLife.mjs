import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  const world = buildWorld(M).world;
  world.liftNear ??= () => null;
  world.venueNear ??= () => null;
  return world;
};

const sum = (a, n) => {
  let h = 0;
  for (let i = 0; i < Math.min(a.length, n); i++) h += a[i] * ((i % 13) + 1);
  return h.toFixed(3);
};

export default (M, seed, THREE, world) => {
  let rs = seed * 977 + 1;
  Math.random = () => (rs = (Math.imul(rs, 1103515245) + 12345) >>> 0) / 4294967296;
  const f = new M.ForestLife(world, seed);
  const cam = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  for (const pl of frustum.planes) pl.constant = 1e9;
  const log = [];
  const batch = {
    n: 0,
    h: 0,
    add(x, y, z, yaw, pose, look, lod) {
      this.n++;
      this.h += x + y * 3 + z * 5 + yaw * 7 + lod * 11 + Object.values(pose).reduce((a, v, i) => a + (typeof v === "number" ? v * (i + 1) : v ? i : 0), 0);
    },
    addCounter() {},
    drawnNear: () => false,
  };
  const px0 = -1450,
    pz0 = -1800;
  for (let t = 0; t < 1800; t++) {
    const px = px0 + 60 * Math.cos(t / 150);
    const pz = pz0 + 60 * Math.sin(t / 190);
    cam.set(px, 5, pz);
    const c = {
      world,
      rng: f.rng,
      batch,
      time: t * 0.1,
      dt: 0.1,
      hour: t < 900 ? 12 : 23,
      px,
      py: 0,
      pz,
      pyaw: t / 100,
      pmode: "walk",
      cam,
      frustum,
      bodies: [],
      obstacles: [],
      budget: 1,
      fill: t === 0,
      say: (s) => log.push(`say,${s}`),
    };
    if (t % 120 === 5) {
      const kind = M.SCENE_KINDS[((t / 120) % M.SCENE_KINDS.length) | 0];
      const sc = f.startScene(c, kind, t % 240 === 5);
      log.push(`start,${kind},${sc ? sc.people.length + "/" + sc.animals.length : "none"}`);
    }
    if (t % 90 === 3) {
      const kinds = ["hare", "fox", "raven", "owl", "squirrel", "wolverine", "jay"];
      const a = f.spawnAnimal(c, kinds[((t / 90) % kinds.length) | 0], true, 15);
      log.push(`spawn,${a ? a.kind : "none"}`);
    }
    f.update(c);
    if (t % 4 === 0) {
      batch.n = 0;
      batch.h = 0;
      f.render(c);
      log.push(
        `render,${batch.n},${batch.h.toFixed(3)},${f.legs.count},${sum(f.legs.instanceMatrix.array, f.legs.count * 16)},${f.wings.count},${sum(f.wings.instanceMatrix.array, f.wings.count * 16)},${f.deerBatch.n},${sum(f.deerBatch.array, f.deerBatch.n * f.deerBatch.texture.image.width * 4)},${f.beams.count},${f.perchMesh.count},${f.owlFly.count},${f.props.map((p) => p.count).join("/")}`,
      );
    }
    log.push(
      `forest,${c.bodies.length},${f.scenes
        .filter((s) => s.active)
        .map((s) => `${s.kind}:${s.st.toFixed(1)}:${s.c}`)
        .join("|")}`,
    );
  }
  return log;
};
