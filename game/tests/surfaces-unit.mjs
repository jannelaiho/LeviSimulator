import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { surfaceOf, surfaceAttributes, surfacePixels, surfaceMaterial, TILE, LOG_COURSE, UV_RANGE } from "./src/interiors/surfaces.ts";
export { buildInterior } from "./src/interiors/build.ts";
export { makeLayout } from "./src/interiors/layout.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const wood = ["#6a3f22", "#3b2414", "#7a5230", "#5e3d24", "#d8a868", "#c8945a", "#8a6a4a"];
ok(
  wood.every((c) => M.surfaceOf(c, 1) === "wood"),
  "counter, table, floor and sauna browns get wood grain",
);
const other = ["#b8bcc0", "#d8b040", "#c9a23a", "#7a1a2a", "#6b2f2a", "#4a7a9a", "#f4f4f4", "#141418", "#ff7a1a"];
ok(
  other.every((c) => M.surfaceOf(c, 1) === "none"),
  "steel, brass, leather, lockers, porcelain and orange plastic do not",
);
ok(M.surfaceOf("#6a3f22", 0.1) === "none", "a small brown thing stays plain");

const box = new THREE.BoxGeometry(1, 1, 1);
const span = (attr, item, face) => {
  const v = [0, 1, 2, 3].map((i) => attr.getComponent(face * 4 + i, item) * M.UV_RANGE);
  return Math.max(...v) - Math.min(...v);
};
const near = (a, b) => Math.abs(a - b) < 0.002;
const TOP = 2;
const FRONT = 4;
{
  const { grain, surf } = M.surfaceAttributes(box, [2.4, 0.04, 0.22], [0, 0, 0], "#6a3f22", {});
  ok(near(span(grain, 0, TOP), 2.4 / M.TILE.wood[0]) && near(span(grain, 1, TOP), 0.22 / M.TILE.wood[1]), "grain runs along a board's length");
  ok(surf.getX(0) > 0 && surf.getY(0) + surf.getZ(0) + surf.getW(0) === 0, "a board reads only the pine channel");
}
{
  const wall = { surface: "log", grain: 0 };
  const { grain } = M.surfaceAttributes(box, [1, 2.7, 0.12], [40, 1.35, 0], "#a06a3a", wall);
  const pos = box.getAttribute("position");
  const courses = [0, 1, 2, 3].map((i) => {
    const y = pos.getY(FRONT * 4 + i) * 2.7 + 1.35;
    return grain.getY(FRONT * 4 + i) * M.UV_RANGE * 4 - y / M.LOG_COURSE;
  });
  ok(
    courses.every((c) => Math.abs(c - Math.round(c)) < 0.01),
    "logs line up with the grooves whatever the wall's shape",
  );
}

{
  const px = M.surfacePixels(64);
  const mean = [0, 0, 0, 0];
  for (let i = 0; i < px.length; i++) mean[i & 3] += px[i] / (px.length / 4) / 255;
  ok(
    mean.every((m) => Math.abs(m - 0.5) < 0.02),
    `every surface averages mid-grey, so rooms keep their brightness (${mean.map((m) => m.toFixed(3))})`,
  );
}

{
  const m = M.surfaceMaterial();
  const lib = THREE.ShaderLib.lambert;
  const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  m.onBeforeCompile(sh);
  ok(
    ["attribute vec4 aGrain", "vSurf = aSurf"].every((t) => sh.vertexShader.includes(t)) &&
      ["uniform sampler2D uSurfaces", "float relief", "lampSheen +="].every((t) => sh.fragmentShader.includes(t)),
    "every shader patch still finds its place in three's shader",
  );
}

{
  const { venues } = JSON.parse(readFileSync(ROOT + "public/world/features.json", "utf8"));
  const seen = new Set();
  for (const v of venues) {
    if (seen.has(v.kind)) continue;
    seen.add(v.kind);
    const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: v.area ?? 200 });
    const built = M.buildInterior(lay);
    const solid = [];
    built.root.traverse((o) => o.name === "interior-solid" && solid.push(o.geometry));
    const whole = solid.every((g) => {
      const n = g.getAttribute("position").count;
      return g.getAttribute("aGrain")?.count === n && g.getAttribute("aSurf")?.count === n;
    });
    const used = [0, 1, 2, 3].filter((k) => solid.some((g) => g.getAttribute("aSurf").array.some((s, i) => (i & 3) === k && s > 0)));
    ok(solid.length > 0 && whole && used.length > 0, `${v.kind}: every solid mesh carries its surfaces (${used})`);
    built.dispose();
  }
}

process.exit(bad ? 1 : 0);
