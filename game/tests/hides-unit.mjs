import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { drawHide } from "./src/interiors/hides.ts";
`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { THREE, drawHide } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

const ARM_INSIDE = 0.21;
const SEAT_TOP = 0.03;
let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};

for (const on of ["chair", "bench"])
  for (const which of [0, 1, 2]) {
    const layers = [];
    drawHide({ geo: (g) => layers.push(g) }, which, on);
    const triangles = layers.reduce((n, g) => n + g.getIndex().count / 3, 0);
    ok(triangles <= 300, `${on} hide ${which} stays light: a restaurant has thirty (${triangles} triangles)`);
    layers.forEach((g, layer) => {
      const name = `${on} hide ${which}, layer ${layer}`;
      const index = g.getIndex().array;
      const pos = g.getAttribute("position");
      const edges = new Set();
      let volume = 0;
      const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
      for (let i = 0; i < index.length; i += 3) {
        const [i0, i1, i2] = index.slice(i, i + 3);
        for (const [from, to] of [
          [i0, i1],
          [i1, i2],
          [i2, i0],
        ])
          edges.add(`${from}>${to}`);
        a.fromBufferAttribute(pos, i0);
        b.fromBufferAttribute(pos, i1);
        c.fromBufferAttribute(pos, i2);
        volume += a.dot(b.cross(c)) / 6;
      }
      ok(edges.size === index.length, `${name} has no side turned the wrong way`);
      if (layer === 0) {
        const shut = [...edges].every((e) => edges.has(e.split(">").reverse().join(">")));
        ok(shut, `${name} has no holes`);
      }
      ok(volume > 0, `${name} faces outwards`);
      let clear = true;
      let above = true;
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const onSeat = y > 0 && y < 0.2 && z > -0.2 && z < 0.18;
        if (onSeat && Math.abs(x) > ARM_INSIDE) clear = false;
        if (onSeat && y < SEAT_TOP) above = false;
      }
      if (on === "chair") ok(clear, `${name} lies between the arms of an armchair`);
      ok(above, `${name} lies on the seat, not in it`);
    });
  }
process.exit(bad ? 1 : 0);
