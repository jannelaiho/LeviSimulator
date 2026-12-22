import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio, type PlayOpts } from "../audio";
import { Repeat } from "../audio/repeat";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters, recallClaimed, saveClaimed } from "../events/done";
import type { Happening } from "../events/schedule";
import { buildTourist } from "../airporterrands/tourist";
import { weather } from "../render/weather";
import { hash01 } from "../npc/rng";
import { arrived, compass, estimate, follow, FOUND_M, LINES, lostThem, pay, pickShelters, ramp, REACH, type Shelters, type Stage } from "./rules";
import { onFoot } from "../player/onFoot";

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

type Ctx = AppContext;
type GameState = ReturnType<Ctx["state"]>;
type WhiteoutState = ReturnType<typeof createState>;

export default defineFeature("whiteout", {
  after: ["events"],
  mount(ctx) {
    const st = createState(ctx);
    ctx.onFrame("afterNpcs", (f) => step(st, f));
    installAction(st);
    const handle = makeHandle(st);
    ctx.debug("whiteout", handle);
    ctx.onDispose(() => {
      reset(st);
      releaseWeather();
      ctx.scene.remove(...st.kin);
      for (const m of st.kin) m.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});

function createState(ctx: Ctx) {
  const events = ctx.get("events");
  const kin = [buildTourist(), buildTourist()];
  for (const k of kin) k.visible = false;
  ctx.scene.add(...kin);
  return {
    ctx,
    events,
    P: events.places,
    kin,
    claimed: recallClaimed(CLAIMED_KEY),
    forced: null as Happening | null,
    today: null as Happening | null,
    lastMinute: -1,
    lastState: null as GameState | null,
    k: 0,
    stale: false,
    base: { snow: 0, cloud: 0, wx: 0, wz: 0 },
    stage: null as Stage | null,
    jobId: "",
    fam: { x: 0, z: 0 },
    h0: { x: 0, z: 0 },
    shelters: null as Shelters | null,
    warm: 0,
    said: 0,
    shout: 0,
    est: 0,
    coldStep: 0,
    call: new Repeat(4, 7),
    child: false,
    at: new THREE.Vector3(),
    target: { x: 0, z: 0, label: "", icon: "" },
  };
}

type Frame = Parameters<Parameters<Ctx["onFrame"]>[1]>[0];

const live = (st: WhiteoutState): Happening | null => (st.today && st.claimed !== st.today.id ? st.today : null);

function aim(st: WhiteoutState, x: number, z: number, label: string, icon: string) {
  st.target.x = x;
  st.target.z = z;
  st.target.label = label;
  st.target.icon = icon;
  st.events.setErrand("whiteout", st.target, st.stage === "search");
}

function reset(st: WhiteoutState) {
  st.stage = null;
  st.jobId = "";
  st.shelters = null;
  st.events.setErrand("whiteout", null);
}

function close(st: WhiteoutState, id: string) {
  st.claimed = id;
  doneEncounters.add(id);
  saveClaimed(CLAIMED_KEY, id);
  reset(st);
}

function say(st: WhiteoutState, text: string, y: number) {
  st.ctx.npcs.bubbles.say(text, st.at.set(st.fam.x, y + 2.1, st.fam.z), { who: "Family" });
}

function sound(st: WhiteoutState, name: string, opts: PlayOpts, x = st.fam.x, z = st.fam.z) {
  audio.playOutdoors(name, x, st.ctx.world.heightAt(x, z) + 1.5, z, opts);
}

function hail(st: WhiteoutState) {
  st.child = !st.child;
  sound(st, "hail", { ref: 12, pitch: st.child ? 1.45 : 1 });
}

function releaseWeather() {
  delete weather.force.snow;
  delete weather.force.cloud;
  delete weather.force.windX;
  delete weather.force.windZ;
}

function step(st: WhiteoutState, f: Frame) {
  if (f.paused || !f.playing) return;
  const s = f.state;
  syncState(st, s);
  updateToday(st, s);
  const h = live(st);
  startJob(st, h);
  driveWeather(st, h, f.dt);
  for (const m of st.kin) m.visible = st.stage !== null;
  if (!st.stage) return;
  const y = st.ctx.world.heightAt(st.fam.x, st.fam.z);
  const onF = onFoot(s);
  const pd = Math.hypot(s.player.x - st.fam.x, s.player.z - st.fam.z);
  if (st.stage === "walk" && st.shelters) walkStep(st, s, f.dt, y, onF, pd, st.shelters);
  else searchStep(st, s, f.dt, y, onF, pd);
  if (!st.stage) return;
  placeKin(st, s);
}

function syncState(st: WhiteoutState, s: GameState) {
  if (s === st.lastState) return;
  st.lastState = s;
  reset(st);
  st.forced = null;
  st.lastMinute = -1;
  st.k = 0;
  st.stale = true;
  releaseWeather();
}

function updateToday(st: WhiteoutState, s: GameState) {
  const minute = Math.floor(s.time);
  if (minute === st.lastMinute) return;
  st.lastMinute = minute;
  st.today = st.forced && s.time < st.forced.end ? st.forced : st.events.rules.active(s.time, "whiteout");
}

function startJob(st: WhiteoutState, h: Happening | null) {
  if (h && !st.stage && st.jobId !== h.id) {
    st.fam.x = st.h0.x = h.x;
    st.fam.z = st.h0.z = h.z;
    st.stage = "search";
    st.jobId = h.id;
    st.est = 0;
    st.shout = 0;
  }
  if (st.stage === "search" && !h) close(st, st.jobId);
}

function driveWeather(st: WhiteoutState, h: Happening | null, dt: number) {
  const base = st.base;
  if (st.k === 0 && !st.stale) {
    base.snow = weather.snow;
    base.cloud = weather.cloud;
    base.wx = weather.windX;
    base.wz = weather.windZ;
  }
  const wasOn = st.k > 0;
  if (st.stale) st.stale = false;
  else st.k = ramp(st.k, !!h || st.stage !== null, dt);
  const k = st.k;
  if (k > 0) {
    weather.force.snow = base.snow + (1 - base.snow) * k;
    weather.force.cloud = base.cloud + (1 - base.cloud) * k;
    weather.force.windX = base.wx + (WIND[0] - base.wx) * k;
    weather.force.windZ = base.wz + (WIND[1] - base.wz) * k;
  } else if (wasOn) {
    releaseWeather();
  }
}

function walkStep(st: WhiteoutState, s: GameState, dt: number, y: number, onF: boolean, pd: number, shelters: Shelters) {
  const { fam, ctx } = st;
  follow(s.player.x, s.player.z, fam, dt);
  st.warm -= dt;
  const hit = arrived(s.player.x, s.player.z, fam.x, fam.z, shelters.near)
    ? shelters.near
    : shelters.far && arrived(s.player.x, s.player.z, fam.x, fam.z, shelters.far)
      ? shelters.far
      : null;
  if (hit) {
    const eur = pay(Math.hypot(hit[0] - st.h0.x, hit[1] - st.h0.z), st.warm, shelters.warm, hit === shelters.far);
    close(st, st.jobId);
    sound(st, "door", {}, hit[0], hit[1]);
    sound(st, "cheer", { gain: 0.6, delay: 0.3 });
    ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.win(eur), kind: "good" } });
  } else if (st.warm <= 0) {
    close(st, st.jobId);
    ctx.toast(LINES.froze, "bad");
    sound(st, "groan", { pitch: 1.3 });
  } else if (lostThem(s.player.x, s.player.z, fam.x, fam.z)) {
    close(st, st.jobId);
    ctx.toast(LINES.lost, "bad");
    hail(st);
  } else {
    st.said -= dt;
    if (st.said <= 0 && onF) {
      st.said = 9;
      if (pd > 14) {
        say(st, LINES.slow[Math.floor(Math.random() * LINES.slow.length)], y);
        hail(st);
      } else if (st.warm / shelters.warm < 0.66) {
        sound(st, "groan", { gain: 0.5, pitch: 1.4 });
        say(st, LINES.cold[Math.min(st.coldStep++, LINES.cold.length - 1)], y);
      }
    }
  }
}

function searchStep(st: WhiteoutState, s: GameState, dt: number, y: number, onF: boolean, pd: number) {
  const fam = st.fam;
  st.est -= dt;
  if (st.est <= 0) {
    st.est = 4;
    const e = estimate([fam.x, fam.z], [s.player.x, s.player.z], hash01(Math.floor(s.time), 17, 0x7774));
    const found = pd < FOUND_M;
    aim(st, e[0], e[1], found ? "Family" : "Shouts in the snow", found ? "🧑‍🤝‍🧑" : "📣");
  }
  if (st.call.tick(dt)) hail(st);
  st.shout -= dt;
  if (st.shout <= 0 && onF && pd < 45) {
    st.shout = 7;
    say(st, LINES.shout[Math.floor(Math.random() * LINES.shout.length)], y);
  }
}

function placeKin(st: WhiteoutState, s: GameState) {
  const { fam, kin, ctx } = st;
  const lean = Math.atan2(s.player.x - fam.x, s.player.z - fam.z);
  const y2 = ctx.world.heightAt(fam.x, fam.z);
  kin[0].position.set(fam.x, y2, fam.z);
  kin[1].position.set(fam.x - 1.4, ctx.world.heightAt(fam.x - 1.4, fam.z + 0.8), fam.z + 0.8);
  for (const m of kin) m.rotation.y = lean;
}

function installAction(st: WhiteoutState) {
  const { ctx, fam } = st;
  ctx.onDispose(
    registerAction({
      id: "whiteout.family",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) =>
        st.stage === "search" && onFoot(s) && Math.hypot(s.player.x - fam.x, s.player.z - fam.z) < REACH ? "Take the lost family to shelter" : null,
      run: (s) => {
        if (st.stage !== "search" || !onFoot(s) || Math.hypot(s.player.x - fam.x, s.player.z - fam.z) >= REACH) return false;
        const sh = pickShelters([...st.P.hotels, ...st.P.shops], [fam.x, fam.z]);
        if (!sh) return false;
        st.shelters = sh;
        st.stage = "walk";
        st.warm = sh.warm;
        st.said = 4;
        st.coldStep = 0;
        sound(st, "cheer", { gain: 0.5 });
        const dn = Math.round(Math.hypot(sh.near[0] - fam.x, sh.near[1] - fam.z));
        const df = sh.far ? Math.round(Math.hypot(sh.far[0] - fam.x, sh.far[1] - fam.z)) : null;
        aim(st, sh.near[0], sh.near[1], "Shelter", "🏨");
        ctx.toast(LINES.found(dn, df, sh.far ? compass([fam.x, fam.z], sh.far) : ""), "info");
      },
      at: () => (st.stage === "search" ? { x: fam.x, y: ctx.world.heightAt(fam.x, fam.z), z: fam.z } : null),
    }),
  );
}

function makeHandle(st: WhiteoutState) {
  return {
    get stage() {
      return st.stage;
    },
    get warm() {
      return st.warm;
    },
    get beacon() {
      return st.stage ? st.target : null;
    },
    get family() {
      return st.fam;
    },
    get ramp() {
      return st.k;
    },
    get shelters() {
      return st.shelters;
    },
    force(x: number, z: number) {
      const now = st.ctx.state().time;
      st.claimed = "";
      reset(st);
      st.forced = {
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
      st.lastMinute = -1;
    },
  };
}
