import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { buildTourist } from "../airporterrands/tourist";
import { hash01 } from "../npc/rng";
import {
  CATCH_R,
  DRONES,
  formation,
  GLITCH_S,
  glitching,
  LAND_MAX,
  LAND_MIN,
  LINES,
  payout,
  rogueAt,
  SHOW_ALT,
  SPAN,
  TRIGGER_R,
  type Drop,
  type Phase,
  type Take,
} from "./rules";

declare module "../features/context" {
  interface Handles {
    droneShow: {
      phase: Phase | null;
      held: "whole" | "wreck" | null;
      rogue: [number, number, number];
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
  const body = new THREE.MeshLambertMaterial({ color: "#2b2f36" });
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.06), body);
  const arm2 = arm.clone();
  arm2.rotation.y = Math.PI / 2;
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.28), body);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff3b30" }));
  light.position.y = -0.08;
  g.add(arm, arm2, core, light);
  return g;
}

export default defineFeature("droneShow", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const sq = events.places.square;
    const crew = buildTourist();
    const collector = buildTourist();
    const drone = buildDrone();
    crew.visible = collector.visible = drone.visible = false;

    const pos = new Float32Array(DRONES * 3);
    const col = new Float32Array(DRONES * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 3.2, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    points.frustumCulled = false;
    points.visible = false;
    ctx.scene.add(points, crew, collector, drone);

    let claimed = ((): string => {
      try {
        return localStorage.getItem(CLAIMED_KEY) ?? "";
      } catch {
        return "";
      }
    })();
    let forced: Happening | null = null;
    let today: Happening | null = null;
    let lastMinute = -1;
    let lastState: ReturnType<typeof ctx.state> | null = null;
    let tR: number | null = null;
    let phase: Phase | null = null;
    let held: "whole" | "wreck" | null = null;
    let taken: Take | null = null;
    let startedId = "";
    let said = 0;
    const drop: Drop = { sx: 0, sy: 0, sz: 0, lx: 0, lz: 0, ground: 0 };
    const rogue: [number, number, number] = [0, 0, 0];
    const slot: [number, number] = [0, 0];
    const crewAt: [number, number] = [sq[0] + 6, sq[1] + 3];
    const collectorAt: [number, number] = [sq[0], sq[1]];
    const at = new THREE.Vector3();
    const target = { x: crewAt[0], z: crewAt[1], label: "Crew chief with the show", icon: "🛸" };
    const live = () => (today && claimed !== today.id ? today : null);
    const onFoot = (s: ReturnType<typeof ctx.state>) => !s.interior && (s.player.mode === "walk" || s.player.mode === "ski");
    const dist = (s: ReturnType<typeof ctx.state>, x: number, z: number) => Math.hypot(s.player.x - x, s.player.z - z);
    const open = (x: number, z: number, near: number) => {
      at.set(x, 0, z);
      return (
        Number.isFinite(ctx.world.heightAt(x, z)) && Math.abs(ctx.world.heightAt(x, z) - near) < 8 && !ctx.world.collide(at, 1.2) && !ctx.world.isOnRoad(x, z)
      );
    };
    const pick = (cx: number, cz: number, a0: number, r0: number, r1: number, seed: number): [number, number] => {
      const base = ctx.world.heightAt(cx, cz);
      for (let i = 0; i < 24; i++) {
        const a = a0 + i * 0.26 * (i % 2 ? 1 : -1);
        const r = r0 + (r1 - r0) * hash01(seed, i, 0x6472);
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (open(x, z, base)) return [x, z];
      }
      return [cx + Math.cos(a0) * r0, cz + Math.sin(a0) * r0];
    };
    const reset = () => {
      tR = null;
      phase = null;
      held = null;
      taken = null;
      startedId = "";
      if (events.errandTarget === target) events.errandTarget = null;
    };
    const slotPos = (k: number, t: number, px: number, pz: number, out: [number, number, number]) => {
      formation(t, k, DRONES, slot);
      const a = Math.atan2(pz - sq[1], px - sq[0]) + Math.PI / 2;
      out[0] = sq[0] + Math.cos(a) * slot[0] * SPAN;
      out[2] = sq[1] + Math.sin(a) * slot[0] * SPAN;
      out[1] = ctx.world.heightAt(sq[0], sq[1]) + SHOW_ALT + slot[1] * SPAN * 0.8;
    };
    const tmp: [number, number, number] = [0, 0, 0];

    const begin = (h: Happening) => {
      tR = 0;
      startedId = h.id;
      const a0 = hash01(seedT(h), 91, 0x6472) * Math.PI * 2;
      const l = pick(sq[0], sq[1], a0, LAND_MIN, LAND_MAX, seedT(h));
      drop.lx = l[0];
      drop.lz = l[1];
      drop.ground = ctx.world.heightAt(l[0], l[1]);
      const c = pick(sq[0], sq[1], Math.atan2(l[1] - sq[1], l[0] - sq[0]) + Math.PI, 45, 60, seedT(h) + 1);
      collectorAt[0] = c[0];
      collectorAt[1] = c[1];
    };

    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state;
      if (s !== lastState) {
        lastState = s;
        reset();
        forced = null;
        lastMinute = -1;
      }
      const minute = Math.floor(s.time);
      if (minute !== lastMinute) {
        lastMinute = minute;
        today = forced && s.time < forced.end ? forced : events.rules.active(s.time, "drone");
        if (startedId && (!today || today.id !== startedId)) reset();
      }
      const shown = !!today;
      points.visible = shown;
      const h = live();
      crew.visible = !!h;
      collector.visible = !!h && tR !== null;
      if (!shown) {
        drone.visible = false;
        return;
      }
      const p = s.player;
      const ground = ctx.world.heightAt(crewAt[0], crewAt[1]);
      crew.position.set(crewAt[0], Number.isFinite(ground) ? ground : 0, crewAt[1]);
      crew.rotation.y = Math.atan2(p.x - crewAt[0], p.z - crewAt[1]);
      collector.position.set(collectorAt[0], ctx.world.heightAt(collectorAt[0], collectorAt[1]), collectorAt[1]);
      collector.rotation.y = Math.atan2(p.x - collectorAt[0], p.z - collectorAt[1]);

      if (!f.paused && f.playing) {
        if (h && tR === null && onFoot(s) && dist(s, sq[0], sq[1]) < TRIGGER_R) begin(h);
        if (tR !== null) tR += f.dt;
      }

      const showT = f.clock;
      let shape = 0;
      for (let k = 0; k < DRONES; k++) {
        shape = formation(showT, k, DRONES, slot);
        slotPos(k, showT, p.x, p.z, tmp);
        const c = COLORS[shape];
        pos[k * 3] = tmp[0];
        pos[k * 3 + 1] = tmp[1];
        pos[k * 3 + 2] = tmp[2];
        col[k * 3] = c[0];
        col[k * 3 + 1] = c[1];
        col[k * 3 + 2] = c[2];
      }
      drone.visible = false;
      if (tR !== null && taken !== "return") {
        if (tR < GLITCH_S) {
          slotPos(0, showT, p.x, p.z, rogue);
          drop.sx = rogue[0];
          drop.sy = rogue[1];
          drop.sz = rogue[2];
          const flick = glitching(tR) && Math.sin(f.clock * 22) > 0;
          col[0] = 1;
          col[1] = flick ? 0.1 : col[1];
          col[2] = flick ? 0.1 : col[2];
          phase = "formation";
        } else {
          const prev = phase;
          phase = rogueAt(tR, drop, rogue);
          if (prev === "formation") ctx.toast(LINES.glitch, "info");
          if (prev !== "wreck" && phase === "wreck" && !held) ctx.toast(LINES.wreck, "info");
          const gone = held !== null || taken === "sell";
          const blink = phase === "wreck" ? 0.25 : Math.sin(f.clock * 14) > 0 ? 1 : 0.25;
          pos[0] = gone ? 0 : rogue[0];
          pos[1] = gone ? -500 : rogue[1];
          pos[2] = gone ? 0 : rogue[2];
          col[0] = blink;
          col[1] = 0.05;
          col[2] = 0.05;
          if (!gone) {
            drone.visible = true;
            drone.position.set(rogue[0], rogue[1], rogue[2]);
            drone.rotation.set(phase === "wreck" ? 0.5 : Math.sin(f.clock * 5) * 0.2, f.clock * (phase === "wreck" ? 0 : 6), phase === "wreck" ? 0.4 : 0);
          }
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;

      if (said > 0) said -= f.dt;
      else if (h && onFoot(s) && tR !== null) {
        const nearCrew = dist(s, crewAt[0], crewAt[1]) < 10;
        const nearCol = dist(s, collectorAt[0], collectorAt[1]) < 10;
        if (nearCrew || nearCol) {
          said = 20;
          const lines = nearCrew ? LINES.crew : LINES.collector;
          const [x, z] = nearCrew ? crewAt : collectorAt;
          ctx.npcs.bubbles.say(lines[Math.floor(Math.random() * lines.length)], at.set(x, ctx.world.heightAt(x, z) + 2.1, z), {
            who: nearCrew ? "Crew chief" : "Collector",
          });
        }
      }
    });

    const catchable = (s: ReturnType<typeof ctx.state>) =>
      !!live() && onFoot(s) && held === null && (phase === "limp" || phase === "wreck") && Math.hypot(s.player.x - rogue[0], s.player.z - rogue[2]) < CATCH_R;
    const atCrew = (s: ReturnType<typeof ctx.state>) => !!live() && held !== null && onFoot(s) && dist(s, crewAt[0], crewAt[1]) < 4;
    const atCollector = (s: ReturnType<typeof ctx.state>) => !!live() && held !== null && onFoot(s) && dist(s, collectorAt[0], collectorAt[1]) < 4;

    const settle = (take: Take) => {
      const h = live();
      if (!h || held === null) return;
      const wreck = held === "wreck";
      const eur = payout(take, wreck);
      claimed = h.id;
      doneEncounters.add(h.id);
      try {
        localStorage.setItem(CLAIMED_KEY, h.id);
      } catch {}
      taken = take;
      const text = take === "return" ? (wreck ? LINES.returnedWreck(eur) : LINES.returned(eur)) : wreck ? LINES.soldWreck(eur) : LINES.sold(eur);
      held = null;
      if (events.errandTarget === target) events.errandTarget = null;
      ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } });
    };

    ctx.onDispose(
      registerAction({
        id: "droneShow.catch",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => (catchable(s) ? (phase === "limp" ? "Catch the drone" : "Pick up the wrecked drone") : null),
        run: (s) => {
          if (!catchable(s)) return false;
          held = phase === "limp" ? "whole" : "wreck";
          ctx.toast(held === "whole" ? LINES.caught : LINES.pickWreck, "info");
          events.errandTarget = target;
        },
        at: () => (live() && held === null && (phase === "limp" || phase === "wreck") ? { x: rogue[0], y: rogue[1], z: rogue[2] } : null),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "droneShow.return",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => (atCrew(s) ? `Hand it back to the crew (€${payout("return", held === "wreck")})` : null),
        run: (s) => {
          if (!atCrew(s)) return false;
          settle("return");
        },
        at: () => (live() && held ? { x: crewAt[0], y: ctx.world.heightAt(crewAt[0], crewAt[1]), z: crewAt[1] } : null),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "droneShow.sell",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => (atCollector(s) ? `Sell it to the collector (€${payout("sell", held === "wreck")})` : null),
        run: (s) => {
          if (!atCollector(s)) return false;
          settle("sell");
        },
        at: () => (live() && held ? { x: collectorAt[0], y: ctx.world.heightAt(collectorAt[0], collectorAt[1]), z: collectorAt[1] } : null),
      }),
    );

    const handle = {
      get phase() {
        return phase;
      },
      get held() {
        return held;
      },
      get rogue() {
        return rogue;
      },
      get collector() {
        return { x: collectorAt[0], z: collectorAt[1] };
      },
      get time() {
        return tR;
      },
      force() {
        const now = ctx.state().time;
        claimed = "";
        reset();
        forced = {
          id: `debug:drone:${Math.round(now)}`,
          kind: "drone",
          icon: "🛸",
          title: "",
          place: "",
          blurb: "",
          x: sq[0],
          z: sq[1],
          start: now - 1,
          end: now + 180,
          announce: -1,
          surprise: true,
        };
        lastMinute = -1;
      },
      skip(t: number) {
        if (tR !== null) tR += t;
      },
    };
    ctx.debug("droneShow", handle);
    ctx.onDispose(() => {
      reset();
      ctx.scene.remove(points, crew, collector, drone);
      geo.dispose();
      for (const o of [crew, collector, drone]) o.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
