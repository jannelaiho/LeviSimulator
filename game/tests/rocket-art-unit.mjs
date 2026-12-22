import { buildArt } from "./helpers/art.mjs";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const load = async (style) => {
  const use = style
    ? `import { useArtStyle } from "./src/art/hooks.ts"; import look from "./src/art/${style}/index.ts"; useArtStyle({ ...look, setup: undefined });`
    : "";
  const out = await buildArt({
    contents: `import "./use"; export * as THREE from "three"; export { FireworksShow } from "./src/season/fireworks.ts";`,
    loader: { ".bin": "dataurl" },
    define: { "import.meta.env.DEV": "false" },
    plugins: [
      {
        name: "use",
        setup(b) {
          b.onResolve({ filter: /^\.\/use$/ }, () => ({ path: "use", namespace: "use" }));
          b.onLoad({ filter: /.*/, namespace: "use" }, () => ({ contents: use, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" }));
        },
      },
    ],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};

/** Strength of the strobe's stars in every frame of the part of their life in which nothing should change it. */
function strobe({ FireworksShow, THREE }) {
  const show = new FireworksShow(() => 0, false);
  const camera = new THREE.PerspectiveCamera();
  show.launch({ t: 0, x: 0, z: -300, kind: "strobe", size: 1, seed: 16 }, 0, camera.position);
  while (!show.log.length) show.update(1 / 60, camera, 720);
  for (let i = 0; i < 30; i++) show.update(1 / 60, camera, 720);
  const { aCol, aSize } = show.group.children[1].geometry.attributes;
  const seen = [];
  for (let f = 0; f < 30; f++) {
    show.update(1 / 60, camera, 720);
    for (let i = 0; i < show.live; i++) if (aSize.array[i] === 2.5) seen.push(Math.max(...aCol.array.slice(i * 3, i * 3 + 3)));
  }
  return { show, least: Math.min(...seen), most: Math.max(...seen), stars: seen.length };
}

const compiled = (line) => {
  const sh = { uniforms: {}, vertexShader: "", fragmentShader: "void main() {\n#include <opaque_fragment>\n}" };
  line.onBeforeCompile(sh, null);
  return sh.fragmentShader;
};
const parts = ({ show }) => show.group.children.map((o) => o.material);

const plain = await load("");
const today = strobe(plain);
ok(today.stars > 0 && today.most > today.least * 10, "today's strobe still flickers");
const [line, points] = parts(today);
ok(line.blending === plain.THREE.AdditiveBlending && !line.onBeforeCompile.toString().includes("strong"), "today's streaks stay");
ok(points.blending === plain.THREE.AdditiveBlending && points.fragmentShader.includes("exp(-d * d * 4.0)"), "today's sparks stay");

const styles = await Promise.all(["manga", "anime", "painted", "kunta"].map(async (style) => [style, await load(style)]));
for (const [style, game] of styles) {
  const steady = strobe(game);
  ok(steady.stars > 0 && steady.most < steady.least * 1.01, `${style}: a burst does not blink`);
  const [streak, spark] = parts(steady);
  ok(steady.show.group.children.length === 2, `${style}: no extra draws`);
  ok(/aSize > 20\.0 \? 0\.0/.test(spark.vertexShader), `${style}: the white flash of a burst is left out`);
  ok(!spark.fragmentShader.includes("exp(-d"), `${style}: sparks have no soft glow`);
  ok(compiled(streak).includes("if ( strong < 0.8 ) discard;"), `${style}: streaks are drawn in the style`);
}

console.log(bad ? `rocket-art: ${bad} failed` : "rocket-art: ok");
process.exit(bad ? 1 : 0);
