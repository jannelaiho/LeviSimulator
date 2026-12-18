import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { hash01 } from "../npc/rng";
import type { SimState } from "../sim";
import { AHEAD_M, HOLD_S, MIN_GAP_S, LINES, PANIC_PER_S, START_PANIC, crossed, dayOf, stallAt, stalls, talk, tip } from "./rules";

declare module "../features/context" {
  interface Handles {
    liftStall: { panic: number; active: boolean; force(): void };
  }
}

const SEED = 0x6c73;

export default defineFeature("liftStall", {
  mount(ctx) {
    const rider = new THREE.Group();
    const part = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color }));
      m.position.set(x, y, z);
      rider.add(m);
    };
    part(new THREE.BoxGeometry(1.2, 0.1, 0.5), "#c0392b", 0, -0.05, 0);
    part(new THREE.BoxGeometry(0.5, 0.7, 0.3), "#2f7d6b", 0, 0.4, 0);
    part(new THREE.BoxGeometry(0.4, 0.2, 0.7), "#2f7d6b", 0, 0.1, 0.3);
    part(new THREE.BoxGeometry(0.4, 0.6, 0.2), "#2f7d6b", 0, -0.3, 0.6);
    part(new THREE.SphereGeometry(0.15, 10, 8), "#e0ac8a", 0, 0.95, 0);
    part(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), "#d94f3a", 0, 0.99, 0);
    rider.visible = false;
    ctx.scene.add(rider);

    let active = false;
    let panic = 0;
    let left = 0;
    let clock = 0;
    let lastTalk = -99;
    let moan = 0;
    let doneDay = 0;
    let forced = false;
    let lastState: SimState | null = null;
    const at = new THREE.Vector3();

    const spot = { x: 0, y: 0, z: 0, yaw: 0 };
    const riderSpot = (s: SimState, ahead: number): typeof spot | null => {
      const path = s.player.liftId ? ctx.simWorld.liftPath(s.player.liftId) : null;
      if (!path) return null;
      const d = Math.min(path.total - 1, s.player.liftS + ahead);
      let i = 0;
      while (i < path.points.length - 2 && path.cum[i + 1] < d) i++;
      const a = path.points[i];
      const b = path.points[i + 1];
      const len = path.cum[i + 1] - path.cum[i] || 1;
      const f = Math.min(1, Math.max(0, (d - path.cum[i]) / len));
      spot.x = a.x + (b.x - a.x) * f;
      spot.y = a.y + (b.y - a.y) * f - 2.5;
      spot.z = a.z + (b.z - a.z) * f;
      spot.yaw = Math.atan2(b.x - a.x, b.z - a.z);
      return spot;
    };

    let fallY = 0;
    let fallV = 0;
    let fallT = 0;

    const stop = (s: SimState, bail = false) => {
      active = false;
      s.liftStall = false;
      ctx.world.stallLift(null);
      if (bail && rider.visible) {
        fallT = 5;
        fallV = 0;
        fallY = rider.position.y;
      } else rider.visible = false;
    };

    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state;
      if (s !== lastState) {
        lastState = s;
        active = false;
        ctx.world.stallLift(null);
        rider.visible = false;
      }
      if (f.paused || !f.playing) return;
      clock += f.dt;
      if (fallT > 0 && !active) {
        fallT -= f.dt;
        const ground = ctx.world.heightAt(rider.position.x, rider.position.z) + 0.25;
        if (fallY > ground) {
          fallV += 9.8 * f.dt;
          fallY = Math.max(ground, fallY - fallV * f.dt);
          rider.rotation.x = Math.min(1.4, rider.rotation.x + f.dt * 2);
        }
        rider.position.y = fallY;
        if (fallT <= 0) rider.visible = false;
      }
      const p = s.player;
      if (!active) {
        if (s.liftStall) s.liftStall = false;
        const path = p.mode === "lift" && p.liftId ? ctx.simWorld.liftPath(p.liftId) : null;
        if (!path || path.type !== "chair_lift") return;
        const day = dayOf(s.time);
        if (day === doneDay || !(forced || stalls(day, hash01(day, 1, SEED)))) return;
        if (!crossed(p.liftS, forced ? p.liftS : stallAt(path.total, hash01(day, 2, SEED)))) return;
        forced = false;
        doneDay = day;
        active = true;
        s.liftStall = true;
        ctx.world.stallLift(p.liftId);
        fallT = 0;
        panic = START_PANIC;
        left = HOLD_S;
        lastTalk = clock - MIN_GAP_S;
        moan = 6;
        ctx.toast(LINES.stop, "info");
      }
      if (p.mode !== "lift") {
        ctx.npcs.bubbles.say(LINES.left, at.set(p.x, p.y + 2, p.z), { who: "Rider" });
        stop(s);
        return;
      }
      panic = Math.min(100, panic + PANIC_PER_S * f.dt);
      left -= f.dt;
      const sp = riderSpot(s, AHEAD_M);
      if (sp) {
        rider.visible = true;
        const shake = (panic / 100) * 0.12;
        rider.position.set(spot.x, spot.y, spot.z);
        rider.rotation.set(0, spot.yaw, Math.sin(clock * 9) * shake);
        if ((moan -= f.dt) <= 0) {
          moan = 9 + Math.random() * 5;
          ctx.npcs.bubbles.say(LINES.moan[Math.floor(Math.random() * LINES.moan.length)], at.set(spot.x, spot.y + 2.2, spot.z), { who: "Rider" });
        }
      }
      if (panic >= 100) {
        ctx.toast(LINES.bail, "info");
        stop(s, true);
        return;
      }
      if (left <= 0) {
        const eur = tip(panic);
        stop(s);
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.tip(eur), kind: "good" } });
      }
    });

    ctx.onDispose(
      registerAction({
        id: "liftStall.talk",
        key: "Q",
        priority: PRIORITY.seat + 10,
        label: (s) => (active && s.player.mode === "lift" ? `Talk the rider down (panic ${Math.round(panic)}%)` : null),
        run: (s) => {
          if (!active || s.player.mode !== "lift") return false;
          const since = clock - lastTalk;
          lastTalk = clock;
          const before = panic;
          panic = talk(panic, since);
          const sp = riderSpot(s, AHEAD_M);
          if (sp) {
            const line = panic > before ? LINES.rush : LINES.talk[Math.floor(Math.random() * LINES.talk.length)];
            ctx.npcs.bubbles.say(line, at.set(sp.x, sp.y + 2.2, sp.z), { who: "You" });
          }
          if (panic < 20 && before >= 20) ctx.toast(LINES.calmed, "info");
        },
      }),
    );

    ctx.onDispose(() => {
      const s = ctx.state();
      s.liftStall = false;
      ctx.world.stallLift(null);
      ctx.scene.remove(rider);
      rider.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    });
    const handle = {
      get panic() {
        return panic;
      },
      get active() {
        return active;
      },
      force() {
        doneDay = 0;
        forced = true;
      },
    };
    ctx.debug("liftStall", handle);
    return handle;
  },
});
