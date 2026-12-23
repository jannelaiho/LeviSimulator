import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/webcams/cams.ts"; export * from "./src/webcams/names.ts"; export { validCamId } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { webcamsOf, panAngle, CAM_NAMES, camFromPath, camPath, validCamId } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const features = JSON.parse(fs.readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const cams = webcamsOf(features, () => 300);
const ids = cams.map((c) => c.id);
ok(
  ids.join() === "square,street,apres,porsas,porsasIn,front,liftBase,frontTop,worldcup,tuikku,tuikkuIn,summit,gondola,south",
  `every camera is found in the world data, in list order (${ids.join()})`,
);
ok(cams.findIndex((c) => c.group === "slopes") === cams.filter((c) => c.group === "village").length, "the village's cameras come first, then the fell's");
const stillSize = (id) => fs.statSync(new URL(`../public/webcams/${id}.jpg`, import.meta.url), { throwIfNoEntry: false })?.size ?? 0;
const badStills = ids.filter((id) => !stillSize(id) || stillSize(id) > 130_000);
ok(!badStills.length, `every camera has a link picture under 130 kB (${badStills.join() || "all"})`);
for (const c of cams.filter((c) => c.inside)) {
  ok(c.name && c.what && c.fov >= 45 && c.fov <= 80, `${c.id}: an indoor camera in ${c.inside} with a name`);
}
for (const c of cams.filter((c) => !c.inside)) {
  const d = Math.hypot(c.at[0] - c.eye[0], c.at[2] - c.eye[2]);
  ok(d > 15 && d < 300, `${c.id}: looks at something ${d.toFixed(0)} m away`);
  ok(c.eye[1] - 300 >= 7 && c.eye[1] - 300 <= 32, `${c.id}: on a pole ${(c.eye[1] - 300).toFixed(0)} m up`);
  ok(c.fov >= 45 && c.fov <= 65 && c.name && c.what, `${c.id}: a webcam's field of view and a name`);
  ok(Math.abs(panAngle(c, 12)) <= c.pan + 1e-9 && panAngle(c, 0) === 0, `${c.id}: the sweep stays within ${c.pan} rad`);
}
ok(Object.keys(CAM_NAMES).join() === ids.join(), "every named camera is placed, in the same order (links and the list agree)");
ok(
  ids.every((id) => validCamId(id) === id),
  "every id passes the wire check for a watcher's camera",
);
ok(ids.every((id) => camFromPath(camPath(id)) === id) && camFromPath("/cam/front/") === "front", "a camera's link names it again");
ok(
  camFromPath("/cam/nope") === null &&
    camFromPath("/cam/") === null &&
    camFromPath("/cam/front/x") === null &&
    camFromPath("/") === null &&
    camFromPath("/cam/constructor") === null,
  "anything else names no camera",
);
const empty = webcamsOf({ lifts: [], pistes: [], buildings: [], roads: [], venues: [], spawns: [] }, () => 0);
ok(empty.length === 1 && empty[0].id === "square", "without the world's lifts and places only the village square is left");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
