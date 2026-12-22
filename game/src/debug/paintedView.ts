import * as THREE from "three";
import { loadBody } from "../npc/body/mesh";
import { CharacterBatch, newPose } from "../npc/rig";
import { makeLook, playerLook } from "../npc/look";
import { Rng } from "../npc/rng";
import { idlePose, walkPose } from "../npc/anim";
import { castLook, type RoleName } from "../npc/body/cast";
import { Graphics } from "../render";
import { carrierLook, PostRound } from "../render/painted/postRound";
import { FOREST, paintedSpruce, SQUARE_SPRUCE } from "../render/painted/spruce";
import { paintTag, TAG_TREE } from "../render/painted/tag";

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
await loadBody();
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, preserveDrawingBuffer: true });
const scene = new THREE.Scene();
scene.background = new THREE.Color("#a9c6c8");
const hemi = new THREE.HemisphereLight("#8db4c6", "#7f9ea8", 1.9);
const sun = new THREE.DirectionalLight("#ffe9b8", 3.4);
sun.position.set(num("sx", -3), 1.3, num("sz", -3)).multiplyScalar(100);
scene.add(hemi, sun, sun.target);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: new THREE.Color(0.78, 0.78, 0.75) }),
);
scene.add(ground);
const set = q.get("set") ?? "post";
if (set === "post") {
  const batch = new CharacterBatch(8, "player");
  scene.add(batch.group);
  const look = carrierLook(playerLook());
  const post = new PostRound();
  const pose = newPose();
  post.pose(pose, look, num("speed", 0), num("steer", 0), num("t", 1));
  batch.begin();
  batch.add(0, 0, 0, num("yaw", 0), pose, look, 0);
  batch.end();
  post.place(pose, look, num("yaw", 0), 0, true);
  scene.add(post.group);
} else if (set === "people") {
  const batch = new CharacterBatch(12, "people");
  scene.add(batch.group);
  const rng = new Rng(num("seed", 7));
  batch.begin();
  (q.get("role") ?? "pensioner,teenager,skiInstructor,liftMechanic,partyGoer").split(",").forEach((role, i, all) => {
    const pose = newPose();
    if (i % 2) walkPose(pose, 1 + i, 1.5);
    else idlePose(pose, 2 + i, 5, i);
    batch.add((i - (all.length - 1) / 2) * num("gap", 0.8), 0, 0, 0.3, pose, castLook(makeLook(rng, "street"), "street", role as RoleName), 0);
  });
  batch.end();
} else {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = paintTag(sh.fragmentShader, TAG_TREE);
  };
  [SQUARE_SPRUCE, FOREST[0][0], FOREST[1][0], FOREST[0][2], FOREST[0][1]].forEach((g, i) => {
    const m = new THREE.Mesh(paintedSpruce(g), mat);
    m.scale.setScalar(12);
    m.position.set((i - 2) * 5, 0, -8);
    scene.add(m);
  });
}
const camera = new THREE.PerspectiveCamera(num("fov", 38), innerWidth / innerHeight, 0.1, 500);
camera.position.set(num("x", 1.45), num("y", 1.5), num("z", -2.25));
camera.lookAt(num("tx", 0), num("ty", 1.0), num("tz", 0));
const gfx = new Graphics(renderer, scene);
gfx.setHour(12);
for (let i = 0; i < 2; i++) {
  gfx.update(1, new THREE.Vector3(), false);
  gfx.render(scene, camera, true);
}
document.body.dataset.ready = "1";
