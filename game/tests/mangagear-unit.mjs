import { build } from "esbuild";

Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} }, location: { search: "", hash: "", href: "http://x/" } });

const bundle = async () => {
  const out = await build({
    stdin: {
      contents: `export { CharacterBatch, newPose } from "./src/npc/rig.ts"; export { playerLook } from "./src/npc/look.ts"; export { gigGear } from "./src/art/manga/gear.ts"; export { Matrix4, Vector3 } from "three";`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    loader: { ".bin": "dataurl" },
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const { CharacterBatch, newPose, playerLook, gigGear, Matrix4, Vector3 } = await bundle();

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const batch = new CharacterBatch(1, "gear-test");
batch.follow = { torso: new Matrix4(), hand: new Matrix4() };
const at = (yaw) => {
  batch.begin();
  batch.add(3, 1, -2, yaw, newPose(), playerLook(), 0);
  batch.end();
  const behind = new Vector3(0, 0, 0.36).applyMatrix4(batch.follow.torso);
  return { torso: new Vector3().setFromMatrixPosition(batch.follow.torso), hand: new Vector3().setFromMatrixPosition(batch.follow.hand), behind };
};
const front = at(0);
ok(front.torso.y > 1.7 && front.torso.y < 2.3, `the back case hangs at the torso, not at the feet (${front.torso.y})`);
ok(front.hand.y > 1.4 && front.hand.y < front.torso.y + 0.3, `the hand case hangs at the hand (${front.hand.y})`);
ok(front.hand.x < 3, "the hand case is on the left");
ok(front.behind.z > front.torso.z + 0.3, "the back case is behind someone who looks along -z");
const turned = at(Math.PI);
ok(turned.behind.z < turned.torso.z - 0.3, "the back case turns with the player");
ok(turned.hand.x > 3, "the hand case turns with the player");

const { back, hand } = gigGear();
for (const [name, mesh] of Object.entries({ back, hand })) {
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox;
  ok([min.x, min.y, min.z, max.x, max.y, max.z].every(Number.isFinite), `${name}: the model has no broken points`);
  const tris = mesh.geometry.getAttribute("position").count / 3;
  ok(tris < 3000, `${name}: ${tris} triangles is too many for one prop`);
  console.log(name, tris, "triangles");
}
console.log(bad ? `${bad} failed` : "manga gear: ok");
process.exit(bad ? 1 : 0);
