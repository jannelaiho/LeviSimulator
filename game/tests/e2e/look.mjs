// Look script: screenshots and frame measurements at one or more places, in one browser.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, SOFTWARE, SLOW, neutralQuery, realErrors, skipIntro, startNew, until, waitTitle, watchErrors, worldTo } from "./lib.mjs";

const args = process.argv.slice(2);
const pos = [];
const opt = {
  at: [],
  flags: "",
  weather: "",
  time: "",
  yaw: null,
  dist: null,
  pitch: null,
  shot: "",
  perf: 0,
  settle: 30,
  low: false,
  date: null,
  phone: false,
  roots: false,
  front: false,
  gfx: "",
  do: [],
  dpr: "",
  size: "",
  freeze: false,
  cam: "",
};
const WITH_VALUE = new Set(["at", "flags", "weather", "time", "date", "yaw", "dist", "pitch", "shot", "perf", "settle", "do", "gfx", "dpr", "size", "cam"]);
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z]+)(?:=(.*))?$/.exec(args[i]);
  if (!m) {
    pos.push(args[i]);
    continue;
  }
  const [, k, inline] = m;
  if (!(k in opt)) throw new Error(`unknown option --${k}`);
  if (!WITH_VALUE.has(k)) opt[k] = true;
  else if (k === "at" || k === "do") opt[k].push(inline ?? args[++i]);
  else opt[k] = inline ?? args[++i];
}
const [base, outDir] = pos;
if (!base || !outDir) {
  console.error("usage: node tests/e2e/look.mjs <base url> <out dir> [--at <place|x,z>[@yaw=,dist=,pitch=]]... [--yaw r] [--dist m] [--pitch r]");
  console.error(
    "       [--date YYYY-MM-DD[THH:MM]] [--time HH:MM] [--weather clear|snow|overcast] [--low] [--phone] [--flags=a,b] [--front] [--gfx low|medium|high]",
    "       [--size WxH] [--dpr n] [--do js|wait:ms|frames:n]... [--freeze] [--cam x,y,z,lookX,lookY,lookZ] [--shot name] [--perf seconds] [--settle frames] [--roots]",
  );
  process.exit(2);
}
if (!opt.at.length) opt.at.push("square");
fs.mkdirSync(outDir, { recursive: true });

const PLACES = {
  square: (L) => {
    const [x, z] = L.world.stats?.square ?? L.world.square;
    return [x, z + 8];
  },
  hotel: (L) => L.world.features.spawns.find((s) => s.id === "village"),
  frontslope: (L) => L.world.features.spawns.find((s) => s.id === "frontslope"),
  summit: (L) => L.world.features.spawns.find((s) => s.id === "summit"),
  mainroad: (L) => {
    const r = L.world.features.roads.find((r) => r.id === "r23447651");
    return r.points[r.points.length >> 1];
  },
  liftbottom: (L) => L.world.features.lifts[0].points[0],
};
const WEATHER = { clear: { snow: 0, cloud: 0 }, snow: { snow: 1, cloud: 1 }, overcast: { snow: 0, cloud: 1 } };

function parseStop(s) {
  const [where, extra = ""] = s.split("@");
  const stop = { label: where.replace(/[^\w.-]+/g, "_"), where };
  for (const kv of extra.split(",").filter(Boolean)) {
    const [k, v] = kv.split("=");
    stop[k] = Number(v);
  }
  return stop;
}
const stops = opt.at.map(parseStop);
// two stops at the same place must not overwrite each other's picture
stops.forEach((s, i) => {
  if (stops.some((o, j) => j !== i && o.label === s.label)) s.label += `_${i + 1}`;
});
const SIZE = /^(\d+)x(\d+)$/.exec(opt.size || "");
if (opt.size && !SIZE) throw new Error("--size is WIDTHxHEIGHT, e.g. 640x360");
const CAM = opt.cam ? opt.cam.split(",").map(Number) : null;
if (CAM && (CAM.length !== 6 || CAM.some(Number.isNaN))) throw new Error("--cam is x,y,z,lookX,lookY,lookZ");
if (opt.freeze && (!SOFTWARE || opt.perf || opt.roots))
  throw new Error("--freeze needs the draw-less software WebGL mode (no GPU, --perf or --roots): otherwise the game draws over it");
if (CAM && !opt.freeze) throw new Error("--cam needs --freeze: the game moves the camera again on the next frame");
const num = (v) => (v === null || v === "" ? null : Number(v));

const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
try {
  const view = SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : opt.phone ? { width: 844, height: 390 } : { width: 1280, height: 720 };
  const ctx = await browser.newContext(
    opt.phone
      ? { viewport: view, deviceScaleFactor: Number(opt.dpr || 2), isMobile: true, hasTouch: true }
      : { viewport: view, deviceScaleFactor: Number(opt.dpr || 1) },
  );
  const page = watchErrors(await ctx.newPage());
  // software WebGL keeps the page busy for tens of seconds at a time; Playwright's 30 s click limit then fails at Create
  page.setDefaultTimeout(120000 * SLOW);
  // the quality setting, since automatic picks the low tier on software WebGL
  if (opt.gfx) await page.addInitScript((g) => localStorage.setItem("levisim.gfx", g), opt.gfx);
  // software WebGL spends ~90% of a frame drawing, which starves clicks: draw only the frames the picture or measure needs
  if (SOFTWARE && !opt.perf && !opt.roots)
    await page.addInitScript(() => {
      let gfx;
      window.__e2eDraw = 0;
      Object.defineProperty(window, "__gfx", {
        configurable: true,
        get: () => gfx,
        set(v) {
          gfx = v;
          if (v.renderer) v.renderer.compileAsync = undefined;
          const render = v.render.bind(v);
          v.render = (scene, camera, outdoor) => {
            if (window.__e2eDraw > 0) {
              window.__e2eDraw--;
              return render(scene, camera, outdoor);
            }
            if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
            if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
          };
        },
      });
    });
  const query = `${opt.low ? "&lowgfx=1" : ""}${opt.flags ? `&flags=${opt.flags}` : ""}${opt.date ? `&date=${encodeURIComponent(opt.date)}` : ""}`;
  await page.goto(`${base.replace(/\/$/, "")}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  await startNew(page);
  if (!(await skipIntro(page, { synthetic: opt.phone }))) throw new Error("the HUD never came up");

  if (opt.time) {
    const [h, m = 0] = opt.time.split(":").map(Number);
    // the shared world clock only runs online; a frozen build on the local clock is set directly
    const shared = await page.evaluate(() => !!window.__levi.state.clockShared);
    if (shared) {
      if (!(await worldTo(page, h * 60 + m))) throw new Error(`the clock never reached ${opt.time}`);
    } else await page.evaluate((t) => (window.__levi.state.time = t), h * 60 + m);
  }
  if (opt.weather) {
    if (!WEATHER[opt.weather]) throw new Error(`--weather is one of ${Object.keys(WEATHER).join(", ")}`);
    await page.evaluate((f) => (window.__leviWeather.force = f), WEATHER[opt.weather]);
  }

  for (const stop of stops) {
    const line_do = [];
    const target = { x: 0, z: 0 };
    const coords = /^(-?[\d.]+),(-?[\d.]+)$/.exec(stop.where);
    if (coords) [target.x, target.z] = [Number(coords[1]), Number(coords[2])];
    else {
      if (!PLACES[stop.where]) throw new Error(`unknown place "${stop.where}": ${Object.keys(PLACES).join(", ")} or x,z`);
      const p = await page.evaluate(`(${PLACES[stop.where]})(window.__levi)`);
      [target.x, target.z] = Array.isArray(p) ? p : [p.x, p.z];
    }
    const cam = {
      yaw: stop.yaw ?? num(opt.yaw) ?? 0,
      front: stop.front === 1 || (opt.front && stop.front !== 0),
      dist: stop.dist ?? num(opt.dist),
      pitch: stop.pitch ?? num(opt.pitch),
    };
    await page.evaluate(
      ({ x, z, cam }) => {
        const L = window.__levi;
        L.commands.push({ type: "teleport", x, z, yaw: cam.yaw });
      },
      { ...target, cam },
    );
    const arrived = await until(page, ({ x, z }) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, target, 10000);
    if (!arrived) throw new Error(`the player never reached ${stop.where}`);
    await page.evaluate((cam) => {
      const rig = window.__levi.rig;
      rig.yaw = cam.front ? cam.yaw + Math.PI : cam.yaw; // the camera sits behind the rig's yaw, so +PI looks at the avatar's face
      if (cam.pitch !== null) rig.pitch = cam.pitch;
      if (cam.dist !== null) rig.dist = cam.dist;
      rig.autoFollow = false;
      rig.snap();
    }, cam);
    for (const code of opt.do) {
      const wait = /^(wait|frames):(\d+)$/.exec(code);
      if (wait) {
        if (wait[1] === "wait") await page.waitForTimeout(Number(wait[2]));
        else
          await page.evaluate(
            (n) =>
              new Promise((res) => {
                let i = 0;
                const f = () => (++i < n ? requestAnimationFrame(f) : res());
                requestAnimationFrame(f);
              }),
            Number(wait[2]),
          );
        continue;
      }
      const r = await page.evaluate(
        async ([c]) => {
          const L = window.__levi;
          return await new Function("L", `return (${c});`)(L);
        },
        [code],
      );
      if (r !== undefined && r !== null) line_do.push(r);
    }
    await page.evaluate(
      (frames) =>
        new Promise((res) => {
          let n = 0;
          const f = () => (++n < frames ? requestAnimationFrame(f) : res());
          requestAnimationFrame(f);
        }),
      Number(opt.settle),
    );

    const seen = await page.evaluate(() => {
      const { camera, state, rig } = window.__levi;
      const p = state.player;
      return { cam: +Math.hypot(camera.position.x - p.x, camera.position.z - p.z).toFixed(1), rig: +rig.dist.toFixed(1) };
    });
    const line = {
      ...seen,
      ...(line_do.length ? { do: line_do } : {}),
      stop: stop.label,
      x: +target.x.toFixed(1),
      z: +target.z.toFixed(1),
      low: opt.low,
      phone: opt.phone,
    };
    if (opt.shot && opt.freeze) {
      await page.evaluate((cam) => {
        const L = window.__levi;
        if (cam) {
          L.camera.position.set(cam[0], cam[1], cam[2]);
          L.camera.lookAt(cam[3], cam[4], cam[5]);
          L.camera.updateMatrixWorld();
        }
        const indoors = !!L.state.interior;
        window.__e2eDraw = (window.__e2eDraw ?? 0) + 1;
        window.__gfx.render(indoors ? L.interiors.scene : L.scene, L.camera, !indoors);
      }, CAM);
      const file = path.join(outDir, `${opt.shot}${stops.length > 1 ? `-${stop.label}` : ""}.png`);
      await page.screenshot({ path: file, timeout: 30000 * SLACK });
      line.shot = file;
    } else if (opt.shot) {
      await page.evaluate(
        () =>
          new Promise((res) => {
            if (!("__e2eDraw" in window)) return res();
            window.__e2eDraw = 2;
            const t0 = performance.now();
            const f = () => (window.__e2eDraw === 0 || performance.now() - t0 > 120000 ? res() : setTimeout(f, 50));
            f();
          }),
      );
      const file = path.join(outDir, `${opt.shot}${stops.length > 1 ? `-${stop.label}` : ""}.png`);
      await page.screenshot({ path: file, timeout: 30000 * SLACK });
      line.shot = file;
    }
    if (Number(opt.perf) > 0) {
      Object.assign(
        line,
        await page.evaluate(
          (ms) =>
            new Promise((res) => {
              const R = window.__levi.renderer;
              const dt = [],
                calls = [],
                tris = [];
              let last = performance.now();
              const t0 = last;
              const f = () => {
                const now = performance.now();
                dt.push(now - last);
                last = now;
                calls.push(R.info.render.calls);
                tris.push(R.info.render.triangles);
                if (now - t0 < ms) return requestAnimationFrame(f);
                const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
                const r = (v) => +v.toFixed(2);
                res({
                  frames: dt.length,
                  medianMs: r(q(dt, 0.5)),
                  p90Ms: r(q(dt, 0.9)),
                  worstMs: r(Math.max(...dt)),
                  calls: q(calls, 0.5),
                  triangles: q(tris, 0.5),
                  textures: R.info.memory.textures,
                  geometries: R.info.memory.geometries,
                });
              };
              requestAnimationFrame(f);
            }),
          Number(opt.perf) * 1000,
        ),
      );
    }
    if (opt.roots) {
      line.roots = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const { renderer, scene } = window.__levi;
            const roots = [];
            for (const root of scene.children.filter((root) => root.visible)) {
              roots.push({ objects: [root], name: root.name || `${root.type}#${roots.length}` });
              if (root.name === "world") {
                for (const child of root.children.filter((child) => child.visible))
                  roots.push({ objects: [child], name: `world/${child.name || child.type + "#" + roots.length}` });
                const props = root.children.find((child) => child.name === "props");
                if (props) {
                  const names = [...new Set(props.children.map((child) => child.name || child.type))];
                  for (const name of names)
                    roots.push({
                      objects: props.children.filter((child) => (child.name || child.type) === name),
                      name: `world/props/${name}`,
                    });
                }
              }
            }
            const result = [];
            let parents = [];
            const count = () => {
              const r = renderer.info.render;
              return { calls: r.calls, triangles: r.triangles };
            };
            const afterFrames = (n, fn) => {
              const frame = () => (--n > 0 ? requestAnimationFrame(frame) : fn());
              requestAnimationFrame(frame);
            };
            let all = null;
            const next = () => {
              const entry = roots.shift();
              if (!entry) {
                resolve(result);
                return;
              }
              const { objects, name } = entry;
              parents = objects.map((object) => object.parent);
              for (const object of objects) object.removeFromParent();
              afterFrames(2, () => {
                let meshes = 0;
                for (const object of objects)
                  object.traverse((o) => {
                    if (o.isMesh) meshes++;
                  });
                const hidden = count();
                result.push({
                  name,
                  meshes,
                  calls: Math.max(0, all.calls - hidden.calls),
                  triangles: Math.max(0, all.triangles - hidden.triangles),
                });
                for (let i = 0; i < objects.length; i++) parents[i]?.add(objects[i]);
                afterFrames(2, next);
              });
            };
            afterFrames(2, () => {
              all = count();
              result.push({ name: "all", meshes: 0, ...all });
              next();
            });
          }),
      );
    }
    console.log(JSON.stringify(line));
  }
  const errs = realErrors(page);
  if (errs.length) {
    failed = true;
    console.log(JSON.stringify({ errors: errs.slice(0, 5) }));
  }
} catch (e) {
  failed = true;
  console.log(JSON.stringify({ error: String(e.message ?? e) }));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
