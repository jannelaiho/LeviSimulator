// Dev harness for the intro: open /intro-debug.html with `npm run dev` and click PLAY.
// URL params: ?t=<seconds> start time, &autoplay=1 (no click; muted unless the browser allows audio),
// &freeze=1 hold the clock at t (for screenshots; window.__introSetTime(s) moves it), &mute=1.
import * as THREE from "three";
import { loadWorld } from "../world/index";
import { playIntro } from "./index";

const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 9000);
addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const ui = document.getElementById("ui")!;
const status = document.getElementById("status")!;
const world = await loadWorld(scene, renderer);
world.setTimeOfDay(11);

// idle view between runs: the Front Slope
let idle = true;
function idleLoop() {
  if (!idle) return;
  requestAnimationFrame(idleLoop);
  const x = -1480,
    z = -1520;
  camera.position.set(x, world.heightAt(x, z) + 30, z);
  camera.lookAt(-1245, world.heightAt(-1245, -1206), -1206);
  world.update(1 / 60, camera);
  renderer.render(scene, camera);
}
idleLoop();

let fixedT = Number(params.get("t") ?? 0);
(window as unknown as { __introSetTime: (s: number) => void }).__introSetTime = (s: number) => (fixedT = s);

async function run() {
  ui.style.display = "none";
  idle = false;
  const t0 = performance.now();
  await playIntro({
    renderer,
    scene,
    world,
    container: document.body,
    startAt: Number(params.get("t") ?? 0),
    clock: params.get("freeze") ? () => fixedT : undefined,
    mute: params.has("mute"),
  });
  console.info("[intro] finished after", ((performance.now() - t0) / 1000).toFixed(1), "s; introSeen =", localStorage.getItem("introSeen"));
  ui.style.display = "flex";
  status.textContent = "Intro finished (time of day reset to 11:00).";
  idle = true;
  idleLoop();
}

status.textContent = "World loaded.";
const btn = document.createElement("button");
btn.textContent = "PLAY INTRO";
btn.onclick = () => void run();
ui.appendChild(btn);
const hint = document.createElement("small");
hint.textContent = "?t=SECONDS to start later · &freeze=1 to hold a frame · &mute=1";
ui.appendChild(hint);
(window as unknown as { __introReady: boolean }).__introReady = true;
if (params.get("autoplay")) void run();
