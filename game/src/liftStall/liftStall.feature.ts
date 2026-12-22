import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { PRIORITY, registerAction } from "../player/actions";
import { hash01 } from "../npc/rng";
import type { SimState } from "../sim";
import { AHEAD_M, HOLD_S, MIN_GAP_S, LINES, PANIC_PER_S, START_PANIC, crossed, dayOf, stallAt, stalls, talk, tip } from "./rules";
import { artMaterial } from "../art/hooks";

declare module "../features/context" {
  interface Handles {
    liftStall: { panic: number; active: boolean; force(): void };
  }
}

const SEED = 0x6c73;

type StallSt = ReturnType<typeof createState>;

function buildRider(): THREE.Group {
  const rider = new THREE.Group();
  const part = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, artMaterial("things", new THREE.MeshLambertMaterial({ color })));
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
  return rider;
}

function createState(ctx: AppContext) {
  const rider = buildRider();
  ctx.scene.add(rider);
  return {
    ctx,
    rider,
    active: false,
    panic: 0,
    left: 0,
    clock: 0,
    lastTalk: -99,
    moan: 0,
    doneDay: 0,
    forced: false,
    lastState: null as SimState | null,
    at: new THREE.Vector3(),
    spot: { x: 0, y: 0, z: 0, yaw: 0 },
    fallY: 0,
    fallV: 0,
    fallT: 0,
    sway: new Repeat(2.5, 5),
  };
}

function riderSpot(st: StallSt, s: SimState, ahead: number): typeof st.spot | null {
  const path = s.player.liftId ? st.ctx.simWorld.liftPath(s.player.liftId) : null;
  if (!path) return null;
  const d = Math.min(path.total - 1, s.player.liftS + ahead);
  let i = 0;
  while (i < path.points.length - 2 && path.cum[i + 1] < d) i++;
  const a = path.points[i];
  const b = path.points[i + 1];
  const len = path.cum[i + 1] - path.cum[i] || 1;
  const f = Math.min(1, Math.max(0, (d - path.cum[i]) / len));
  st.spot.x = a.x + (b.x - a.x) * f;
  st.spot.y = a.y + (b.y - a.y) * f - 2.5;
  st.spot.z = a.z + (b.z - a.z) * f;
  st.spot.yaw = Math.atan2(b.x - a.x, b.z - a.z);
  return st.spot;
}

function riderSound(st: StallSt, name: string, gain: number, pitch: number): void {
  const p = st.rider.position;
  audio.playOutdoors(name, p.x, p.y + 0.9, p.z, { gain, pitch });
}

function jolt(p: SimState["player"]): void {
  audio.playOutdoors("clunk", p.x, p.y + 3, p.z);
  audio.playOutdoors("creak", p.x, p.y + 3, p.z, { gain: 0.9, pitch: 0.8, delay: 0.15 });
}

function stop(st: StallSt, s: SimState, bail = false) {
  st.active = false;
  s.liftStall = false;
  st.ctx.world.stallLift(null);
  if (bail && st.rider.visible) {
    st.fallT = 5;
    st.fallV = 0;
    st.fallY = st.rider.position.y;
  } else st.rider.visible = false;
}

function installFrame(st: StallSt): void {
  st.ctx.onFrame("afterNpcs", (f) => {
    const s = f.state;
    if (s !== st.lastState) {
      st.lastState = s;
      st.active = false;
      st.ctx.world.stallLift(null);
      st.rider.visible = false;
    }
    if (f.paused || !f.playing) return;
    st.clock += f.dt;
    if (st.fallT > 0 && !st.active) {
      st.fallT -= f.dt;
      const ground = st.ctx.world.heightAt(st.rider.position.x, st.rider.position.z) + 0.25;
      if (st.fallY > ground) {
        st.fallV += 9.8 * f.dt;
        st.fallY = Math.max(ground, st.fallY - st.fallV * f.dt);
        st.rider.rotation.x = Math.min(1.4, st.rider.rotation.x + f.dt * 2);
        if (st.fallY <= ground) audio.playOutdoors("land", st.rider.position.x, ground, st.rider.position.z);
      }
      st.rider.position.y = st.fallY;
      if (st.fallT <= 0) st.rider.visible = false;
    }
    const p = s.player;
    if (!st.active) {
      if (s.liftStall) s.liftStall = false;
      const path = p.mode === "lift" && p.liftId ? st.ctx.simWorld.liftPath(p.liftId) : null;
      if (!path || path.type !== "chair_lift") return;
      const day = dayOf(s.time);
      if (day === st.doneDay || !(st.forced || stalls(day, hash01(day, 1, SEED)))) return;
      if (!crossed(p.liftS, st.forced ? p.liftS : stallAt(path.total, hash01(day, 2, SEED)))) return;
      st.forced = false;
      st.doneDay = day;
      st.active = true;
      s.liftStall = true;
      st.ctx.world.stallLift(p.liftId);
      st.fallT = 0;
      st.panic = START_PANIC;
      st.left = HOLD_S;
      st.lastTalk = st.clock - MIN_GAP_S;
      st.moan = 6;
      st.ctx.toast(LINES.stop, "info");
      jolt(p);
    }
    if (p.mode !== "lift") {
      riderSound(st, "hail", 0.8, 1.2);
      st.ctx.npcs.bubbles.say(LINES.left, st.at.set(p.x, p.y + 2, p.z), { who: "Rider" });
      stop(st, s);
      return;
    }
    st.panic = Math.min(100, st.panic + PANIC_PER_S * f.dt);
    st.left -= f.dt;
    const sp = riderSpot(st, s, AHEAD_M);
    if (sp) {
      st.rider.visible = true;
      const shake = (st.panic / 100) * 0.12;
      st.rider.position.set(st.spot.x, st.spot.y, st.spot.z);
      st.rider.rotation.set(0, st.spot.yaw, Math.sin(st.clock * 9) * shake);
      if (st.sway.tick(f.dt)) riderSound(st, "creak", 0.7, 1.2);
      if ((st.moan -= f.dt) <= 0) {
        riderSound(st, "groan", 0.5, 1.4);
        st.moan = 9 + Math.random() * 5;
        st.ctx.npcs.bubbles.say(LINES.moan[Math.floor(Math.random() * LINES.moan.length)], st.at.set(st.spot.x, st.spot.y + 2.2, st.spot.z), { who: "Rider" });
      }
    }
    if (st.panic >= 100) {
      st.ctx.toast(LINES.bail, "info");
      riderSound(st, "hail", 1, 1.35);
      stop(st, s, true);
      return;
    }
    if (st.left <= 0) {
      const eur = tip(st.panic);
      jolt(p);
      stop(st, s);
      st.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.tip(eur), kind: "good" } });
    }
  });
}

function installTalk(st: StallSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "liftStall.talk",
      key: "Q",
      priority: PRIORITY.seat + 10,
      label: (s) => (st.active && s.player.mode === "lift" ? `Talk the rider down (panic ${Math.round(st.panic)}%)` : null),
      run: (s) => {
        if (!st.active || s.player.mode !== "lift") return false;
        const since = st.clock - st.lastTalk;
        st.lastTalk = st.clock;
        const before = st.panic;
        st.panic = talk(st.panic, since);
        if (st.panic > before) riderSound(st, "groan", 0.7, 1.6);
        const sp = riderSpot(st, s, AHEAD_M);
        if (sp) {
          const line = st.panic > before ? LINES.rush : LINES.talk[Math.floor(Math.random() * LINES.talk.length)];
          st.ctx.npcs.bubbles.say(line, st.at.set(sp.x, sp.y + 2.2, sp.z), { who: "You" });
        }
        if (st.panic < 20 && before >= 20) st.ctx.toast(LINES.calmed, "info");
      },
    }),
  );
}

export default defineFeature("liftStall", {
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installTalk(st);
    ctx.onDispose(() => {
      const s = ctx.state();
      s.liftStall = false;
      ctx.world.stallLift(null);
      ctx.scene.remove(st.rider);
      st.rider.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    });
    const handle = {
      get panic() {
        return st.panic;
      },
      get active() {
        return st.active;
      },
      force() {
        st.doneDay = 0;
        st.forced = true;
      },
    };
    ctx.debug("liftStall", handle);
    return handle;
  },
});
