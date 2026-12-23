import * as THREE from "three";
import { ART_STYLES, FIRST_STYLE } from "../art/styles";
import { loadBeasts } from "../npc/beast/data";
import { loadBody } from "../npc/body/mesh";
import type { Flight } from "../npc/body/steps";
import { handPose } from "../hands/pose";
import { VESSEL } from "../hands/proto";
import { newAct } from "../hands/timing";
import type { Pose } from "../npc/rig";
import { Avatar } from "../player/avatar";
import { applyEmote } from "../player/emotes";
import { astridePose, DeerFigure, newGait } from "../player/reindeerRidePose";
import { tossPose } from "../player/throwables";
import { YardSale } from "../player/yardSale";
import { Graphics } from "../render";
import { configureRenderer } from "../render/configure";
import { quality, type Tier } from "../render/quality";
import { SkiSpray } from "../fx/skiSpray";
import { Rng } from "../npc/rng";
import { riseAcross, riseAhead } from "../npc/skiFeet";
import { applyTrickRotation } from "../player/trickTurn";
import { newState, step, TICK, type Command, type LiftPath, type SimInput, type SimWorld } from "../sim";
import { onBoard } from "../sim/board";
import type { LiftType, WorldFeatures } from "../types";
import { wx } from "../weather/state";
import { Sky } from "../world/sky";
import { holdStill } from "./holdStill";

type HeightAt = (x: number, z: number) => number;

const STAIR = { slope: 0.75, deep: 0.24, steps: 100, half: 2 };
const STAIRS_RISE = STAIR.slope * STAIR.deep * STAIR.steps;
const flight = (rise: number): Flight => ({ x: 0, z: 0, ux: 0, uz: -1, half: STAIR.half, run: STAIR.deep * STAIR.steps, foot: 0, rise, steps: STAIR.steps });
/** A ramp built on the slope, with a steep back behind its lip. */
const KICKER = { from: 24, long: 9, rise: 2.5, back: 2.5 };
const kicker = (d: number) => {
  const u = (d - KICKER.from) / KICKER.long;
  if (u <= 0) return 0;
  return u < 1 ? KICKER.rise * u * u : KICKER.rise * Math.max(0, 1 - ((u - 1) * KICKER.long) / KICKER.back);
};
/** The person sets out from 0,0 towards -z. `size` metres across, cut into `across` by `along` pieces. */
const GROUNDS: Record<string, { height: (tan: number) => HeightAt; size: number; across: number; along: number; flight?: Flight }> = {
  flat: { height: () => () => 0, size: 400, across: 1, along: 1 },
  up: { height: (tan) => (_x, z) => -z * tan, size: 400, across: 1, along: 1 },
  down: { height: (tan) => (_x, z) => z * tan, size: 400, across: 1, along: 1 },
  across: { height: (tan) => (x) => x * tan, size: 400, across: 1, along: 1 },
  kicker: { height: (tan) => (_x, z) => z * tan + kicker(-z), size: 400, across: 1, along: 4000 },
  stairsup: { height: () => (_x, z) => Math.max(0, -z) * STAIR.slope, size: 64, across: 1, along: 2, flight: flight(STAIRS_RISE) },
  stairsdown: { height: () => (_x, z) => Math.min(0, z) * STAIR.slope, size: 64, across: 1, along: 2, flight: flight(-STAIRS_RISE) },
  bumps: { height: () => (x, z) => 0.12 * Math.sin(z * 2.1) + 0.08 * Math.sin(x * 3 + z), size: 64, across: 320, along: 320 },
};
const EDGE_M = 8;
const TREAD_M = 0.04;

/** The line of a lift with seats: it leaves the station low and climbs to its height within `climb` metres. */
const LINE = { low: 3, high: 8, climb: 20 };
const LIFTS: LiftType[] = ["chair_lift", "gondola", "t-bar", "platter"];
const RIDES = ["walk", "ski", ...LIFTS];
const GEAR = ["none", "skis", "board"];

const DEFAULTS = {
  /** Held keys by simulation step: `0:W,60:` presses W at the start and lets go after a second. C and E act once, when pressed. */
  keys: "0:W",
  ground: "flat",
  deg: "20",
  /** The first step in the picture, the steps between two pictures and how many pictures. */
  from: "60",
  every: "4",
  frames: "8",
  /** Where the camera stands, in degrees round the person: 0 behind, 90 their right, 180 in front. */
  angle: "90",
  dist: "7.2",
  road: "0",
  /** What the person has: carried on foot, worn on a run and on a lift. */
  gear: "none",
  /** `walk`, `ski` (down a slope, on the skis or board of `gear`) or a kind of lift. */
  ride: "walk",
  /** The speed at the start of a run, in metres a second. */
  speed: "0",
  /** What the person does from the first picture on, one of ACTS. */
  act: "",
  drunk: "0",
  gfx: "high",
};
type Ask = Record<keyof typeof DEFAULTS, string>;

const RUN: Partial<Ask> = { ride: "ski", gear: "skis", ground: "down", deg: "15", speed: "9", keys: "", angle: "30", dist: "10" };
const KICK: Partial<Ask> = { ...RUN, ground: "kicker", deg: "20", speed: "14", angle: "90", dist: "12", from: "130", every: "12" };
const LIFT: Partial<Ask> = { gear: "skis", ground: "up", deg: "15", keys: "", from: "240", every: "20", angle: "60", dist: "10" };
const TURNS = "10:A,50:D,100:A,150:D";
/** Crouches before the lip, jumps off it and lets go of every key before the trick, which the game asks for. */
const LEAP = "80:Space,133:,137:";
const CASES: Record<string, Partial<Ask>> = {
  walk: {},
  front: { angle: "180" },
  run: { keys: "0:W+Shift", every: "3", road: "1" },
  start: { from: "2" },
  stop: { keys: "0:W,60:" },
  runstop: { keys: "0:W+Shift,90:", from: "90", road: "1" },
  turn: { keys: "0:W,60:S", every: "3" },
  runturn: { keys: "0:W+Shift,90:D+Shift", from: "90", every: "3", angle: "0", dist: "9", road: "1" },
  turnspot: { keys: "60:S,64:", every: "3" },
  up: { ground: "up" },
  down: { ground: "down" },
  across: { ground: "across", angle: "0" },
  runup: { ground: "up", keys: "0:W+Shift", every: "3" },
  rundown: { ground: "down", keys: "0:W+Shift", every: "3" },
  stand: { ground: "up", keys: "", every: "30" },
  deer: { ground: "across", keys: "", act: "deer", angle: "0", every: "20" },
  stairsup: { ground: "stairsup", every: "3" },
  stairsdown: { ground: "stairsdown", every: "3" },
  hop: { keys: "0:W+Shift,60:W+Shift+Space,75:W+Shift", from: "58", every: "6", road: "1" },
  ski: { ...RUN, keys: TURNS, from: "30", every: "12" },
  skifront: { ...RUN, keys: TURNS, from: "30", every: "12", angle: "180" },
  plough: { ...RUN, keys: "20:S", from: "10", every: "12", angle: "150" },
  tuck: { ...RUN, keys: "0:W", speed: "14", from: "30" },
  pole: { ...RUN, keys: "0:W", ground: "flat", speed: "0", every: "8" },
  skijump: { ...RUN, keys: "0:Space,40:", from: "30", every: "8" },
  kicker: { ...KICK, keys: "" },
  flip: { ...KICK, keys: `${LEAP}S,195:`, from: "140", every: "18" },
  spin: { ...KICK, keys: `${LEAP}D,195:`, from: "140", every: "18" },
  crash: { ...KICK, keys: `${LEAP}S,170:`, from: "180", every: "20" },
  puton: { gear: "skis", keys: "10:C", from: "8", every: "8", angle: "120", dist: "9" },
  board: { ...RUN, gear: "board", keys: TURNS, from: "30", every: "12" },
  boardskid: { ...RUN, gear: "board", keys: "20:S", from: "10", every: "12", angle: "150" },
  boardkicker: { ...KICK, gear: "board", keys: "" },
  tbar: { ...LIFT, ride: "t-bar" },
  platter: { ...LIFT, ride: "platter", gear: "board" },
  chair: { ...LIFT, ride: "chair_lift", angle: "120", dist: "12" },
  chairoff: { ...LIFT, ride: "chair_lift", angle: "120", dist: "14", keys: "600:E", from: "598", every: "10" },
  gondola: { ...LIFT, ride: "gondola", dist: "14" },
};

const RIDDEN = "deer";
const ACTS: Record<string, (avatar: Avatar, at: () => number) => void> = {
  wave: (avatar, at) => (avatar.emote = (t) => (at() < 0 ? null : applyEmote(t, 1, at()))),
  shrug: (avatar, at) => (avatar.emote = (t) => (at() < 0 ? null : applyEmote(t, 6, at()))),
  toss: (avatar, at) => (avatar.toss = (t) => tossAt(t, at())),
  pickup: (avatar, at) => {
    const act = newAct("pickup", VESSEL.none);
    avatar.hands = (t, _mode, yaw) => {
      act.t = at();
      return act.t < 0 || act.t > act.dur ? null : handPose(t, act, { yaw, turn: false });
    };
  },
  gun: (avatar, at) => {
    const { hold } = avatar;
    hold.weapon = true;
    hold.gun = "pistol";
    avatar.emote = () => {
      hold.aim = Math.min(1, Math.max(0, at() * 4));
      return null;
    };
  },
  deer: (avatar) => {
    const fig = new DeerFigure(1, 0);
    const gait = newGait();
    fig.group.name = RIDDEN;
    scene.add(fig.group);
    avatar.emote = (t, _mode, time) => {
      const { x, y, z } = avatar.root.position;
      fig.place(x, y, z, 0, 0, gait, time, true);
      return astridePose(t, { sc: avatar.look.scale, bulk: avatar.look.bulk, ds: 1, x, y, z, yaw: 0, fig, gait, time, seed: 0.3 });
    };
  },
};

function tossAt(t: Pose, at: number): number | null {
  if (at < 0 || at > 0.8) return null;
  tossPose(t, false, at < 0.4 ? at / 0.4 : -1, at - 0.4);
  return at < 0.4 ? 14 : 30;
}

const KEYS: Record<string, (i: SimInput) => void> = {
  W: (i) => (i.forward += 1),
  S: (i) => (i.forward -= 1),
  A: (i) => (i.right -= 1),
  D: (i) => (i.right += 1),
  Shift: (i) => (i.run = true),
  Space: (i) => (i.jumpHeld = true),
  C: () => {},
  E: () => {},
};
const PRESSED: Record<string, Command> = { C: { type: "toggleSkis" }, E: { type: "liftExit" } };

const style = new URLSearchParams(location.search).get("style") ?? FIRST_STYLE;
if (style !== "today" && !ART_STYLES.some((s) => s.id === style))
  throw new Error(`no art style "${style}": ${ART_STYLES.map((s) => s.id).join(", ")} or today`);
await Promise.all([loadBody(), loadBeasts(["reindeer"])]);
const canvas = document.getElementById("gl") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.info.autoReset = false;
configureRenderer(renderer);
const scene = new THREE.Scene();
const sky = new Sky(scene);
const gfx = new Graphics(renderer, scene);
const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 2000);
const NOON = 12;

function readAsk(query: string): { name: string; ask: Ask } {
  const q = new URLSearchParams(query);
  const name = q.get("case") ?? "walk";
  if (!CASES[name]) throw new Error(`no case "${name}": ${Object.keys(CASES).join(", ")}`);
  const ask: Ask = { ...DEFAULTS, ...CASES[name] };
  for (const [key, value] of q) {
    if (key === "case" || key === "style" || key === "flags" || key === "date") continue;
    if (!(key in DEFAULTS)) throw new Error(`no option "${key}": ${Object.keys(DEFAULTS).join(", ")}`);
    ask[key as keyof Ask] = value;
  }
  return { name, ask };
}

function numberOf(ask: Ask, key: keyof Ask, least = -Infinity, most = Infinity): number {
  const n = Number(ask[key]);
  if (ask[key].trim() === "" || !Number.isFinite(n) || n < least || n > most)
    throw new Error(`${key}=${ask[key]} should be a number${least > -Infinity ? ` from ${least} to ${most}` : ""}`);
  return n;
}

function wholeOf(ask: Ask, key: keyof Ask, least: number, most: number): number {
  const n = numberOf(ask, key, least, most);
  if (!Number.isInteger(n)) throw new Error(`${key}=${ask[key]} should be a whole number`);
  return n;
}

function readKeys(text: string): Map<number, string[]> {
  const script = new Map<number, string[]>();
  for (const part of text.split(",").filter(Boolean)) {
    const [at, held, ...rest] = part.split(":");
    const names = (held ?? "").split("+").filter(Boolean);
    if (!/^\d+$/.test(at) || held === undefined || rest.length || names.some((k) => !KEYS[k]))
      throw new Error(`keys=${text} should look like 0:W+Shift,60: with the keys ${Object.keys(KEYS).join(", ")}`);
    script.set(Number(at), names);
  }
  return script;
}

function oneOf<T extends string>(ask: Ask, key: keyof Ask, all: readonly T[]): T {
  const found = all.find((one) => one === ask[key]);
  if (!found) throw new Error(`no ${key} "${ask[key]}": ${all.join(", ")}`);
  return found;
}

function liftUp(type: LiftType, size: number, heightAt: HeightAt): LiftPath {
  const line = type === "t-bar" || type === "platter" ? { ...LINE, low: 0, high: 0 } : LINE;
  const point = (z: number, over: number) => ({ x: 0, y: heightAt(0, z) + over, z });
  const points = [point(0, line.low), point(-line.climb, line.high), point(-size / 2, line.high)];
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].y - points[i - 1].y, points[i].z - points[i - 1].z));
  return { type, name: type, points, cum, total: cum[cum.length - 1] };
}

function worldOn(heightAt: HeightAt, onRoad: boolean, lift: LiftPath | null, stairs: boolean): SimWorld {
  const e = 0.3;
  const lifts: WorldFeatures["lifts"] = lift ? [{ id: lift.type, name: lift.name, type: lift.type, points: lift.points.map((q) => [q.x, q.z]) }] : [];
  return {
    features: { lifts, pistes: [], buildings: [], roads: [], venues: [], spawns: [] },
    heightAt,
    normalAt(x, z, out) {
      if (stairs) return Object.assign(out, { x: 0, y: 1, z: 0 });
      const nx = (heightAt(x - e, z) - heightAt(x + e, z)) / (2 * e);
      const nz = (heightAt(x, z - e) - heightAt(x, z + e)) / (2 * e);
      const l = Math.hypot(nx, 1, nz);
      out.x = nx / l;
      out.y = 1 / l;
      out.z = nz / l;
      return out;
    },
    pisteAt: () => null,
    isOnRoad: () => onRoad,
    collide: () => false,
    liftPath: (id) => (lift && id === lift.type ? lift : null),
  };
}

const MARK = { every: 0.5, half: 3, wide: 0.03, pieces: 12, seen: 5 };
const MARK_CORNERS = MARK.pieces * 6;

/** The steps of the game's stairs, which people climb along the slope through the middle of every step. */
function stairsOf(f: Flight) {
  const boards = new THREE.InstancedMesh(
    new THREE.BoxGeometry(f.half * 2, TREAD_M, f.run / f.steps + 0.03),
    new THREE.MeshLambertMaterial({ color: 0xc9d2da }),
    f.steps,
  );
  const at = new THREE.Matrix4();
  for (let i = 0; i < f.steps; i++) boards.setMatrixAt(i, at.makeTranslation(0, (f.rise * i) / f.steps - TREAD_M / 2, (-f.run * i) / f.steps));
  return { root: new THREE.Group().add(boards), markNear: () => {} };
}

/** Snow with a mark across it every half metre, which shows a sliding foot. */
function groundOf(name: string, heightAt: HeightAt) {
  const { size, across, along } = GROUNDS[name];
  const plane = new THREE.PlaneGeometry(size, size, across, along).rotateX(-Math.PI / 2);
  const at = plane.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) at.setY(i, heightAt(at.getX(i), at.getZ(i)));
  plane.computeVertexNormals();
  const corners: number[] = [];
  const corner = (x: number, z: number) => corners.push(x, heightAt(x, z) + 0.006, z);
  const piece = (2 * MARK.half) / MARK.pieces;
  for (let z = -size / 2; z < size / 2; z += MARK.every)
    for (let i = 0; i < MARK.pieces; i++) {
      const x = -MARK.half + i * piece;
      corner(x, z + MARK.wide);
      corner(x + piece, z + MARK.wide);
      corner(x + piece, z);
      corner(x, z + MARK.wide);
      corner(x + piece, z);
      corner(x, z);
    }
  const marks = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(plane, new THREE.MeshLambertMaterial({ color: 0xf2f4f8, flatShading: true })),
    new THREE.Mesh(marks, new THREE.MeshBasicMaterial({ color: 0x4d6a94 })),
  );
  /** Far marks run together into a blue field, so only those near the person show. */
  const markNear = (z: number) =>
    marks.setDrawRange(Math.max(0, Math.round((z - MARK.seen + size / 2) / MARK.every)) * MARK_CORNERS, ((2 * MARK.seen) / MARK.every) * MARK_CORNERS);
  return { root, markNear };
}

function dispose(root: THREE.Object3D): void {
  root.removeFromParent();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of [m.material ?? []].flat()) mat.dispose();
  });
}

const CELL = { w: 220, h: 290, label: 20 };

function film(query: string) {
  const { name, ask } = readAsk(query);
  if (!Object.hasOwn(GROUNDS, ask.ground)) throw new Error(`no ground "${ask.ground}": ${Object.keys(GROUNDS).join(", ")}`);
  const tier = ask.gfx;
  if (tier !== "low" && tier !== "medium" && tier !== "high") throw new Error(`gfx=${tier} should be low, medium or high`);
  const from = wholeOf(ask, "from", 0, 3600);
  const every = wholeOf(ask, "every", 1, 600);
  const frames = wholeOf(ask, "frames", 1, 24);
  const angle = (numberOf(ask, "angle") * Math.PI) / 180;
  const dist = numberOf(ask, "dist", 1, 100);
  const script = readKeys(ask.keys);
  const heightAt = GROUNDS[ask.ground].height(Math.tan((numberOf(ask, "deg", 0, 60) * Math.PI) / 180));
  const ride = oneOf(ask, "ride", RIDES);
  const gear = oneOf(ask, "gear", GEAR);
  if (ride === "ski" && gear === "none") throw new Error("ride=ski needs gear=skis or gear=board");
  const speed = numberOf(ask, "speed", 0, 30);
  if (speed && ride !== "ski") throw new Error("speed is for ride=ski");
  const liftType = LIFTS.find((type) => type === ride);
  const lift = liftType ? liftUp(liftType, GROUNDS[ask.ground].size, heightAt) : null;
  const world = worldOn(heightAt, numberOf(ask, "road", 0, 1) === 1, lift, !!GROUNDS[ask.ground].flight);

  let clock = 100;
  holdStill(clock);
  performance.now = () => clock * 1000;
  const random = new Rng(1);
  Math.random = () => random.next();
  if (quality.tier !== tier) quality.set(tier as Tier);
  const s = newState(0, 0, 7);
  const p = s.player;
  Object.assign(p, { x: 0, y: heightAt(0, 0), z: 0, yaw: 0, mode: ride === "ski" ? "ski" : "walk", grounded: true, vz: -speed, speed });
  s.stats.warmth = 90;
  s.stats.hasSkis = gear !== "none";
  s.stats.board = gear === "board";
  s.stats.hasLiftPass = true;
  s.stats.intox = numberOf(ask, "drunk", 0, 100);
  const avatar = new Avatar(world.features);
  avatar.board = onBoard(s);
  if (ask.act && !Object.hasOwn(ACTS, ask.act)) throw new Error(`no act "${ask.act}": ${Object.keys(ACTS).join(", ")}`);
  let done = 0;
  if (ask.act) ACTS[ask.act](avatar, () => (done - from) * TICK);
  const stairs = GROUNDS[ask.ground].flight;
  avatar.heightAt = stairs ? () => 0 : heightAt;
  if (stairs) avatar.flightAt = () => stairs;
  const ground = stairs ? stairsOf(stairs) : groundOf(ask.ground, heightAt);
  scene.add(ground.root, avatar.root);
  const spray = new SkiSpray(scene, heightAt);
  const thrownOff = new YardSale(scene, world, avatar);
  wx.now = NOON * 60;
  sky.setTimeOfDay(NOON);
  gfx.setHour(NOON);

  const sheet = document.createElement("canvas");
  sheet.width = CELL.w * frames;
  sheet.height = CELL.h + CELL.label;
  const paper = sheet.getContext("2d")!;
  paper.fillStyle = "#111";
  paper.fillRect(0, 0, sheet.width, sheet.height);
  paper.font = "13px sans-serif";
  paper.fillStyle = "#fff";
  // the canvas is as large as the window: the middle of it goes on the strip
  const cut = Math.min(canvas.width / CELL.w, canvas.height / CELL.h);

  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const speeds: number[] = [];
  const input: SimInput = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  const commands: Command[] = lift ? [{ type: "rideLift", liftId: lift.type }] : [];
  let before: string[] = [];
  const edge = GROUNDS[ask.ground].size / 2 - EDGE_M;
  try {
    for (let at = 0; speeds.length < frames; at++) {
      done = at;
      // three.js takes the ids of its objects from the same numbers: without this, one object more changes how a body falls
      random.reset(at + 1);
      const held = script.get(at);
      if (held) {
        const jumping = input.jumpHeld;
        Object.assign(input, { forward: 0, right: 0, run: false, jumpHeld: false });
        for (const key of held) {
          KEYS[key](input);
          if (PRESSED[key] && !before.includes(key)) commands.push(PRESSED[key]);
        }
        input.jump = !!input.jumpHeld && !jumping;
        input.jumpRelease = !input.jumpHeld && !!jumping;
        input.jumpCharge = input.jumpHeld || input.jumpRelease;
        before = held;
      }
      step(s, input, commands, world, TICK);
      commands.length = 0;
      input.jump = input.jumpRelease = false;
      input.jumpCharge = input.jumpHeld;
      clock += TICK;
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > edge) throw new Error(`${name}: left the made-up ground after ${at} steps`);
      thrownOff.update(s, TICK, false);
      avatar.root.position.set(p.x, p.y, p.z);
      const onSlope = p.mode === "ski" || p.mode === "lift";
      avatar.across = onSlope ? riseAcross(heightAt, p.x, p.z, p.yaw) : 0;
      avatar.update(p, s.stats, TICK, onSlope ? riseAhead(heightAt, p.x, p.z, p.yaw) : 0, clock);
      applyTrickRotation(avatar.root, p);
      const x = p.x + Math.sin(angle) * dist;
      const z = p.z + Math.cos(angle) * dist;
      camera.position.set(x, Math.max(p.y + 1, heightAt(x, z) + 0.4), z);
      camera.lookAt(p.x, p.y + 0.98, p.z);
      camera.updateMatrixWorld();
      spray.update(TICK, s, camera, canvas.height);
      if (at < from || (at - from) % every) continue;
      ground.markNear(p.z);
      sky.update(TICK, camera);
      scene.updateMatrixWorld(true);
      gfx.update(1, avatar.root.position, false);
      // the game skips the shadow on some frames, but every picture here needs its own
      sky.dir.shadow.autoUpdate = true;
      renderer.info.reset();
      gfx.render(scene, camera, true);
      const left = speeds.length * CELL.w;
      const up = p.y - heightAt(p.x, p.z);
      const w = CELL.w * cut;
      const h = CELL.h * cut;
      paper.drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, left, CELL.label, CELL.w - 2, CELL.h);
      paper.fillText(
        `${speeds.length ? "" : `${name}  `}${(at * TICK).toFixed(2)} s  ${p.speed.toFixed(1)} m/s${up > 0.05 ? `  ${up.toFixed(1)} m up` : ""}`,
        left + 4,
        14,
      );
      speeds.push(+p.speed.toFixed(2));
    }
  } finally {
    dispose(ground.root);
    avatar.root.removeFromParent();
    spray.points.removeFromParent();
    scene.getObjectByName("yard-sale")?.removeFromParent();
    scene.getObjectByName(RIDDEN)?.removeFromParent();
  }
  return { case: name, style, gfx: quality.tier, speeds, jpg: sheet.toDataURL("image/jpeg", 0.9) };
}

Object.assign(window, { __movement: { film, cases: Object.keys(CASES), cell: CELL } });
const asked = new URLSearchParams(location.search);
if (!asked.has("wait"))
  for (const name of asked.has("case") ? [asked.get("case")!] : Object.keys(CASES)) {
    asked.set("case", name);
    const img = new Image();
    img.src = film(asked.toString()).jpg;
    document.body.append(img);
    await img.decode();
  }
document.body.dataset.ready = "1";
