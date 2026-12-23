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
const sled = M.vehicleShape("snowmobile", 1, true).parts;
const lowSled = M.parkedParts(sled, true);
const reach = (parts) => {
  const all = parts.flatMap((p) => {
    const at = p.geo.getAttribute("position");
    return Array.from({ length: at.count }, (_, i) => [at.getX(i), at.getY(i), at.getZ(i)]);
  });
  return [0, 1, 2].map((k) => [Math.min(...all.map((v) => v[k])), Math.max(...all.map((v) => v[k]))]);
};
check(triangles(lowSled) <= 600, `snowmobile: low parked geometry stays under 600 triangles (${triangles(lowSled)})`);
for (const [side, tag] of [
  ["left", "ski-1"],
  ["right", "ski1"],
]) {
  const ski = lowSled.filter((p) => p.tag === tag);
  const [, [bottom, top], [tip, tail]] = ski.length ? reach(ski) : [[], [], []];
  check(bottom < 0.01 && top > 0.4 && tail - tip > 1.1, `snowmobile: low keeps the ${side} ski and the leg up to the hood`);
}
const across = (parts, role) => {
  const found = parts.filter((p) => p.role === role && !p.tag && triangles([p]) === 12);
  return found.length ? reach(found)[0] : [0, 0];
};
for (const [level, parts] of [
  ["low", lowSled],
  ["high", M.parkedParts(sled, false)],
]) {
  const [panels, boards] = [across(parts, "paint"), across(parts, "steel")];
  check(panels[0] < -0.4 && panels[1] > 0.4, `snowmobile: ${level} keeps the side panels`);
  check(boards[0] < -0.4 && boards[1] > 0.4, `snowmobile: ${level} keeps the running boards`);
}
check(lowSled.filter((p) => p.role === "seat").length === 1, "snowmobile: low keeps the seat");
check(
  lowSled.some((p) => p.role === "rubber"),
  "snowmobile: low keeps the track",
);
const bar = lowSled.filter((p) => p.tag === "bar");
check(bar.length > 0 && reach(bar)[0][1] - reach(bar)[0][0] > 0.7 && reach(bar)[1][0] < 0.9, "snowmobile: low keeps the handlebars and what holds them");
for (const [level, parts] of [
  ["low", lowSled],
  ["high", M.parkedParts(sled, false)],
])
  for (const [from, way] of [
    ["ahead", ({ n }) => n[2] < 0],
    ["the seat", ({ n }) => n[2] > 0],
  ])
    check(onlyFaces(parts, "glass", way) === 1, `snowmobile: ${level} shows the windscreen from ${from}`);
check(worst <= 1400, `simplified parked vehicles stay under 1400 triangles (worst ${worst})`);
const saved = Math.round((fullTriangles - parkedTriangles) / variants.length);
check(saved >= 200, `parked filtering saves at least 200 triangles per vehicle (average ${saved})`);
console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
