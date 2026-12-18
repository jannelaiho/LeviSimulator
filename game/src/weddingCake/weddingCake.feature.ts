import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { pickFar } from "../lostTourist/rules";
import { hash01 } from "../npc/rng";
import { driveOf } from "../sim/vehicle";
import { CRASH_HIT, DRIVE_WOBBLE_CAP, LINES, payout, REACH, SHOP_REACH, type Stage, TAXI_HIT, WARN, wobbleRate } from "./rules";

declare module "../features/context" {
  interface Handles {
    weddingCake: { stage: Stage | null; cake: number };
  }
}

const CLAIMED_KEY = "levi.weddingcake.claimed";

const mat = (c: string) => new THREE.MeshLambertMaterial({ color: c });

function buildCouple(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    g.add(o);
  };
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

export default defineFeature("weddingCake", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const P = events.places;
    const couple = buildCouple();
    couple.visible = false;
    ctx.scene.add(couple);
    let claimed = ((): string => {
      try {
        return localStorage.getItem(CLAIMED_KEY) ?? "";
      } catch {
        return "";
      }
    })();
    if (claimed) doneEncounters.add(claimed);
    let forced: Happening | null = null;
    let today: Happening | null = null;
    let stage: Stage | null = null;
    let stageId = "";
    let lastMinute = -1;
    let lastState: ReturnType<typeof ctx.state> | null = null;
    let asked = 0;
    let shop: [number, number] = [0, 0];
    let started = false;
    let cake = 100;
    let secs = 0;
    let metres = 0;
    let ruined = 0;
    let warned = 0;
    let wasCrashed = false;
    let wasTaxi = false;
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
      events.setErrand("wedding", target);
    };
    const reset = () => {
      stage = null;
      stageId = "";
      started = false;
      events.setErrand("wedding", null);
    };
    const atCouple = (s: ReturnType<typeof ctx.state>) => {
      const h = live();
      return !!h && onFoot(s) && dist(s, h.x, h.z) < REACH;
    };
    const atShop = (s: ReturnType<typeof ctx.state>) => stage === "fetch" && started && onFoot(s) && dist(s, shop[0], shop[1]) < SHOP_REACH;
    const hurt = (by: number) => {
      const before = cake;
      cake = Math.max(0, cake - by);
      if (cake <= 0) {
        stage = "fetch";
        ruined++;
        aim(shop[0], shop[1], "Shop: another cake", "🎂");
        ctx.toast(LINES.ruined, "bad");
        return;
      }
      for (let i = 0; i < WARN.length; i++) {
        if (before > WARN[i] && cake <= WARN[i] && i >= warned) {
          warned = i + 1;
          ctx.toast(LINES.warn[i], "info");
        }
      }
    };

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
        today = forced && s.time < forced.end ? forced : events.rules.active(s.time, "wedding");
        if (stage && (!today || today.id !== stageId)) reset();
      }
      const h = live();
      couple.visible = !!h;
      if (!h) return;
      const y = ctx.world.heightAt(h.x, h.z);
      couple.position.set(h.x, y, h.z);
      couple.rotation.y = Math.atan2(s.player.x - h.x, s.player.z - h.z);
      if (stage === "carry") {
        secs += f.dt;
        const p = s.player;
        const crashed = p.mode === "crashed";
        if (crashed && !wasCrashed) hurt(CRASH_HIT);
        wasCrashed = crashed;
        const taxi = driveOf(s).taxi?.phase === "riding";
        if (taxi && !wasTaxi) hurt(TAXI_HIT);
        wasTaxi = taxi;
        if (!crashed) {
          const rate = wobbleRate(Math.hypot(p.vx, p.vz));
          hurt((p.mode === "drive" ? Math.min(rate, DRIVE_WOBBLE_CAP) : rate) * f.dt);
        }
      }
      if (asked > 0) asked -= f.dt;
      else if (stage === null && onFoot(s) && dist(s, h.x, h.z) < 12) {
        asked = 25;
        ctx.npcs.bubbles.say(LINES.wait[Math.floor(Math.random() * LINES.wait.length)], at.set(h.x, y + 2.1, h.z), { who: "Bride" });
      }
    });

    ctx.onDispose(
      registerAction({
        id: "weddingCake.couple",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => {
          if (!atCouple(s)) return null;
          return stage === null ? "Ask the couple what is wrong" : stage === "carry" ? "Hand over the wedding cake" : null;
        },
        run: (s) => {
          const h = live();
          if (!h || !atCouple(s)) return false;
          if (stage === null) {
            const [x, z] = pickFar(P.shops, [h.x, h.z], hash01(seedT(h), 89, 0x7764));
            shop = [x, z];
            stage = "fetch";
            stageId = h.id;
            started = true;
            ruined = 0;
            aim(x, z, "Shop: wedding cake", "🎂");
            ctx.toast(LINES.ask, "info");
            return;
          }
          if (stage !== "carry") return false;
          const eur = payout(cake, secs, metres, ruined);
          claimed = h.id;
          doneEncounters.add(h.id);
          try {
            localStorage.setItem(CLAIMED_KEY, h.id);
          } catch {}
          const left = cake;
          reset();
          ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.done(eur, left), kind: "good" } });
        },
        at: () => {
          const h = live();
          return h && (stage === null || stage === "carry") ? { x: h.x, y: ctx.world.heightAt(h.x, h.z), z: h.z } : null;
        },
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "weddingCake.shop",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => (atShop(s) ? "Collect the wedding cake" : null),
        run: (s) => {
          const h = live();
          if (!h || !atShop(s)) return false;
          stage = "carry";
          cake = 100;
          secs = 0;
          warned = 0;
          wasCrashed = false;
          wasTaxi = false;
          metres = Math.hypot(shop[0] - h.x, shop[1] - h.z);
          aim(h.x, h.z, "Wedding", "💒");
          ctx.toast(LINES.take, "info");
        },
        at: () => (stage === "fetch" ? { x: shop[0], y: ctx.world.heightAt(shop[0], shop[1]), z: shop[1] } : null),
      }),
    );

    const handle = {
      get stage() {
        return stage;
      },
      get cake() {
        return cake;
      },
      force(x: number, z: number) {
        const now = ctx.state().time;
        claimed = "";
        reset();
        forced = {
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
        lastMinute = -1;
      },
    };
    ctx.debug("weddingCake", handle);
    ctx.onDispose(() => {
      reset();
      ctx.scene.remove(couple);
      couple.traverse((m) => {
        const o = m as THREE.Mesh;
        o.geometry?.dispose();
        (o.material as THREE.Material | undefined)?.dispose();
      });
    });
    return handle;
  },
});
