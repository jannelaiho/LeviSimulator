import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import type { Happening } from "../events/schedule";
import { buildTourist } from "../airporterrands/tourist";
import { weather } from "../render/weather";
import { hash01 } from "../npc/rng";
import { arrived, compass, estimate, follow, FOUND_M, LINES, lostThem, pay, pickShelters, ramp, REACH, type Shelters, type Stage } from "./rules";

declare module "../features/context" {
  interface Handles {
    whiteout: {
      stage: Stage | null;
      family: { x: number; z: number };
      beacon: { x: number; z: number } | null;
      warm: number;
      ramp: number;
      shelters: Shelters | null;
    };
  }
}

const CLAIMED_KEY = "levi.whiteout.claimed";
const WIND = [9, 5] as const;

export default defineFeature("whiteout", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const P = events.places;
    const kin = [buildTourist(), buildTourist()];
    for (const k of kin) k.visible = false;
    ctx.scene.add(...kin);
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
    let k = 0;
    let stale = false;
    const base = { snow: 0, cloud: 0, wx: 0, wz: 0 };
    let stage: Stage | null = null;
    let jobId = "";
    const fam = { x: 0, z: 0 };
    const h0 = { x: 0, z: 0 };
    let shelters: Shelters | null = null;
    let warm = 0;
    let said = 0;
    let shout = 0;
    let est = 0;
    let coldStep = 0;
    const at = new THREE.Vector3();
    const target = { x: 0, z: 0, label: "", icon: "" };
    const onFoot = (s: ReturnType<typeof ctx.state>) => !s.interior && (s.player.mode === "walk" || s.player.mode === "ski");
    const live = (): Happening | null => (today && claimed !== today.id ? today : null);
    const aim = (x: number, z: number, label: string, icon: string) => {
      target.x = x;
      target.z = z;
      target.label = label;
      target.icon = icon;
      events.setErrand("whiteout", target);
    };
    const clearTarget = () => {
      events.setErrand("whiteout", null);
    };
    const reset = () => {
      stage = null;
      jobId = "";
      shelters = null;
      clearTarget();
    };
    const close = (id: string) => {
      claimed = id;
      doneEncounters.add(id);
      try {
        localStorage.setItem(CLAIMED_KEY, id);
      } catch {}
      reset();
    };
    const say = (text: string, y: number) => ctx.npcs.bubbles.say(text, at.set(fam.x, y + 2.1, fam.z), { who: "Family" });
    const releaseWeather = () => {
      delete weather.force.snow;
      delete weather.force.cloud;
      delete weather.force.windX;
      delete weather.force.windZ;
    };

    ctx.onFrame("afterNpcs", (f) => {
      if (f.paused || !f.playing) return;
      const s = f.state;
      if (s !== lastState) {
        lastState = s;
        reset();
        forced = null;
        lastMinute = -1;
        k = 0;
        stale = true;
        releaseWeather();
      }
      const minute = Math.floor(s.time);
      if (minute !== lastMinute) {
        lastMinute = minute;
        today = forced && s.time < forced.end ? forced : events.rules.active(s.time, "whiteout");
      }
      const h = live();
      if (h && !stage && jobId !== h.id) {
        fam.x = h0.x = h.x;
        fam.z = h0.z = h.z;
        stage = "search";
        jobId = h.id;
        est = 0;
        shout = 0;
      }
      if (stage === "search" && !h) close(jobId);
      if (k === 0 && !stale) {
        base.snow = weather.snow;
        base.cloud = weather.cloud;
        base.wx = weather.windX;
        base.wz = weather.windZ;
      }
      const wasOn = k > 0;
      if (stale) stale = false;
      else k = ramp(k, !!h || stage !== null, f.dt);
      if (k > 0) {
        weather.force.snow = base.snow + (1 - base.snow) * k;
        weather.force.cloud = base.cloud + (1 - base.cloud) * k;
        weather.force.windX = base.wx + (WIND[0] - base.wx) * k;
        weather.force.windZ = base.wz + (WIND[1] - base.wz) * k;
      } else if (wasOn) {
        releaseWeather();
      }
      for (const m of kin) m.visible = stage !== null;
      if (!stage) return;
      const y = ctx.world.heightAt(fam.x, fam.z);
      const onF = onFoot(s);
      const pd = Math.hypot(s.player.x - fam.x, s.player.z - fam.z);

      if (stage === "walk" && shelters) {
        follow(s.player.x, s.player.z, fam, f.dt);
        warm -= f.dt;
        const hit = arrived(s.player.x, s.player.z, fam.x, fam.z, shelters.near)
          ? shelters.near
          : shelters.far && arrived(s.player.x, s.player.z, fam.x, fam.z, shelters.far)
            ? shelters.far
            : null;
        if (hit) {
          const eur = pay(Math.hypot(hit[0] - h0.x, hit[1] - h0.z), warm, shelters.warm, hit === shelters.far);
          close(jobId);
          ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.win(eur), kind: "good" } });
        } else if (warm <= 0) {
          close(jobId);
          ctx.toast(LINES.froze, "bad");
        } else if (lostThem(s.player.x, s.player.z, fam.x, fam.z)) {
          close(jobId);
          ctx.toast(LINES.lost, "bad");
        } else {
          said -= f.dt;
          if (said <= 0 && onF) {
            said = 9;
            if (pd > 14) say(LINES.slow[Math.floor(Math.random() * LINES.slow.length)], y);
            else if (warm / shelters.warm < 0.66) say(LINES.cold[Math.min(coldStep++, LINES.cold.length - 1)], y);
          }
        }
      } else {
        est -= f.dt;
        if (est <= 0) {
          est = 4;
          const e = estimate([fam.x, fam.z], [s.player.x, s.player.z], hash01(Math.floor(s.time), 17, 0x7774));
          const found = pd < FOUND_M;
          aim(e[0], e[1], found ? "Family" : "Shouts in the snow", found ? "🧑‍🤝‍🧑" : "📣");
        }
        shout -= f.dt;
        if (shout <= 0 && onF && pd < 45) {
          shout = 7;
          say(LINES.shout[Math.floor(Math.random() * LINES.shout.length)], y);
        }
      }
      if (!stage) return;
      const lean = Math.atan2(s.player.x - fam.x, s.player.z - fam.z);
      const y2 = ctx.world.heightAt(fam.x, fam.z);
      kin[0].position.set(fam.x, y2, fam.z);
      kin[1].position.set(fam.x - 1.4, ctx.world.heightAt(fam.x - 1.4, fam.z + 0.8), fam.z + 0.8);
      for (const m of kin) m.rotation.y = lean;
    });

    ctx.onDispose(
      registerAction({
        id: "whiteout.family",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) =>
          stage === "search" && onFoot(s) && Math.hypot(s.player.x - fam.x, s.player.z - fam.z) < REACH ? "Take the lost family to shelter" : null,
        run: (s) => {
          if (stage !== "search" || !onFoot(s) || Math.hypot(s.player.x - fam.x, s.player.z - fam.z) >= REACH) return false;
          const sh = pickShelters([...P.hotels, ...P.shops], [fam.x, fam.z]);
          if (!sh) return false;
          shelters = sh;
          stage = "walk";
          warm = sh.warm;
          said = 4;
          coldStep = 0;
          const dn = Math.round(Math.hypot(sh.near[0] - fam.x, sh.near[1] - fam.z));
          const df = sh.far ? Math.round(Math.hypot(sh.far[0] - fam.x, sh.far[1] - fam.z)) : null;
          aim(sh.near[0], sh.near[1], "Shelter", "🏨");
          ctx.toast(LINES.found(dn, df, sh.far ? compass([fam.x, fam.z], sh.far) : ""), "info");
        },
        at: () => (stage === "search" ? { x: fam.x, y: ctx.world.heightAt(fam.x, fam.z), z: fam.z } : null),
      }),
    );

    const handle = {
      get stage() {
        return stage;
      },
      get warm() {
        return warm;
      },
      get beacon() {
        return stage ? target : null;
      },
      get family() {
        return fam;
      },
      get ramp() {
        return k;
      },
      get shelters() {
        return shelters;
      },
      force(x: number, z: number) {
        const now = ctx.state().time;
        claimed = "";
        reset();
        forced = {
          id: `debug:whiteout:${Math.round(now)}`,
          kind: "whiteout",
          icon: "🌨️",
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
    ctx.debug("whiteout", handle);
    ctx.onDispose(() => {
      reset();
      releaseWeather();
      ctx.scene.remove(...kin);
      for (const m of kin) m.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
