import * as THREE from "three";
import { reindeerBody, reindeerLeg, sleigh } from "../events/props";
import { makeVehicleModel } from "../drive/models";
import { buildHelicopter } from "../heli/model";
import { Jet } from "../../../places/levi/content/intro/props";
import { CharacterBatch, newPose } from "../npc/rig";
import { makeLook, type Outfit } from "../npc/look";
import { Rng } from "../npc/rng";
import { foxGeo, hareGeo, dogGeo, wolverineGeo } from "../npc/forestModels";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("c") as HTMLCanvasElement;
const width = Number(q.get("w")) || 1400;
const height = Number(q.get("h")) || 600;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(width, height);
renderer.setClearColor(0x9fb4cc);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6a6f88, 1.5));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(-3, 4, -2);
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
  const batch = new CharacterBatch(12, "gallery-people");
  const outfits: Outfit[] = q.get("o") ? (q.get("o")!.split(",") as Outfit[]) : ["ski", "street", "local", "kid", "ski", "street", "local", "street"];
  const n = Number(q.get("n")) || 6;
  const rng = new Rng(Number(q.get("seed")) || 7);
  const walk = Number(q.get("walk")) || 0;
  const looks = outfits.slice(0, n).map((o) => makeLook(rng, o));
  batch.begin();
  looks.forEach((l, i) => {
    const pose = newPose();
    if (walk) {
      pose.hipL = Math.sin(walk) * 0.5;
      pose.hipR = -pose.hipL;
      pose.shL = -pose.hipL * 0.8;
      pose.shR = -pose.hipR * 0.8;
    }
    batch.add((i - (n - 1) / 2) * 0.9, 0, 0, Number(q.get("yaw") ?? 0.5), pose, l);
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
renderer.render(scene, camera);
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute("position").count) / 3;
document.body.dataset.tris = JSON.stringify(
  set === "reindeer" ? { full: tris(reindeerBody(false)) + 4 * tris(reindeerLeg(false)), low: tris(reindeerBody(true)) + 4 * tris(reindeerLeg(true)) } : {},
);
document.body.dataset.ready = "1";
