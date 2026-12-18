import { fp, hillWorld, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";`);

const w = new Proxy(
  {
    ...hillWorld,
    features: { ...hillWorld.features, venues: [{ id: "bar", kind: "bar", name: "Kuppila", door: [3, 3], x: 3, z: 3 }] },
    interior: () => ({ door: { x: 3, z: 3, yaw: 0 }, spawn: { x: 0, z: 0, yaw: 0 }, greeting: "Moi", floorAt: () => 0, seats: [], fight: true }),
  },
  { get: (t, k) => (k in t ? t[k] : () => 0) },
);

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const pk = (a) => a[Math.floor(rnd() * a.length)];
  const s = shared.newState(0, 0, seed);
  s.stats.money = 300;
  const log = [];
  const MOVES = ["jab", "cross", "hook", "haymaker", "pushkick", "dropkick", "stomp", "shove", undefined];
  for (let t = 0; t < 2500; t++) {
    s.time += 1;
    const p = s.player;
    s.stats.intox = pk([0, 40, 80, 100]);
    s.stats.energy = pk([5, 50, 90]);
    if (rnd() < 0.1) {
      p.mode = pk(["walk", "ski", "inside", "lift"]);
      if (p.mode === "inside") s.interior = { id: "bar", x: 0, y: 0, z: 0, yaw: rnd() * 6, seat: pk([-1, 0]) };
      else s.interior = null;
    }
    const mv = pk(MOVES);
    const cmds = [
      { a: "swing", kind: pk(["punch", "kick", "shove", "haymaker"]), move: mv, step: rnd() < 0.5 ? rnd() : NaN },
      { a: "guard", on: rnd() < 0.5 },
      { a: "dodge", dx: rnd() - 0.5, dz: rnd() - 0.5 },
      {
        a: "landed",
        hit: rnd() < 0.7,
        move: mv,
        deer: rnd() < 0.1,
        indoor: rnd() < 0.2,
        knockedDown: rnd() < 0.3,
        weapon: rnd() < 0.2,
        venueId: rnd() < 0.5 ? "bar" : undefined,
        venueName: "Kuppila",
        onDowned: rnd() < 0.1,
      },
      {
        a: "getHit",
        dx: rnd() - 0.5,
        dz: rnd() - 0.5,
        strength: 1 + Math.floor(rnd() * 3),
        by: pk(["person", "bouncer", "patrol", "car"]),
        zone: pk(["head", "body", "leg", undefined]),
        side: pk([-1, 0, 1]),
        breaksGuard: rnd() < 0.2,
        move: mv,
        text: rnd() < 0.3 ? "Ouch." : "",
      },
      { a: "police", coming: rnd() < 0.5 },
      { a: "eject", why: rnd() < 0.5 ? "rowdy" : 5 },
    ];
    const c = pk(cmds);
    try {
      M.applyBrawlCommand(s, c, w);
    } catch (e) {
      log.push(`e,${t},${c.a},${String(e).slice(0, 80)}`);
    }
    if (s.brawl && rnd() < 0.5) {
      s.brawl.downT = Math.max(0, s.brawl.downT - 0.5);
      s.brawl.swing = rnd() < 0.5 ? s.brawl.swing : null;
      s.brawl.eject = rnd() < 0.8 ? null : s.brawl.eject;
      s.brawl.putka = null;
      s.brawl.guard = rnd();
      s.brawl.dodgeCd = 0;
    }
    log.push(`t,${t},${c.a},${fp(s.brawl)},${fp([p.mode, p.x, p.z, p.vx, p.vz, p.yaw, p.stumbleX])},${fp(s.stats)},${fp(s.events)},${fp(s.interior)}`);
    s.events.length = 0;
  }
  return log;
};
