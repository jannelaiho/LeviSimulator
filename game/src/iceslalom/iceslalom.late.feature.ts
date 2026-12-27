import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { currentVehicle } from "../sim/vehicle";
import { iceField, lakeAt } from "../sim/iceField";
import { reportScore } from "../scores/report";
import { Claim, noteOn } from "../events/done";
import { notify } from "../ui/notif";
import {
  atGate,
  CONE_OFF,
  fmt,
  GATES,
  layoutSteps,
  lightEnough,
  parFor,
  prizeFor,
  PRIZE_FUN,
  stepRun,
  windowAt,
  type Course,
  type Run,
  type Window,
} from "./rules";
import { artMaterial } from "../art/hooks";
import { runIdle } from "../idle";
import type { WorldFeatures } from "../types";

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
  forced: Window | null = null;
  win: Window | null = null;
  course: Course | null = null;
  run: Run | null = null;
  best = 0;
  force(time: number): void {
    this.forced = { day: Math.floor(time / 1440) + 1, start: time, end: time + 60 };
  }
}

type SlalomSt = ReturnType<typeof createState>;

const now = (): number => performance.now() / 1000;

function createState(ctx: AppContext) {
  const cones = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.45, 1.1, 6),
    artMaterial("things", new THREE.MeshLambertMaterial({ color: 0xffffff })),
    GATES * 2,
  );
  cones.visible = false;
  cones.frustumCulled = false;
  ctx.scene.add(cones);
  return {
    ctx,
    net: ctx.get("net"),
    events: ctx.get("events"),
    worldClock: ctx.get("worldClock"),
    marker: { x: 0, z: 0, label: "Ice slalom", icon: "🏁" },
    marked: false,
    sl: new IceSlalom(),
    cones,
    m4: new THREE.Matrix4(),
    col: new THREE.Color(),
    nowT: 0,
    laidDay: 0,
    search: findCourse(ctx.world.features),
    found: null as Course | null,
    alerted: 0,
    paid: new Claim(PAID_KEY),
    shown: -1,
    runText: "",
    line: null as { text: string; until: number } | null,
  };
}

function place(st: SlalomSt, c: Course): void {
  for (let i = 0; i < GATES; i++) {
    for (let k = 0; k < 2; k++) {
      const x = c.gates[i][0] + c.side[0] * CONE_OFF * (k ? 1 : -1);
      const z = c.gates[i][1] + c.side[1] * CONE_OFF * (k ? 1 : -1);
      st.cones.setMatrixAt(i * 2 + k, st.m4.makeTranslation(x, st.ctx.world.heightAt(x, z) + 0.55, z));
      st.cones.setColorAt(i * 2 + k, st.col.set(i === 0 ? 0xe03030 : i === GATES - 1 ? 0x30b050 : 0xff7a1a));
    }
  }
  st.cones.instanceMatrix.needsUpdate = true;
  if (st.cones.instanceColor) st.cones.instanceColor.needsUpdate = true;
}

function* findCourse(f: WorldFeatures): Generator<undefined, Course | null> {
  const lakes = iceField(f).lakes.filter((L) => L.lake.kind !== "river" && L.lake.area > 4000);
  const camp = lakes.find((L) => L.camp)?.camp;
  const anchor = camp ?? (lakes[0] ? { x: (lakes[0].minX + lakes[0].maxX) / 2, z: (lakes[0].minZ + lakes[0].maxZ) / 2 } : { x: 0, z: 0 });
  const home = camp ? lakeAt(f, camp.x, camp.z) : null;
  for (const L of home ? [home, ...lakes.filter((q) => q !== home)] : lakes) {
    const course = yield* layoutSteps(L, anchor);
    if (course) return course;
  }
  return null;
}

function searchOn(st: SlalomSt): boolean {
  const step = st.search.next();
  if (step.done && step.value) st.found = step.value;
  return !!step.done;
}

function lay(st: SlalomSt): void {
  while (!searchOn(st));
  st.sl.course = st.found;
  if (st.found) place(st, st.found);
}

function finish(st: SlalomSt, s: import("../sim").SimState, t: number, kind: string): void {
  const tt = Math.round(t * 100) / 100;
  reportScore(BOARD, tt, "ice slalom");
  // one prize a day: the course can be driven again and again, the money only once
  const day = String(st.sl.win?.day ?? 0);
  const pay = st.paid.has(day) || noteOn(PAID_KEY, day) === day ? 0 : prizeFor(t, kind);
  if (pay) {
    s.stats.money += pay;
    s.stats.fun += PRIZE_FUN;
    st.paid.set(day);
  }
  st.sl.best = st.sl.best ? Math.min(st.sl.best, tt) : tt;
  st.line = {
    text: `Ice slalom ${fmt(tt)}${pay ? ` · under par, +€${pay}` : ` · par is ${fmt(parFor(kind))}`}${st.sl.best === tt ? " · your best" : ` · best ${fmt(st.sl.best)}`}`,
    until: now() + LINE_S,
  };
}

function installFrame(st: SlalomSt): void {
  st.ctx.onFrame("player", (f) => {
    if (!f.playing) return;
    const s = f.state;
    // the room's day, not the trip's, so two players on different trip days still see the same course
    const t = s.time + st.worldClock.dayShift * 1440;
    st.nowT = t;
    const cur = st.sl.win;
    if (!cur || t < cur.start || t >= cur.end) st.sl.win = st.sl.forced && t >= st.sl.forced.start && t < st.sl.forced.end ? st.sl.forced : windowAt(t);
    const w = st.sl.win;
    if (w && st.laidDay !== w.day) {
      st.laidDay = w.day;
      lay(st);
    }
    const open = !!w && !!st.sl.course;
    st.cones.visible = open;
    const c = st.sl.course;
    if (!open || !c || !w) {
      if (st.marked) {
        st.marked = false;
        st.events.setErrand("iceslalom", null);
      }
      st.sl.run = null;
      return;
    }
    if (!st.marked) {
      st.marked = true;
      st.marker.x = c.gates[0][0];
      st.marker.z = c.gates[0][1];
      st.events.setErrand("iceslalom", st.marker, true);
    }
    if (st.alerted !== w.day && t - w.start < 30) {
      st.alerted = w.day;
      notify({
        app: "maps",
        key: "iceslalom",
        text: "Ice slalom for snowmobiles on the lake today",
        alert: { title: "Ice slalom on the lake", x: c.gates[0][0], z: c.gates[0][1], still: () => !!st.sl.win },
      });
    }
    const v = s.player.mode === "drive" && !s.interior ? currentVehicle(s) : null;
    if (!v || s.ice?.swim || s.blackout) {
      st.sl.run = null;
      return;
    }
    if (!st.sl.run) {
      if (lightEnough(v.kind) && atGate(c, 0, v.x, v.z)) st.sl.run = { gate: 1, t: 0 };
      return;
    }
    if (f.paused) return;
    const r = stepRun(c, st.sl.run, v.x, v.z, f.dt);
    if (r === "done") {
      finish(st, s, st.sl.run.t, v.kind);
      st.sl.run = null;
    } else if (r === "lost") {
      st.line = { text: "Ice slalom dropped. Start again through the red cones.", until: now() + 4 };
      st.sl.run = null;
    }
  });
}

function installPrompt(st: SlalomSt): void {
  st.ctx.onPromptOverride((s) => {
    const c = st.sl.course;
    if (!st.cones.visible || !c) return null;
    if (st.sl.run) {
      const tenths = Math.floor(st.sl.run.t * 10);
      const key = tenths * 16 + st.sl.run.gate;
      if (key !== st.shown) {
        st.shown = key;
        st.runText = `Ice slalom: gate ${st.sl.run.gate}/${GATES - 1} · ${(tenths / 10).toFixed(1)} s`;
      }
      return st.runText;
    }
    return null;
  });
  st.ctx.onPromptNote((s) => {
    const c = st.sl.course;
    if (!st.cones.visible || !c) return null;
    if (st.line) {
      if (now() < st.line.until) return st.line.text;
      st.line = null;
    }
    if (s.player.mode === "drive" && Math.hypot(c.gates[0][0] - s.player.x, c.gates[0][1] - s.player.z) < NEAR_M) {
      const v = currentVehicle(s);
      return v && !lightEnough(v.kind)
        ? "Snowmobiles and kick sleds only. A car is too heavy for this ice."
        : "Ice slalom: drive through the red cones to start";
    }
    return null;
  });
}

export default defineFeature("iceslalom", {
  after: ["minigames", "worldClock", "net", "events"],
  mount(ctx) {
    const st = createState(ctx);
    runIdle(() => searchOn(st));
    installFrame(st);
    installPrompt(st);
    ctx.debug("iceslalom", { sl: st.sl, cones: st.cones, force: () => st.sl.force(st.nowT) });
    ctx.onDispose(() => {
      st.events.setErrand("iceslalom", null);
      ctx.scene.remove(st.cones);
      st.cones.geometry.dispose();
      (st.cones.material as THREE.Material).dispose();
    });
    return st.sl;
  },
});
