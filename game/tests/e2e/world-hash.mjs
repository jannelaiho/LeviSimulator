// Proves the finished world did not change: hashes every mesh under the world root (geometry attributes, index, world matrix, instance data, material look) and the ground textures after buildDeferred().
//   node tests/e2e/world-hash.mjs <base url> <out.json>            record one build
//   node tests/e2e/world-hash.mjs <base url A> <base url B>        record both and compare
//   node tests/e2e/world-hash.mjs --diff <a.json> <b.json>        compare two recordings
//   node tests/e2e/world-hash.mjs --engines <base url>            one build in Chromium and in WebKit (Safari's engine)
// The engines round floats differently, so --engines compares each mesh's vertex and instance counts, their mean and spread,
// and only the size of each ground texture: it does not see colours, materials, or how instances are turned and scaled.
// Exit 0 when nothing but the known animated objects differ, 1 otherwise. Add --all to also list those, --ignore <regex> to skip more paths, --style painted|kunta to choose the art style (painted when left out), --tier to set graphics (default low: on high the HD tree models load in the background and rewrite the tree instances, so two loads differ).
// Two builds from one checkout: `vite preview` takes a command lock per project, so serve the second build from another worktree (git worktree add) or with a plain static server (python3 -m http.server) on another port.
// Run it on main twice first when in doubt: the two recordings of one build must match.
import fs from "node:fs";
import { chromium, webkit } from "playwright";
import { STYLES } from "../helpers/doneFor.mjs";
import { GPU_ARGS, neutralQuery } from "./lib.mjs";

const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const flagged = new Set(["--all", "--diff", "--engines"]);
const valued = new Set(["--ignore", "--style", "--tier"]);
const pos = a.filter((x, i) => !flagged.has(x) && !valued.has(x) && !valued.has(a[i - 1]));
const engines = a.includes("--engines");
const style = opt("style", "");
if (pos.length !== (engines ? 1 : 2) || (a.includes("--style") && !STYLES.includes(style))) {
  console.error(
    "usage: node tests/e2e/world-hash.mjs <base url> <out.json> | <base url A> <base url B> | --diff <a.json> <b.json> | --engines <base url>  [--all] [--ignore regex] [--style painted|kunta] [--tier t]",
  );
  process.exit(2);
}
const tier = opt("tier", "low");

// Differs between two loads of the same build: only the near trees and lift carriers in view are picked, lifts and their cabins move with the clock, window people and tree impostors face the camera, the kota fire flickers.
const ANIMATED = [
  /^Mesh:lift-(carrier|drawn)/,
  /^Mesh:trees-(seen|shade)/,
  /^Mesh:chair-bubbles/,
  /^Mesh:venue-window-people/,
  /^Mesh:trees-impostor/,
  /^Mesh:xc-kota-fire/,
  /^Points:snowfall/,
];
const extraRe = opt("ignore", "") ? new RegExp(opt("ignore", "")) : null;
const isAnimated = (p) => extraRe?.test(p) || ANIMATED.some((r) => r.test(p.split("/").pop().replace(/#\d+$/, "")));

// A drawn frame picks trees and details by distance, so two loads of one build would differ.
function stopBeforeFirstFrame() {
  const info = console.info;
  console.info = (...args) => {
    if (args[0] === "[world] loaded") window.requestAnimationFrame = () => 0;
    info(...args);
  };
}

// metres
const TOLERANCE = 0.05;

async function record(base, tag, engine = chromium) {
  const browser = await engine.launch(engine === chromium ? { args: GPU_ARGS, channel: "chromium" } : {});
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript((t) => localStorage.setItem("levisim.gfx", t), tier);
    if (style) await ctx.addInitScript((s) => localStorage.setItem("levisim.gfx.style", s), style);
    await ctx.addInitScript(stopBeforeFirstFrame);
    const page = await ctx.newPage();
    page.setDefaultTimeout(180000);
    await page.goto(`${base.replace(/\/$/, "")}/?debug${neutralQuery("")}`);
    await page.waitForFunction(() => window.__levi?.world);
    // A style that fails to load leaves a plain world, which two builds would share and pass.
    const shown = await page.evaluate(() => document.documentElement.dataset.art);
    if (style && shown !== style) throw new Error(`${tag}: asked for the ${style} style, the page shows ${shown ?? "a plain look"}`);
    const result = await page.evaluate((loose) => {
      const world = window.__levi.world;
      world.buildDeferred();
      const prime = (h, x) => Math.imul(h ^ x, 16777619) >>> 0;
      const hashArray = (arr, h = 2166136261) => {
        const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength >> 2);
        for (let i = 0; i < u.length; i++) h = prime(h, u[i]);
        for (let i = u.length << 2; i < arr.byteLength; i++) h = prime(h, new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)[i]);
        return h;
      };
      const hashNums = (nums, h = 2166136261) => nums.reduce((acc, n) => hashArray(new Float64Array([n]), acc), h);
      const attrData = (at) => at.array ?? at.data?.array;
      const hashGeometry = (g, h) => {
        for (const k of Object.keys(g.attributes).sort()) {
          const at = g.attributes[k];
          const arr = attrData(at);
          h = hashArray(arr, prime(h, k.length));
          h = hashNums([at.itemSize, at.normalized ? 1 : 0, at.count], h);
        }
        if (g.index) h = hashArray(g.index.array, h);
        return hashNums([g.drawRange.start, Math.min(g.drawRange.count, 1e9), ...g.groups.flatMap((x) => [x.start, x.count, x.materialIndex])], h);
      };
      const hashMaterial = (m, h) => {
        h = hashNums(
          [
            m.type.length,
            m.transparent ? 1 : 0,
            m.opacity,
            m.side,
            m.depthWrite ? 1 : 0,
            m.color?.getHex() ?? -1,
            m.emissive?.getHex() ?? -1,
            m.roughness ?? -1,
            m.metalness ?? -1,
            m.map?.image?.width ?? -1,
            m.map?.image?.height ?? -1,
          ],
          h,
        );
        return hashNums([...(m.type + (m.name ?? "")).split("").map((c) => c.charCodeAt(0))], h);
      };
      const middle = (count, at) => {
        const sum = [0, 0, 0],
          squares = [0, 0, 0];
        for (let i = 0; i < count; i++) {
          const p = at(i);
          for (let k = 0; k < 3; k++) {
            sum[k] += p[k];
            squares[k] += p[k] * p[k];
          }
        }
        const n = Math.max(1, count);
        const mean = sum.map((v) => v / n);
        return { mean, spread: squares.map((v, k) => Math.sqrt(Math.max(0, v / n - mean[k] * mean[k]))) };
      };
      const measureObject = (o) => {
        const m = o.matrixWorld.elements;
        const position = o.geometry?.attributes.position;
        const vertices = middle(position?.count ?? 0, (i) => [position.getX(i), position.getY(i), position.getZ(i)]);
        const instances = o.isInstancedMesh ? o.count : 0;
        const inst = o.instanceMatrix?.array;
        return {
          counts: [position?.count ?? 0, o.geometry?.index?.count ?? 0, instances],
          at: [
            ...[0, 1, 2].map((k) => m[k] * vertices.mean[0] + m[4 + k] * vertices.mean[1] + m[8 + k] * vertices.mean[2] + m[12 + k]),
            ...vertices.spread,
            ...Object.values(middle(instances, (i) => [inst[i * 16 + 12], inst[i * 16 + 13], inst[i * 16 + 14]])).flat(),
          ],
        };
      };
      const hashObject = (o) => {
        o.updateWorldMatrix(true, false);
        if (loose) return measureObject(o);
        let h = hashArray(new Float32Array(o.matrixWorld.elements));
        h = hashNums([o.visible ? 1 : 0, o.renderOrder, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.layers.mask], h);
        if (o.geometry) h = hashGeometry(o.geometry, h);
        for (const m of [o.material].flat()) if (m) h = hashMaterial(m, h);
        if (o.isInstancedMesh) {
          h = hashNums([o.count], h);
          h = hashArray(o.instanceMatrix.array, h);
          if (o.instanceColor) h = hashArray(o.instanceColor.array, h);
        }
        return h.toString(16);
      };
      const objects = {};
      const walk = (o, path) => {
        const seen = new Map();
        for (const c of o.children) {
          const base = `${c.type}:${c.name}`;
          const n = seen.get(base) ?? 0;
          seen.set(base, n + 1);
          const p = `${path}/${base}#${n}`;
          if (c.geometry || c.isInstancedMesh) objects[p] = hashObject(c);
          walk(c, p);
        }
      };
      walk(world.root, "world");
      const textures = {};
      const tex = (name, t) => {
        if (!t?.image) return;
        const img = t.image;
        if (loose) textures[name] = `${img.width}x${img.height}`;
        else if (img.data) textures[name] = hashArray(img.data).toString(16);
        else if (img.getContext || img instanceof HTMLCanvasElement) {
          const c = img.getContext("2d");
          if (c) textures[name] = hashArray(new Uint8Array(c.getImageData(0, 0, img.width, img.height).data.buffer)).toString(16);
        } else if (img.width) textures[name] = `${img.width}x${img.height}`;
      };
      tex("ground.heightTex", world.ground.heightTex);
      tex("ground.detailTex", world.ground.detailTex);
      for (const [name, u] of Object.entries(world.ground.uniforms)) if (u.value?.isTexture) tex(`ground.${name}`, u.value);
      world.root.traverse((o) => {
        for (const m of [o.material].flat()) if (m?.map && (o.name === "terrain" || /terrain|ground/i.test(o.name))) tex(`${o.name}.map`, m.map);
      });
      return { objects, textures };
    }, engines);
    console.log(`${tag}: ${Object.keys(result.objects).length} objects, ${Object.keys(result.textures).length} ground textures`);
    return result;
  } finally {
    await browser.close();
  }
}

function same(p, q) {
  if (typeof p !== "object") return p === q;
  return p.counts.every((v, i) => v === q.counts[i]) && p.at.every((v, i) => Math.abs(v - q.at[i]) <= TOLERANCE);
}

function compare(x, y) {
  const lines = [];
  let ignored = 0;
  for (const [what, ma, mb] of [
    ["object", x.objects, y.objects],
    ["texture", x.textures, y.textures],
  ]) {
    for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) {
      const kind = !(k in mb) ? "removed" : !(k in ma) ? "added" : !same(ma[k], mb[k]) ? "changed" : "";
      if (!kind) continue;
      if (isAnimated(k)) {
        ignored++;
        if (a.includes("--all")) lines.push(`  (animated) ${what} ${kind}: ${k}`);
        continue;
      }
      const detail = kind === "changed" && typeof ma[k] === "object" ? ` ${JSON.stringify(ma[k])} -> ${JSON.stringify(mb[k])}` : "";
      lines.push(`${what} ${kind}: ${k}${detail}`);
    }
  }
  return { lines, ignored };
}

let ra;
let rb;
if (engines) {
  ra = await record(pos[0], "chromium");
  rb = await record(pos[0], "webkit", webkit);
} else if (a.includes("--diff")) {
  [ra, rb] = pos.map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
} else if (pos[1].endsWith(".json")) {
  ra = await record(pos[0], "world");
  fs.writeFileSync(pos[1], JSON.stringify(ra));
  console.log(`wrote ${pos[1]}`);
  process.exit(0);
} else {
  ra = await record(pos[0], "A");
  rb = await record(pos[1], "B");
}
const { lines, ignored } = compare(ra, rb);
for (const l of lines) console.log(l);
const real = lines.filter((l) => !l.startsWith("  (animated)"));
console.log(
  real.length
    ? `\nWORLD DIFFERS: ${real.length} differences (${ignored} animated ones ignored)`
    : `\nWORLD UNCHANGED${engines ? " in counts and positions" : ""} (${ignored} animated differences ignored)`,
);
process.exit(real.length ? 1 : 0);
