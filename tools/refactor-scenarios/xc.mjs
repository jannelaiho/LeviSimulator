import { fp, hillWorld, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";`);

export default (M, seed, _THREE, shared) => {
  const rnd = rng(seed);
  const s = shared.newState(0, 100, seed);
  s.stats.hasSkis = true;
  s.stats.xcSkis = seed % 2 ? "skate" : "classic";
  s.stats.intox = (seed % 4) * 25;
  Object.assign(s.player, { mode: "ski", x: 0, y: 8, z: 100, yaw: rnd() * 6, vx: 0, vy: 0, vz: 0, grounded: true, butt: false });
  const log = [];
  let f = 0,
    r = 0,
    j = false,
    jh = false,
    run = false;
  for (let t = 0; t < 3000; t++) {
    if (t % 25 === 0) {
      f = [1, 1, 1, 0, -1, 0.3][Math.floor(rnd() * 6)];
      r = rnd() < 0.5 ? 0 : (rnd() - 0.5) * 2;
      jh = rnd() < 0.3;
      run = rnd() < 0.4;
    }
    j = t % 37 === 0 && rnd() < 0.6;
    if (s.player.mode !== "ski") {
      s.player.mode = "ski";
      s.player.crashT = 0;
    }
    s.time += 1 / 120;
    M.stepXc(s, { forward: t % 11 < 2 ? 1 : f, right: r, run, jump: j, jumpHeld: jh, camYaw: 0 }, hillWorld, 1 / 60);
    log.push(`t,${t},${s.player.x},${s.player.z},${s.player.y},${s.player.vx},${s.player.vz},${s.player.mode},${fp(s.xc)}`);
  }
  return log;
};
