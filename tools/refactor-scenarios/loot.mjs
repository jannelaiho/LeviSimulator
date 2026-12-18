import { fp, loadSim, rng } from "./sim-lib.mjs";

export const setup = () =>
  loadSim(`export { newState } from "./src/sim/state.ts";\nexport { GUNS } from "./src/combat/weapons.ts";\nexport { POCKET_IDS } from "./src/loot/defs.ts";`);

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const pk = (a) => a[Math.floor(rnd() * a.length)];
  const s = shared.newState(0, 0, seed);
  s.stats.money = 100;
  const guns = Object.keys(shared.GUNS);
  const w = new Proxy({ features: { venues: [], spawns: [] } }, { get: (t, k) => (k in t ? t[k] : () => 0) });
  const log = [];
  for (let t = 0; t < 2500; t++) {
    s.time += 7;
    s.stats.hasLiftPass = rnd() < 0.5;
    s.stats.intox = rnd() * 100;
    if (rnd() < 0.05) s.coat = { chill: rnd() * 100 };
    const i = pk([0, 1, 2]);
    const cmds = [
      { a: "taken", key: pk(["a", "b"]), idx: [Math.floor(rnd() * 600), 3, 3.5, -1] },
      { a: "pocket", id: pk(shared.POCKET_IDS), owner: pk([0, 1, 5, 99, undefined]) },
      { a: "gun", id: pk(guns) },
      { a: "use", i },
      { a: "use", i },
      { a: "use", i },
      { a: "spend", i },
      { a: "remove", i },
      { a: "return", i },
      { a: "lamp" },
      { a: "flare" },
      { a: "pebble" },
      { a: "unground", id: 1 },
    ];
    const c = pk(cmds);
    try {
      M.applyLootCommand(s, c, w);
    } catch (e) {
      log.push(`e,${t},${c.a},${String(e).slice(0, 80)}`);
    }
    log.push(
      `t,${t},${c.a},${fp(s.loot)},${fp(s.crime)},${s.stats.money},${s.stats.fun},${s.stats.intox},${s.stats.hasLiftPass},${fp(s.brawl)},${fp(s.events)},${fp(s.coat)}`,
    );
    s.events.length = 0;
  }
  return log;
};
