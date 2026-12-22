// Art style shots: node tests/e2e/style-shots.mjs <base url> <out dir> <shots.json>
// Each shot: { name, at: [x, z] | place id, yaw, time, ski, cam: [side, up, ahead, lookSide, lookUp, lookAhead], fov }
// cam is in metres relative to the player and their yaw.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { GPU_ARGS, neutralQuery, skipIntro, startNew, suppressDraws, waitTitle, watchErrors } from "./lib.mjs";

const [base, out, file, size = "1600x900"] = process.argv.slice(2);
const shots = JSON.parse(fs.readFileSync(file, "utf8"));
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const page = watchErrors(await ctx.newPage());
  page.on("console", (m) => /Shader|GLSL|ERROR/.test(m.text()) && console.log(m.text().slice(0, 900)));
  page.setDefaultTimeout(120000);
  await page.addInitScript(() => localStorage.setItem("levisim.gfx", "high"));
  await suppressDraws(page);
  const q = "&date=2027-02-20";
  await page.goto(`${base}/?debug${q}${neutralQuery(q)}`);
  await waitTitle(page);
  await startNew(page);
  if (!(await skipIntro(page, {}))) throw new Error("no HUD");
  await page.setViewportSize({ width, height });
  await page.addStyleTag({ content: "body *:not(canvas):not(:has(canvas)) { visibility: hidden !important }" });
  await page.evaluate(() => (window.__levi.renderer.debug.checkShaderErrors = true));
  await page.evaluate(() => (window.__leviWeather.force = { snow: 0, cloud: 0 }));
  for (const s of shots) {
    const info = await page.evaluate(async (s) => {
      const L = window.__levi;
      const frames = (n) =>
        new Promise((r) => {
          const f = () => (n-- > 0 ? requestAnimationFrame(f) : r());
          f();
        });
      const spawn = (id) => {
        const p = L.world.features.spawns.find((v) => v.id === id);
        return [p.x, p.z];
      };
      const at = typeof s.at === "string" ? spawn(s.at) : s.at;
      L.state.time = s.time * 60;
      L.commands.push({ type: "teleport", x: at[0], z: at[1], yaw: s.yaw });
      await frames(8);
      const c = L.avatar.look.jacket.constructor;
      for (const [k, v] of Object.entries(s.look ?? {})) L.avatar.look[k] = typeof v === "string" ? new c(v) : v;
      if (s.ski) {
        L.setup.ski();
        await frames(90);
      } else if (L.state.player.mode === "ski") {
        L.commands.push({ type: "toggleSkis" });
        await frames(90);
        L.state.stats.hasSkis = false;
      }
      const p = L.state.player;
      L.rig.yaw = s.yaw;
      L.rig.autoFollow = false;
      L.rig.snap();
      await frames(s.settle ?? 25);
      L.state.time = s.time * 60;
      await frames(2);
      return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, mode: p.mode, speed: p.speed };
    }, s);
    for (const [k, ms] of s.keys ?? []) {
      await page.keyboard.down(k);
      await page.waitForTimeout(ms);
    }
    const drawn = await page.evaluate((s) => {
      const L = window.__levi,
        p = L.state.player,
        c = L.camera;
      const [a, u, f, la, lu, lf] = s.cam;
      const F = [-Math.sin(p.yaw), -Math.cos(p.yaw)],
        R = [Math.cos(p.yaw), -Math.sin(p.yaw)];
      const w = (a, u, f) => [p.x + R[0] * a + F[0] * f, p.y + u, p.z + R[1] * a + F[1] * f];
      c.fov = s.fov ?? 40;
      c.updateProjectionMatrix();
      c.position.set(...w(a, u, f));
      c.lookAt(...w(la, lu, lf));
      c.updateMatrixWorld();
      L.scene.getObjectByName("sky").position.copy(c.position);
      L.world.update(0, c);
      L.world.cullTerrain(c);
      window.__e2eDraw = 1e9;
      window.__gfx.render(L.scene, c, true);
      const r = L.renderer.info;
      const url = L.renderer.domElement.toDataURL("image/png");
      window.__e2eDraw = 0;
      return {
        url,
        v: +p.speed.toFixed(1),
        px: p.x,
        pz: p.z,
        calls: r.render.calls,
        tris: r.render.triangles,
        textures: r.memory.textures,
        aurora: (() => {
          const o = L.scene.getObjectByName("aurora");
          return o && [o.layers.mask, o.visible];
        })(),
      };
    }, s);
    fs.writeFileSync(path.join(out, `${s.name}.png`), Buffer.from(drawn.url.split(",")[1], "base64"));
    for (const [k] of s.keys ?? []) await page.keyboard.up(k);
    delete drawn.url;
    console.log(JSON.stringify({ shot: s.name, ...info, ...drawn }));
  }
} catch (e) {
  console.log("FAILED", e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
