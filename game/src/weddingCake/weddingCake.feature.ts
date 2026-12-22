import { deed } from "../sim/deeds";
import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio, type PlayOpts } from "../audio";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters, keepStarted, recallClaimed, saveClaimed } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { pickFar } from "../lostTourist/rules";
import { hash01 } from "../npc/rng";
import { driveOf } from "../sim/vehicle";
import { CRASH_HIT, DRIVE_WOBBLE_CAP, LINES, payout, REACH, SHOP_REACH, type Stage, TAXI_HIT, WARN, wobbleRate } from "./rules";
import { onFoot } from "../player/onFoot";
import { addMesh } from "../render/addMesh";
import { artMaterial } from "../art/hooks";

declare module "../sim/deeds" {
  interface Deeds {
    cake: true;
  }
}

declare module "../features/context" {
  interface Handles {
    weddingCake: { stage: Stage | null; cake: number };
  }
}

const CLAIMED_KEY = "levi.weddingcake.claimed";

const mat = (c: string) => artMaterial("things", new THREE.MeshLambertMaterial({ color: c }));

function buildCouple(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => addMesh(g, geo, m, x, y, z);
  const skin = mat("#e0ac8a");
  add(new THREE.CylinderGeometry(0.2, 0.55, 1.1, 12), mat("#f6f2ea"), -0.5, 0.55, 0);
  add(new THREE.CylinderGeometry(0.22, 0.2, 0.5, 10), mat("#f6f2ea"), -0.5, 1.35, 0);
  add(new THREE.SphereGeometry(0.15, 10, 8), skin, -0.5, 1.72, 0);
  add(new THREE.BoxGeometry(0.4, 0.75, 0.3), mat("#1d1f2b"), 0.5, 1.1, 0);
  add(new THREE.BoxGeometry(0.36, 0.7, 0.26), mat("#1d1f2b"), 0.5, 0.35, 0);
  add(new THREE.SphereGeometry(0.15, 10, 8), skin, 0.5, 1.68, 0);
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 10), mat("#111"), 0.5, 1.86, 0);
  return g;
}

type Sim = ReturnType<AppContext["state"]>;
type WeddingSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const events = ctx.get("events");
  const couple = buildCouple();
  couple.visible = false;
  ctx.scene.add(couple);
  return {
    ctx,
    events,
    P: events.places,
    couple,
    claimed: recallClaimed(CLAIMED_KEY),
    forced: null as Happening | null,
    today: null as Happening | null,
    stage: null as Stage | null,
    stageId: "",
    lastMinute: -1,
    lastState: null as Sim | null,
    asked: 0,
    shop: [0, 0] as [number, number],
    started: false,
    cake: 100,
    secs: 0,
    metres: 0,
    ruined: 0,
    warned: 0,
    wasCrashed: false,
    wasTaxi: false,
    at: new THREE.Vector3(),
    target: { x: 0, z: 0, label: "", icon: "" },
  };
}

const dist = (s: Sim, x: number, z: number) => Math.hypot(s.player.x - x, s.player.z - z);

function live(st: WeddingSt): Happening | null {
  return st.today && st.claimed !== st.today.id ? st.today : null;
}

function aim(st: WeddingSt, x: number, z: number, label: string, icon: string) {
  st.target.x = x;
  st.target.z = z;
  st.target.label = label;
  st.target.icon = icon;
  st.events.setErrand("wedding", st.target);
}

function reset(st: WeddingSt) {
  st.stage = null;
  st.stageId = "";
  st.started = false;
  st.events.setErrand("wedding", null);
}

function atCouple(st: WeddingSt, s: Sim) {
  const h = live(st);
  return !!h && onFoot(s) && dist(s, h.x, h.z) < REACH;
}

function atShop(st: WeddingSt, s: Sim) {
  return st.stage === "fetch" && st.started && onFoot(s) && dist(s, st.shop[0], st.shop[1]) < SHOP_REACH;
}

function sound(st: WeddingSt, name: string, x: number, z: number, opts?: PlayOpts): void {
  audio.playOutdoors(name, x, st.ctx.world.heightAt(x, z) + 1.4, z, opts);
}

function hurt(st: WeddingSt, by: number) {
  const before = st.cake;
  const p = st.ctx.state().player;
  st.cake = Math.max(0, st.cake - by);
  if (st.cake <= 0) {
    st.stage = "fetch";
    st.ruined++;
    aim(st, st.shop[0], st.shop[1], "Shop: another cake", "🎂");
    st.ctx.toast(LINES.ruined, "bad");
    sound(st, "splat", p.x, p.z);
    return;
  }
  for (let i = 0; i < WARN.length; i++) {
    if (before > WARN[i] && st.cake <= WARN[i] && i >= st.warned) {
      st.warned = i + 1;
      st.ctx.toast(LINES.warn[i], "info");
      sound(st, "cutlery", p.x, p.z);
    }
  }
}

function installFrame(st: WeddingSt): void {
  st.ctx.onFrame("afterNpcs", (f) => {
    if (f.paused || !f.playing) return;
    const s = f.state;
    if (s !== st.lastState) {
      st.lastState = s;
      reset(st);
      st.forced = null;
      st.lastMinute = -1;
    }
    const minute = Math.floor(s.time);
    if (minute !== st.lastMinute) {
      st.lastMinute = minute;
      const next = st.forced && s.time < st.forced.end ? st.forced : st.events.rules.active(s.time, "wedding");
      st.today = keepStarted(next, st.today, st.stage !== null, s.time);
      if (st.stage && (!st.today || st.today.id !== st.stageId)) reset(st);
    }
    const h = live(st);
    st.couple.visible = !!h;
    if (!h) return;
    const y = st.ctx.world.heightAt(h.x, h.z);
    st.couple.position.set(h.x, y, h.z);
    st.couple.rotation.y = Math.atan2(s.player.x - h.x, s.player.z - h.z);
    if (st.stage === "carry") {
      st.secs += f.dt;
      const p = s.player;
      const crashed = p.mode === "crashed";
      if (crashed && !st.wasCrashed) hurt(st, CRASH_HIT);
      st.wasCrashed = crashed;
      const taxi = driveOf(s).taxi?.phase === "riding";
      if (taxi && !st.wasTaxi) hurt(st, TAXI_HIT);
      st.wasTaxi = taxi;
      if (!crashed) {
        const rate = wobbleRate(Math.hypot(p.vx, p.vz));
        hurt(st, (p.mode === "drive" ? Math.min(rate, DRIVE_WOBBLE_CAP) : rate) * f.dt);
      }
    }
    if (st.asked > 0) st.asked -= f.dt;
    else if (st.stage === null && onFoot(s) && dist(s, h.x, h.z) < 12) {
      st.asked = 25;
      sound(st, "sob", h.x, h.z, { gain: 0.8 });
      st.ctx.npcs.bubbles.say(LINES.wait[Math.floor(Math.random() * LINES.wait.length)], st.at.set(h.x, y + 2.1, h.z), { who: "Bride" });
    }
  });
}

function installCoupleAction(st: WeddingSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "weddingCake.couple",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => {
        if (!atCouple(st, s)) return null;
        return st.stage === null ? "Ask the couple what is wrong" : st.stage === "carry" ? "Hand over the wedding cake" : null;
      },
      run: (s) => {
        const h = live(st);
        if (!h || !atCouple(st, s)) return false;
        if (st.stage === null) {
          const [x, z] = pickFar(st.P.shops, [h.x, h.z], hash01(seedT(h), 89, 0x7764));
          st.shop = [x, z];
          st.stage = "fetch";
          st.stageId = h.id;
          st.started = true;
          st.ruined = 0;
          aim(st, x, z, "Shop: wedding cake", "🎂");
          st.ctx.toast(LINES.ask, "info");
          return;
        }
        if (st.stage !== "carry") return false;
        const eur = payout(st.cake, st.secs, st.metres, st.ruined);
        st.claimed = h.id;
        doneEncounters.add(h.id);
        saveClaimed(CLAIMED_KEY, h.id);
        const left = st.cake;
        sound(st, "cheer", h.x, h.z, { gain: 0.8 });
        sound(st, "applause", h.x, h.z, { gain: 0.8, delay: 0.4 });
        reset(st);
        deed(st.ctx.state(), "cake");
        st.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.done(eur, left), kind: "good" } });
      },
      at: () => {
        const h = live(st);
        return h && (st.stage === null || st.stage === "carry") ? { x: h.x, y: st.ctx.world.heightAt(h.x, h.z), z: h.z } : null;
      },
    }),
  );
}

function installShopAction(st: WeddingSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "weddingCake.shop",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => (atShop(st, s) ? "Collect the wedding cake" : null),
      run: (s) => {
        const h = live(st);
        if (!h || !atShop(st, s)) return false;
        st.stage = "carry";
        sound(st, "door", st.shop[0], st.shop[1], { variant: 1 });
        st.cake = 100;
        st.secs = 0;
        st.warned = 0;
        st.wasCrashed = false;
        st.wasTaxi = false;
        st.metres = Math.hypot(st.shop[0] - h.x, st.shop[1] - h.z);
        aim(st, h.x, h.z, "Wedding", "💒");
        st.ctx.toast(LINES.take, "info");
      },
      at: () => (st.stage === "fetch" ? { x: st.shop[0], y: st.ctx.world.heightAt(st.shop[0], st.shop[1]), z: st.shop[1] } : null),
    }),
  );
}

export default defineFeature("weddingCake", {
  after: ["events"],
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installCoupleAction(st);
    installShopAction(st);
    const handle = {
      get stage() {
        return st.stage;
      },
      get cake() {
        return st.cake;
      },
      force(x: number, z: number) {
        const now = st.ctx.state().time;
        st.claimed = "";
        reset(st);
        st.forced = {
          id: `debug:wedding:${Math.round(now)}`,
          kind: "wedding",
          icon: "💒",
          title: "",
          place: "",
          blurb: "",
          x,
          z,
          start: now - 1,
          end: now + 240,
          announce: -1,
          surprise: true,
        };
        st.lastMinute = -1;
      },
    };
    ctx.debug("weddingCake", handle);
    ctx.onDispose(() => {
      reset(st);
      ctx.scene.remove(st.couple);
      st.couple.traverse((m) => {
        const o = m as THREE.Mesh;
        o.geometry?.dispose();
        (o.material as THREE.Material | undefined)?.dispose();
      });
    });
    return handle;
  },
});
