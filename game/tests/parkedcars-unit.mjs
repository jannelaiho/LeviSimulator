import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { N_CAR_VARIANTS, parkedParts, placedWheelParts, vehicleShape } from "./src/drive/vehicleLook.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let failed = 0;
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
  if (!ok) failed++;
}
function triangles(parts) {
  return parts.reduce((n, p) => n + (p.geo.index?.count ?? p.geo.getAttribute("position").count) / 3, 0);
}

/** The middle of each triangle and the way it faces. */
function faces(p) {
  const at = p.geo.getAttribute("position");
  const v = (i) => [at.getX(i), at.getY(i), at.getZ(i)];
  return Array.from({ length: at.count / 3 }, (_, t) => {
    const [a, b, c] = [v(3 * t), v(3 * t + 1), v(3 * t + 2)];
    const [e, f] = [b.map((q, k) => q - a[k]), c.map((q, k) => q - a[k])];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const size = Math.hypot(...n);
    return { mid: a.map((q, k) => (q + b[k] + c[k]) / 3), n: n.map((q) => q / size) };
  });
}
const onlyFaces = (parts, role, way) => {
  const all = parts.filter((p) => p.role === role).map(faces);
  return all.filter((f) => f.length && f.every(way)).length;
};

const variants = ["van", "pickup"].map((kind) => [kind, 1]);
for (let v = 0; v < M.N_CAR_VARIANTS; v++) variants.push(["car", v]);
let worst = 0,
  fullTriangles = 0,
  parkedTriangles = 0;
for (const [kind, variant] of variants) {
  const shape = M.vehicleShape(kind, variant, true);
  const parts = [...shape.parts, ...M.placedWheelParts(shape, 0)];
  const kept = M.parkedParts(parts, false);
  const low = M.parkedParts(parts, true);
  const tris = triangles(kept);
  fullTriangles += triangles(parts);
  parkedTriangles += tris;
  worst = Math.max(worst, tris);
  check(kept.some((p) => p.tag === "body") && kept.some((p) => p.tag === "cabin"), `${kind} ${variant}: body and cabin remain`);
  const tyres = kept.filter((p) => p.role === "tyre").length;
  const rims = kept.filter((p) => p.role === "rim").length;
  const expectedTyres = parts.filter((p) => p.role === "tyre").length;
  const expectedRims = parts.filter((p) => p.role === "rim").length;
  check(tyres === expectedTyres && rims === expectedRims, `${kind} ${variant}: all tyres and rims remain`);
  check(triangles(low) <= 680, `${kind} ${variant}: low parked geometry stays under 680 triangles`);
  const windows = {
    windscreen: ({ mid, n }) => mid[2] < 0 && n[2] < -0.3 && n[1] > 0.1,
    left: ({ mid, n }) => mid[0] < 0 && n[0] < -0.9,
    right: ({ mid, n }) => mid[0] > 0 && n[0] > 0.9,
  };
  if (kind !== "van") windows.rear = ({ mid, n }) => mid[2] > 0 && n[2] > 0.3;
  for (const [where, way] of Object.entries(windows))
    check(onlyFaces(low, "tint", way) >= 1, `${kind} ${variant}: low keeps the window (${where}), its outer face only`);
  check(onlyFaces(low, "head", ({ mid, n }) => mid[2] < 0 && n[2] < -0.9) === 2, `${kind} ${variant}: low keeps two headlights that face forward`);
  check(onlyFaces(low, "tail", ({ mid, n }) => mid[2] > 0 && n[2] > 0.9) === 2, `${kind} ${variant}: low keeps two tail lights that face back`);
  check(onlyFaces(low, "rim", ({ mid, n }) => mid[0] * n[0] > 0) === 4, `${kind} ${variant}: low keeps the outer side of every hub`);
  const lowTyres = low.filter((p) => p.role === "tyre");
  check(
    lowTyres.length === expectedTyres && triangles(lowTyres) === triangles(parts.filter((p) => p.role === "tyre")),
    `${kind} ${variant}: low keeps every tyre whole, as the far ones show their inner side`,
  );
  for (const role of ["plate", "plateBlue", "plateText", "head", "tail", "amber", "white"]) {
    check(kept.filter((p) => p.role === role).length === parts.filter((p) => p.role === role).length, `${kind} ${variant}: every ${role} part remains`);
  }
}
check(worst <= 1400, `simplified parked vehicles stay under 1400 triangles (worst ${worst})`);
const saved = Math.round((fullTriangles - parkedTriangles) / variants.length);
check(saved >= 200, `parked filtering saves at least 200 triangles per vehicle (average ${saved})`);
console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
