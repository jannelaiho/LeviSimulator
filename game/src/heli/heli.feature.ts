import { FlatRotor } from "./rotorSound";
import { heliLanding } from "./landing";
import * as THREE from "three";
import { defineFeature, type AppContext, type FrameInfo, type Handles, type TickInfo } from "../features/context";
import { addCounterExtra } from "../ui/counterExtras";
import { freezeInput } from "../player/freezeInput";
import { PRIORITY, registerAction } from "../player/actions";
import { FilmFrame } from "../cutscene/film";
import { bindHoldSkip } from "../cutscene/holdSkip";
import { settleOn } from "../sim/hopSpots";
import type { MenuEntry } from "../sim/items";
import type { SimState } from "../sim";
import { FARE } from "./fares";
import { chaseCamera, flightSeconds, heliAt, headingTo, filmStart, type Pose, type Spot } from "./flight";
import { buildHelicopter, SKID_Y } from "./model";
import { xcNet, type XcHit } from "../sim/xcTrack";
import { findSite, PAD_R, type Probes, type Site } from "./site";
import { findStand, type Spot3 } from "./padShare";
import { setCullReachScale } from "../render/budget";
import { pointAnchor } from "../place/anchors";

export interface Heli {
  pad: { x: number; z: number } | null;
  padPose: Pose | null;
  /** takes the pad's helicopter away while a player flies it themselves (true), and puts it back on the pad (false) */
  lend(out: boolean): void;
  /** hides the pad's parked helicopter while another player's stands in its place */
  giveWay(on: boolean): void;
  /** ground beside the pad for a second rented helicopter, or null when there is none */
  standBeside(occupied: (at: Spot3) => boolean): { x: number; z: number } | null;
  readonly riding: boolean;
  /** where the pad's helicopter stands, on the pad or by the landing, or null while it is away or flies */
  readonly standing: Pose | null;
  selfFly: { label: string; price: number; start(s: SimState): boolean } | null;
}

declare module "../features/context" {
  interface Handles {
    heli: Heli;
  }
}

/** metres south-east of the landing point where the airport flight begins, on the fell's flank; the map ends 2700 m from its centre, so the whole flight and its camera stay on built ground */
const AIR_START: readonly [number, number] = [250, 1700];
/** the low-end distance cull is sized for a walker; at cruise speed it would reveal scenery a few seconds ahead of the camera */
const FILM_CULL_SCALE = 8;
const LINE_S = 8;
const SHORT = "Helicopter to the fell";
const FILM_LINE = "Helicopter to the fell top";
/** seconds at the start in which keys do not skip, so the key that started the ride cannot end it */
const GRACE_S = 0.6;
/** seconds the rotors take to wind down after landing */
const WIND_DOWN_S = 4;
/** metres from the camera at which a landed helicopter flies home to its pad unseen */
const HOME_M = 110;
const ROW = "heli:";

interface Run {
  s: SimState;
  from: Spot;
  to: Spot;
  parkYaw: number;
  endYaw: number;
  u0: number;
  dur: number;
  t: number;
}

function padTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#3b4046";
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "#e8c53a";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(64, 64, 56, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#f2f2f0";
  g.fillRect(36, 34, 11, 60);
  g.fillRect(81, 34, 11, 60);
  g.fillRect(36, 58, 56, 11);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function segDist(x: number, z: number, a: readonly number[], b: readonly number[]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
  return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
}

/** where the pad is wanted: the open ground below Ravintola Winkkari, south-west of the Front Slope spot */
const PAD_NEAR: readonly [number, number] = [pointAnchor("heli.padNear").x, pointAnchor("heli.padNear").z];

interface Hs {
  ctx: AppContext;
  world: AppContext["simWorld"];
  groundAt: (x: number, z: number) => number;
  profiles: Handles["profiles"];
  handle: Heli;
  top: { x: number; z: number };
  site: Site;
  padPose: Pose;
  heli: ReturnType<typeof buildHelicopter>;
  rotor: FlatRotor;
  hold: ReturnType<typeof bindHoldSkip>["hold"];
  film: FilmFrame;
  pose: Pose;
  at: Pose;
  eye: Spot;
  look: Spot;
  look3: THREE.Vector3;
  run: Run | null;
  rpm: number;
  atHome: boolean;
  lent: boolean;
  gaveWay: boolean;
}

function padProbes(ctx: AppContext, place: NonNullable<AppContext["world"]["placement"]>): Probes {
  const world = ctx.simWorld;
  const f = ctx.world.features;
  const ground = (x: number, z: number): number => world.heightAt(x, z);
  const xc = xcNet(f);
  const xcHit: XcHit = { trail: 0, seg: 0, u: 0, s: 0, tx: 0, tz: 0, hw: 0, uc: 0, wide: false, lit: false, lane: 0, curv: 0 };
  const deck = (x: number, z: number): boolean => (ctx.world.roadDeckAt?.(x, z) ?? 0) > 0.01;
  const onTrack = (x: number, z: number, r: number): boolean => {
    if (world.pisteAt(x, z) || world.isOnRoad(x, z) || world.isOnPath?.(x, z) || deck(x, z)) return true;
    if (xc.at(x, z, xcHit, r)) return true;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (world.pisteAt(px, pz) || world.isOnPath?.(px, pz) || deck(px, pz)) return true;
    }
    for (const pi of f.pistes) {
      if (pi.area) continue;
      for (let i = 1; i < pi.points.length; i++) if (segDist(x, z, pi.points[i - 1], pi.points[i]) < r) return true;
    }
    return false;
  };
  return {
    heightAt: ground,
    clear: (x, z, r) =>
      !place.occHit(x, z, r) &&
      !place.obstacleNear(x, z, r) &&
      !place.nearBuilding(x, z, r) &&
      place.roadEdge(x, z) > r &&
      !onTrack(x, z, r) &&
      !world.collide({ x, y: ground(x, z), z }, r),
  };
}

function buildPad(site: Site, heli: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  const base = site.top - site.low + 1.2;
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(PAD_R, PAD_R, base, 28), [
    new THREE.MeshStandardMaterial({ color: "#7d8288", roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: "#7d8288", roughness: 0.9 }),
  ]);
  slab.position.set(site.x, site.top + 0.08 - base / 2, site.z);
  group.add(slab);
  const lamp = new THREE.MeshBasicMaterial({ color: "#ffb84a" });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), lamp);
    l.position.set(site.x + Math.cos(a) * (PAD_R - 0.4), site.top + 0.2, site.z + Math.sin(a) * (PAD_R - 0.4));
    group.add(l);
  }
  group.add(heli);
  return group;
}

const ground = (k: Hs, x: number, z: number): number => k.world.heightAt(x, z);

const put = (k: Hs, p: Pose): void => {
  Object.assign(k.at, p);
  k.heli.group.position.set(p.x, p.y, p.z);
  k.heli.group.rotation.y = p.yaw;
};

const nearPad = (k: Hs, s: SimState, extra = 3): boolean => Math.hypot(s.player.x - k.site.x, s.player.z - k.site.z) < PAD_R + extra;
const hurt = (s: SimState): boolean => !!(s.player.fall || s.player.trip || s.player.liftDrop || s.blackout);

const landing = (k: Hs): { me: [number, number]; heli: [number, number] } => {
  const me = settleOn(k.world, k.top.x, k.top.z) ?? [k.top.x, k.top.z];
  const h = settleOn(k.world, me[0] + 9, me[1] + 7) ?? [me[0] + 9, me[1] + 7];
  return { me, heli: h };
};

function fly(k: Hs, s: SimState, origin: "pad" | "airport"): boolean {
  const { ctx, padPose, top } = k;
  if (k.run) return false;
  // the airport counter has taken its fare already, so the helicopter comes from elsewhere then
  if (k.lent || k.gaveWay) k.heli.group.visible = true;
  if (origin === "pad") {
    if (s.stats.money < FARE.pad) return false;
    s.stats.money -= FARE.pad;
  }
  const to = landing(k);
  const end: Spot = { x: to.heli[0], y: ground(k, to.heli[0], to.heli[1]) + SKID_Y, z: to.heli[1] };
  let from: Spot;
  const u0 = filmStart(origin === "pad", k.gaveWay);
  if (origin === "pad") from = { x: padPose.x, y: padPose.y, z: padPose.z };
  else {
    const ax = top.x + AIR_START[0];
    const az = top.z + AIR_START[1];
    from = { x: ax, y: ground(k, ax, az), z: az };
  }
  const parkYaw = origin === "pad" ? padPose.yaw : headingTo(from, end);
  k.run = {
    s,
    from,
    to: end,
    parkYaw,
    endYaw: headingTo(from, end) + 0.5,
    u0,
    dur: flightSeconds(Math.hypot(end.x - from.x, end.z - from.z)) * (1 - u0),
    t: 0,
  };
  k.atHome = false;
  setCullReachScale(FILM_CULL_SCALE);
  k.film.open();
  // the airport has just shown it on black
  if (origin === "pad") k.film.say(FILM_LINE, undefined, LINE_S);
  ctx.push({ type: "teleport", x: to.me[0], z: to.me[1], yaw: headingTo({ x: to.me[0], z: to.me[1] }, end), apart: true });
  return true;
}

function land(k: Hs, done: Run, how: "end" | "skip" | "abort"): void {
  k.run = null;
  k.film.close();
  setCullReachScale(1);
  if (how === "abort") return;
  put(k, { x: done.to.x, y: done.to.y, z: done.to.z, yaw: done.endYaw });
  k.ctx.rig.snap();
  k.profiles.save(done.s);
}

// the player stays put in their own time while it plays, whatever keys were already held
const onBeforeStep = (k: Hs, t: TickInfo): void => {
  if (!k.run) return;
  const i = t.input;
  freezeInput(i);
};

// the camera moves before the world reads it (sky dome, chunk and forest culling follow the camera, not the player)
const onCamera = (k: Hs, fr: FrameInfo): void => {
  const { ctx, pose, eye, look } = k;
  const dt = fr.paused ? 0 : fr.dt;
  const run = k.run;
  if (run) {
    if (fr.state !== run.s || !ctx.playing()) return land(k, run, "abort");
    run.t += dt;
    k.hold.frame(dt);
    if (!k.run) return;
    k.film.frame(dt, k.hold.holding);
    const u = run.u0 + (1 - run.u0) * Math.min(1, run.t / run.dur);
    heliAt(run.from, run.to, run.parkYaw, run.endYaw, u, k.groundAt, pose);
    put(k, pose);
    k.rpm = Math.min(1, k.rpm + dt / 1.2);
    k.heli.spin(dt, k.rpm);
    k.rotor.update(k.rpm, 40, 0, fr.paused);
    chaseCamera(pose, u, eye, look);
    eye.y = Math.max(eye.y, ground(k, eye.x, eye.z) + 3);
    ctx.camera.position.set(eye.x, eye.y, eye.z);
    ctx.camera.up.set(0, 1, 0);
    ctx.camera.lookAt(k.look3.set(look.x, look.y, look.z));
    if (run.t >= run.dur) land(k, run, "end");
  }
};

const onSky = (k: Hs, fr: FrameInfo): void => {
  const { ctx, heli } = k;
  const dt = fr.paused ? 0 : fr.dt;
  if (k.run) return;
  if (k.rpm > 0) {
    k.rpm = Math.max(0, k.rpm - dt / WIND_DOWN_S);
    heli.spin(dt, k.rpm);
  }
  k.rotor.update(k.rpm, 0, 0, fr.paused, Math.max(0, 1 - ctx.camera.position.distanceTo(heli.group.position) / 80));
  if (!k.atHome && !k.lent && ctx.camera.position.distanceTo(heli.group.position) > HOME_M) {
    put(k, k.padPose);
    k.atHome = true;
    heli.group.visible = !k.gaveWay;
  }
};

function registerCounter(k: Hs): void {
  const { ctx, handle } = k;
  const rows = (): MenuEntry[] => {
    const own = handle.selfFly;
    const list: MenuEntry[] = [{ kind: "action", id: `${ROW}pad`, label: "Helicopter to the fell top", short: SHORT, price: FARE.pad }];
    if (own) list.push({ kind: "action", id: `${ROW}fly`, label: own.label, price: own.price });
    return list;
  };
  ctx.onDispose(
    addCounterExtra({
      rows: () => [],
      pick: (e) => {
        if (!e.id.startsWith(ROW)) return false;
        const s = ctx.state();
        if (!nearPad(k, s, 6) || k.run) return true;
        if (k.lent) return true;
        if (e.id === `${ROW}fly`) handle.selfFly?.start(s);
        else if (s.stats.money < FARE.pad) ctx.toast(`The pilot wants €${FARE.pad}. You do not have it.`, "bad");
        else fly(k, s, "pad");
        return true;
      },
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "heli:pad",
      priority: PRIORITY.door,
      label: (s) =>
        !k.run && !k.lent && nearPad(k, s) && s.player.mode === "walk" && s.player.grounded && !hurt(s) ? "Take the helicopter to the fell top" : null,
      run: () =>
        ctx.ui.openCounter(
          "Levi Helipad",
          "scenic flights",
          "“Top of the fell? Ten minutes you will not forget.” It is four.",
          rows,
          () => nearPad(k, ctx.state(), 6) && !k.lent,
        ),
    }),
  );
}

export default defineFeature("heli", {
  after: ["airport", "profiles", "interiors"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const top0 = ((p) => (p ? { x: p[0], z: p[1] } : null))(heliLanding(ctx.world.features.lifts));
    const place = ctx.world.placement;
    const handle: Heli = { pad: null, padPose: null, lend: () => {}, giveWay: () => {}, standBeside: () => null, riding: false, standing: null, selfFly: null };
    if (!top0 || !place) return handle;
    const probes = padProbes(ctx, place);
    const site = findSite(PAD_NEAR, probes);
    if (!site) return handle;

    const heli = buildHelicopter();
    const group = buildPad(site, heli.group);
    const padPose: Pose = { x: site.x, y: site.top + 0.08 + SKID_Y, z: site.z, yaw: 2.4 };
    const bound = bindHoldSkip(
      ctx.app,
      () => !!k.run,
      () => !!k.run && k.run.t >= GRACE_S,
      () => k.run && land(k, k.run, "skip"),
    );
    const k: Hs = {
      ctx,
      world: ctx.simWorld,
      groundAt: (x, z) => ctx.simWorld.heightAt(x, z),
      profiles,
      handle,
      top: top0,
      site,
      padPose,
      heli,
      rotor: new FlatRotor(),
      hold: bound.hold,
      film: new FilmFrame(ctx.app),
      pose: { x: 0, y: 0, z: 0, yaw: 0 },
      at: { x: 0, y: 0, z: 0, yaw: 0 },
      eye: { x: 0, y: 0, z: 0 },
      look: { x: 0, y: 0, z: 0 },
      look3: new THREE.Vector3(),
      run: null,
      rpm: 0,
      atHome: true,
      lent: false,
      gaveWay: false,
    };
    put(k, padPose);
    handle.pad = { x: site.x, z: site.z };
    handle.padPose = padPose;
    handle.lend = (out) => {
      k.lent = out;
      heli.group.visible = !out;
      if (out || k.run) return;
      put(k, padPose);
      k.atHome = true;
      k.rpm = 0;
      heli.group.visible = !k.gaveWay;
    };
    handle.giveWay = (on) => {
      k.gaveWay = on;
      if (k.atHome && !k.lent) heli.group.visible = !on;
    };
    handle.standBeside = (occupied) => findStand(padPose, probes, occupied);
    Object.defineProperty(handle, "riding", { get: () => !!k.run });
    Object.defineProperty(handle, "standing", { get: () => (k.run || !heli.group.visible ? null : k.at) });
    ctx.world.root.add(group);
    ctx.onDispose(() => {
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && !heli.group.getObjectById(m.id)) m.geometry.dispose();
      });
    });
    ctx.onDispose(() => k.rotor.stop());
    ctx.onDispose(() => bound.dispose());
    ctx.onDispose(() => k.film.dispose());

    ctx.onTick("beforeStep", (t) => onBeforeStep(k, t));
    ctx.onFrame("camera", (fr) => onCamera(k, fr));
    ctx.onFrame("sky", (fr) => onSky(k, fr));
    ctx.onPromptOverride(() => (k.run ? "" : null));
    registerCounter(k);

    ctx.maybe("airport")?.rides.push({
      id: "helicopter",
      label: "Helicopter to the fell top",
      short: SHORT,
      price: FARE.airport,
      caption: FILM_LINE,
      silent: true,
      land: (s) => void fly(k, s, "airport"),
    });

    ctx.debug("heli", {
      pad: handle.pad,
      fly: (origin: "pad" | "airport" = "pad") => fly(k, ctx.state(), origin),
      get running() {
        return !!k.run;
      },
      landing: () => landing(k),
      visit: () => ctx.push({ type: "teleport", x: site.x + PAD_R + 2, z: site.z, yaw: Math.PI / 2 }),
    });
    return handle;
  },
});
