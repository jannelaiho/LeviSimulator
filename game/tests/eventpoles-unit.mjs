import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `
      export { bendyPoles } from "./src/world/bendyPoles.ts";
      export { EventProps } from "./src/events/props.ts";
      export { Matrix4, Scene, Vector3 } from "three";
    `,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const props = new M.EventProps();
/** Two poles a metre apart with a flag between them, as events draw them anew every frame. */
const frame = (x, dt = DT) => {
  props.begin();
  if (x !== null) {
    props.poles.add(x, 0, 0);
    props.poles.add(x + 1, 0, 0);
    props.flags.add(x + 0.5, 0, 0);
  }
  props.end();
  if (dt) M.bendyPoles.step(dt);
};
const m = new M.Matrix4();
const top = new M.Vector3();
const leans = (batch, i) => {
  batch.mesh.getMatrixAt(i, m);
  top.set(0, 1, 0).transformDirection(m);
  return Math.acos(Math.min(1, top.y));
};
const ski = (x) => M.bendyPoles.pass(x, -0.1, x, 0.1, 0, 0.4, DT);

frame(10);
ok(leans(props.poles, 0) === 0, "a gate stands upright");
ski(10);
for (let i = 0; i < 4; i++) frame(10);
ok(leans(props.poles, 0) > 0.5 && leans(props.poles, 1) === 0, "the pole a skier clips lies down, the other stands");
ok(leans(props.flags, 0) > 0.5, "with its flag");
const lying = leans(props.poles, 0);
frame(10, 0);
ok(Math.abs(leans(props.poles, 0) - lying) < 0.01, "it lies as it was while the game is paused");
for (let i = 0; i < 300; i++) frame(10);
ok(leans(props.poles, 0) < 0.01 && leans(props.flags, 0) < 0.01, "and rises again");
ski(10);
for (let i = 0; i < 4; i++) frame(10);
ski(11);
let above = 0;
for (let i = 0; i < 300; i++) {
  frame(10);
  above = Math.max(above, leans(props.flags, 0) - Math.max(leans(props.poles, 0), leans(props.poles, 1)));
}
ok(above < 0.01 && leans(props.flags, 0) < 0.01, "a flag never lies flatter than its poles when both are clipped");

frame(40);
ski(10);
for (let i = 0; i < 4; i++) frame(40);
ok(leans(props.poles, 0) === 0, "nobody bends a gate from where it stood before");
ski(41);
for (let i = 0; i < 4; i++) frame(40);
ok(leans(props.poles, 1) > 0.5, "a gate that has moved bends where it stands now");
frame(null);
frame(10);
ok(leans(props.poles, 0) === 0 && leans(props.poles, 1) === 0, "a new event's gates stand upright");

const outer = (mesh) => {
  const p = mesh.geometry.getAttribute("position");
  return Math.max(...Array.from({ length: p.count }, (_, i) => Math.abs(p.getX(i))));
};
for (const [use, { mesh, solid }] of Object.entries(props.banners)) {
  const drawn = outer(mesh);
  ok(Math.abs(drawn - solid[4]) < 0.07 && solid[0] === -solid[4], `the ${use} banner is solid where its posts are drawn (${drawn.toFixed(2)} m)`);
}

process.exit(bad ? 1 : 0);
