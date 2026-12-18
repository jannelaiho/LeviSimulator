const world = new Proxy({ features: { roads: [] }, isOnRoad: () => false, isWater: () => false }, { get: (t, k) => (k in t ? t[k] : () => 0) });

export default (M, seed, THREE) => {
  const h = new M.Bears(world, seed);
  h.spawnAt(0, 0, 10, 10);
  const cam = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const log = [];
  for (let t = 0; t < 4000; t++) {
    const ph = t / 40;
    const px = 40 * Math.cos(ph * 0.3) * (1 + Math.sin(ph * 0.05));
    const pz = 40 * Math.sin(ph * 0.4);
    const c = {
      world,
      rng: h.rng,
      batch: null,
      time: 0,
      dt: 0.05,
      hour: 12,
      px,
      py: 0,
      pz,
      pyaw: 0,
      pmode: t % 900 > 700 ? "drive" : "foot",
      cam,
      frustum,
      bodies: [],
      obstacles: [],
      budget: 1,
      say() {},
    };
    h.sense = () => ({ vx: Math.cos(ph), vz: 3 * Math.sin(ph * 2), vehicle: null, playingDead: false, down: t % 1300 > 1200 });
    h.update(c);
    const m = h.list[0];
    log.push([m.state, m.x.toFixed(4), m.z.toFixed(4), m.yaw.toFixed(4), m.v.toFixed(4), m.rear.toFixed(4), m.swipeT.toFixed(4), m.active].join(","));
  }
  const sum = [];
  h.group.traverse((o) => {
    if (o.geometry)
      for (const k of ["position", "color"])
        sum.push(
          o.geometry
            .getAttribute(k)
            ?.array.reduce((a, v, i) => a + v * ((i % 7) + 1), 0)
            .toFixed(3),
        );
  });
  log.push(sum.join(";"));
  for (const mode of ["foot", "drive"]) {
    const c = { px: 5, pz: -3, pyaw: 0.7, pmode: mode, cam: new THREE.Vector3(1, 0, 1) };
    const m = h.spawnNear(c, 25);
    log.push([mode, m && m.x.toFixed(4), m && m.z.toFixed(4), m && m.yaw.toFixed(4), h.list.filter((x) => x.active).length].join(","));
  }
  return log;
};
