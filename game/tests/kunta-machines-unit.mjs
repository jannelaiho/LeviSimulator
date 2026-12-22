import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: [
    `import * as hooks from "./src/art/hooks.ts";`,
    `import { drawBeacon, drawBeaconIcon, drawBubble, drawFleece, drawGlass, drawGuidingLight, drawLampPool, drawSpark } from "./src/art/kunta/machines.ts";`,
    `import { Air } from "./src/art/kunta/air.ts";`,
    `const beacons = [];`,
    `hooks.useArtStyle({ materials: { beacons: (m) => (drawBeacon(m), beacons.push(m)), beaconIcons: drawBeaconIcon } });`,
    `const { Beacons } = await import("./src/events/beacons.ts");`,
    `const markers = new Beacons();`,
    `import * as THREE from "three";`,
    `export { THREE, Air, beacons, markers, drawBeacon, drawBubble, drawFleece, drawGlass, drawGuidingLight, drawLampPool, drawSpark };`,
  ].join("\n"),
});
const pen = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => ((t[k] = v), true) });
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  location: { search: "", hash: "", href: "http://x/" },
  document: { createElement: () => ({ getContext: () => pen }) },
});
const { THREE, Air, beacons, markers, drawBeacon, drawBubble, drawFleece, drawGlass, drawGuidingLight, drawLampPool, drawSpark } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};
const compiled = (material, shader) => {
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib[shader].vertexShader, fragmentShader: THREE.ShaderLib[shader].fragmentShader };
  material.onBeforeCompile(sh, null);
  return sh.fragmentShader;
};

const [mission] = beacons;
ok(mission.blending === THREE.NormalBlending && /gl_FragColor = vec4\([^;]*, 1\.0\);/.test(mission.fragmentShader), "a mission marker is solid, not a glow");
const body = mission.fragmentShader.split("void main() {")[1];
ok(body.includes("covered()") && !body.includes("behind("), "houses hide a marker's staff, falling snow does not");
{
  const light = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
  drawGuidingLight(light);
  const scene = new THREE.Scene().add(markers.group, new THREE.Sprite(light));
  markers.begin(0);
  markers.add(80, 0, 0, "🚩", "quest", new THREE.Vector3(), true);
  markers.end({ x: 80, z: 0, key: "quest" });
  const seen = [];
  const renderer = { setRenderTarget() {}, clear() {}, render: (stage) => seen.push(...stage.children) };
  const camera = new THREE.PerspectiveCamera();
  scene.traverse((o) => ok(!o.material || !o.material.visible, "nothing of a marker or the dream's light is in the picture that the snow covers"));
  const air = new Air(new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) }));
  air.render(renderer, scene, camera, 0.016, 1 / 70, 0);
  ok(seen.length === 3 && seen.every((o) => o.material.visible), `staff, icon and the dream's light are drawn after it (${seen.length})`);
  ok(!/behind\(|covered\(/.test(compiled(light, "sprite").split("void main() {")[1]), "the dream's light shows through everything");
  const icon = seen.find((o) => o.isSprite && o.material !== light).material;
  const sh = { uniforms: {}, ...THREE.ShaderLib.sprite };
  sh.uniforms = {};
  icon.onBeforeCompile(sh, null);
  const hidden = () => sh.uniforms.uHidden.value;
  icon.depthFunc = THREE.AlwaysDepth;
  const always = hidden();
  icon.depthFunc = THREE.LessEqualDepth;
  ok(
    always === 0 && hidden() === 1 && !sh.fragmentShader.split("void main() {")[1].includes("behind("),
    "a house hides an icon only where the marker setting says so, snow never",
  );
}
ok(!mission.fragmentShader.includes("core * fade * wave"), "a mission marker has no gradient left");
const top = /vTop = ([\d.]+) \+ max\(0\.0, wide - ([\d.]+)\) \* ([\d.]+);/.exec(mission.vertexShader)?.slice(1).map(Number);
ok(top && mission.fragmentShader.includes("vUp > vTop"), "a mission marker has an end");
const eye = new THREE.Vector3();
for (const d of [60, 150, 300]) {
  markers.begin(0);
  markers.add(d, 0, 0, "🚩", "quest", eye, true);
  markers.end({ x: d, z: 0, key: "quest" });
  const [staff, icon] = markers.group.children;
  const end = top[0] + Math.max(0, staff.scale.x - top[1]) * top[2];
  ok(
    staff.visible && Math.abs(end - (icon.position.y - staff.position.y)) < 0.01,
    `a mission marker ${d} m away ends at its icon (${end} m, icon at ${icon.position.y} m)`,
  );
}

const windows = new THREE.MeshPhongMaterial({ transparent: true });
drawGlass(windows);
ok(/#ifndef OPAQUE\s+gl_FragColor\.a = /.test(compiled(windows, "phong")), "a see-through window stays see-through");
const isGround = (a) => Math.abs(a - 0.96) < 0.012 || Math.abs(a - 0.34) < 0.02;
const through = (m, mark, behind) => Math.min(1, mark + behind * m.blendAlpha);
const markOf = (m, shader) => Number(/gl_FragColor\.a = ([\d.]+);/.exec(compiled(m, shader).split("#include <opaque_fragment>")[1])[1]);
const seenThrough = (m, shader, name) => {
  const mark = markOf(m, shader);
  const twice = (a) => through(m, mark, through(m, mark, a));
  ok(
    m.blendSrcAlpha === THREE.OneFactor && m.blendDstAlpha === THREE.ConstantAlphaFactor && m.blendEquationAlpha === THREE.AddEquation,
    `${name}: adds to the mark`,
  );
  ok(
    [0.34, 0.96].every((a) => !isGround(through(m, mark, a)) && !isGround(twice(a))),
    `${name}: ground behind it no longer counts as ground`,
  );
  ok(
    [0.34, 0.4].every((a) => twice(a) < 0.82) && [0.96, 1].every((a) => through(m, mark, a) > 0.88),
    `${name}: what no lamp reaches stays dark behind two panes, the rest lit`,
  );
};
seenThrough(windows, "phong", "a window");
const solid = new THREE.MeshPhongMaterial();
drawGlass(solid);
ok(solid.blending === THREE.NormalBlending, "a solid window is drawn solid");
const hood = new THREE.MeshLambertMaterial({ transparent: true });
drawBubble(hood);
ok(markOf(hood, "lambert") === 0.24, "a chair's hood shows its riders");
ok(hood.blendEquationAlpha === THREE.MaxEquation, "two walls of a hood do not fill the sky behind them");
ok("USE_UV" in hood.defines && /vUv\.y.*turned/.test(compiled(hood, "lambert")), "a hood inks its own open edge and its outline, whatever is behind it");

const hex = (c) => [1, 3, 5].map((k) => Number.parseInt(c.slice(k, k + 2), 16) / 255);
const inkedRule = /bool inked = ([^;]+);/.exec(readFileSync("src/art/kunta/screen.ts", "utf8"))[1].replaceAll("max(", "Math.max(");
const inked = new Function("g", "own", `return ${inkedRule};`);
/** What stands in front of the empty sky, drawn in order: each layer is a colour, the alpha it blends with, and how the marks combine. */
const overSky = (...layers) => {
  let rgb = [0, 0, 0],
    a = 0;
  for (const [c, alpha, mark] of layers) {
    rgb = rgb.map((v, k) => v * (1 - alpha) + c[k] * alpha);
    a = mark(alpha, a);
  }
  const [r, g, b] = rgb.map((v) => v / Math.max(a, 0.01));
  return inked({ a }, { r, g, b });
};
const higher = Math.max,
  added = (alpha, a) => Math.min(1, alpha + a * windows.blendAlpha),
  plain = (alpha, a) => alpha + a * (1 - alpha);
const hoodInk = [hex("#1f1e1d"), 0.9, higher];
ok(overSky(hoodInk), "a hood's near line is ink");
for (const tint of ["#3f7fc4", "#4a4f57", "#c8742a", "#e0a020"]) {
  const wall = [hex(tint), 0.24, higher];
  ok(overSky(hoodInk, wall), `a hood's far line is ink behind a ${tint} wall`);
  ok(!overSky(wall, wall), `two ${tint} walls are no ink`);
}
const pane = [hex("#7fa3b8"), 0.42, added];
for (const n of [1, 2, 3, 4]) ok(!overSky(...Array(n).fill(pane)), `${n} panes of a car in front of the sky are no ink`);
ok(!overSky([[1, 1, 1], 0.75, plain]), "the dots of a throw stay white");

const coat = new THREE.MeshLambertMaterial({ vertexColors: true });
drawFleece(coat);
const wool = compiled(coat, "lambert").split("#include <opaque_fragment>")[1];
ok(/vLock > -0\.5[^}]*stripWool\( vTint \)/.test(wool), "wool prints the coat's own colour, not the shade of each tuft");
ok(/gl_FragColor\.a = 1\.0;/.test(wool), "a goat keeps its daytime colours at night");

const beam = new THREE.MeshBasicMaterial({ transparent: true });
drawLampPool(beam);
ok(
  beam.blendSrc === THREE.ZeroFactor && beam.blendDst === THREE.OneFactor && beam.blendEquationAlpha === THREE.MaxEquation,
  "lamplight only marks what it falls on",
);
const poolMark = (m, shader) => Number(/gl_FragColor = vec4\( 0\.0, 0\.0, 0\.0, ([\d.]+) \);/.exec(compiled(m, shader))[1]);
ok(isGround(poolMark(beam, "basic")), "ground in a pool of light is still ground");
const cone = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide });
drawLampPool(cone);
ok(poolMark(cone, "basic") === 1, "a cone of light in the air is not");
ok(!compiled(beam, "basic").includes("gl_PointCoord"), "a beam is not cut round");
const halo = new THREE.PointsMaterial();
drawLampPool(halo);
ok(compiled(halo, "points").includes("gl_PointCoord"), "the light round a lamp is round");
const spark = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending });
drawSpark(spark);
ok(!spark.transparent && spark.depthWrite && compiled(spark, "basic").includes("discard"), "sparks are cut out");

const refuses = (run) => {
  try {
    run();
    return false;
  } catch {
    return true;
  }
};
ok(
  refuses(() => drawBeacon({ vertexShader: "", fragmentShader: "" })) && refuses(() => windows.onBeforeCompile({ vertexShader: "", fragmentShader: "" }, null)),
  "a changed shader is reported, not drawn wrong",
);

console.log(bad ? `kunta machines: ${bad} failed` : "kunta machines: ok");
process.exit(bad ? 1 : 0);
