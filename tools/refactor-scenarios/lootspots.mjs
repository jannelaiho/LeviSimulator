export default (M, seed, THREE) => {
  let s = seed * 7919 + 13;
  const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const rng = (a, b) => a + r() * (b - a);
  const venues = [];
  const kinds = ["bar", "club", "rental", "cafe", "hotel", "shop", "church"];
  for (let i = 0; i < 40; i++) {
    const x = rng(-1500, 1500),
      z = rng(-1500, 1500);
    venues.push({ id: `v${i}`, kind: kinds[i % kinds.length], x, z, door: [x + rng(-8, 8), z + rng(-8, 8)] });
  }
  const lifts = [];
  for (let i = 0; i < 8; i++) {
    const x = rng(-1500, 1500),
      z = rng(-1500, 1500);
    lifts.push({
      id: `l${i}`,
      points: [
        [x, z],
        [x + rng(-200, 200), z + rng(-300, 300)],
        [x + rng(-600, 600), z + rng(300, 900)],
      ],
    });
  }
  const roads = [];
  for (let i = 0; i < 12; i++) {
    const pts = [];
    let x = rng(-1500, 1500),
      z = rng(-1500, 1500);
    for (let k = 0; k < 12; k++) pts.push([(x += rng(-90, 90)), (z += rng(-90, 90))]);
    roads.push({ id: `r${i}`, kind: i % 3 === 0 ? "track" : i % 2 ? "main" : "street", width: 6, points: pts });
  }
  const buildings = [];
  for (let i = 0; i < 120; i++) {
    const x = rng(-1800, 1800),
      z = rng(-1800, 1800),
      w = rng(4, 12);
    buildings.push({
      kind: i % 4 === 0 ? "cabin" : "house",
      logs: i % 5 === 0,
      height: rng(2, 14),
      points: [
        [x, z],
        [x + w, z],
        [x + w, z + w],
        [x, z + w],
      ],
    });
  }
  const lakes = [];
  for (let i = 0; i < 4; i++) {
    const x = rng(-1500, 1500),
      z = rng(-1500, 1500);
    const o = [];
    for (let k = 0; k < 8; k++) o.push([x + Math.cos(k) * 160, z + Math.sin(k) * 160]);
    lakes.push({ id: `k${i}`, inlets: [[x + 170, z]], kind: "lake", area: 20000 + i * 3000, outline: o });
  }
  const features = { spawns: [{ id: "village", x: 0, z: 0 }], venues, lifts, roads, buildings, lakes, pistes: [], trees: [] };
  const world = {
    features,
    collide: (p, rad) => {
      if (Math.sin(p.x * 0.7) * Math.cos(p.z * 0.9) > 0.8) p.x += rad;
    },
    heightAt: (x, z) => x * 0.01 + z * 0.02,
    snowBankAt: (x, z) => (x + z > 0 ? 0.2 : 0),
    isOnRoad: (x, z) => Math.sin(x) > 0.9,
    pisteAt: (x, z) => (Math.cos(z) > 0.9 ? {} : null),
    climbShapes: (cx, cz, rad, out) => {
      out.push({ ck: 1, poly: [cx - 5, cz - 5, cx + 5, cz - 5, cx + 5, cz + 5, cx - 5, cz + 5], base: 1, h: 6, rise: 1 });
      return 1;
    },
  };
  const spots = M.lootSpots(world, []);
  return [JSON.stringify(spots), JSON.stringify(M.audit)];
};
