// Dev harness: fly camera over the world. Open /world-debug.html with `npm run dev`.
// Controls: drag mouse = look, WASD = move, Q/E = down/up, Shift = fast, [ / ] = time -/+1h, P = print camera.
// URL params: ?x=&z=&y=(height above ground)&yaw=&pitch=&t=(hours)&spawn=(spawn id)
import * as THREE from "three";
import { loadWorld } from "./index";

const params = new URLSearchParams(location.search);
const num = (k: string, d: number) => (params.has(k) ? Number(params.get(k)) : d);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 9000);
const hud = document.getElementById("hud")!;

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const world = await loadWorld(scene, renderer);
let hours = num("t", 20);
world.setTimeOfDay(hours);

let x = num("x", -1400),
  z = num("z", -1700);
const spawn = world.features.spawns.find((s) => s.id === params.get("spawn"));
if (spawn) {
  x = spawn.x;
  z = spawn.z;
}
let yaw = num("yaw", 0),
  pitch = num("pitch", -0.15);
camera.position.set(x, world.heightAt(x, z) + num("y", 2), z);

const keys = new Set<string>();
addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code === "BracketLeft") world.setTimeOfDay((hours = (hours + 23) % 24));
  if (e.code === "BracketRight") world.setTimeOfDay((hours = (hours + 1) % 24));
  if (e.code === "KeyP")
    console.log(
      `?x=${camera.position.x.toFixed(0)}&z=${camera.position.z.toFixed(0)}&y=${(camera.position.y - world.heightAt(camera.position.x, camera.position.z)).toFixed(0)}&yaw=${yaw.toFixed(2)}&pitch=${pitch.toFixed(2)}&t=${hours}`,
    );
});
addEventListener("keyup", (e) => keys.delete(e.code));
let drag = false;
addEventListener("mousedown", () => (drag = true));
addEventListener("mouseup", () => (drag = false));
addEventListener("mousemove", (e) => {
  if (!drag) return;
  yaw -= e.movementX * 0.004;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.004));
});

const timer = new THREE.Timer();
let frames = 0,
  fpsT = 0,
  fps = 0;
const fwd = new THREE.Vector3(),
  right = new THREE.Vector3();
const probe = new THREE.Vector3();
function frame(now?: number) {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  const speed = (keys.has("ShiftLeft") ? 120 : 15) * dt;
  camera.rotation.set(pitch, yaw, 0, "YXZ");
  camera.getWorldDirection(fwd);
  right.crossVectors(fwd, camera.up).normalize();
  if (keys.has("KeyW")) camera.position.addScaledVector(fwd, speed);
  if (keys.has("KeyS")) camera.position.addScaledVector(fwd, -speed);
  if (keys.has("KeyD")) camera.position.addScaledVector(right, speed);
  if (keys.has("KeyA")) camera.position.addScaledVector(right, -speed);
  if (keys.has("KeyE")) camera.position.y += speed;
  if (keys.has("KeyQ")) camera.position.y -= speed;
  const g = world.heightAt(camera.position.x, camera.position.z);
  if (camera.position.y < g + 1.6) camera.position.y = g + 1.6;
  // exercise the per-frame queries too
  probe.set(camera.position.x, 0, camera.position.z);
  world.collide(probe, 0.5);
  const piste = world.pisteAt(probe.x, probe.z);
  const venue = world.venueNear(probe.x, probe.z, 10);
  const lift = world.liftNear(probe.x, probe.z, 30);

  world.update(dt, camera);
  renderer.render(scene, camera);

  frames++;
  fpsT += dt;
  if (fpsT > 0.5) {
    fps = frames / fpsT;
    frames = 0;
    fpsT = 0;
  }
  const info = renderer.info.render;
  hud.textContent =
    `fps ${fps.toFixed(0)}  calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k\n` +
    `pos ${camera.position.x.toFixed(0)}, ${camera.position.z.toFixed(0)}  ground ${g.toFixed(1)}  time ${hours}:00\n` +
    `piste ${piste ? `${piste.name || piste.id} (${piste.difficulty})` : "-"}  road ${world.isOnRoad(probe.x, probe.z)}\n` +
    `venue ${venue?.name ?? "-"}  lift ${lift?.name ?? "-"}\n` +
    `trees ${world.stats.trees}  lamps ${world.stats.lamps}  floods ${world.stats.floodlights}  load ${world.stats.loadMs} ms`;
  requestAnimationFrame(frame);
}
Object.assign(window, { __world: world, __THREE: THREE, __worldReady: true });
frame();
