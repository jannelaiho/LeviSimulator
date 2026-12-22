import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import * as hooks from "./src/art/hooks.ts";`,
      `import { drawBeacon, drawBeaconIcon, drawBubble, drawGlass, drawLampPool, drawSpark } from "./src/art/kunta/machines.ts";`,
      `const beacons = [];`,
      `hooks.useArtStyle({ materials: { beacons: (m) => (drawBeacon(m), beacons.push(m)), beaconIcons: drawBeaconIcon } });`,
      `const { Beacons } = await import("./src/events/beacons.ts");`,
      `new Beacons();`,
      `import * as THREE from "three";`,
      `export { THREE, beacons, drawBeacon, drawBubble, drawGlass, drawLampPool, drawSpark };`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const pen = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => ((t[k] = v), true) });
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  location: { search: "", hash: "", href: "http://x/" },
  document: { createElement: () => ({ getContext: () => pen }) },
});
const { THREE, beacons, drawBeacon, drawBubble, drawGlass, drawLampPool, drawSpark } = await import(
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
ok(mission && !mission.transparent && mission.blending === THREE.NormalBlending, "a mission marker is solid, not a glow");
ok(!mission.fragmentShader.includes("core * fade * wave"), "a mission marker has no gradient left");
ok(mission.fragmentShader.includes("vUp > vTop") && mission.vertexShader.includes("vTop ="), "a mission marker ends at its icon");

const windows = new THREE.MeshPhongMaterial({ transparent: true });
drawGlass(windows);
ok(/#ifndef OPAQUE\s+gl_FragColor\.a = /.test(compiled(windows, "phong")), "a see-through window stays see-through");
ok(windows.blendSrcAlpha === THREE.ZeroFactor && windows.blendDstAlpha === THREE.OneFactor, "a window keeps the lamp mark of what is behind it");
const solid = new THREE.MeshPhongMaterial();
drawGlass(solid);
ok(solid.blending === THREE.NormalBlending, "a solid window is drawn solid");
const hood = new THREE.MeshLambertMaterial({ transparent: true });
drawBubble(hood);
ok(hood.blendDstAlpha === THREE.OneFactor && compiled(hood, "lambert").includes("gl_FragColor.a = 0.4;"), "a chair's hood shows its riders");

const beam = new THREE.MeshBasicMaterial({ transparent: true });
drawLampPool(beam);
ok(
  beam.blendSrc === THREE.ZeroFactor && beam.blendDst === THREE.OneFactor && beam.blendEquationAlpha === THREE.MaxEquation,
  "lamplight only marks what it falls on",
);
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
