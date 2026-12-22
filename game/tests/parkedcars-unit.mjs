import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { keepParkedPart, N_CAR_VARIANTS, placedWheelParts, vehicleShape } from "./src/drive/vehicleLook.ts";`,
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

const variants = ["van", "pickup"].map((kind) => [kind, 1]);
for (let v = 0; v < M.N_CAR_VARIANTS; v++) variants.push(["car", v]);
let worst = 0,
  fullTriangles = 0,
  parkedTriangles = 0;
for (const [kind, variant] of variants) {
  const shape = M.vehicleShape(kind, variant, true);
  const parts = [...shape.parts, ...M.placedWheelParts(shape, 0)];
  const kept = parts.filter((p) => M.keepParkedPart(p, false));
  const low = parts.filter((p) => M.keepParkedPart(p, true));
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
  check(triangles(low) <= 650, `${kind} ${variant}: low parked geometry stays under 650 triangles`);
  for (const role of ["plate", "plateBlue", "plateText", "head", "tail", "amber", "white"]) {
    check(kept.filter((p) => p.role === role).length === parts.filter((p) => p.role === role).length, `${kind} ${variant}: every ${role} part remains`);
  }
}
check(worst <= 1400, `simplified parked vehicles stay under 1400 triangles (worst ${worst})`);
const saved = Math.round((fullTriangles - parkedTriangles) / variants.length);
check(saved >= 200, `parked filtering saves at least 200 triangles per vehicle (average ${saved})`);
console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
