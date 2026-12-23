import * as THREE from "three";
import { ART_STYLES, FIRST_STYLE } from "../art/styles";
import { Aurora } from "../events/fx";
import { place } from "../place";
import { Graphics } from "../render";
import { configureRenderer } from "../render/configure";
import { quality, type Tier } from "../render/quality";
import { nightNow, snowVisibility, weather } from "../render/weather";
import { parseDebugDate, seasonAt } from "../season/calendar";
import { Heavens } from "../world/heavens";
import { Plumes } from "../world/plumes";
import { Sky } from "../world/sky";
import { holdStill } from "./holdStill";

/** One picture, read from an address such as `h=22&activity=1&yaw=2&pitch=0.5`; the angles are in radians. */
const DEFAULTS = {
  h: 22,
  cloud: 0,
  snow: 0,
  /** Strength of the northern lights in the sky, 0 to 1. */
  activity: 0,
  /** The village's northern lights happening, 0 to 1. */
  event: 0,
  wind: 0.6,
  yaw: 0,
  pitch: 0.25,
  fov: 60,
  /** Seconds that pass before the picture. */
  t: 0,
};
type Numbers = typeof DEFAULTS;

const SETTLE_S = 30;
// the happening stops writing its strength once it has faded out, so it has to fade in steps, as in the game
const STEP_S = 0.25;
// the sky places the fells and the low sun by the height of the eye above the sea
const VILLAGE_M = 205;
const SNOW_COLOUR = "#f4f6f8";

const style = new URLSearchParams(location.search).get("style") ?? FIRST_STYLE;
if (style !== "today" && !ART_STYLES.some((s) => s.id === style))
  throw new Error(`no art style "${style}": ${ART_STYLES.map((s) => s.id).join(", ")} or today`);

const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
configureRenderer(renderer);
const scene = new THREE.Scene();
const gfx = new Graphics(renderer, scene);
const sky = new Sky(scene);
// after the sky's own, so a style that reads the happening's strength gets this one
const happening = new Aurora();
scene.add(happening.mesh);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 9000);

const village = new THREE.Group();
village.position.y = VILLAGE_M;
scene.add(village);
const material = (color: string) => new THREE.MeshLambertMaterial({ color });
village.add(new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), material(SNOW_COLOUR)));
for (const [x, z, w, h, d, color] of [
  [-9, -14, 8, 4, 6, "#6b3f2a"],
  [8, -22, 9, 7, 7, "#8a5a36"],
  [-20, -60, 14, 8, 9, "#5a3a2a"],
  [18, -110, 20, 9, 9, "#7a4a30"],
] as const) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material(color));
  wall.position.set(x, h / 2, z);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.6, d + 0.8), material(SNOW_COLOUR));
  roof.position.set(x, h + 0.3, z);
  village.add(wall, roof);
}
const plumes = new Plumes([-9, 5, -14, 8, 8.4, -22, -20, 9, -60], []);
village.add(plumes.group);

const heavens = new Heavens();
let clock = 0;
let settled = "";
let happeningNow = 0;

function read(query: string): { shot: Numbers; date: string; aim: string | null; tier: Tier } {
  const q = new URLSearchParams(query);
  const shot = { ...DEFAULTS };
  let date = "2026-12-23";
  let aim: string | null = null;
  let tier: Tier = "high";
  for (const [key, value] of q) {
    if (key === "date") date = value;
    else if (key === "aim" && value === "moon") aim = value;
    else if (key === "gfx" && (value === "low" || value === "medium" || value === "high")) tier = value;
    else if (key in shot && value !== "" && Number.isFinite(Number(value))) shot[key as keyof Numbers] = Number(value);
    else throw new Error(`cannot read ${key}=${value}: use date=YYYY-MM-DD, aim=moon, gfx=low|medium|high or ${Object.keys(DEFAULTS).join(", ")}`);
  }
  return { shot, date, aim, tier };
}

function advance(seconds: number): void {
  for (let left = seconds; left > 0; left -= STEP_S) {
    const dt = Math.min(STEP_S, left);
    clock += dt;
    holdStill(clock);
    sky.update(dt, camera);
    happening.update(dt, happeningNow, camera.position);
    plumes.update(dt, renderer.domElement.height);
  }
}

function draw(query: string) {
  const { shot, date, aim, tier } = read(query);
  if (tier !== quality.tier) quality.set(tier);
  const day = parseDebugDate(date);
  if (day === null) throw new Error(`date=${date} should be YYYY-MM-DD`);
  const season = seasonAt(day);
  Object.assign(weather, {
    snow: shot.snow,
    cloud: shot.cloud,
    activity: shot.activity,
    visibility: snowVisibility(shot.snow),
    windX: shot.wind,
    windZ: shot.wind / 2,
    daylight: Math.min(1, season.daylight * 1.6) * (1 - shot.cloud * 0.55),
    sunNoon: season.sun.noon,
    sunHalf: season.sun.half,
    sunElev: season.sun.maxElev,
    dateKey: season.dateKey,
  });
  gfx.setHour(shot.h);
  sky.setTimeOfDay(shot.h);
  happeningNow = shot.event * nightNow(shot.h);
  plumes.setLight(sky, 1 - sky.twilight, 1 - sky.twilight);
  camera.fov = shot.fov;
  camera.updateProjectionMatrix();
  camera.position.set(0, VILLAGE_M + 1.9, 2);
  sky.group.position.copy(camera.position);
  camera.rotation.set(shot.pitch, shot.yaw, 0, "YXZ");
  const key = JSON.stringify({ ...shot, t: 0, date, aim, tier });
  if (aim) {
    const [year, month, dayOfMonth] = season.dateKey.split("-").map(Number);
    heavens.setDate(year, month, dayOfMonth);
    heavens.turnTo(((((shot.h - season.sun.noon + 12) % 24) + 24) % 24) - 12, place.latitude);
    const to = heavens.toMoon;
    camera.rotation.set(Math.asin(to.y) + shot.pitch, Math.atan2(-to.x, -to.z) + shot.yaw, 0, "YXZ");
  }
  camera.updateMatrixWorld();
  const seconds = shot.t + (key === settled ? 0 : SETTLE_S);
  settled = key;
  advance(seconds);
  // again: the style reads how strong the happening is now
  sky.setTimeOfDay(shot.h);
  gfx.update(seconds, camera.position, false);
  // the game spaces out shadow redraws over frames, and this picture is a single one
  sky.dir.shadow.needsUpdate = true;
  gfx.render(scene, camera, true);
}

declare global {
  interface Window {
    __sky: { draw: typeof draw; png: () => string };
  }
}
window.__sky = { draw, png: () => canvas.toDataURL("image/png") };
document.body.dataset.ready = "1";
