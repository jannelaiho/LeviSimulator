// A row of people, each at another moment of one pose, for tests/e2e/pose-pairs.mjs.
// Modules are imported whole: the commit before may lack a pose's function, and then only that pose fails.
import * as THREE from "three";
import * as anim from "../npc/anim";
import { loadBeasts } from "../npc/beast/data";
import { loadBody } from "../npc/body/mesh";
import { TOOL } from "../npc/loads";
import * as equipment from "../npc/equipment";
import * as mix from "../npc/mixPose";
import { playerLook } from "../npc/look";
import { type AnimatedPose, CharacterBatch, FEAT, type Look, newPose } from "../npc/rig";
import * as xc from "../npc/xcAnim";
import * as hut from "../hut/pose";
import * as minigames from "../minigames/poses";
import * as emotes from "../player/emotes";
import * as load from "../player/loadPose";
import * as deer from "../player/reindeerRidePose";
import * as shotSki from "../player/shotski";
import * as ski from "../player/shotskiPose";
import * as shovel from "../player/shovelPose";
import * as angel from "../snowangel/pose";
import type { RideSeat } from "../../../places/levi/content/tours/dims";
import * as dims from "../../../places/levi/content/tours/dims";
import * as tourModels from "../../../places/levi/content/tours/models";
import * as tours from "../../../places/levi/content/tours/pose";
import { addSnow, lightStill, renderStill } from "./still";

type Build = Pick<Look, "scale" | "bulk" | "limb">;

interface Moment {
  /** 0 to just under 1 along the row */
  at: number;
  i: number;
  look: Look;
  /** the body asked for, if any */
  build?: Build;
  scene: THREE.Scene;
  x: number;
  yaw: number;
  /** what follows `:` in the pose's name */
  arg?: string;
}
interface Row {
  gap?: number;
  /** every person faces this way, whatever `--yaw` says */
  faces?: number;
  /** takes `:<number>` after its name */
  timed?: boolean;
  /** the emote id that friends see it by, which is what a film of it shows */
  emote?: number;
}
type Shown = ((p: ReturnType<typeof newPose>, m: Moment) => void) & Row;
const row = (settings: Row, pose: Shown): Shown => Object.assign(pose, settings);

/** From the smallest player to the largest, with the arms that profiles/look.ts gives them. */
const BUILDS: Record<string, Build> = {
  small: { scale: 0.9, bulk: 0.95, limb: 0.9 },
  average: { scale: 1, bulk: 1.05, limb: 0.99 },
  large: { scale: 1.1, bulk: 1.18, limb: 1.107 },
};

// A new pose is one line here.
const POSES: Record<string, Shown> = {
  idle: (p, { at, i }) => anim.idlePose(p, at * 12, 5, i),
  walk: (p, { at }) => anim.walkPose(p, at * Math.PI * 2, 1.5),
  run: (p, { at }) => anim.walkPose(p, at * Math.PI * 2, 5),
  ski: (p, { at, i }) => anim.skiPose(p, 0, at, 0, -0.2, i, 1, 18),
  xc: (p, { at }) => xc.xcPose(p, xc.newXcAnim(), { tech: 2, phase: at, lean: 0, slopePitch: 0, across: 0, speed: 3, time: 1, seed: 1, sink: 0, tired: 0 }, 1),
  drill: row(
    { emote: minigames.DRILL_EMOTE },
    (p, { at, i, look }) => (minigames.drillPose(p, 1, at * minigames.DRILL_DEEP, i * 1.05, look.scale, look.bulk), load.holdTool(p, TOOL.auger)),
  ),
  shovel: row({ emote: shovel.SHOVEL_EMOTE }, (p, { at, look }) => shovel.shovelPose(p, at, look.scale, look.bulk)),
  pizzas: (p, { at, look }) => (anim.walkPose(p, at * Math.PI * 2, 1.5), load.holdLoad(p, load.loadPose(p, "pizzas", look.bulk))),
  groceries: (p, { at, look }) => (anim.walkPose(p, at * Math.PI * 2, 1.5), load.holdLoad(p, load.loadPose(p, "groceries", look.bulk))),
  skibag: (p, { at, look }) => (anim.walkPose(p, at * Math.PI * 2, 1.5), load.holdLoad(p, load.loadPose(p, "skiBag", look.bulk))),
  shotski: row({ gap: 0.55, faces: Math.PI, timed: true }, (p, m) => shotSkiMoment(p, m)),
  angel: row({ gap: 2.4, emote: angel.ANGEL_EMOTE }, (p, { at }) => angel.angelPose(p, at * angel.ANGEL_S)),
  chop: row({ emote: hut.CHOP_EMOTE }, (p, { at, look }) => (hut.chopPose(p, at * hut.CHOP_S, look.scale, look.bulk), load.holdTool(p, TOOL.axe))),
  mush: row({}, (p, m) => mushMoment(p, m)),
  sleigh: row({ gap: 1.7 }, (p, m) => guestMoment(p, m, tourModels.sleighGeo(), dims.SLEIGH_GUEST, dims.SLEIGH.guestZ)),
  aurora: row({ gap: 1.7 }, (p, m) => guestMoment(p, m, tourModels.cargoSledGeo(), dims.REKI_GUEST, dims.REKI.seatZ)),
  herder: row({ gap: 1.7 }, (p, m) => guestMoment(p, m, tourModels.sleighGeo(), dims.SLEIGH_DRIVER, dims.SLEIGH.driverZ, tours.reinsPose)),
  reindeer: row({ gap: 1.9 }, (p, m) => reindeerMoment(p, m)),
};

/** One ski, so the whole row is at one moment of the count: `shotski:<seconds>`, else as they drink. */
function shotSkiMoment(p: ReturnType<typeof newPose>, { i, look, scene, yaw, arg }: Moment): void {
  const count = (t: number) => ({ phase: "count" as const, t, out: 1, off: 0, seed: i });
  const t = arg ? Number(arg) : 5.9;
  ski.shotSkiPose(p, count(t), 1, look.scale, look.bulk);
  if (i) return;
  const place = ski.skiAt("count", t, ski.newSkiPlace());
  const held = new shotSki.SkiMesh(6);
  held.tilt.rotation.x = place.tilt;
  held.group.position.set(0, place.up, -place.ahead);
  const turned = new THREE.Group();
  turned.rotation.y = yaw;
  turned.add(held.group);
  scene.add(turned);
}

/** On the husky sled behind its bar: standing, faster, leaning, braking, kicking, and running behind it. */
function mushMoment(p: ReturnType<typeof newPose>, { i, look, scene, x, yaw }: Moment): void {
  const ride = { lean: 0, brake: 0, kick: -1, running: false, speed: 0, dist: 0.4, time: 1 };
  const running = i === 5;
  tours.mushPose(p, { ...ride, ...[{}, { speed: 8 }, { speed: 8, lean: 1 }, { brake: 1 }, { speed: 4, kick: 0.5 }, { speed: 3, running }][i] }, look);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.035, 0.035), new THREE.MeshLambertMaterial({ color: 0x2f7a3a }));
  bar.position.set(0, running ? dims.SLED.barY : dims.SLED.barY - dims.SLED.footY, dims.SLED.barZ - (running ? dims.SLED.runZ : dims.SLED.footZ));
  const turned = new THREE.Group();
  turned.position.x = x;
  turned.rotation.y = yaw;
  turned.add(bar);
  scene.add(turned);
}

function guestMoment(
  p: ReturnType<typeof newPose>,
  { at, i, look, scene, x, yaw }: Moment,
  sled: THREE.BufferGeometry,
  seat: RideSeat,
  hipZ: number,
  sit: typeof tours.reinsPose = tours.benchPose,
): void {
  sit(p, at * 12, i, seat, look);
  const mesh = new THREE.Mesh(sled, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.position.set(-Math.sin(yaw) * hipZ + x, 0.01, -Math.cos(yaw) * hipZ);
  mesh.rotation.y = yaw;
  scene.add(mesh);
}

function reindeerMoment(p: ReturnType<typeof newPose>, { at, i, look, scene, x, yaw }: Moment): void {
  const fig = new deer.DeerFigure(1, 0);
  const gait = { ...deer.newGait(), phase: at, v: i * 1.8 };
  scene.add(fig.group);
  fig.place(x, 0, 0, yaw, 0, gait, 1, true);
  deer.astridePose(p, { sc: look.scale, bulk: look.bulk, ds: 1, x, y: 0, z: 0, yaw, fig, gait, time: 1, seed: 0.3 });
}

/** `emote:<id>` needs no line: at = seconds into the pose. */
function shown(name: string): Shown {
  const [kind, id] = name.split(":");
  if (kind === "emote") {
    const n = Number(id);
    const tool = emotes.POSES[n]?.tool;
    if (emotes.POSES[n] || emotes.emoteDef(n))
      return row({ emote: n }, (p, { at, build }) => {
        emotes.applyEmote(p, n, at * 3, false, 0, 14, build);
        if (tool) load.holdTool(p, tool);
      });
  }
  const found = POSES[kind ?? ""];
  if (!found || (id !== undefined && !(found.timed && Number.isFinite(Number(id)))))
    throw new Error(`no pose "${name}": ${Object.keys(POSES).join(", ")} or emote:<id>`);
  return found;
}

const FRAME_S = 1 / 60;
/** How fast a friend who stands still is eased, for the emotes that keep the rate they are given. */
const STANDING_RATE = 22;

/** Somebody who starts on emote `id` at frame 0, eased frame after frame as net/remotes.ts draws a friend. */
function filmed(name: string, id: number | undefined, look: Look): (frame: number) => AnimatedPose {
  if (id === undefined) {
    const named = Object.keys(POSES).filter((k) => POSES[k]?.emote);
    throw new Error(`no film of "${name}": only of ${named.join(", ")} or emote:<id>`);
  }
  const tool = emotes.POSES[id]?.tool;
  const body: AnimatedPose = newPose();
  // the commit before may ease without them
  const tracks = mix.ArmTracks && new mix.ArmTracks();
  return (frame) => {
    const time = frame * FRAME_S;
    performance.now = emotes.congaClock.now = () => time * 1000;
    const target: AnimatedPose = newPose();
    anim.idlePose(target, time, 5, 0);
    let rate = STANDING_RATE;
    if (frame >= 0) {
      rate = emotes.applyEmote(target, id, time, false, 0.1, rate, look);
      if (tool) load.holdTool(target, tool);
    }
    mix.easeBody(body, target, 1 - Math.exp(-rate * FRAME_S), tracks);
    equipment.swapFooting(body, target);
    const { skis, poles, shovel, board, boardCarry, boardLeft, aloft, cup, expr, xc, held, heldL, heldTilt } = target;
    return Object.assign(body, { skis, poles, shovel, board, boardCarry, boardLeft, aloft, cup, expr, xc, held, heldL, heldTilt });
  };
}

function countOf(q: URLSearchParams, key: string, least: number): number | undefined {
  const given = q.get(key);
  if (given === null) return undefined;
  const n = Number(given);
  if (!given.trim() || !Number.isFinite(n) || n < least) throw new Error(`"${given}" is no ${key}: a number from ${least}`);
  return n;
}

await Promise.all([loadBody(), loadBeasts(["reindeer"])]);
const PEOPLE = 6;
const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x9fb4cc);
const clock = performance.now;
const congaClock = emotes.congaClock.now;

/**
 * `pose=drill&yaw=2.4,0.5&build=small` draws the row and returns it as a PNG. With `film=0.4&step=2` the row is one
 * person instead, at every second frame from 0.4 s into the pose.
 */
function draw(query: string): string {
  performance.now = clock;
  emotes.congaClock.now = congaClock;
  const q = new URLSearchParams(query);
  const name = q.get("pose") ?? "idle";
  const pose = shown(name);
  const arg = name.split(":")[1];
  const size = q.get("build");
  const build = size ? BUILDS[size] : undefined;
  if (size && !build) throw new Error(`no build "${size}": ${Object.keys(BUILDS).join(", ")}`);
  const yaws = pose.faces === undefined ? (q.get("yaw") ?? "2.4").split(",").map(Number) : [pose.faces];
  const gap = Number(q.get("gap")) || (pose.gap ?? 1.15);
  const scene = new THREE.Scene();
  const sun = lightStill(scene, 2);
  addSnow(scene);
  const batch = new CharacterBatch(PEOPLE, "poses");
  const base = playerLook();
  const look: Look = { ...base, hatType: 0, feat: (base.feat ?? 0) | FEAT.HAIR | FEAT.PONYTAIL, ...build };
  const film = countOf(q, "film", 0);
  const step = Math.round(countOf(q, "step", 1) ?? 1);
  const figures: ((k: number) => void)[] = [];
  for (let i = 0; i < PEOPLE; i++) {
    const x = (i - (PEOPLE - 1) / 2) * gap;
    const yaw = yaws[i % yaws.length] ?? 0;
    if (film === undefined) {
      const p = newPose();
      pose(p, { at: i / PEOPLE, i, look, build, scene, x, yaw, arg });
      figures.push(() => batch.add(x, 0, 0, yaw, p, look));
    } else {
      // all the same person, each starting `step` frames before the one to the left; a look of their own keeps their sway apart
      const own = { ...look };
      const at = filmed(name, pose.emote, own);
      figures.push((k) => batch.add(x, 0, 0, yaw, at(k - (PEOPLE - 1 - i) * step), own));
    }
  }
  // bodies ease towards their pose as time passes
  const [ticks, tickMs] = film === undefined ? [20, 60] : [Math.round(film / FRAME_S) + (PEOPLE - 1) * step + 1, FRAME_S * 1000];
  for (let k = 0; k < ticks; k++) {
    performance.now = () => k * tickMs;
    batch.begin();
    for (const figure of figures) figure(k);
    batch.end();
  }
  scene.add(batch.group);
  const camera = new THREE.PerspectiveCamera(20, innerWidth / innerHeight, 0.1, 80);
  // room at both ends for what reaches past its person, and never so near that heads or feet are cut off
  const wide = (PEOPLE - 1) * gap + Math.max(1.4, 1.6 * gap);
  camera.position.set(0, 1.7, Math.max(7, wide / (2 * Math.tan(THREE.MathUtils.degToRad(10)) * camera.aspect)));
  camera.lookAt(0, 1.05, 0);
  renderStill(renderer, scene, camera, sun, { width: innerWidth, height: innerHeight });
  return canvas.toDataURL("image/png");
}

Object.assign(window, { __poses: { draw } });
document.body.dataset.ready = "1";
