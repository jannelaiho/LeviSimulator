/**
 * The ice slalom: on some days (rules.ts, the same minutes for every player on the world clock) cone gates are
 * marked out on a safe stretch of the frozen lake. Driving a snowmobile or kicksled (the only ones the ice carries) through the start gate begins a timed
 * run; the gates must be taken in order. A finished run goes on the "town.iceslalom" board, which is how players
 * compete: the course is identical for everyone, so nothing is sent over the wire. A run ends if the player gets out,
 * the ice gives way, or the car leaves the course.
 * Debug: window.__levi.iceslalom (force() opens the course now, whatever the day).
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { ICE_SLALOM_ENABLED } from "../flags";
import { currentVehicle } from "../sim/vehicle";
import { iceField, lakeAt } from "../sim/iceField";
import { reportScore } from "../scores/report";
import { notify } from "../ui/notif";
import { atGate, CONE_OFF, fmt, GATES, layout, lightEnough, PAR_S, prizeFor, PRIZE_FUN, stepRun, windowAt, type Course, type Run, type Window } from "./rules";

declare module "../features/context" {
  interface Handles {
    iceslalom: IceSlalom;
  }
}

const BOARD = "town.iceslalom";
const PAID_KEY = "levi.iceslalom.paid";
const LINE_S = 7;
const NEAR_M = 90;

class IceSlalom {
  /** world minute a debug course runs from; windowAt knows nothing of it */
  forced: Window | null = null;
  win: Window | null = null;
  course: Course | null = null;
  run: Run | null = null;
  best = 0;
  force(time: number): void {
    this.forced = { day: Math.floor(time / 1440) + 1, start: time, end: time + 60 };
  }
}

export default defineFeature(
  "iceslalom",
  ICE_SLALOM_ENABLED && {
    after: ["minigames", "worldClock", "net"],
    mount(ctx) {
      const net = ctx.get("net");
      const worldClock = ctx.get("worldClock");
      const sl = new IceSlalom();
      const cones = new THREE.InstancedMesh(new THREE.ConeGeometry(0.45, 1.1, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), GATES * 2);
      cones.visible = false;
      cones.frustumCulled = false;
      ctx.scene.add(cones);
      const m4 = new THREE.Matrix4();
      const col = new THREE.Color();
      let nowT = 0;
      let laidDay = 0;
      let alerted = 0;
      let paidDay = 0;
      const storedDay = (): number => {
        try {
          return Number(localStorage.getItem(PAID_KEY)) || 0;
        } catch {
          return 0;
        }
      };
      let shown = -1;
      let runText = "";
      let line: { text: string; until: number } | null = null;
      const now = (): number => performance.now() / 1000;

      const place = (c: Course): void => {
        for (let i = 0; i < GATES; i++) {
          for (let k = 0; k < 2; k++) {
            const x = c.gates[i][0] + c.side[0] * CONE_OFF * (k ? 1 : -1);
            const z = c.gates[i][1] + c.side[1] * CONE_OFF * (k ? 1 : -1);
            cones.setMatrixAt(i * 2 + k, m4.makeTranslation(x, ctx.world.heightAt(x, z) + 0.55, z));
            // start orange-red, finish green, the rest orange
            cones.setColorAt(i * 2 + k, col.set(i === 0 ? 0xe03030 : i === GATES - 1 ? 0x30b050 : 0xff7a1a));
          }
        }
        cones.instanceMatrix.needsUpdate = true;
        if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
      };

      const lay = (): void => {
        const f = ctx.world.features;
        // the first lake with room, starting at the fishing camp: every client picks alike
        // because the choice depends on the world only, never on where anybody stands
        const lakes = iceField(f).lakes.filter((L) => L.lake.kind !== "river" && L.lake.area > 4000);
        sl.course = null;
        const camp = lakes.find((L) => L.camp)?.camp;
        const anchor = camp ?? (lakes[0] ? { x: (lakes[0].minX + lakes[0].maxX) / 2, z: (lakes[0].minZ + lakes[0].maxZ) / 2 } : { x: 0, z: 0 });
        const home = camp ? lakeAt(f, camp.x, camp.z) : null;
        for (const L of home ? [home, ...lakes.filter((q) => q !== home)] : lakes) {
          sl.course = layout(L, anchor);
          if (sl.course) break;
        }
        if (sl.course) place(sl.course);
      };

      const finish = (s: import("../sim").SimState, t: number): void => {
        const tt = Math.round(t * 100) / 100;
        reportScore(BOARD, tt, "ice slalom");
        // one prize a day: the course can be driven again and again, the money only once
        const day = sl.win?.day ?? 0;
        const pay = paidDay === day || (net.client.isOnline && storedDay() === day) ? 0 : prizeFor(t);
        if (pay) {
          s.stats.money += pay;
          s.stats.fun += PRIZE_FUN;
          paidDay = day;
          if (net.client.isOnline) {
            try {
              localStorage.setItem(PAID_KEY, String(paidDay));
            } catch {}
          }
        }
        sl.best = sl.best ? Math.min(sl.best, tt) : tt;
        line = {
          text: `Ice slalom ${fmt(tt)}${pay ? ` · under par, +€${pay}` : ` · par is ${fmt(PAR_S)}`}${sl.best === tt ? " · your best" : ` · best ${fmt(sl.best)}`}`,
          until: now() + LINE_S,
        };
      };

      ctx.onFrame("player", (f) => {
        if (!f.playing) return;
        const s = f.state;
        // the room's day, not the trip's, so two players on different trip days still see the same course
        const t = s.time + (net.client.isOnline ? worldClock.dayShift * 1440 : 0);
        nowT = t;
        const cur = sl.win;
        if (!cur || t < cur.start || t >= cur.end) sl.win = sl.forced && t >= sl.forced.start && t < sl.forced.end ? sl.forced : windowAt(t);
        const w = sl.win;
        if (w && laidDay !== w.day) {
          laidDay = w.day;
          lay();
        }
        const open = !!w && !!sl.course;
        cones.visible = open;
        const c = sl.course;
        if (!open || !c || !w) {
          sl.run = null;
          return;
        }
        if (alerted !== w.day && t - w.start < 30) {
          alerted = w.day;
          notify({
            app: "maps",
            key: "iceslalom",
            text: "Cones are out on the frozen lake: ice slalom for snowmobiles today",
            alert: { title: "Ice slalom on the lake", x: c.gates[0][0], z: c.gates[0][1] },
          });
        }
        const v = s.player.mode === "drive" && !s.interior ? currentVehicle(s) : null;
        if (!v || s.ice?.swim || s.blackout) {
          sl.run = null;
          return;
        }
        if (!sl.run) {
          // the run begins at the start gate, driving in from the roll-in side
          if (lightEnough(v.kind) && atGate(c, 0, v.x, v.z)) sl.run = { gate: 1, t: 0 };
          return;
        }
        if (f.paused) return;
        const r = stepRun(c, sl.run, v.x, v.z, f.dt);
        if (r === "done") {
          finish(s, sl.run.t);
          sl.run = null;
        } else if (r === "lost") {
          line = { text: "Ice slalom dropped. Back through the red cones to start again.", until: now() + 4 };
          sl.run = null;
        }
      });

      ctx.onPromptOverride((s) => {
        const c = sl.course;
        if (!cones.visible || !c) return null;
        if (sl.run) {
          const tenths = Math.floor(sl.run.t * 10);
          const key = tenths * 16 + sl.run.gate;
          if (key !== shown) {
            shown = key;
            runText = `Ice slalom: gate ${sl.run.gate}/${GATES - 1} · ${(tenths / 10).toFixed(1)} s`;
          }
          return runText;
        }
        if (line) {
          if (now() < line.until) return line.text;
          line = null;
        }
        if (s.player.mode === "drive" && Math.hypot(c.gates[0][0] - s.player.x, c.gates[0][1] - s.player.z) < NEAR_M) {
          const v = currentVehicle(s);
          return v && !lightEnough(v.kind)
            ? "Ice slalom is for snowmobiles and kicksleds. A car is too heavy for this ice."
            : "Ice slalom: drive through the red cones to start";
        }
        return null;
      });

      ctx.debug("iceslalom", { sl, cones, force: () => sl.force(nowT) });
      ctx.onDispose(() => {
        ctx.scene.remove(cones);
        cones.geometry.dispose();
        (cones.material as THREE.Material).dispose();
      });
      return sl;
    },
  },
);
