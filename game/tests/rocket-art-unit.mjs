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

const untilBurst = (show, frame) => {
  for (let i = 0; i < 600 && !show.log.length; i++) frame();
  if (!show.log.length) throw new Error("the rocket never burst");
};

/** Strength of the strobe's stars in every frame of the part of their life in which nothing should change it. */
function strobe({ FireworksShow, THREE }) {
  const show = new FireworksShow(() => 0, false);
  const camera = new THREE.PerspectiveCamera();
  show.launch({ t: 0, x: 0, z: -300, kind: "strobe", size: 1, seed: 16 }, 0, camera.position);
  untilBurst(show, () => show.update(1 / 60, camera, 720));
  for (let i = 0; i < 30; i++) show.update(1 / 60, camera, 720);
  const { aCol, aSize } = show.group.children[1].geometry.attributes;
  const seen = [];
  for (let f = 0; f < 30; f++) {
    show.update(1 / 60, camera, 720);
    for (let i = 0; i < show.live; i++) if (aSize.array[i] === 2.5) seen.push(Math.max(...aCol.array.slice(i * 3, i * 3 + 3)));
  }
  return { show, least: Math.min(...seen), most: Math.max(...seen), stars: seen.length };
}

/** The longest stroke must start at the burst while it is young, and hang down when it is old. */
function trails({ FireworksShow, THREE }) {
  const show = new FireworksShow(() => 0, false);
  const camera = new THREE.PerspectiveCamera();
  show.launch({ t: 0, x: 0, z: -300, kind: "willow", size: 1, seed: 11 }, 0, camera.position);
  untilBurst(show, () => show.update(1 / 60, camera, 720));
  const { x, y, z } = show.log[0];
  const { position, aTrail, aSize } = show.group.children[1].geometry.attributes;
  const stars = () => Array.from({ length: show.live }, (_, i) => i).filter((i) => aSize.array[i] === 2.5);
  const at = (a, i) => new THREE.Vector3().fromArray(a.array, i * 3);
  show.update(1 / 60, camera, 720);
  const past = stars().every((i) => at(aTrail, i).length() <= at(position, i).distanceTo(new THREE.Vector3(x, y, z)) + 0.5);
  for (let i = 0; i < 180; i++) show.update(1 / 60, camera, 720);
  return { past, droop: stars().length > 0 && stars().every((i) => aTrail.array[i * 3 + 1] < 0) };
}

/** A rocket that goes up while the player is indoors is there when they step out, and an empty sky leaves no light behind. */
function indoors({ FireworksShow, THREE }) {
  const show = new FireworksShow(() => 0, true);
  const camera = new THREE.PerspectiveCamera();
  const sparks = show.group.children[1];
  const run = (seconds, seen) => {
    for (let i = 0; i < seconds * 60; i++) show.update(1 / 60, camera, 720, seen);
  };
  const launch = () => show.launch({ t: 0, x: 0, z: -300, kind: "peony", size: 1, seed: 16 }, 0, camera.position);
  run(1, true);
  launch();
  untilBurst(show, () => run(1 / 60, false));
  run(0.5, false);
  const drawnIndoors = sparks.geometry.drawRange.count;
  run(1 / 60, true);
  const steppedOut = { visible: sparks.visible, drawn: sparks.geometry.drawRange.count, live: show.live };
  run(20, true);
  const dark = !sparks.visible && show.flash.r + show.flash.g + show.flash.b === 0 && show.lights.every((l) => l.intensity === 0);
  launch();
  run(1, true);
  const again = sparks.visible;
  run(20, false);
  run(1 / 60, true);
  return { drawnIndoors, steppedOut, dark, again, over: !sparks.visible };
}

/** A willow hangs in the sky long after its glow has gone. */
function willowSeen({ FireworksShow, THREE }) {
  const show = new FireworksShow(() => 0, true);
  const camera = new THREE.PerspectiveCamera();
  show.launch({ t: 0, x: 0, z: -300, kind: "willow", size: 1, seed: 11 }, 0, camera.position);
  let late = 0;
  for (let i = 0; i < 1200; i++) {
    const before = show.live;
    show.update(1 / 60, camera, 720);
    if (show.live && !show.group.children[1].visible) return { late: 0 };
    if (before && show.flash.r === 0 && show.lights.every((l) => l.intensity === 0)) late++;
  }
  return { late, left: show.live };
}

const parts = ({ show }) => show.group.children.map((o) => o.material);

const plain = await load("");
const today = strobe(plain);
ok(today.stars > 0 && today.most > today.least * 10, "today's strobe still flickers");
const [line, points] = parts(today);
ok(line.blending === plain.THREE.AdditiveBlending && !line.onBeforeCompile.toString().includes("strong"), "today's streaks stay");
ok(points.blending === plain.THREE.AdditiveBlending && points.fragmentShader.includes("exp(-d * d * 4.0)"), "today's sparks stay");

const { drawnIndoors, steppedOut, dark, again, over } = indoors(plain);
ok(!Number.isFinite(drawnIndoors) || drawnIndoors === 0, "nothing is written for the picture indoors");
ok(steppedOut.visible && steppedOut.live > 0 && steppedOut.drawn === steppedOut.live, "stepping out shows the burst that began indoors");
ok(dark, "an empty sky is dark");
ok(again, "a rocket after a rest is seen");
ok(over, "a show that ended while the player was indoors is gone when they step out");
const willow = willowSeen(plain);
ok(willow.late > 0 && willow.left === 0, "a willow falls to its last spark after its glow has gone");

const styles = await Promise.all(["painted", "kunta"].map(async (style) => [style, await load(style)]));
for (const [style, game] of styles) {
  const steady = strobe(game);
  ok(steady.stars > 0 && steady.most < steady.least * 1.01, `${style}: a burst does not blink`);
  const [streak, spark] = parts(steady);
  const { past, droop } = trails(game);
  ok(past, `${style}: a stroke does not begin behind the middle of the burst`);
  ok(droop, `${style}: a willow hangs down`);
  ok(steady.show.group.children.length === 2, `${style}: no extra draws`);
  ok(/aSize > 20\.0 \? 0\.0/.test(spark.vertexShader), `${style}: the white flash of a burst is left out`);
  ok(!spark.fragmentShader.includes("exp(-d"), `${style}: sparks have no soft glow`);
  ok(!streak.visible, `${style}: the stroke is the spark itself, so the thin lines are not drawn as well`);
  ok(spark.vertexShader.includes("0.5 * aTrail"), `${style}: a stroke lies behind its spark`);
}

console.log(bad ? `rocket-art: ${bad} failed` : "rocket-art: ok");
process.exit(bad ? 1 : 0);
