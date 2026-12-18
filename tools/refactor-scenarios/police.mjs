const stub = (base) => new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => 0) });
const world = stub({ features: { roads: [], venues: [] }, isOnRoad: () => false, pisteAt: () => null, collide: () => false, isWater: () => false });
const vehicles = stub({ net: { roads: [], nearest: () => null }, policeExternal: false, police: null, trafficAt: () => null });
const brawl = stub({ pose: () => false });

export default (M, seed, THREE) => {
  const p = new M.PoliceForce(world, vehicles, brawl, seed);
  const cam = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const log = [];
  for (let t = 0; t < 3000; t++) {
    const ph = t / 40;
    const px = 30 * Math.cos(ph * 0.25);
    const pz = 30 * Math.sin(ph * 0.35);
    const mode = t % 800 > 600 ? "inside" : "walk";
    const talk = t % 1000 > 800;
    p.setOrders({
      active: t % 1500 < 1200,
      stars: t % 2000 < 1000 ? 3 : 1,
      phase: t % 500 < 350 ? "chase" : "search",
      unseen: 0,
      lx: px,
      lz: pz,
      door: t % 1100 > 900 ? { x: 5, z: 5 } : null,
      driving: false,
      playerDown: t % 1100 > 1050,
      drunk: 0,
      handoff: t === 1 ? { x: 20, z: 0, yaw: 0 } : null,
      seeing: t % 300 < 200,
      talk,
      gen: Math.floor(t / 400),
      pts: [px + 8, pz, 1, -1, px - 9, pz + 3, 2, -1],
    });
    const c = {
      world,
      rng: p.rng,
      batch: null,
      time: t * 0.05,
      dt: 0.05,
      hour: 12,
      px,
      py: 0,
      pz,
      pyaw: 0,
      pmode: mode,
      cam,
      frustum,
      bodies: [],
      obstacles: [],
      budget: 1,
      say: (s) => log.push(`say,${s}`),
    };
    p.update(c);
    for (const v of p.vans)
      for (const o of v.officers)
        log.push(
          [
            o.mode,
            o.x.toFixed(3),
            o.z.toFixed(3),
            o.yaw.toFixed(3),
            o.spd.toFixed(3),
            (o.grabT ?? -1).toFixed(2),
            (o.windT ?? -1).toFixed(2),
            (o.touchT ?? 0).toFixed(2),
          ].join(","),
        );
    log.push(`caught,${p.caughtCd?.toFixed?.(2)}`);
  }
  return log;
};
