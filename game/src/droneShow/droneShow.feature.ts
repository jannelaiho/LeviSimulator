import { deed } from "../sim/deeds";
import * as THREE from "three";
import { audio, ROTOR } from "../audio";
import { Repeat } from "../audio/repeat";
import { defineFeature, type AppContext, type FrameInfo, type Handles } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { Claim, keepStarted } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { person } from "../airporterrands/tourist";
import { FEAT, type Look } from "../npc/rig";
import { hash01 } from "../npc/rng";
import { onFoot } from "../player/onFoot";
import { toRealNewYear } from "../season";
import {
  asideAt,
  CATCH_R,
  DRONES,
  formation,
  GLITCH_S,
  glitching,
  LAND_MAX,
  LAND_MIN,
  LINES,
  markLost,
  payout,
  rogueAt,
  SHOW_ALT,
  SHOW_OFF,
  SPAN,
  TRIGGER_R,
  type Drop,
  type Phase,
  type Take,
} from "./rules";
import { artMaterial } from "../art/hooks";
import { worldShift } from "../net/worldClock";

declare module "../sim/deeds" {
  interface Deeds {
    drone: true;
  }
}

declare module "../features/context" {
  interface Handles {
    droneShow: {
      phase: Phase | null;
      held: "whole" | "wreck" | null;
      rogue: [number, number, number];
      sky: [number, number, number];
      time: number | null;
      force(): void;
      skip(t: number): void;
    };
  }
}

const CLAIMED_KEY = "levi.droneshow.claimed";
const COLORS: [number, number, number][] = [
  [1, 0.9, 0.6],
  [1, 0.4, 0.6],
  [0.6, 0.8, 1],
];

function buildDrone(): THREE.Group {
  const g = new THREE.Group();
  const body = artMaterial("things", new THREE.MeshLambertMaterial({ color: "#2b2f36" }));
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.06), body);
  const arm2 = arm.clone();
  arm2.rotation.y = Math.PI / 2;
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.28), body);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff3b30" }));
  light.position.y = -0.08;
  g.add(arm, arm2, core, light);
  return g;
}

/** a road worker's yellow, so the chief is found in a crowd */
const dressCrew = (l: Look): void => {
  l.jacket = new THREE.Color("#e8b92e");
  l.feat = (l.feat ?? 0) | FEAT.REFLECT;
};

type S = ReturnType<AppContext["state"]>;
type Vec3 = [number, number, number];

interface Show {
  ctx: AppContext;
  events: Handles["events"];
  sq: readonly number[];
  sky: Vec3;
  /** the way from the square to the slope, one metre long */
  ahead: readonly [number, number];
  crew: THREE.Group;
  collector: THREE.Group;
  drone: THREE.Group;
  pos: Float32Array;
  col: Float32Array;
  geo: THREE.BufferGeometry;
  points: THREE.Points;
  claimed: Claim;
  forced: Happening | null;
  today: Happening | null;
  lastMinute: number;
  lastState: S | null;
  tR: number | null;
  phase: Phase | null;
  held: "whole" | "wreck" | null;
  taken: Take | null;
  startedId: string;
  said: number;
  drop: Drop;
  rogue: Vec3;
  slot: [number, number];
  crewAt: [number, number];
  collectorAt: [number, number];
  at: THREE.Vector3;
  target: { x: number; z: number; label: string; icon: string };
  lost: { x: number; z: number; label: string; icon: string };
  marked: boolean;
  tmp: Vec3;
  hum: Repeat;
  motor: { active: boolean; type: number; x: number; y: number; z: number; v: number };
}

const live = (k: Show): Happening | null => (k.today && !k.claimed.has(k.today.id) ? k.today : null);
const dist = (s: S, x: number, z: number): number => Math.hypot(s.player.x - x, s.player.z - z);

const open = (k: Show, x: number, z: number, near: number): boolean => {
  const world = k.ctx.world;
  k.at.set(x, 0, z);
  return Number.isFinite(world.heightAt(x, z)) && Math.abs(world.heightAt(x, z) - near) < 8 && !world.collide(k.at, 1.2) && !world.isOnRoad(x, z);
};

const pick = (k: Show, cx: number, cz: number, a0: number, r0: number, r1: number, seed: number): [number, number] => {
  const base = k.ctx.world.heightAt(cx, cz);
  for (let i = 0; i < 24; i++) {
    const a = a0 + i * 0.26 * (i % 2 ? 1 : -1);
    const r = r0 + (r1 - r0) * hash01(seed, i, 0x6472);
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (open(k, x, z, base)) return [x, z];
  }
  return [cx + Math.cos(a0) * r0, cz + Math.sin(a0) * r0];
};

const reset = (k: Show): void => {
  k.tR = null;
  k.phase = null;
  k.held = null;
  k.taken = null;
  k.startedId = "";
  k.marked = false;
  k.events.setErrand("drone", null);
};

const placeSky = (sky: Vec3, sq: readonly number[], [ax, az]: readonly [number, number], left: number): void => {
  const c = Math.cos(left) * SHOW_OFF;
  const s = Math.sin(left) * SHOW_OFF;
  sky[0] = sq[0] + ax * c + az * s;
  sky[2] = sq[1] + az * c - ax * s;
};

const slotPos = (k: Show, i: number, t: number, px: number, pz: number, out: Vec3): void => {
  const { sky, slot } = k;
  formation(t, i, DRONES, slot);
  const a = Math.atan2(pz - sky[2], px - sky[0]) + Math.PI / 2;
  out[0] = sky[0] + Math.cos(a) * slot[0] * SPAN;
  out[2] = sky[2] + Math.sin(a) * slot[0] * SPAN;
  out[1] = sky[1] + slot[1] * SPAN * 0.8;
};

const begin = (k: Show, h: Happening): void => {
  const { sq, drop, collectorAt } = k;
  k.tR = 0;
  k.startedId = h.id;
  const a0 = hash01(seedT(h), 91, 0x6472) * Math.PI * 2;
  const l = pick(k, sq[0], sq[1], a0, LAND_MIN, LAND_MAX, seedT(h));
  drop.lx = l[0];
  drop.lz = l[1];
  k.lost.x = l[0];
  k.lost.z = l[1];
  drop.ground = k.ctx.world.heightAt(l[0], l[1]);
  const c = pick(k, sq[0], sq[1], Math.atan2(l[1] - sq[1], l[0] - sq[0]) + Math.PI, 45, 60, seedT(h) + 1);
  collectorAt[0] = c[0];
  collectorAt[1] = c[1];
};

const updateSchedule = (k: Show, s: S): void => {
  if (s !== k.lastState) {
    k.lastState = s;
    reset(k);
    k.forced = null;
    k.lastMinute = -1;
  }
  const minute = Math.floor(s.time);
  if (minute !== k.lastMinute) {
    k.lastMinute = minute;
    k.today = k.forced && s.time < k.forced.end ? k.forced : keepStarted(k.events.rules.active(s.time, "drone"), k.today, k.held !== null || k.marked, s.time);
    if (k.startedId && (!k.today || k.today.id !== k.startedId)) reset(k);
  }
};

const placeActors = (k: Show, p: S["player"]): void => {
  const { ctx, crew, collector, crewAt, collectorAt } = k;
  const ground = ctx.world.heightAt(crewAt[0], crewAt[1]);
  crew.position.set(crewAt[0], Number.isFinite(ground) ? ground : 0, crewAt[1]);
  crew.rotation.y = Math.atan2(p.x - crewAt[0], p.z - crewAt[1]);
  collector.position.set(collectorAt[0], ctx.world.heightAt(collectorAt[0], collectorAt[1]), collectorAt[1]);
  collector.rotation.y = Math.atan2(p.x - collectorAt[0], p.z - collectorAt[1]);
};

const fillFormation = (k: Show, showT: number, p: S["player"]): void => {
  const { pos, col, tmp, slot } = k;
  for (let i = 0; i < DRONES; i++) {
    const shape = formation(showT, i, DRONES, slot);
    slotPos(k, i, showT, p.x, p.z, tmp);
    const c = COLORS[shape];
    pos[i * 3] = tmp[0];
    pos[i * 3 + 1] = tmp[1];
    pos[i * 3 + 2] = tmp[2];
    col[i * 3] = c[0];
    col[i * 3 + 1] = c[1];
    col[i * 3 + 2] = c[2];
  }
};

const stepRogue = (k: Show, tR: number, clock: number, p: S["player"]): void => {
  const { pos, col, drop, rogue, drone, ctx } = k;
  if (tR < GLITCH_S) {
    slotPos(k, 0, clock, p.x, p.z, rogue);
    drop.sx = rogue[0];
    drop.sy = rogue[1];
    drop.sz = rogue[2];
    const flick = glitching(tR) && Math.sin(clock * 22) > 0;
    col[0] = 1;
    col[1] = flick ? 0.1 : col[1];
    col[2] = flick ? 0.1 : col[2];
    k.phase = "formation";
    return;
  }
  const prev = k.phase;
  k.phase = rogueAt(tR, drop, rogue);
  if (prev === "formation") {
    ctx.toast(LINES.glitch, "info");
    audio.playOutdoors("zap", rogue[0], rogue[1], rogue[2], { gain: 0.9, ref: 20 });
  }
  const gone = k.held !== null || k.taken === "sell";
  const mark = !gone && markLost(tR);
  if (mark !== k.marked) {
    k.marked = mark;
    k.events.setErrand("drone", mark ? k.lost : null, true);
  }
  if (prev !== "wreck" && k.phase === "wreck" && !gone) {
    ctx.toast(LINES.wreck, "info");
    audio.playOutdoors("clatter", rogue[0], rogue[1], rogue[2], { ref: 10 });
    audio.playOutdoors("crunch", rogue[0], rogue[1], rogue[2], { gain: 0.6, pitch: 1.5, ref: 10 });
  }
  const blink = k.phase === "wreck" ? 0.25 : Math.sin(clock * 14) > 0 ? 1 : 0.25;
  pos[0] = gone ? 0 : rogue[0];
  pos[1] = gone ? -500 : rogue[1];
  pos[2] = gone ? 0 : rogue[2];
  col[0] = blink;
  col[1] = 0.05;
  col[2] = 0.05;
  if (!gone) {
    drone.visible = true;
    const m = k.motor;
    m.active = k.phase !== "wreck";
    m.x = rogue[0];
    m.y = rogue[1];
    m.z = rogue[2];
    m.v = (k.phase === "limp" ? 2 : 8) + Math.sin(clock * 5) * 2;
    drone.position.set(rogue[0], rogue[1], rogue[2]);
    drone.rotation.set(k.phase === "wreck" ? 0.5 : Math.sin(clock * 5) * 0.2, clock * (k.phase === "wreck" ? 0 : 6), k.phase === "wreck" ? 0.4 : 0);
  }
};

const chatter = (k: Show, f: FrameInfo, s: S): void => {
  const { ctx, crewAt, collectorAt } = k;
  if (k.said > 0) k.said -= f.dt;
  else if (live(k) && onFoot(s) && k.tR !== null) {
    const nearCrew = dist(s, crewAt[0], crewAt[1]) < 10;
    const nearCol = dist(s, collectorAt[0], collectorAt[1]) < 10;
    if (nearCrew || nearCol) {
      k.said = 20;
      const lines = nearCrew ? LINES.crew : LINES.collector;
      const [x, z] = nearCrew ? crewAt : collectorAt;
      ctx.npcs.bubbles.say(lines[Math.floor(Math.random() * lines.length)], k.at.set(x, ctx.world.heightAt(x, z) + 2.1, z), {
        who: nearCrew ? "Crew chief" : "Collector",
      });
    }
  }
};

const onFrame = (k: Show, f: FrameInfo): void => {
  const s = f.state;
  updateSchedule(k, s);
  const shown = !!k.today;
  k.motor.active = false;
  k.points.visible = shown;
  const h = live(k);
  k.crew.visible = !!h;
  k.collector.visible = !!h && k.tR !== null;
  if (!shown) {
    k.drone.visible = false;
    return;
  }
  const p = s.player;
  placeActors(k, p);

  if (!f.paused && f.playing) {
    if (h && k.tR === null && onFoot(s) && dist(s, k.sq[0], k.sq[1]) < TRIGGER_R) begin(k, h);
    if (k.tR !== null) k.tR += f.dt;
    if (k.hum.tick(f.dt)) audio.playOutdoors("droneHum", k.sky[0], k.sky[1], k.sky[2], { gain: 0.6, ref: 25 });
  }

  placeSky(k.sky, k.sq, k.ahead, asideAt(toRealNewYear()));
  fillFormation(k, f.clock, p);
  k.drone.visible = false;
  if (k.tR !== null && k.taken !== "return") stepRogue(k, k.tR, f.clock, p);
  k.geo.attributes.position.needsUpdate = true;
  k.geo.attributes.color.needsUpdate = true;
  chatter(k, f, s);
};

const catchable = (k: Show, s: S): boolean =>
  !!live(k) &&
  onFoot(s) &&
  k.held === null &&
  (k.phase === "limp" || k.phase === "wreck") &&
  Math.hypot(s.player.x - k.rogue[0], s.player.z - k.rogue[2]) < CATCH_R;
const atCrew = (k: Show, s: S): boolean => !!live(k) && k.held !== null && onFoot(s) && dist(s, k.crewAt[0], k.crewAt[1]) < 4;
const atCollector = (k: Show, s: S): boolean => !!live(k) && k.held !== null && onFoot(s) && dist(s, k.collectorAt[0], k.collectorAt[1]) < 4;

const settle = (k: Show, take: Take): void => {
  const h = live(k);
  if (!h || k.held === null) return;
  const wreck = k.held === "wreck";
  const eur = payout(take, wreck);
  k.claimed.set(h.id);
  k.taken = take;
  const [x, z] = take === "return" ? k.crewAt : k.collectorAt;
  const y = k.ctx.world.heightAt(x, z) + 1.4;
  audio.playOutdoors(take === "return" ? "clack" : "cash", x, y, z, { gain: 0.7 });
  if (take === "return") audio.playOutdoors("cheer", x, y, z, { gain: 0.6, delay: 0.5 });
  deed(k.ctx.state(), "drone");
  const text = take === "return" ? (wreck ? LINES.returnedWreck(eur) : LINES.returned(eur)) : wreck ? LINES.soldWreck(eur) : LINES.sold(eur);
  k.held = null;
  k.events.setErrand("drone", null);
  k.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } });
};

function registerActions(k: Show): void {
  const { ctx } = k;
  ctx.onDispose(
    registerAction({
      id: "droneShow.catch",
      key: "E",
      priority: PRIORITY.event - 10,
      label: (s) => (catchable(k, s) ? (k.phase === "limp" ? "Catch the drone" : "Pick up the wrecked drone") : null),
      run: (s) => {
        if (!catchable(k, s)) return false;
        k.held = k.phase === "limp" ? "whole" : "wreck";
        audio.playOutdoors("block", k.rogue[0], k.rogue[1], k.rogue[2], { gain: 0.6, pitch: 1.4 });
        ctx.toast(k.held === "whole" ? LINES.caught : LINES.pickWreck, "info");
        k.marked = false;
        k.events.setErrand("drone", k.target);
      },
      at: () => (live(k) && k.held === null && (k.phase === "limp" || k.phase === "wreck") ? { x: k.rogue[0], y: k.rogue[1], z: k.rogue[2] } : null),
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "droneShow.return",
      key: "E",
      priority: PRIORITY.event - 10,
      label: (s) => (atCrew(k, s) ? `Hand it back to the crew (€${payout("return", k.held === "wreck")})` : null),
      run: (s) => {
        if (!atCrew(k, s)) return false;
        settle(k, "return");
      },
      at: () => (live(k) && k.held ? { x: k.crewAt[0], y: ctx.world.heightAt(k.crewAt[0], k.crewAt[1]), z: k.crewAt[1] } : null),
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "droneShow.sell",
      key: "E",
      priority: PRIORITY.event - 10,
      label: (s) => (atCollector(k, s) ? `Sell it to the collector (€${payout("sell", k.held === "wreck")})` : null),
      run: (s) => {
        if (!atCollector(k, s)) return false;
        settle(k, "sell");
      },
      at: () => (live(k) && k.held ? { x: k.collectorAt[0], y: ctx.world.heightAt(k.collectorAt[0], k.collectorAt[1]), z: k.collectorAt[1] } : null),
    }),
  );
}

const forceShow = (k: Show): void => {
  const now = k.ctx.state().time;
  k.claimed.forget();
  reset(k);
  k.forced = {
    id: `debug:drone:${Math.round(now + worldShift())}`,
    wofs: worldShift(),
    kind: "drone",
    icon: "🛸",
    title: "",
    place: "",
    blurb: "",
    x: k.sq[0],
    z: k.sq[1],
    start: now - 1,
    end: now + 180,
    announce: -1,
    surprise: true,
  };
  k.lastMinute = -1;
};

function createShow(ctx: AppContext): Show {
  const events = ctx.get("events");
  const sq = events.places.square;
  const { path } = events.places.torch;
  const slope = path.at(path.total / 2);
  const away = Math.hypot(slope[0] - sq[0], slope[1] - sq[1]) || 1;
  const ahead = [(slope[0] - sq[0]) / away, (slope[1] - sq[1]) / away] as const;
  const sky: Vec3 = [0, ctx.world.heightAt(sq[0], sq[1]) + SHOW_ALT, 0];
  placeSky(sky, sq, ahead, 0);
  const crew = person(ctx, "drone:crew", dressCrew, "local").at;
  const collector = person(ctx, "drone:collector").at;
  const drone = buildDrone();
  drone.visible = false;

  const pos = new Float32Array(DRONES * 3);
  const col = new Float32Array(DRONES * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(
    geo,
    artMaterial(
      "sparks",
      new THREE.PointsMaterial({ size: 3.2, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    ),
  );
  points.frustumCulled = false;
  points.visible = false;
  ctx.scene.add(points, drone);

  const crewAt: [number, number] = [sq[0] + 6, sq[1] + 3];
  return {
    ctx,
    events,
    sq,
    sky,
    ahead,
    crew,
    collector,
    drone,
    pos,
    col,
    geo,
    points,
    claimed: new Claim(CLAIMED_KEY),
    forced: null,
    today: null,
    lastMinute: -1,
    lastState: null,
    tR: null,
    phase: null,
    held: null,
    taken: null,
    startedId: "",
    said: 0,
    drop: { sx: 0, sy: 0, sz: 0, lx: 0, lz: 0, ground: 0 },
    rogue: [0, 0, 0],
    slot: [0, 0],
    crewAt,
    collectorAt: [sq[0], sq[1]],
    at: new THREE.Vector3(),
    target: { x: crewAt[0], z: crewAt[1], label: "Crew chief with the show", icon: "🛸" },
    lost: { x: sq[0], z: sq[1], label: "Lost drone", icon: "🛸" },
    marked: false,
    tmp: [0, 0, 0],
    hum: new Repeat(1.8),
    motor: { active: false, type: ROTOR, x: 0, y: 0, z: 0, v: 0 },
  };
}

export default defineFeature("droneShow", {
  after: ["events"],
  mount(ctx) {
    const k = createShow(ctx);
    audio.motors.push(k.motor);
    ctx.onFrame("afterNpcs", (f) => onFrame(k, f));
    registerActions(k);

    const handle = {
      get phase() {
        return k.phase;
      },
      get held() {
        return k.held;
      },
      get rogue() {
        return k.rogue;
      },
      get sky() {
        return k.sky;
      },
      get collector() {
        return { x: k.collectorAt[0], z: k.collectorAt[1] };
      },
      get time() {
        return k.tR;
      },
      force: () => forceShow(k),
      skip(t: number) {
        if (k.tR !== null) k.tR += t;
      },
    };
    ctx.debug("droneShow", handle);
    ctx.onDispose(() => {
      reset(k);
      audio.motors.splice(audio.motors.indexOf(k.motor), 1);
      ctx.scene.remove(k.points, k.drone);
      k.geo.dispose();
      k.drone.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
