import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio, type PlayOpts } from "../audio";
import { Repeat } from "../audio/repeat";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters, keepStarted, recallClaimed, saveClaimed } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { buildTourist } from "../airporterrands/tourist";
import { pickFar } from "../lostTourist/rules";
import { placedWheelParts, ROLE_HEX, vehicleShape } from "../drive/vehicleLook";
import { hash01 } from "../npc/rng";
import { FEE, LINES, REACH, SHOP_REACH, type Stage } from "./rules";
import { onFoot } from "../player/onFoot";
import { artMaterial } from "../art/hooks";

declare module "../features/context" {
  interface Handles {
    strandedGuide: { stage: Stage | null };
  }
}

const CLAIMED_KEY = "levi.strandedguide.claimed";

function buildSnowmobile(): THREE.Group {
  const g = new THREE.Group();
  const sh = vehicleShape("snowmobile", 1, true);
  for (const p of [...sh.parts, ...placedWheelParts(sh, 0)]) {
    const m = new THREE.Mesh(
      p.geo.clone().rotateY(Math.PI),
      artMaterial("things", new THREE.MeshLambertMaterial({ color: p.role === "paint" ? "#c0392b" : ROLE_HEX[p.role] })),
    );
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

type Sim = ReturnType<AppContext["state"]>;
type GuideSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const events = ctx.get("events");
  const guide = buildTourist();
  const sled = buildSnowmobile();
  guide.visible = sled.visible = false;
  ctx.scene.add(guide, sled);
  return {
    ctx,
    events,
    P: events.places,
    guide,
    sled,
    claimed: recallClaimed(CLAIMED_KEY),
    forced: null as Happening | null,
    today: null as Happening | null,
    stage: null as Stage | null,
    stageId: "",
    lastMinute: -1,
    lastState: null as Sim | null,
    asked: 0,
    crank: new Repeat(8, 14),
    shop: [0, 0] as [number, number],
    at: new THREE.Vector3(),
    target: { x: 0, z: 0, label: "", icon: "" },
  };
}

const dist = (s: Sim, x: number, z: number) => Math.hypot(s.player.x - x, s.player.z - z);

function live(st: GuideSt): Happening | null {
  return st.today && st.claimed !== st.today.id ? st.today : null;
}

function aim(st: GuideSt, x: number, z: number, label: string, icon: string) {
  st.target.x = x;
  st.target.z = z;
  st.target.label = label;
  st.target.icon = icon;
  st.events.setErrand("stranded", st.target);
}

function reset(st: GuideSt) {
  st.stage = null;
  st.stageId = "";
  st.events.setErrand("stranded", null);
}

function atGuide(st: GuideSt, s: Sim) {
  const h = live(st);
  return !!h && onFoot(s) && dist(s, h.x, h.z) < REACH;
}

function atShop(st: GuideSt, s: Sim) {
  return st.stage === "fetch" && onFoot(s) && dist(s, st.shop[0], st.shop[1]) < SHOP_REACH;
}

function sound(st: GuideSt, name: string, x: number, z: number, opts?: PlayOpts): void {
  audio.playOutdoors(name, x, st.ctx.world.heightAt(x, z) + 0.6, z, opts);
}

function installFrame(st: GuideSt): void {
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
      const next = st.forced && s.time < st.forced.end ? st.forced : st.events.rules.active(s.time, "stranded");
      st.today = keepStarted(next, st.today, st.stage !== null, s.time);
      if (st.stage && (!st.today || st.today.id !== st.stageId)) reset(st);
    }
    const h = live(st);
    st.guide.visible = st.sled.visible = !!h;
    if (!h) return;
    const y = st.ctx.world.heightAt(h.x, h.z);
    st.sled.position.set(h.x, y, h.z);
    st.guide.position.set(h.x + 1.6, y, h.z + 0.8);
    st.guide.rotation.y = Math.atan2(s.player.x - h.x, s.player.z - h.z);
    if (st.crank.tick(f.dt)) sound(st, "crank", h.x, h.z, { gain: 0.7, pitch: 1.7 });
    if (st.asked > 0) st.asked -= f.dt;
    else if (onFoot(s) && dist(s, h.x, h.z) < 12) {
      st.asked = 25;
      st.ctx.npcs.bubbles.say(LINES.wait[Math.floor(Math.random() * LINES.wait.length)], st.at.set(h.x + 1.6, y + 2.1, h.z + 0.8), { who: "Guide" });
    }
  });
}

function installGuideAction(st: GuideSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "strandedGuide.guide",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => {
        if (!atGuide(st, s)) return null;
        return st.stage === null ? "Ask the guide what is wrong" : st.stage === "fit" ? "Fit the spark plug" : null;
      },
      run: (s) => {
        const h = live(st);
        if (!h || !atGuide(st, s)) return false;
        if (st.stage === null) {
          const [x, z] = pickFar(st.P.shops, [h.x, h.z], hash01(seedT(h), 83, 0x736d));
          st.shop = [x, z];
          st.stage = "fetch";
          st.stageId = h.id;
          aim(st, x, z, "Shop: spark plug", "🔧");
          st.ctx.toast(LINES.ask, "info");
          return;
        }
        if (st.stage !== "fit") return false;
        st.claimed = h.id;
        doneEncounters.add(h.id);
        saveClaimed(CLAIMED_KEY, h.id);
        reset(st);
        sound(st, "clack", h.x, h.z, { gain: 0.6, pitch: 1.5 });
        sound(st, "engine", h.x, h.z, { pitch: 1.8, delay: 0.5 });
        st.ctx.push({ type: "crime", cmd: { a: "gain", amount: FEE, text: LINES.fit(FEE), kind: "good" } });
      },
      at: () => {
        const h = live(st);
        return h && (st.stage === null || st.stage === "fit") ? { x: h.x, y: st.ctx.world.heightAt(h.x, h.z), z: h.z } : null;
      },
    }),
  );
}

function installShopAction(st: GuideSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "strandedGuide.shop",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => (atShop(st, s) ? "Ask for a spark plug" : null),
      run: (s) => {
        const h = live(st);
        if (!h || !atShop(st, s)) return false;
        st.stage = "fit";
        sound(st, "door", st.shop[0], st.shop[1], { variant: 1 });
        aim(st, h.x, h.z, "Guide with the snowmobile", "🛵");
        st.ctx.toast(LINES.part, "info");
      },
      at: () => (st.stage === "fetch" ? { x: st.shop[0], y: st.ctx.world.heightAt(st.shop[0], st.shop[1]), z: st.shop[1] } : null),
    }),
  );
}

export default defineFeature("strandedGuide", {
  after: ["events"],
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installGuideAction(st);
    installShopAction(st);
    const handle = {
      get stage() {
        return st.stage;
      },
      force(x: number, z: number) {
        const now = st.ctx.state().time;
        st.claimed = "";
        reset(st);
        st.forced = {
          id: `debug:stranded:${Math.round(now)}`,
          kind: "stranded",
          icon: "🛵",
          title: "",
          place: "",
          blurb: "",
          x,
          z,
          start: now - 1,
          end: now + 180,
          announce: -1,
          surprise: true,
        };
        st.lastMinute = -1;
      },
    };
    ctx.debug("strandedGuide", handle);
    ctx.onDispose(() => {
      reset(st);
      ctx.scene.remove(st.guide, st.sled);
      for (const o of [st.guide, st.sled]) o.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
