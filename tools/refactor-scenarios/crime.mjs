import { fp, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";\nexport { WEAPONS, GUNS } from "./src/combat/weapons.ts";`);

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const s = shared.newState(0, 0, seed);
  const weapons = Object.keys(shared.WEAPONS);
  const guns = Object.keys(shared.GUNS);
  const pk = (a) => a[Math.floor(rnd() * a.length)];
  s.stats.money = 400;
  s.stats.hasSkis = seed % 2 === 0;
  s.drive = seed % 2 ? undefined : { skis: { kind: "race", itemId: 3, label: "Racers" }, taken: [3, 4], chaser: null, vehicles: [], current: -1 };
  const w = new Proxy({ features: { venues: [], spawns: [] } }, { get: (t, k) => (k in t ? t[k] : () => 0) });
  const log = [];
  for (let t = 0; t < 1500; t++) {
    s.time += 1;
    s.stats.intox = rnd() * 100;
    s.player.mode = pk(["walk", "walk", "ski", "inside"]);
    const r = rnd();
    const wid = pk(weapons);
    const gid = pk(guns);
    const cmds = [
      {
        a: "take",
        w: wid,
        key: rnd() < 0.5 ? `k${t % 7}` : undefined,
        price: rnd() < 0.3 ? 20 : 0,
        fromHand: rnd() < 0.1,
        ground: rnd() < 0.2 ? 1 + (t % 4) : undefined,
      },
      { a: "drop" },
      { a: "used" },
      { a: "throw" },
      { a: "pack" },
      { a: "toss" },
      { a: "tossLand", w: wid, x: rnd() * 10, y: 1, z: rnd() * 10, q: [0, 0, 0, 1], dur: Math.floor(rnd() * 9), interior: rnd() < 0.3 ? "bar" : null },
      { a: "gain", amount: rnd() * 50, text: "ok", crime: rnd() < 0.5, key: rnd() < 0.5 ? `g${t % 5}` : undefined, heat: rnd() < 0.3 ? 10 : 0, reason: "r" },
      { a: "pay", amount: rnd() * 30, text: rnd() < 0.5 ? "paid" : "" },
      { a: "heat", amount: rnd() * 30, reason: "h" },
      { a: "empties", n: 1 + Math.floor(rnd() * 4), key: rnd() < 0.5 ? `e${t % 5}` : undefined },
      { a: "pantti" },
      { a: "fence" },
      { a: "till", venueId: `v${t % 3}`, name: "Kauppa" },
      { a: "busk", on: rnd() < 0.6 },
      { a: "coin", generous: rnd() },
      { a: "police", choice: pk(["bribe", "talk", "pay", "confess"]), amount: 50, officer: 1, tired: rnd() < 0.3 },
      { a: "gun", op: pk(["buy", "ammo", "draw", "holster", "load", "loadAll"]), w: gid },
      { a: "fired", w: gid, heat: pk(["escalate", 5, undefined]), reason: "x", text: rnd() < 0.5 ? "bang" : undefined, hitOnly: rnd() < 0.3 },
    ];
    const c = cmds[Math.floor(r * cmds.length)];
    try {
      M.applyCrimeCommand(s, c, w);
    } catch (e) {
      log.push(`e,${t},${c.a},${String(e).slice(0, 80)}`);
    }
    log.push(`t,${t},${c.a},${fp(s.crime)},${s.stats.money},${s.stats.fun},${s.stats.hasSkis},${fp(s.carry)},${fp(s.events)}`);
    s.events.length = 0;
  }
  return log;
};
