import * as THREE from "three";
import { defineFeature } from "../features/context";
import { audio } from "../audio";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters, keepStarted, recallClaimed, saveClaimed } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { buildTourist } from "../airporterrands/tourist";
import { hash01 } from "../npc/rng";
import { arrived, FEE, LINES, lostThem, pickFar, REACH, tip, trail } from "./rules";
import { onFoot } from "../player/onFoot";

declare module "../features/context" {
  interface Handles {
    lostTourist: { tourist: THREE.Object3D; walk: { id: string; x: number; z: number; hx: number; hz: number } | null };
  }
}

const CLAIMED_KEY = "levi.losttourist.claimed";

export default defineFeature("lostTourist", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const P = events.places;
    const tourist = buildTourist();
    tourist.visible = false;
    ctx.scene.add(tourist);
    let claimed = recallClaimed(CLAIMED_KEY);
    let forced: Happening | null = null;
    let today: Happening | null = null;
    let lastMinute = -1;
    const at = new THREE.Vector3();
    let lastState: ReturnType<typeof ctx.state> | null = null;
    let asked = 0;
    let secs = 0;
    let walk: { id: string; x: number; z: number; hx: number; hz: number } | null = null;
    const target = { x: 0, z: 0, label: "Hotel", icon: "🏨" };
    const claim = (id: string) => {
      claimed = id;
      doneEncounters.add(id);
      saveClaimed(CLAIMED_KEY, id);
    };
    const near = (s: ReturnType<typeof ctx.state>) => {
      const h = today;
      return !!h && !walk && claimed !== h.id && onFoot(s) && Math.hypot(s.player.x - h.x, s.player.z - h.z) < REACH;
    };
    const sound = (name: string, x: number, z: number, variant = 0) =>
      audio.playOutdoors(name, x, ctx.world.heightAt(x, z) + 1.5, z, { variant, gain: 0.7, pitch: name === "hail" ? 1.15 : 1 });
    const stop = () => {
      walk = null;
      events.setErrand("lost", null);
    };

    ctx.onFrame("afterNpcs", (f) => {
      if (f.paused || !f.playing) return;
      const s = f.state;
      if (s !== lastState) {
        lastState = s;
        stop();
        forced = null;
        lastMinute = -1;
      }
      const minute = Math.floor(s.time);
      if (minute !== lastMinute) {
        lastMinute = minute;
        const next = forced && s.time < forced.end ? forced : events.rules.active(s.time, "lost");
        today = keepStarted(next, today, !!walk, s.time);
        if (walk && (!today || today.id !== walk.id)) stop();
      }
      const h = today && claimed !== today.id ? today : null;
      tourist.visible = !!h;
      if (!h) return;
      if (walk) {
        secs += f.dt;
        trail(s.player.x, s.player.z, walk, f.dt);
        if (arrived(s.player.x, s.player.z, walk.x, walk.z, walk.hx, walk.hz)) {
          const eur = FEE + tip(secs, Math.hypot(walk.hx - h.x, walk.hz - h.z));
          claim(h.id);
          sound("door", walk.hx, walk.hz);
          stop();
          ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.win(eur), kind: "good" } });
        } else if (lostThem(s.player.x, s.player.z, walk.x, walk.z)) {
          claim(h.id);
          sound("hail", walk.x, walk.z);
          stop();
          ctx.toast(LINES.lost, "bad");
        }
      } else if (asked > 0) asked -= f.dt;
      else if (onFoot(s) && Math.hypot(s.player.x - h.x, s.player.z - h.z) < 12) {
        asked = 25;
        sound("hail", h.x, h.z);
        ctx.npcs.bubbles.say(LINES.ask[Math.floor(Math.random() * LINES.ask.length)], at.set(h.x, ctx.world.heightAt(h.x, h.z) + 2.1, h.z), { who: "Tourist" });
      }
      const tx = walk ? walk.x : h.x;
      const tz = walk ? walk.z : h.z;
      tourist.position.set(tx, ctx.world.heightAt(tx, tz), tz);
      tourist.rotation.y = Math.atan2(s.player.x - tx, s.player.z - tz);
    });

    ctx.onDispose(
      registerAction({
        id: "lostTourist",
        key: "E",
        priority: PRIORITY.event - 10,
        blocks: true,
        label: (s) => (near(s) ? "Walk the lost tourist to their hotel" : null),
        run: (s) => {
          const h = today;
          if (!h || !near(s)) return false;
          const [hx, hz] = pickFar(P.hotels, [h.x, h.z], hash01(seedT(h), 71, 0x6c6f));
          walk = { id: h.id, x: h.x, z: h.z, hx, hz };
          secs = 0;
          target.x = hx;
          target.z = hz;
          events.setErrand("lost", target);
          ctx.toast(LINES.start, "info");
        },
        at: () => (today && !walk && claimed !== today.id ? { x: today.x, y: ctx.world.heightAt(today.x, today.z), z: today.z } : null),
      }),
    );

    const handle = {
      tourist,
      get walk() {
        return walk;
      },
      force(x: number, z: number) {
        const now = ctx.state().time;
        claimed = "";
        forced = {
          id: `debug:lost:${Math.round(now)}`,
          kind: "lost",
          icon: "🧭",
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
    ctx.debug("lostTourist", handle);
    ctx.onDispose(() => {
      stop();
      ctx.scene.remove(tourist);
      tourist.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
