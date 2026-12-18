export default (M, seed, THREE, shared) => {
  const { makePath } = shared;
  let s = seed * 9301 + 49297;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const pts = [];
  for (let i = 0; i < 40; i++) pts.push({ x: i * 20, z: 40 * Math.sin(i * 0.5 + seed) + 15 * Math.sin(i * 1.7) });
  const path = makePath(pts, false);
  const heightAt = (x, z) => 30 - x * 0.05 + 3 * Math.sin(x * 0.02 + z * 0.01);
  let r = M.newHuskyRun(path);
  const log = [];
  const inp = { steer: 0, brake: false, run: false, kick: false, go: false };
  for (let t = 0; t < 6000; t++) {
    if (t % 25 === 0) {
      inp.steer = (rnd() - 0.5) * 2.4;
      inp.brake = rnd() < 0.15;
      inp.run = rnd() < 0.3;
      inp.kick = rnd() < 0.5;
      inp.go = rnd() < 0.6;
    }
    M.stepHusky(r, inp, path, heightAt, 0.05, rnd());
    if (r.phase === "off" && rnd() < 0.02) M.remount(r);
    if (r.phase === "finish" && r.v < 0.01 && rnd() < 0.05) r = M.newHuskyRun(path);
    log.push(
      [
        r.phase,
        r.s,
        r.v,
        r.u,
        r.uv,
        r.lean,
        r.brake,
        r.roll,
        r.t,
        r.stam,
        r.hype,
        r.tired,
        r.pull,
        r.running,
        r.kickPh,
        r.over,
        r.runOver,
        r.stall,
        r.stopS,
        r.falls,
        r.why,
        r.x,
        r.z,
        r.yaw,
        r.grade,
        r.ev.join("|"),
      ]
        .map((v) => (typeof v === "number" ? v.toFixed(5) : String(v)))
        .join(","),
    );
  }
  return log;
};
export async function setup() {
  const { build } = await import("../../game/node_modules/esbuild/lib/main.js");
  const out = await build({
    entryPoints: ["places/levi/content/tours/path.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
  });
  const url = "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64");
  return await import(url);
}
