import { fp, rng } from "./sim-lib.mjs";

export default (M, seed) => {
  const rnd = rng(seed);
  const pistes = [];
  const nTrails = 3 + (seed % 4);
  for (let i = 0; i < nTrails; i++) {
    const pts = [];
    let x = -1433 + (rnd() - 0.5) * (i ? 1500 : 60),
      z = -1826 + (rnd() - 0.5) * (i ? 1500 : 60),
      a = rnd() * 6.28;
    const n = 20 + Math.floor(rnd() * 60);
    for (let k = 0; k < n; k++) {
      a += (rnd() - 0.5) * 0.7;
      x += Math.cos(a) * (30 + rnd() * 60);
      z += Math.sin(a) * (30 + rnd() * 60);
      pts.push([x, z]);
    }
    pistes.push({
      id: `n${i}`,
      name: i === 1 ? "Kuntorata" : i === 2 ? "Valaistu" : `Latu ${i}`,
      type: "nordic",
      difficulty: "unknown",
      area: false,
      points: pts,
    });
  }
  pistes.push({
    id: "d1",
    name: "Slope",
    type: "downhill",
    difficulty: "easy",
    area: false,
    points: [
      [-1400, -1800],
      [-1200, -1500],
      [-1000, -1300],
    ],
  });
  const buildings = [];
  for (let i = 0; i < 25; i++) {
    const bx = -1433 + (rnd() - 0.5) * 1800,
      bz = -1826 + (rnd() - 0.5) * 1800;
    buildings.push({
      id: `b${i}`,
      kind: i % 2 ? "house" : "shop",
      points: [
        [bx, bz],
        [bx + 12, bz],
        [bx + 12, bz + 9],
        [bx, bz + 9],
      ],
    });
  }
  const roads = [
    {
      id: "r1",
      kind: "main",
      name: "",
      points: [
        [-1700, -1900],
        [-1100, -1700],
        [-600, -1200],
      ],
    },
  ];
  const f = { buildings, pistes, lifts: [], roads, venues: [] };
  const net = M.xcNet(f);
  const log = [`t,${net.trails.length},${net.total},${fp(net.course)},${fp(net.kota)},${fp(net.boards)}`];
  for (const t of net.trails)
    log.push(`t,${t.id},${t.len},${t.wide},${t.lit},${t.xs.length},${fp(Array.from(t.xs))},${fp(Array.from(t.zs))},${fp(Array.from(t.cum))}`);
  const out = { x: 0, z: 0, tx: 0, tz: 0 };
  const hit = {};
  for (let i = 0; i < 300; i++) {
    const t = net.trails[Math.floor(rnd() * net.trails.length)];
    if (!t) break;
    const k = Math.floor(rnd() * t.xs.length);
    const h = net.at(t.xs[k] + (rnd() - 0.5) * 12, t.zs[k] + (rnd() - 0.5) * 12, hit, 0.4 + rnd() * 3);
    log.push(`t,${h ? fp(h) : "-"},${fp(net.pointAt(Math.floor(rnd() * net.trails.length), rnd() * 2000, out))},${fp(net.coursePoint(rnd() * 3000, out))}`);
  }
  return log;
};
