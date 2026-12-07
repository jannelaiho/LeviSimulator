// Look script: screenshots and frame measurements at one or more places, in one browser.
//   sh tests/e2e/gate.sh node tests/e2e/look.mjs <base url> <out dir> --at square --shot square --perf 5
// Options are in tests/e2e/README.md ("Looking at the game"). Prints one JSON line per stop; exits 1 on page errors.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, neutralQuery, realErrors, skipIntro, startNew, until, waitTitle, watchErrors, worldTo } from "./lib.mjs";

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
  phone: false,
  roots: false,
};
const WITH_VALUE = new Set(["at", "flags", "weather", "time", "yaw", "dist", "pitch", "shot", "perf", "settle"]);
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z]+)(?:=(.*))?$/.exec(args[i]);
  if (!m) {
    pos.push(args[i]);
    continue;
  }
  const [, k, inline] = m;
  if (!(k in opt)) throw new Error(`unknown option --${k}`);
  if (!WITH_VALUE.has(k)) opt[k] = true;
  else if (k === "at") opt.at.push(inline ?? args[++i]);
  else opt[k] = inline ?? args[++i];
}
const [base, outDir] = pos;
if (!base || !outDir) {
  console.error("usage: node tests/e2e/look.mjs <base url> <out dir> [--at <place|x,z>[@yaw=,dist=,pitch=]]... [--yaw r] [--dist m] [--pitch r]");
  console.error(
    "       [--time HH:MM] [--weather clear|snow|overcast] [--low] [--phone] [--flags=a,b] [--shot name] [--perf seconds] [--settle frames] [--roots]",
  );
  process.exit(2);
}
if (!opt.at.length) opt.at.push("square");
fs.mkdirSync(outDir, { recursive: true });

/** Named places: world data ids and the village square; x = E - 409000, z = 7521000 - N. */
const PLACES = {
  // 8 m off the Christmas tree: standing in its collision pulls the camera in to the player's head
  square: (L) => {
    const [x, z] = L.world.stats?.square ?? L.world.square;
    return [x, z + 8];
  },
  hotel: (L) => L.world.features.spawns.find((s) => s.id === "village"),
  frontslope: (L) => L.world.features.spawns.find((s) => s.id === "frontslope"),
  summit: (L) => L.world.features.spawns.find((s) => s.id === "summit"),
  mainroad: (L) => {
    const r = L.world.features.roads.find((r) => r.id === "r23447651"); // Levintie
    return r.points[r.points.length >> 1];
  },
  liftbottom: (L) => L.world.features.lifts[0].points[0], // Levi Six
};
const WEATHER = { clear: { snow: 0, cloud: 0 }, snow: { snow: 1, cloud: 1 }, overcast: { snow: 0, cloud: 1 } };

/** "square", "square@yaw=1.2,dist=20" or "-1450,-1800@dist=12" -> a stop */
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
const num = (v) => (v === null || v === "" ? null : Number(v));

const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
try {
  const ctx = await browser.newContext(
    opt.phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } },
  );
  const page = watchErrors(await ctx.newPage());
  const query = `${opt.low ? "&lowgfx=1" : ""}${opt.flags ? `&flags=${opt.flags}` : ""}`;
  await page.goto(`${base.replace(/\/$/, "")}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  await startNew(page);
  if (!(await skipIntro(page, { synthetic: opt.phone }))) throw new Error("the HUD never came up");

  if (opt.time) {
    const [h, m = 0] = opt.time.split(":").map(Number);
    if (!(await worldTo(page, h * 60 + m))) throw new Error(`the clock never reached ${opt.time}`);
  }
  if (opt.weather) {
    if (!WEATHER[opt.weather]) throw new Error(`--weather is one of ${Object.keys(WEATHER).join(", ")}`);
    await page.evaluate((f) => (window.__leviWeather.force = f), WEATHER[opt.weather]);
  }

  for (const stop of stops) {
    const target = { x: 0, z: 0 };
    const coords = /^(-?[\d.]+),(-?[\d.]+)$/.exec(stop.where);
    if (coords) [target.x, target.z] = [Number(coords[1]), Number(coords[2])];
    else {
      if (!PLACES[stop.where]) throw new Error(`unknown place "${stop.where}": ${Object.keys(PLACES).join(", ")} or x,z`);
      const p = await page.evaluate(`(${PLACES[stop.where]})(window.__levi)`);
      [target.x, target.z] = Array.isArray(p) ? p : [p.x, p.z];
    }
    const cam = { yaw: stop.yaw ?? num(opt.yaw) ?? 0, dist: stop.dist ?? num(opt.dist), pitch: stop.pitch ?? num(opt.pitch) };
    await page.evaluate(
      ({ x, z, cam }) => {
        const L = window.__levi;
        L.commands.push({ type: "teleport", x, z, yaw: cam.yaw });
      },
      { ...target, cam },
    );
    // the teleport is a queued command: wait until the sim has taken it
    const arrived = await until(page, ({ x, z }) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, target, 10000);
    if (!arrived) throw new Error(`the player never reached ${stop.where}`);
    await page.evaluate((cam) => {
      const rig = window.__levi.rig;
      rig.yaw = cam.yaw;
      if (cam.pitch !== null) rig.pitch = cam.pitch;
      if (cam.dist !== null) rig.dist = cam.dist;
      rig.autoFollow = false;
      rig.snap();
    }, cam);
    // drawn frames with the camera in place: the camera, streaming and fades settle on frames, not on a clock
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
    const line = { ...seen, stop: stop.label, x: +target.x.toFixed(1), z: +target.z.toFixed(1), low: opt.low, phone: opt.phone };
    if (opt.shot) {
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
