/**
 * Helicopter rides to the top of the fell. A helipad in the village (a marker on the map, E on the pad) and a third
 * way out of the airport doors both fly the same short film: the player is set down at the Glacier Express top at once, then a
 * chase camera follows the helicopter from the pad (or in from the south, for the airport) and lands it beside them.
 * Holding any key or a finger on the screen skips the film. Only the player's own screen sees the helicopter; others see them at the top.
 *
 * Debug: window.__levi.heli. `buildHelicopter()` (model.ts) is the reusable model.
 */
import { FlatRotor } from "./rotorSound";
import { heliLanding } from "./landing";
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { addCounterExtra } from "../ui/counterExtras";
import { TOUCH } from "../ui/device";
import { PRIORITY, registerAction } from "../player/actions";
import { bindHoldSkip } from "../cutscene/holdSkip";
import { settleOn } from "../sim/hopSpots";
import type { MenuEntry } from "../sim/items";
import type { SimState } from "../sim";
import { chaseCamera, flightSeconds, heliAt, headingTo, LIFT_U, type Pose, type Spot } from "./flight";
import { buildHelicopter, SKID_Y } from "./model";
import { xcNet, type XcHit } from "../sim/xcTrack";
import { findSite, PAD_R, type Site } from "./site";

export interface Heli {
  /** the village helipad, once found (null when the world has no room for it) */
  pad: { x: number; z: number } | null;
  /** where the helicopter stands on the pad, skids on its deck */
  padPose: Pose | null;
  /** takes the pad's helicopter away while a player flies it themselves (true), and puts it back on the pad (false) */
  lend(out: boolean): void;
  /** the film is playing */
  readonly riding: boolean;
  /** a counter row that lets the player fly it themselves (fly.feature.ts); start() is false when refused */
  selfFly: { label: string; price: number; start(s: SimState): boolean } | null;
}

declare module "../features/context" {
  interface Handles {
    heli: Heli;
  }
}

/** euros: from the village, and from the airport (which also covers the flight in from the south) */
export const FARE = { pad: 140, airport: 320 } as const;
/** metres south-east of the landing point where the airport flight begins, on the fell's flank; the map ends 2700 m from its centre, so the whole flight and its camera stay on built ground */
const AIR_START: readonly [number, number] = [250, 1700];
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
const PAD_NEAR: readonly [number, number] = [-1451, -1563];

export default defineFeature("heli", {
  after: ["airport", "profiles", "interiors"],
  mount(ctx) {
    const world = ctx.simWorld;
    const profiles = ctx.get("profiles");
    const f = ctx.world.features;
    const top0 = ((p) => (p ? { x: p[0], z: p[1] } : null))(heliLanding(f.lifts));
    const place = ctx.world.placement;
    const handle: Heli = { pad: null, padPose: null, lend: () => {}, riding: false, selfFly: null };
    if (!top0 || !place) return handle;
    const top = top0;

    const ground = (x: number, z: number): number => world.heightAt(x, z);
    const xc = xcNet(f);
    const xcHit: XcHit = { trail: 0, seg: 0, u: 0, s: 0, tx: 0, tz: 0, hw: 0, uc: 0, wide: false, lit: false, lane: 0, curv: 0 };
    const deck = (x: number, z: number): boolean => (ctx.world.roadDeckAt?.(x, z) ?? 0) > 0.01;
    /** a piste, ski track, path or road or parking deck within r metres: the rim and the middle are probed */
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
    const site: Site | null = findSite(PAD_NEAR, {
      heightAt: ground,
      clear: (x, z, r) =>
        !place.occHit(x, z, r) &&
        !place.obstacleNear(x, z, r) &&
        !place.nearBuilding(x, z, r) &&
        place.roadEdge(x, z) > r &&
        !onTrack(x, z, r) &&
        !world.collide({ x, y: ground(x, z), z }, r),
    });
    if (!site) return handle;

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
    const heli = buildHelicopter();
    const padPose: Pose = { x: site.x, y: site.top + 0.08 + SKID_Y, z: site.z, yaw: 2.4 };
    const put = (p: Pose): void => {
      heli.group.position.set(p.x, p.y, p.z);
      heli.group.rotation.y = p.yaw;
    };
    put(padPose);
    group.add(heli.group);
    let lent = false;
    handle.pad = { x: site.x, z: site.z };
    handle.padPose = padPose;
    handle.lend = (out) => {
      lent = out;
      heli.group.visible = !out;
      if (out || run) return;
      put(padPose);
      atHome = true;
      rpm = 0;
    };
    Object.defineProperty(handle, "riding", { get: () => !!run });
    ctx.world.root.add(group);
    ctx.onDispose(() => {
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && !heli.group.getObjectById(m.id)) m.geometry.dispose();
      });
    });

    const pose: Pose = { x: 0, y: 0, z: 0, yaw: 0 };
    const eye: Spot = { x: 0, y: 0, z: 0 };
    const look: Spot = { x: 0, y: 0, z: 0 };
    const look3 = new THREE.Vector3();
    let run: Run | null = null;
    let rpm = 0;
    const rotor = new FlatRotor();
    ctx.onDispose(() => rotor.stop());
    let atHome = true;

    const nearPad = (s: SimState, extra = 3): boolean => Math.hypot(s.player.x - site.x, s.player.z - site.z) < PAD_R + extra;
    const hurt = (s: SimState): boolean => !!(s.player.fall || s.player.trip || s.player.liftDrop || s.blackout);

    /** the player's spot and the helicopter's spot at the landing point */
    const landing = (): { me: [number, number]; heli: [number, number] } => {
      const me = settleOn(world, top0.x, top0.z) ?? [top0.x, top0.z];
      const h = settleOn(world, me[0] + 9, me[1] + 7) ?? [me[0] + 9, me[1] + 7];
      return { me, heli: h };
    };

    /** Takes the village fare, puts the player at the top and starts the film from the pad or in from the south. */
    function fly(s: SimState, origin: "pad" | "airport"): boolean {
      if (run) return false;
      // the airport counter has taken its fare already, so the helicopter comes from elsewhere then
      if (lent) heli.group.visible = true;
      // the airport counter has taken its fare already
      if (origin === "pad") {
        if (s.stats.money < FARE.pad) return false;
        s.stats.money -= FARE.pad;
      }
      const to = landing();
      const end: Spot = { x: to.heli[0], y: ground(to.heli[0], to.heli[1]) + SKID_Y, z: to.heli[1] };
      let from: Spot;
      let u0 = 0;
      if (origin === "pad") from = { x: padPose.x, y: padPose.y, z: padPose.z };
      else {
        const ax = top.x + AIR_START[0];
        const az = top.z + AIR_START[1];
        from = { x: ax, y: ground(ax, az), z: az };
        u0 = LIFT_U;
      }
      const parkYaw = origin === "pad" ? padPose.yaw : headingTo(from, end);
      run = {
        s,
        from,
        to: end,
        parkYaw,
        endYaw: headingTo(from, end) + 0.5,
        u0,
        dur: flightSeconds(Math.hypot(end.x - from.x, end.z - from.z)) * (1 - u0),
        t: 0,
      };
      atHome = false;
      ctx.push({ type: "teleport", x: to.me[0], z: to.me[1], yaw: headingTo({ x: to.me[0], z: to.me[1] }, end) });
      return true;
    }

    function land(done: Run, how: "end" | "skip" | "abort"): void {
      run = null;
      if (how === "abort") return;
      put({ x: done.to.x, y: done.to.y, z: done.to.z, yaw: done.endYaw });
      ctx.rig.snap();
      profiles.save(done.s);
    }

    // skipping takes a hold (src/cutscene/holdSkip.ts)
    const bound = bindHoldSkip(
      ctx.app,
      () => !!run,
      () => !!run && run.t >= GRACE_S,
      () => run && land(run, "skip"),
    );
    const hold = bound.hold;
    ctx.onDispose(() => bound.dispose());

    // the player stays put in their own time while it plays, whatever keys were already held
    ctx.onTick("beforeStep", (t) => {
      if (!run) return;
      const i = t.input;
      i.forward = 0;
      i.right = 0;
      i.run = false;
      i.jump = false;
      i.jumpHeld = false;
      i.jumpCharge = false;
      i.jumpRelease = false;
      i.aim = false;
    });

    // the camera moves before the world reads it (sky dome, chunk and forest culling follow the camera, not the player)
    ctx.onFrame("camera", (fr) => {
      const dt = fr.paused ? 0 : fr.dt;
      if (run) {
        if (fr.state !== run.s || !ctx.playing()) return land(run, "abort");
        run.t += dt;
        hold.frame(dt);
        if (!run) return;
        const u = run.u0 + (1 - run.u0) * Math.min(1, run.t / run.dur);
        heliAt(run.from, run.to, run.parkYaw, run.endYaw, u, ground, pose);
        put(pose);
        rpm = Math.min(1, rpm + dt / 1.2);
        heli.spin(dt, rpm);
        rotor.update(rpm, 40, 0, fr.paused);
        chaseCamera(pose, u, eye, look);
        eye.y = Math.max(eye.y, ground(eye.x, eye.z) + 3);
        ctx.camera.position.set(eye.x, eye.y, eye.z);
        ctx.camera.up.set(0, 1, 0);
        ctx.camera.lookAt(look3.set(look.x, look.y, look.z));
        if (run.t >= run.dur) land(run, "end");
      }
    });

    ctx.onFrame("sky", (fr) => {
      const dt = fr.paused ? 0 : fr.dt;
      if (run) return;
      if (rpm > 0) {
        rpm = Math.max(0, rpm - dt / WIND_DOWN_S);
        heli.spin(dt, rpm);
      }
      rotor.update(rpm, 0, 0, fr.paused, Math.max(0, 1 - ctx.camera.position.distanceTo(heli.group.position) / 80));
      // a landed helicopter flies home to its pad once nobody is looking
      if (!atHome && !lent && ctx.camera.position.distanceTo(heli.group.position) > HOME_M) {
        put(padPose);
        atHome = true;
      }
    });

    ctx.onPromptOverride(() => (run ? (TOUCH ? "Hold to skip" : "Hold any key to skip") : null));

    const rows = (): MenuEntry[] => {
      const own = handle.selfFly;
      const list: MenuEntry[] = [{ kind: "action", id: `${ROW}pad`, label: "Helicopter to the fell top", price: FARE.pad }];
      if (own) list.push({ kind: "action", id: `${ROW}fly`, label: own.label, price: own.price });
      return list;
    };
    ctx.onDispose(
      addCounterExtra({
        rows: () => [],
        pick: (e) => {
          if (!e.id.startsWith(ROW)) return false;
          const s = ctx.state();
          if (!nearPad(s, 6) || run) return true;
          if (lent) return true;
          if (e.id === `${ROW}fly`) handle.selfFly?.start(s);
          else if (s.stats.money < FARE.pad) ctx.toast(`The pilot wants €${FARE.pad}. You do not have it.`, "bad");
          else fly(s, "pad");
          return true;
        },
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "heli:pad",
        priority: PRIORITY.door,
        // while it is out on a rented flight the pad has nothing to offer
        label: (s) => (!run && !lent && nearPad(s) && s.player.mode === "walk" && s.player.grounded && !hurt(s) ? "Helicopter to the fell top" : null),
        run: () =>
          ctx.ui.openCounter(
            "Levi Helipad",
            "scenic flights",
            "A pilot in sunglasses, indoors, at −20 °C, leans on the skid. “Top of the fell? Ten minutes of your life you will not forget.” It is four minutes.",
            rows,
            // renting it closes the counter: the player is in the pilot's seat
            () => nearPad(ctx.state(), 6) && !lent,
          ),
      }),
    );

    // the third way out of the airport doors: in from the south over the slopes, onto the Glacier Express top
    ctx.maybe("airport")?.rides.push({
      id: "helicopter",
      label: "Helicopter to the fell top",
      price: FARE.airport,
      caption: "Helicopter · the forest turns to fell, the fell turns to a very large hill",
      silent: true,
      land: (s) => void fly(s, "airport"),
    });

    ctx.debug("heli", {
      pad: handle.pad,
      fly: (origin: "pad" | "airport" = "pad") => fly(ctx.state(), origin),
      get running() {
        return !!run;
      },
      landing,
      /** puts the player on the pad, for tests and screenshots */
      visit: () => ctx.push({ type: "teleport", x: site.x + PAD_R + 2, z: site.z, yaw: Math.PI / 2 }),
    });
    return handle;
  },
});
