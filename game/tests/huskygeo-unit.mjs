import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { huskyGeo, HUSKY_TORSO, loft, DOG_LEG } from "../places/levi/content/tours/models.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
import { writeFileSync, mkdirSync } from "node:fs";
mkdirSync(new URL("../node_modules/.cache/", import.meta.url), { recursive: true });
const f = new URL("../node_modules/.cache/huskygeo-bundle.mjs", import.meta.url);
writeFileSync(f, out.outputFiles[0].text);
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const M = await import(f.href);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const g = M.huskyGeo();
const p = g.getAttribute("position");
const n = g.getAttribute("normal");
const tris = g.index.count / 3;
ok(tris <= 948, `husky stays under the old triangle count (948) (${tris})`);
ok(p.array.every(Number.isFinite) && n.array.every(Number.isFinite), "positions and normals are finite");
g.computeBoundingBox();
const b = g.boundingBox;
for (const z of [M.DOG_LEG.zf, M.DOG_LEG.zh]) {
  const r = M.HUSKY_TORSO.find((_, i) => M.HUSKY_TORSO[i + 1] && z <= M.HUSKY_TORSO[i][0] && z >= M.HUSKY_TORSO[i + 1][0]);
  const n2 = M.HUSKY_TORSO[M.HUSKY_TORSO.indexOf(r) + 1];
  const k = (r[0] - z) / (r[0] - n2[0]);
  const belly = r[1] - r[3] + k * (n2[1] - n2[3] - (r[1] - r[3]));
  ok(belly <= M.DOG_LEG.y + 0.005 && belly > M.DOG_LEG.y - 0.05, `belly meets the leg top at z ${z} (${belly.toFixed(3)} vs ${M.DOG_LEG.y})`);
}
ok(b.min.y > 0.3 && b.max.y < 0.85, `body sits above the leg tops and under the ears (${b.min.y.toFixed(2)}..${b.max.y.toFixed(2)})`);
ok(b.max.z < 0.5 && b.min.z > -0.6, "nose and tail stay near the old extents");
ok(Math.abs(b.min.x + b.max.x) < 1e-3 && b.max.x < 0.17, "symmetric and no wider than the leg stance");

const body = M.loft(M.HUSKY_TORSO, 10, -Math.PI, Math.PI - 0.01);
const bp = body.getAttribute("position");
const bi = body.index;
let inverted = 0;
for (let i = 0; i < bi.count; i += 3) {
  const [A, B, C] = [0, 1, 2].map((k) => [bp.getX(bi.getX(i + k)), bp.getY(bi.getX(i + k)), bp.getZ(bi.getX(i + k))]);
  const e1 = B.map((v, k) => v - A[k]),
    e2 = C.map((v, k) => v - A[k]);
  const cx = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const ring = M.HUSKY_TORSO.reduce((m, r) => (Math.abs(r[0] - A[2]) < Math.abs(m[0] - A[2]) ? r : m));
  if (cx[0] * A[0] + cx[1] * (A[1] - ring[1]) < 0) inverted++;
}
ok(inverted === 0, `torso triangles wind outward (${inverted} inverted)`);
process.exit(bad ? 1 : 0);
