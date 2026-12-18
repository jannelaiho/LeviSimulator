const ACTS = ["idle", "walk", "ski", "sit", "cheer", "point", "dance", "shovel", "torch", "phone", "wave", "lie", "hurt", "kneel", "ride"];
const world = {
  features: {
    buildings: [
      {
        points: [
          [8, 8],
          [14, 8],
          [14, 14],
          [8, 14],
        ],
      },
    ],
  },
  heightAt: (x, z) => Math.sin(x * 0.1) + Math.cos(z * 0.1),
};

export default (M, seed, THREE) => {
  const A = new M.Actors();
  const cam = new THREE.Vector3(0, 5, 0);
  const frustum = new THREE.Frustum();
  frustum.setFromProjectionMatrix(new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 0.1, 1000));
  frustum.planes.forEach((pl) => pl.set(new THREE.Vector3(0, 0, 0), 0));
  const log = [];
  const batch = {
    add: (x, y, z, yaw, pose, look, lod) =>
      log.push(
        [x, y, z, yaw, lod, ...Object.values(pose).map((v) => (typeof v === "number" ? v : v ? 1 : 0))]
          .map((v) => (typeof v === "number" ? v.toFixed(4) : v))
          .join(","),
      ),
  };
  const bodies = [];
  for (let t = 0; t < 600; t++) {
    A.begin();
    for (let i = 0; i < 15; i++) {
      if (t > 300 && i % 3 === 0) continue;
      const a = A.get(`a${i}-${seed}`, "street", "tourist");
      a.act = ACTS[(i + Math.floor(t / 100)) % ACTS.length];
      a.x = 5 + i * 1.7 + Math.sin(t / 20 + i);
      a.z = 6 + Math.cos(t / 25 + i) * 3;
      a.y = world.heightAt(a.x, a.z);
      a.speed = 1 + (i % 3);
      a.drunk = i % 4 === 0 ? 0.5 : 0;
    }
    A.end();
    bodies.length = 0;
    A.draw({ world, cam, frustum, batch, bodies, dt: 0.05, time: t * 0.05, hour: 12, px: 0, py: 0, pz: 0 });
    log.push(`n,${A.count},${bodies.length}`);
  }
  return log;
};
