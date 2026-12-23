import { artOnSky, artScreen, artValue } from "../art/hooks";
import * as THREE from "three";
import { STYLE_L } from "../render/style";
import { sleigh } from "../events/props";
import { makeVehicleModel } from "../drive/models";
import { buildHelicopter } from "../heli/model";
import { Jet } from "../../../places/levi/content/intro/props";
import { CharacterBatch, FEAT, newPose, type Look, type RestPose } from "../npc/rig";
import { bareLook, makeLook, playerLook, type Outfit } from "../npc/look";
import { shirtLook } from "../npc/shirt";
import { Rng } from "../npc/rng";
import { showBeasts } from "./beastShow";
import { showSeats } from "./seatShow";
import { CHARACTER_BODY_ENABLED } from "../flags";
import { castLook, type RoleName } from "../npc/body/cast";
import { loadRacer, racer } from "./racer";
import { loadBody } from "../npc/body/mesh";
import { idlePose, walkPose, skiPose, seatedPose, boardPose, buttPose, crashPose } from "../npc/anim";
import { kickSledPose, sledRidePose } from "../player/ridePose";
import { climbPose } from "../player/climbPose";
import { astridePose, newGait, saddleH } from "../player/reindeerRidePose";
import { boardOnShoulder, skisOnShoulder } from "../npc/equipment";
import { applyEmote } from "../player/emotes";
import { newXcAnim, xcPose } from "../npc/xcAnim";
import { handPose } from "../hands/pose";
import { newAct } from "../hands/timing";
import { VESSEL } from "../hands/proto";
import { movePose } from "../combat/poses";
import { MOVES, type MoveId } from "../combat/moves";
import { gunPose, isGun, type WeaponId } from "../combat/weapons";
import { WeaponView } from "../player/weaponView";
import { benchPose } from "../player/sit";
import { sitOn } from "../interiors/life";
import { Heavens } from "../world/heavens";
const q = new URLSearchParams(location.search);
if (CHARACTER_BODY_ENABLED) await loadBody();
if (q.get("racer")?.includes("new")) await loadRacer();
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

const pick = (key: string, i: number): string | undefined => q.get(key)?.split(",")[i % q.get(key)!.split(",").length];
function dressed(l: Look, wear: string | undefined): Look {
  const feat = l.feat ?? 0;
  if (wear === "bare") return bareLook(l);
  if (wear === "knit") return shirtLook(l);
  if (wear === "fur") return { ...l, hatType: 2, feat: feat | FEAT.FUR_TRIM | FEAT.BRAIDS };
  if (wear === "flames") return { ...l, hatType: 0, feat: feat | FEAT.FLAMES };
  if (wear === "shoveller") return artValue("snowShoveller", l);
  if (wear === "goggles") return { ...l, hatType: 0, feat: feat | FEAT.GOGGLES_UP | FEAT.BACKPACK };
  return l;
}

const items: THREE.Object3D[] = [];
const set = q.get("set") ?? "beasts";
if (set === "beasts") {
  await showBeasts(scene, q);
} else if (set === "seats") {
  showSeats(scene, q);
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
} else {
  const batch = new CharacterBatch(24, "gallery-people");
  const outfits: Outfit[] = q.get("o") ? (q.get("o")!.split(",") as Outfit[]) : ["ski", "street", "local", "kid", "ski", "street", "local", "street"];
  const n = Number(q.get("n")) || 6;
  const rng = new Rng(Number(q.get("seed")) || 7);
  const walk = Number(q.get("walk")) || 0;
  const looks = outfits.slice(0, n).map((o) => makeLook(rng, o));
  const weapons = new WeaponView(scene, null as never, null as never);
  if (q.has("lite")) batch.liteR2 = -1;
  const figures: (() => void)[] = [];
  batch.begin();
  looks.forEach((l0, i) => {
    let l = l0;
    if (q.get("player")) looks[i] = l = playerLook();
    const role = pick("role", i);
    if (role) l = castLook(l, "street", role as RoleName);
    if (q.has("racer")) l = racer(pick("racer", i) === "new");
    if (q.has("racer")) document.body.dataset.look = JSON.stringify(l, (_, v) => (v?.isColor ? v.getHexString() : v));
    const worn = dressed(l, pick("wear", i));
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
    if (act === "shovel")
      Object.assign(idlePose(pose, 2 + i, 0, i) ?? pose, {
        shovel: true,
        torsoPitch: 0.4,
        shR: 0.95,
        elbowR: 0.5,
        poleR: -1,
        shL: 1.1,
        elbowL: 0.9,
        armOutL: -0.3,
      });
    pose.fistL = pose.fistR = Number(pick("fist", i)) || 0;
    if (act === "walk") walkPose(pose, 1 + i, 1.5);
    if (act === "run") walkPose(pose, 1.2 + i, 5);
    if (act === "skis" || act === "carryboard") {
      walkPose(pose, 1 + i, 1.5);
      (act === "skis" ? skisOnShoulder : boardOnShoulder)(pose);
    }
    if (act?.startsWith("gait")) {
      const phase = Number(act.slice(4)) || 0;
      const speed = Number(q.get("speed")) || 1.5;
      const now = performance.now;
      for (let k = 60; k > 0; k--) {
        performance.now = () => now.call(performance) - k * 16;
        batch.begin();
        batch.add(0, 0, 0, 0, walkPose(pose, phase - k * 0.016 * speed * 4, speed), worn);
      }
      performance.now = now;
      batch.begin();
      figures.forEach((draw) => draw());
      walkPose(pose, phase, speed);
    }
    if (act === "ski") skiPose(pose, 0.35, 0, 0, 0, 1, i);
    if (act === "sit") seatedPose(pose, 1, i, false);
    if (act === "bench") benchPose(pose, 1, i, 0.45);
    if (act === "board") boardPose(pose, 0.4, 0, 1, i);
    if (act === "sled") sledRidePose(pose, { role: 0, speed: 4, steer: 0, time: 1, scale: l.scale, bulk: l.bulk });
    if (act === "butt") buttPose(pose, 3, 0, 1);
    if (act?.startsWith("crash")) crashPose(pose, Number(act.slice(5)) || 0, 1, 0);
    const [verb, arg] = (act ?? "").split(":");
    const at = Number(pick("at", i)) || 0.5;
    if (verb === "kick") kickSledPose(pose, 3, 0.65, l.scale, l.bulk);
    if (verb === "xc") xcPose(pose, newXcAnim(), { tech: Number(arg), phase: at, lean: 0, slopePitch: 0, speed: 3, time: 1, seed: i, sink: 0, tired: 0 }, 1);
    if (verb === "sauna") sitOn(pose, 1, i, { x: 0, y: 0.46, z: 0, yaw: 0, type: "bench", lauteet: Number(arg) }, false, l);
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
    const weapon = verb === "weapon" ? (arg as WeaponId) : null;
    if (weapon) {
      idlePose(pose, 2, 5, i);
      if (isGun(weapon)) gunPose(pose, weapon, Number(pick("aim", i)) || 0, Number(pick("pitch", i)) || 0);
      else Object.assign(pose, { fistR: 0.85, shR: 0.45, elbowR: 1.15, armOutR: 0.25 });
    }
    const x = (i - (n - 1) / 2) * (Number(q.get("gap")) || 0.9);
    const yaw = Number(pick("yaw", i) ?? 0.5);
    figures.push(() => batch.add(x, 0, 0, yaw, pose, worn, Number(pick("lod", i)) || 0));
    figures[i]();
    weapons.updateOther(i, weapon, x, 0, 0, yaw, pose, worn);
  });
  batch.end();
  scene.add(batch.group);
}
items.forEach((o, i) => {
  o.position.x = (i - (items.length - 1) / 2) * (set === "vehicles" ? 5 : 1.6);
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
    sunDeg: 20,
    sun: 1 - (Number(q.get("night")) || 0),
    sunClear: 1,
    cloud: 0,
    snow: 0,
    aurora: 0,
    wind: 0,
    blizzard: 0,
    haze: new Float32Array(4),
    uniforms: {},
    stars: {},
    heavens: new Heavens(),
    hemi: new THREE.HemisphereLight(),
    light: sun,
    fog: new THREE.Fog(0),
    group: new THREE.Group(),
  };
  artOnSky()?.({ hours: Number(q.get("hour")) || 12, ...day });
  camera.updateMatrixWorld();
  screen.setSize(width, height, 4);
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
    lightSteps: STYLE_L,
    rim: none,
    bloom: null,
    picture: null,
  });
} else renderer.render(scene, camera);
document.body.dataset.tris = String(renderer.info.render.triangles);
document.body.dataset.ready = "1";
