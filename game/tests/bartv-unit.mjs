import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs();
const out = await build({
  stdin: { contents: `export { makeLayout } from "./src/interiors/layout.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { makeLayout } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
for (let area = 100; area <= 3000; area += 50) {
  for (const style of ["apres", "pub"]) {
    const l = makeLayout({ id: `t-${area}`, kind: "bar", name: "Testi", area, style });
    const tv = l.props.find((p) => p.t === "tv");
    const toilet = l.rooms.find((r) => r.name === "WC");
    const skis = l.props.find((p) => p.t === "wallSkis" && p.x > 0);
    // the toilet's wall is 0.2 m thick, and a pair of skis 0.8 m wide
    if (tv.z + tv.w / 2 <= toilet.z0 - 0.1 && tv.z - tv.w / 2 >= skis.z + 0.4) continue;
    bad++;
    console.log(`FAIL ${style} bar of ${area} m²: the TV at z ${tv.z} is behind the toilet's wall or the skis`);
  }
}
if (bad) process.exit(1);
console.log("bar tv: ok");
