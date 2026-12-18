import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { buildTourist } from "../airporterrands/tourist";
import { pickFar } from "../lostTourist/rules";
import { placedWheelParts, ROLE_HEX, vehicleShape } from "../drive/vehicleLook";
import { hash01 } from "../npc/rng";
import { FEE, LINES, REACH, SHOP_REACH, type Stage } from "./rules";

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
    const m = new THREE.Mesh(p.geo.clone().rotateY(Math.PI), new THREE.MeshLambertMaterial({ color: p.role === "paint" ? "#c0392b" : ROLE_HEX[p.role] }));
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

export default defineFeature("strandedGuide", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const P = events.places;
    const guide = buildTourist();
    const sled = buildSnowmobile();
    guide.visible = sled.visible = false;
    ctx.scene.add(guide, sled);
    let claimed = ((): string => {
      try {
        return localStorage.getItem(CLAIMED_KEY) ?? "";
      } catch {
        return "";
      }
    })();
    let forced: Happening | null = null;
    let today: Happening | null = null;
    let stage: Stage | null = null;
    let stageId = "";
    let lastMinute = -1;
    let lastState: ReturnType<typeof ctx.state> | null = null;
    let asked = 0;
    let shop: [number, number] = [0, 0];
    const at = new THREE.Vector3();
    const target = { x: 0, z: 0, label: "", icon: "" };
    const onFoot = (s: ReturnType<typeof ctx.state>) => !s.interior && (s.player.mode === "walk" || s.player.mode === "ski");
    const dist = (s: ReturnType<typeof ctx.state>, x: number, z: number) => Math.hypot(s.player.x - x, s.player.z - z);
    const live = (): Happening | null => (today && claimed !== today.id ? today : null);
    const aim = (x: number, z: number, label: string, icon: string) => {
      target.x = x;
      target.z = z;
      target.label = label;
      target.icon = icon;
      events.errandTarget = target;
    };
    const reset = () => {
      stage = null;
      stageId = "";
      if (events.errandTarget === target) events.errandTarget = null;
    };
    const atGuide = (s: ReturnType<typeof ctx.state>) => {
      const h = live();
      return !!h && onFoot(s) && dist(s, h.x, h.z) < REACH;
    };
    const atShop = (s: ReturnType<typeof ctx.state>) => stage === "fetch" && onFoot(s) && dist(s, shop[0], shop[1]) < SHOP_REACH;

    ctx.onFrame("afterNpcs", (f) => {
      if (f.paused || !f.playing) return;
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
        today = forced && s.time < forced.end ? forced : events.rules.active(s.time, "stranded");
        if (stage && (!today || today.id !== stageId)) reset();
      }
      const h = live();
      guide.visible = sled.visible = !!h;
      if (!h) return;
      const y = ctx.world.heightAt(h.x, h.z);
      sled.position.set(h.x, y, h.z);
      guide.position.set(h.x + 1.6, y, h.z + 0.8);
      guide.rotation.y = Math.atan2(s.player.x - h.x, s.player.z - h.z);
      if (asked > 0) asked -= f.dt;
      else if (onFoot(s) && dist(s, h.x, h.z) < 12) {
        asked = 25;
        ctx.npcs.bubbles.say(LINES.wait[Math.floor(Math.random() * LINES.wait.length)], at.set(h.x + 1.6, y + 2.1, h.z + 0.8), { who: "Guide" });
      }
    });

    ctx.onDispose(
      registerAction({
        id: "strandedGuide.guide",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => {
          if (!atGuide(s)) return null;
          return stage === null ? "Ask the guide what is wrong" : stage === "fit" ? "Fit the spark plug" : null;
        },
        run: (s) => {
          const h = live();
          if (!h || !atGuide(s)) return false;
          if (stage === null) {
            const [x, z] = pickFar(P.shops, [h.x, h.z], hash01(seedT(h), 83, 0x736d));
            shop = [x, z];
            stage = "fetch";
            stageId = h.id;
            aim(x, z, "Shop: spark plug", "🔧");
            ctx.toast(LINES.ask, "info");
            return;
          }
          if (stage !== "fit") return false;
          claimed = h.id;
          doneEncounters.add(h.id);
          try {
            localStorage.setItem(CLAIMED_KEY, h.id);
          } catch {}
          reset();
          ctx.push({ type: "crime", cmd: { a: "gain", amount: FEE, text: LINES.fit(FEE), kind: "good" } });
        },
        at: () => {
          const h = live();
          return h && (stage === null || stage === "fit") ? { x: h.x, y: ctx.world.heightAt(h.x, h.z), z: h.z } : null;
        },
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "strandedGuide.shop",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => (atShop(s) ? "Ask for a spark plug" : null),
        run: (s) => {
          const h = live();
          if (!h || !atShop(s)) return false;
          stage = "fit";
          aim(h.x, h.z, "Guide with the snowmobile", "🛵");
          ctx.toast(LINES.part, "info");
        },
        at: () => (stage === "fetch" ? { x: shop[0], y: ctx.world.heightAt(shop[0], shop[1]), z: shop[1] } : null),
      }),
    );

    const handle = {
      get stage() {
        return stage;
      },
      force(x: number, z: number) {
        const now = ctx.state().time;
        claimed = "";
        reset();
        forced = {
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
        lastMinute = -1;
      },
    };
    ctx.debug("strandedGuide", handle);
    ctx.onDispose(() => {
      reset();
      ctx.scene.remove(guide, sled);
      for (const o of [guide, sled]) o.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
