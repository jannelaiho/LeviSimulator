import { fp, hillWorld, loadSim, rng } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";`);

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const s = shared.newState(0, 100, seed);
  s.stats.hasSkis = true;
  s.stats.intox = [0, 30, 60, 90][seed % 4];
  s.stats.energy = 90;
  s.player.y = 8;
  s.player.z = 100;
  s.player.yaw = rnd() * 6;
  s.player.mode = seed % 2 ? "walk" : "ski";
  s.player.butt = seed % 5 === 0;
  const log = [];
  let inp = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  const dt = 1 / 60;
  for (let t = 0; t < 3000; t++) {
    if (t % 30 === 0) {
      inp = {
        forward: [1, 1, 0.5, 0, -1][Math.floor(rnd() * 5)],
        right: rnd() < 0.4 ? 0 : (rnd() - 0.5) * 2,
        run: rnd() < 0.4,
        jump: false,
        camYaw: rnd() * 0.3,
        aim: rnd() < 0.1,
      };
    }
    s.player.jumpGo = t % 90 === 0 && rnd() < 0.5 ? Math.floor(rnd() * 3) : undefined;
    s.time += dt * 0.5;
    if (s.player.mode === "walk") M.stepWalk(s, inp, hillWorld, dt);
    else if (s.player.mode === "ski") M.stepSki(s, inp, hillWorld, dt);
    else {
      M.stepCrashed(s, hillWorld, dt);
      if (t % 120 === 0) s.player.mode = rnd() < 0.5 ? "walk" : "ski";
    }
    if (s.player.crashT !== undefined && s.player.mode === "crashed" && t % 200 === 0) s.player.mode = "ski";
    const p = s.player;
    log.push(
      `t,${t},${p.mode},${fp([p.x, p.y, p.z, p.vx, p.vy, p.vz, p.yaw, p.speed, p.steer, p.grounded, p.wobble, p.airTime, p.pole, p.stumbleX, p.walkPhase, p.jumpWind, p.butt, p.tuck, p.plough])},${s.stats.fun},${s.record.crashes},${fp(s.brawl)}`,
    );
    s.events.length = 0;
  }
  return log;
};
