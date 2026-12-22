import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { makeLayout } from "./src/interiors/layout.ts"; export * from "./src/art/kunta/rooms.ts"; export { NIGHT } from "./src/art/kunta/hour.ts"; export { panoramaShader } from "./src/world/tuikkuView.ts"; export { INKS } from "./src/art/kunta/inks.ts"; export { surfaceMaterial } from "./src/interiors/surfaces.ts"; export * as THREE from "three";`,
});
const {
  makeLayout,
  municipalLayout,
  paintOf,
  paintRoomMaterials,
  printSign,
  cutMist,
  inkPanorama,
  PAINTS,
  NIGHT,
  INKS,
  panoramaShader,
  surfaceMaterial,
  THREE,
} = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const channels = (hex) => new THREE.Color(hex).toArray();
const apart = (a, b) => Math.max(...channels(a).map((v, i) => Math.abs(v - channels(b)[i])));
const walls = Object.values(PAINTS).map((p) => p.wall);
walls.forEach((wall, i) => {
  for (const other of [...walls.slice(i + 1), ...Object.values(INKS)]) ok(apart(wall, other) > 0.012, `wall ${wall} can be told from ${other}`);
});

const places = [
  ["bar", "Testi"],
  ["restaurant", "Testi"],
  ["cafe", "Testi"],
  ["hotel", "Testi"],
  ["shop", "Testi"],
  ["rental", "Testi"],
  ["sauna", "Testi"],
  ["cabin", "Testi"],
  ["club", "Taiga"],
  ["club", "Hissi"],
];
for (const [kind, name] of places) {
  const today = makeLayout({ id: `t-${name}`, kind, name, area: 200 });
  const before = JSON.stringify(today);
  const plan = municipalLayout(today);
  ok(JSON.stringify(today) === before, `${kind} ${name}: today's plan is not changed`);
  const shape = (l) => JSON.stringify({ ...l, background: 0, rooms: l.rooms.map((r) => ({ ...r, wall: 0, floor: 0, ceil: 0, built: 0 })) });
  ok(shape(plan) === shape(today), `${kind} ${name}: only the paint and lining of the shell and the backdrop differ`);
  plan.rooms.forEach((r, i) => {
    const old = today.rooms[i];
    if (r.outdoor) ok(r === old, `${kind}: the yard keeps its snow`);
    else if (r.name !== "Ice bar")
      ok(
        r.built.floor === old.built.floor && r.built.wall !== "panels" && (r.built.wall === "logs") === (old.built.wall === "logs"),
        `${kind} ${r.name}: floor and logs stay, panels are painted over`,
      );
    if (!r.outdoor && r.wall !== old.wall)
      ok(r.wall === paintOf(kind, old).wall && apart(r.wall, r.floor) > 0.05, `${kind} ${r.name}: the wall stands clear of the floor`);
  });
  const sky = new THREE.Color(plan.background);
  const night = Math.abs(sky.r - NIGHT.sky.x) + Math.abs(sky.g - NIGHT.sky.y) + Math.abs(sky.b - NIGHT.sky.z) < 0.02;
  ok(night === today.rooms.some((r) => r.outdoor), `${kind}: a room with a yard, and no other, has the night sky behind it`);
}

const basic = () => new THREE.MeshBasicMaterial({ vertexColors: true });
const room = { solid: surfaceMaterial(), glow: basic(), glass: basic(), shade: basic(), additive: basic() };
paintRoomMaterials(room);
const compile = (m, lib) => {
  const s = { uniforms: {}, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader };
  m.onBeforeCompile(s, null);
  return s;
};
const solid = compile(room.solid, "lambert");
ok(solid.vertexShader.includes("vRoom = vec2("), "the shader knows how high up a wall it is");
ok(
  solid.vertexShader.includes("findWall( color.rgb );") && solid.fragmentShader.includes("? vBelow : vAbove") && !solid.fragmentShader.includes("uSurfaces"),
  "walls have a rail and no wood grain",
);
ok(!room.shade.visible, "nothing in a room casts a soft shade");
ok(compile(room.glow, "basic").fragmentShader.includes("= kuntaInk("), "lit strips are inks too");

const board = new THREE.MeshBasicMaterial();
printSign(board);
ok(compile(board, "basic").fragmentShader.includes("gl_FragColor.a = 0.9"), "a sign is printed matter");
const neon = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending });
printSign(neon);
ok(neon.blending === THREE.NoBlending && neon.customProgramCacheKey() !== board.customProgramCacheKey(), "neon is a plate of its own kind");
const clear = new THREE.MeshLambertMaterial({ transparent: true });
const untouched = clear.onBeforeCompile;
printSign(clear);
ok(clear.onBeforeCompile === untouched, "a see-through picture stays as it is");
const mist = new THREE.PointsMaterial({ transparent: true });
cutMist(mist);
ok(compile(mist, "points").fragmentShader.includes("discard;"), "steam is cut out, not faded");

const view = basic();
view.onBeforeCompile = panoramaShader({});
inkPanorama(view);
const drawn = compile(view, "basic").fragmentShader;
for (const name of ["vec4 dT = ", "vec4 nT = ", "uN,", "uWhite,", "uAurora;"]) ok(drawn.includes(name), `the game's fell view still has ${name}`);
ok(drawn.includes("bool hill = "), "the fell view is drawn in the inks on top of the game's own hour and weather");
const strange = basic();
inkPanorama(strange);
let refused = false;
try {
  compile(strange, "basic");
} catch {
  refused = true;
}
ok(refused, "a changed fell view is reported, not drawn wrong");

if (bad) process.exit(1);
console.log("kunta rooms: ok");
