// Shoots the four shared art-style shots with a frozen clock and fixed cameras. Usage, from the repo's game/ folder:
//   node shoot.mjs <base url of a served build> <out dir> [character,square,slope,night] [--size WxH] [--query "&x=y"]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const game = process.cwd();
const { chromium } = createRequire(path.join(game, "package.json"))("playwright");
const { GPU_ARGS, watchErrors, waitTitle, startNew, skipIntro, suppressDraws } = await import(pathToFileURL(path.join(game, "tests/e2e/lib.mjs")));
const a = process.argv.slice(2),
  pos = [],
  opt = { size: "1600x900", query: "", gfx: "high" };
for (let i = 0; i < a.length; i++)
  if (a[i].startsWith("--")) opt[a[i].slice(2)] = a[++i];
  else pos.push(a[i]);
const [base, out, names = "character,square,slope,night"] = pos;
const [W, H] = opt.size.split("x").map(Number);
export const SQ = { x: -1336.5, z: -1662 };
const SHOTS = {
  character: { hour: 15.2, at: [SQ.x, SQ.z, 0], cam: { from: [1.45, 1.5, -2.25], to: [0, 1.12, 0], fov: 38 } },
  square: { hour: 14.2, at: [SQ.x, SQ.z, 0.5], cam: { from: [-2.2, 2.3, 8.2], to: [0.8, 1.7, 0], fov: 50 } },
  slope: { hour: 15.3, ski: true, cam: { back: [2.6, 1.7, 4.9], to: [0, 0.95, 0], fov: 50 } },
  night: { hour: 21.5, at: [SQ.x, SQ.z, 0.5], cam: { from: [-2.2, 1.5, 8.2], to: [0.8, 3.0, 0], fov: 60 } },
};
fs.mkdirSync(out, { recursive: true });
const t0 = Date.now(),
  log = (...m) => console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", ...m);
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage());
  page.setDefaultTimeout(400000);
  if (process.env.TRACE) page.on("console", (m) => /DRAW/.test(m.text()) && log(m.text()));
  await page.addInitScript((gfx) => {
    localStorage.setItem("levisim.gfx", gfx);
    localStorage.setItem("levi.airport.played", "1");
    const raf = window.requestAnimationFrame.bind(window),
      pn = performance.now.bind(performance);
    let q = [],
      man = false,
      t = 0;
    window.requestAnimationFrame = (f) => (man ? q.push(f) : raf((x) => (man ? q.push(f) : f(x))));
    performance.now = () => (man ? t : pn());
    window.__freeze = () => {
      if (!man) t = pn();
      man = true;
    };
    window.__thaw = () => {
      if (!man) return;
      man = false;
      const k = q;
      q = [];
      for (const f of k) window.requestAnimationFrame(f);
    };
    window.__step = (ms) => {
      t += ms;
      const k = q;
      q = [];
      for (const f of k) f(t);
    };
  }, opt.gfx);
  await suppressDraws(page);
  await page.goto(`${base.replace(/\/$/, "")}/?debug&noairport&date=2027-01-08&wx=calm${opt.query}`);
  await waitTitle(page);
  await startNew(page);
  if (!(await skipIntro(page))) throw new Error("never got into the game");
  log("in game");
  await page.evaluate(() => {
    const L = window.__levi,
      l = L.avatar.look;
    const c = {
      jacket: "#8a3b30",
      pants: "#36383c",
      hat: "#4a4743",
      glove: "#1c1c1e",
      boot: "#4a3a2a",
      scarf: "#e3b23c",
      skin: "#e0ab8a",
      accent: "#f0e6d2",
      hair: "#6b4a2e",
      gear: "#e3b23c",
    };
    for (const k in c) l[k] = l.jacket.clone().set(c[k]);
    Object.assign(l, { hatType: 0, scale: 1, bulk: 1.03, limb: 1, feat: (1 << 5) | (1 << 10) | (1 << 15) | (1 << 20) | (1 << 23), mouth: 1 << 6, seed: 0.61 });
    // software WebGL queues every draw's vertices; finishing as it goes keeps the fell inside a cloud container's memory
    const gl = L.renderer.getContext();
    let n = 0;
    for (const k of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const f = gl[k].bind(gl);
      gl[k] = (...v) => {
        f(...v);
        if (++n % 3 === 0) gl.finish();
        if (n % 60 === 0) console.log("DRAW " + n);
      };
    }
    window.__film = null;
    const up = L.rig.update.bind(L.rig);
    L.rig.update = (...a) => {
      up(...a);
      const F = window.__film;
      if (!F) return;
      const y = F.yaw ?? 0,
        o = F.back ?? F.from;
      const rot = (v) => (F.back ? [v[0] * Math.cos(y) + v[2] * Math.sin(y), v[1], -v[0] * Math.sin(y) + v[2] * Math.cos(y)] : v);
      const f = rot(o),
        t = rot(F.to),
        C = L.camera;
      C.position.set(a[0] + f[0], a[1] + f[1], a[2] + f[2]);
      C.lookAt(a[0] + t[0], a[1] + t[1], a[2] + t[2]);
      C.fov = F.fov;
      C.updateProjectionMatrix();
      C.updateMatrixWorld();
    };
  });
  for (const name of names.split(",")) {
    const S = SHOTS[name];
    const placed = await page.evaluate((S) => {
      const L = window.__levi,
        s = L.state;
      window.__thaw();
      window.__film = null;
      s.time = S.hour * 60;
      window.__leviWeather.force = { snow: S.snow ?? 0, cloud: 1 };
      Object.assign(s.stats, { warmth: 100, energy: 100, intox: 0, hasSkis: !!S.ski });
      let [x, z, yaw] = S.at ?? [];
      if (S.ski) {
        const f = L.world.features.spawns.find((q) => q.id === "frontslope");
        let bd = 1e9;
        for (const q of L.world.features.pistes)
          for (let i = 0; i < q.points.length - 4; i++) {
            const [p, r] = [q.points[i], q.points[i + 3]].map((v) => ({ x: v[0], z: v[1] })),
              len = Math.hypot(r.x - p.x, r.z - p.z),
              sl = (L.world.heightAt(p.x, p.z) - L.world.heightAt(r.x, r.z)) / len;
            const d = Math.hypot(p.x - f.x, p.z - f.z) + (sl > 0.12 && sl < 0.35 && len > 40 ? 0 : 5000);
            if (d < bd) {
              bd = d;
              x = p.x;
              z = p.z;
              yaw = Math.atan2(p.x - r.x, p.z - r.z);
            }
          }
      }
      L.commands.push({ type: "teleport", x, z, yaw });
      L.rig.yaw = yaw;
      L.rig.autoFollow = false;
      return { x, z, yaw };
    }, S);
    await page.waitForTimeout(5000);
    if (S.ski) {
      await page.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
      await page.waitForTimeout(3000);
    }
    await page.evaluate(
      ({ S, placed }) => {
        const L = window.__levi;
        L.commands.push({ type: "teleport", x: placed.x, z: placed.z, yaw: placed.yaw });
        window.__freeze();
        document.hasFocus = () => true;
        window.__film = { ...S.cam, yaw: placed.yaw };
        L.state.time = S.hour * 60;
      },
      { S, placed },
    );
    const step = (n) =>
      page.evaluate((n) => {
        for (let i = 0; i < n; i++) window.__step(33);
      }, n);
    if (S.ski) {
      await page.keyboard.down("KeyW");
      await step(55);
      await page.keyboard.down("KeyA");
      await step(16);
      await page.evaluate(() => (window.__film.yaw = window.__levi.state.player.yaw));
    } else await step(40);
    log(name, "drawing");
    const r = await page.evaluate(() => {
      const L = window.__levi;
      window.__e2eDraw = 2;
      window.__step(33);
      window.__step(33);
      const i = L.renderer.info,
        p = L.state.player;
      return {
        d: L.renderer.domElement.toDataURL("image/png"),
        calls: i.render.calls,
        tris: i.render.triangles,
        textures: i.memory.textures,
        player: [p.mode, +p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1), +p.yaw.toFixed(2)],
        cam: L.camera.position.toArray().map((v) => +v.toFixed(2)),
        time: +(L.state.time % 1440).toFixed(0),
      };
    });
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(r.d.split(",")[1], "base64"));
    delete r.d;
    log(name, JSON.stringify(r));
    if (S.ski) break; // the page runs away with memory after a frozen ski run, so slope is always the last shot of a process
  }
  if (page.errors.length) console.log("page errors", page.errors.slice(0, 3));
} finally {
  await browser.close();
}
