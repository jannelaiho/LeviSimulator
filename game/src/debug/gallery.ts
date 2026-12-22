import { artModel, artOnSky, artScreen } from "../art/hooks";
import * as THREE from "three";
import { reindeerBody, reindeerLeg, sleigh } from "../events/props";
import { makeVehicleModel } from "../drive/models";
import { buildHelicopter } from "../heli/model";
import { Jet } from "../../../places/levi/content/intro/props";
import { CharacterBatch, FEAT, newPose, type Look, type RestPose } from "../npc/rig";
import { bareLook, makeLook, playerLook, type Outfit } from "../npc/look";
import { shirtLook } from "../npc/shirt";
import { Rng } from "../npc/rng";
import { foxGeo, hareGeo, dogGeo, wolverineGeo } from "../npc/forestModels";

import { CHARACTER_BODY_ENABLED } from "../flags";
import { castLook, type RoleName } from "../npc/body/cast";
import { loadBody } from "../npc/body/mesh";
import { idlePose, walkPose, skiPose, seatedPose, boardPose, buttPose, crashPose } from "../npc/anim";
import { kickSledPose, sledRidePose } from "../player/ridePose";
import { climbPose } from "../player/climbPose";
import { astridePose, newGait, saddleH } from "../player/reindeerRidePose";
import { applyEmote } from "../player/emotes";
import { newXcAnim, xcPose } from "../npc/xcAnim";
import { handPose } from "../hands/pose";
import { newAct } from "../hands/timing";
import { VESSEL } from "../hands/proto";
import { movePose } from "../combat/poses";
import { MOVES, type MoveId } from "../combat/moves";
import { benchPose } from "../player/sit";
const q = new URLSearchParams(location.search);
if (CHARACTER_BODY_ENABLED) await loadBody();
const canvas = document.getElementById("c") as HTMLCanvasElement;
const width = Number(q.get("w")) || 1400;
const height = Number(q.get("h")) || 600;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(width, height);
renderer.setClearColor(0x9fb4cc);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6a6f88, 1.5));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(-3, 4, Number(q.get("sunz")) || -2);
scene.add(sun);
const mat = new THREE.MeshLambertMaterial({ vertexColors: true });

function reindeer(low: boolean, phase: number, run: number): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(reindeerBody(low), mat));
  const leg = reindeerLeg(low);
  let k = 0;
  for (const along of [-0.55, 0.55])
    for (const side of [-0.22, 0.22]) {
      const m = new THREE.Mesh(leg, mat);
      m.position.set(side, 0.95, along);
      m.rotation.x = run * Math.sin(phase + (k++ % 2 ? Math.PI : 0) + (along > 0 ? 0.5 : 0)) * 0.7;
      g.add(m);
    }
  return g;
}

const pick = (key: string, i: number): string | undefined => q.get(key)?.split(",")[i % q.get(key)!.split(",").length];
function dressed(l: Look, wear: string | undefined): Look {
  const feat = l.feat ?? 0;
  if (wear === "bare") return bareLook(l);
  if (wear === "knit") return shirtLook(l);
  if (wear === "fur") return { ...l, hatType: 2, feat: feat | FEAT.FUR_TRIM | FEAT.BRAIDS };
  if (wear === "flames") return { ...l, hatType: 0, feat: feat | FEAT.FLAMES };
  if (wear === "goggles") return { ...l, hatType: 0, feat: feat | FEAT.GOGGLES_UP | FEAT.BACKPACK };
  return l;
}

const phase = Number(q.get("phase")) || 0;
const run = Number(q.get("run")) || 0;
const items: THREE.Object3D[] = [];
const set = q.get("set") ?? "reindeer";
if (set === "reindeer") {
  items.push(reindeer(false, phase, run), reindeer(true, phase, run));
} else if (set === "sleigh") {
  items.push(new THREE.Mesh(sleigh(), mat));
} else if (set === "vehicles") {
  const kinds = (q.get("kinds") ?? "car,taxi,van,pickup,police,snowmobile,snowcat,bus,plow").split(",");
  const colors = (q.get("colors") ?? "").split(",");
  kinds.forEach((k, i) => items.push(makeVehicleModel(k as never, colors[i] || "#b02a2a").root));
} else if (set === "heli") {
  items.push(buildHelicopter().group);
} else if (set === "jet") {
  const holder = new THREE.Group();
  const jet = new Jet(holder);
  jet.place(0, 0, 0, 0, 0, 0, 0, 0);
  items.push(holder);
} else if (set === "people") {
  const batch = new CharacterBatch(24, "gallery-people");
  const outfits: Outfit[] = q.get("o") ? (q.get("o")!.split(",") as Outfit[]) : ["ski", "street", "local", "kid", "ski", "street", "local", "street"];
  const n = Number(q.get("n")) || 6;
  const rng = new Rng(Number(q.get("seed")) || 7);
  const walk = Number(q.get("walk")) || 0;
  const looks = outfits.slice(0, n).map((o) => makeLook(rng, o));
  batch.begin();
  looks.forEach((l0, i) => {
    let l = l0;
    const pose: RestPose = newPose();
    if (walk) {
      pose.hipL = Math.sin(walk) * 0.5;
      pose.hipR = -pose.hipL;
      pose.shL = -pose.hipL * 0.8;
      pose.shR = -pose.hipR * 0.8;
    }
    const act = pick("act", i);
    if (act === "idle") idlePose(pose, 2 + i, 5, i);
    if (act === "hands") idlePose(pose, 2 + i, 2, i);
    if (act === "walk") walkPose(pose, 1 + i, 1.5);
    if (act === "run") walkPose(pose, 1.2 + i, 5);
    if (act === "ski") skiPose(pose, 0.35, 0, 0, 0, 1, i);
    if (act === "sit") seatedPose(pose, 1, i, false);
    if (act === "bench") benchPose(pose, 1, i, 0.45);
    if (act === "board") boardPose(pose, 0.4, 0, 1, i);
    if (act === "sled") sledRidePose(pose, { role: 0, speed: 4, steer: 0, time: 1, scale: l.scale, bulk: l.bulk });
    if (act === "butt") buttPose(pose, 3, 0, 1);
    if (act?.startsWith("crash")) crashPose(pose, Number(act.slice(5)) || 0, 1, 0);
    const [verb, arg] = (act ?? "").split(":");
    const at = Number(pick("at", i)) || 0.5;
    if (verb === "kick") kickSledPose(pose, 3, 0.65);
    if (verb === "xc") xcPose(pose, newXcAnim(), { tech: Number(arg), phase: at, lean: 0, slopePitch: 0, speed: 3, time: 1, seed: i, sink: 0, tired: 0 }, 1);
    if (verb === "climb") climbPose(pose, Number(arg), at, 1.2, 1, 0, false);
    if (verb === "emote") applyEmote(pose, Number(arg), at);
    if (verb === "move") movePose(pose, arg as MoveId, at * MOVES[arg as MoveId].dur);
    if (verb === "hand") {
      idlePose(pose, 2, 5, i);
      const hand = newAct(arg as never, VESSEL.mug);
      hand.t = at * hand.dur;
      handPose(pose, hand, { yaw: 0, turn: false });
    }
    if (verb === "astride") {
      const saddle = new THREE.Vector3(0, saddleH(1), 0);
      const fig = { saddle, pitch: 0, buckP: 0 };
      astridePose(pose, { sc: l.scale, bulk: l.bulk, ds: 1, x: 0, y: 0, z: 0, yaw: 0, fig: fig as never, gait: newGait(), time: 1, seed: i });
    }
    if (q.get("player")) {
      looks[i] = l = playerLook();
      artModel("dressPlayer")?.(l);
      artModel("posePlayer")?.(pose, act === "ski" ? "ski" : "walk", act === "walk" ? 1.5 : 0);
      const gear = artModel("playerCarries")?.();
      if (gear) {
        gear.back.matrixAutoUpdate = gear.hand.matrixAutoUpdate = false;
        batch.follow = { torso: gear.back.matrix, hand: gear.hand.matrix };
        scene.add(gear.back);
        if (act !== "ski") scene.add(gear.hand);
      }
    }
    const role = pick("role", i);
    if (role) l = castLook(l, "street", role as RoleName);
    batch.add(
      (i - (n - 1) / 2) * (Number(q.get("gap")) || 0.9),
      0,
      0,
      Number(pick("yaw", i) ?? 0.5),
      pose,
      dressed(l, pick("wear", i)),
      Number(pick("lod", i)) || 0,
    );
    if (batch.follow) {
      const { 12: hx, 13: hy, 14: hz } = batch.follow.hand.elements;
      batch.follow.hand.makeRotationY(Number(pick("yaw", i) ?? 0.5)).setPosition(hx, hy, hz);
    }
  });
  batch.end();
  scene.add(batch.group);
} else {
  for (const geo of [hareGeo, foxGeo, wolverineGeo, dogGeo]) items.push(new THREE.Mesh(geo(), mat));
}
items.forEach((o, i) => {
  o.position.x = (i - (items.length - 1) / 2) * (set === "reindeer" ? 4.4 : set === "vehicles" ? 5 : 1.6);
  o.rotation.y = -Math.PI / 2 + Number(q.get("yaw") || 0.6);
  scene.add(o);
});
const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 80);
const eye = Number(q.get("eye")) || 1.6;
camera.position.set(0, eye, Number(q.get("dist")) || 12);
camera.lookAt(0, Number(q.get("look")) || 1.3, 0);
const screen = artScreen();
if (screen) {
  const outdoor = !q.has("in");
  if (outdoor) scene.add(new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#f4f6f8" })));
  const day = {
    twilight: 0,
    sun: 1,
    cloud: 0,
    uniforms: {},
    stars: {},
    hemi: new THREE.HemisphereLight(),
    light: sun,
    fog: new THREE.Fog(0),
    group: new THREE.Group(),
  };
  artOnSky()?.({ hours: Number(q.get("hour")) || 12, ...day });
  camera.updateMatrixWorld();
  screen.setSize(width, height);
  const none = new Float32Array(4);
  const night = Number(q.get("night")) || 0;
  screen.render(renderer, {
    scene,
    camera,
    outdoor,
    night,
    time: 1,
    dt: 0,
    focus: new THREE.Vector3(),
    lightSteps: none,
    rim: none,
    bloom: null,
    picture: null,
  });
} else renderer.render(scene, camera);
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute("position").count) / 3;
document.body.dataset.tris = JSON.stringify(
  set === "reindeer" ? { full: tris(reindeerBody(false)) + 4 * tris(reindeerLeg(false)), low: tris(reindeerBody(true)) + 4 * tris(reindeerLeg(true)) } : {},
);
document.body.dataset.ready = "1";
