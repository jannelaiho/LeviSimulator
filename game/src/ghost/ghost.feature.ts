import * as THREE from "three";
import { defineFeature, type AppContext, type FrameInfo, type Handles } from "../features/context";
import { BOARD_STANCE_YAW, boardPose, skiPose } from "../npc/anim";
import { CharacterBatch, newPose, resetPose } from "../npc/rig";
import {
  F_BOARD,
  F_PLOUGH,
  F_TUCK,
  FINISH_R,
  JUMP_M,
  MAX_S,
  OFF_M,
  OFF_S,
  Recorder,
  buildCourse,
  fmtGap,
  fmtTime,
  gap,
  ghostAt,
  nearTop,
  parseBook,
  project,
  stringifyBook,
  type Book,
  type Course,
  type Hit,
  type Run,
} from "./model";
import { packRun, unpackRun, type GhostPutReply, type GhostRow, type GhostRun } from "./proto";
import { RivalsView } from "./rivals";

declare module "../features/context" {
  interface Handles {
    ghost: {
      courses: readonly Course[];
      book: () => Book;
      active: () => { id: string; t: number } | null;
      rival: (piste: string) => { id: string; nick: string; time: number } | null;
      sync: (piste: string) => Promise<void>;
    };
  }
}

const KEY = "levisim.ghost.v1";
const RIVAL_KEY = "levisim.ghost.rival.v1";
const SENT_KEY = "levisim.ghost.sent.v1";
const OWNER_KEY = "levisim.ghost.owner.v1";
const MAX_RIVALS = 8;
const MAX_COURSES_KEPT = 40;
const SAMPLE_S = 0.25;
const RESULT_S = 7;
const LOCK_M = 40;
const GHOST_OPACITY = 0.7;
const GHOST_TINT = "#2fb4e0";

const CSS = `
.ghost-plate{position:fixed;left:50%;top:max(56px,calc(env(safe-area-inset-top) + 44px));transform:translateX(-50%);z-index:40;display:none;align-items:baseline;gap:10px;
  padding:6px 14px;border-radius:8px;background:var(--plate);color:var(--paper);font:500 13px/1.2 var(--f-body);font-variant-numeric:tabular-nums;pointer-events:none;white-space:nowrap}
.ghost-plate.on{display:flex}
.ghost-plate.off{visibility:hidden}
.ghost-plate b{font:600 20px/1 var(--f-display)}
.ghost-plate i{font-style:normal;color:var(--muted);font-size:12px}
.ghost-plate .ahead{color:var(--sign)}
`;

interface Rival {
  id: string;
  nick: string;
  time: number;
  r: string;
}

const readJson = <T>(key: string): Record<string, T> => {
  try {
    const j = JSON.parse(localStorage.getItem(key) ?? "{}") as unknown;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, T>) : {};
  } catch {
    return {};
  }
};
const writeJson = (key: string, v: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch (e) {
    console.warn("ghost: could not save", key, e);
  }
};

type Scores = Handles["scores"];
type Skier = { x: number; z: number; yaw: number; tuck: boolean; plough: boolean; steer: number; speed: number };

const loadBook = (): Book => {
  try {
    return parseBook(localStorage.getItem(KEY));
  } catch (e) {
    console.warn("ghost: saved runs unreadable", e);
    return {};
  }
};

const esc = (v: string): string => v.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

function createStore(scores: Scores) {
  const book = loadBook();
  const save = (): void => {
    const ids = Object.keys(book);
    // the oldest-saved course goes first, which is the first key of the object
    for (let i = 0; ids.length - i > MAX_COURSES_KEPT; i++) delete book[ids[i]];
    try {
      localStorage.setItem(KEY, stringifyBook(book));
    } catch (e) {
      console.warn("ghost: could not save the run", e);
    }
  };

  // another player's run chosen for a piste, and the best time already sent per character and piste
  const rivals: Record<string, Rival> = readJson<Rival>(RIVAL_KEY);
  const sent: Record<string, number> = readJson<number>(SENT_KEY);
  // which character recorded each saved best: the book is per device, so a second character must not upload the first one's run
  const owner: Record<string, string> = readJson<string>(OWNER_KEY);
  const rivalRuns = new Map<string, Run>();
  const rivalRun = (id: string): Run | null => {
    const r = rivals[id];
    if (!r) return null;
    let run = rivalRuns.get(id) ?? null;
    if (!run) {
      run = unpackRun(r.r, r.time);
      if (run) rivalRuns.set(id, run);
      else delete rivals[id];
    }
    return run;
  };
  // the ghost a start races: the chosen rival's run, else this device's best
  const ghostFor = (id: string): Run | null => rivalRun(id) ?? book[id] ?? null;
  const rivalOf = (id: string): Rival | null => (rivalRun(id) ? rivals[id] : null);
  // the plate's third figure while racing another player: their name, escaped once per start
  const versusOf = (id: string): string => {
    const r = rivalOf(id);
    return r ? `<i>vs ${esc(r.nick)}</i>` : "";
  };
  const syncing = new Set<string>();
  const sync = async (id: string): Promise<void> => {
    const ch = scores.link.char();
    const mine = book[id];
    if (!scores.link.uploads || !ch || !mine || !scores.link.online() || syncing.has(id)) return;
    // a best from before owners were recorded goes to the first character that asks
    if (owner[id] === undefined) {
      owner[id] = ch.id;
      writeJson(OWNER_KEY, owner);
    }
    if (owner[id] !== ch.id) return;
    const k = `${ch.id}/${id}`;
    if (sent[k] !== undefined && sent[k] <= mine.time) return;
    syncing.add(id);
    try {
      const r = await scores.link.call<GhostPutReply>("POST", "/ghost", { p: id, t: mine.time, r: packRun(mine), nick: scores.link.nick() }, { c: ch.id });
      // the server already holding a faster run, or refusing a malformed one, will not change by asking again, so both count as sent; a busy server does not
      if (r && (r.status === 200 || r.status === 400)) {
        sent[k] = mine.time;
        writeJson(SENT_KEY, sent);
      }
    } finally {
      syncing.delete(id);
    }
  };
  const choose = async (id: string, row: GhostRow | null): Promise<boolean> => {
    if (!row) {
      delete rivals[id];
      rivalRuns.delete(id);
      writeJson(RIVAL_KEY, rivals);
      return true;
    }
    const r = await scores.link.call<GhostRun>("GET", "/ghost/run", undefined, { p: id, id: row[3] });
    const run = r?.run ? unpackRun(r.run, r.time) : null;
    if (!r || !run) return false;
    delete rivals[id];
    rivals[id] = { id: row[3], nick: r.nick, time: r.time, r: r.run };
    rivalRuns.set(id, run);
    const ids = Object.keys(rivals);
    for (let i = 0; ids.length - i > MAX_RIVALS; i++) delete rivals[ids[i]], rivalRuns.delete(ids[i]);
    writeJson(RIVAL_KEY, rivals);
    return true;
  };
  const keepBest = (id: string, run: Run): void => {
    delete book[id];
    book[id] = run;
    save();
    const who = scores.link.char();
    if (who) {
      owner[id] = who.id;
      writeJson(OWNER_KEY, owner);
    }
    void sync(id);
  };
  return { book, ghostFor, rivalOf, versusOf, sync, choose, keepBest };
}
type Store = ReturnType<typeof createStore>;

function createPlate() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const el = document.createElement("div");
  el.className = "ghost-plate";
  el.setAttribute("aria-live", "off");
  document.body.append(el);
  const set = (html: string): void => {
    if (el.innerHTML !== html) el.innerHTML = html;
    el.classList.add("on");
  };
  const hide = (): void => el.classList.remove("on");
  const dispose = (): void => {
    style.remove();
    el.remove();
  };
  return { el, set, hide, dispose };
}

function createBody(ctx: AppContext) {
  const batch = new CharacterBatch(1, "ghost");
  batch.group.visible = false;
  batch.group.userData.noShadow = true;
  const root = new THREE.Group();
  root.name = "ghost";
  root.add(batch.group);
  ctx.scene.add(root);
  batch.group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    // only the body parts: the blob shadow keeps its own blending and draw order
    if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      m.transparent = true;
      m.opacity = GHOST_OPACITY;
      m.depthWrite = true;
    }
  });
  // frosted over, so the ghost reads at a distance whatever the player wears
  const ice = new THREE.Color(GHOST_TINT);
  const look = { ...ctx.avatar.look, jacket: ice, pants: ice, hat: ice, glove: ice, boot: ice, scarf: ice, skin: ice, gear: ice, accent: ice, hair: ice };
  return { batch, root, look, pose: newPose() };
}

interface Live {
  ctx: AppContext;
  courses: Course[];
  store: Store;
  plate: ReturnType<typeof createPlate>;
  body: ReturnType<typeof createBody>;
  g: number[];
  hit: Hit;
  rec: Recorder;
  cands: Course[];
  course: Course | null;
  ghost: Run | null;
  t: number;
  off: number;
  sample: number;
  locked: boolean;
  resultT: number;
  lastX: number;
  lastZ: number;
  lastS: number;
  state: unknown;
  versus: string;
}

const stop = (k: Live): void => {
  k.course = null;
  k.ghost = null;
  k.body.batch.group.visible = false;
  k.plate.hide();
};

// what the player's own avatar leans by (src/player/avatar.ts), so the ghost does not lean harder than the run did
const leanOf = (p: { steer: number; speed: number }): number => p.steer * Math.min(1, p.speed / 12) * 0.6;

const flagsOf = (k: Live, p: { tuck: boolean; plough: boolean }): number =>
  (p.tuck ? F_TUCK : 0) | (p.plough ? F_PLOUGH : 0) | (k.ctx.avatar.board ? F_BOARD : 0);

const finish = (k: Live, c: Course, p: Skier): void => {
  const run = k.rec.finish(k.t, p.x, p.z, p.yaw, c.len, flagsOf(k, p), leanOf(p));
  const best = k.store.book[c.id];
  const faster = run.d.length > 0 && (!best || run.time < best.time);
  if (faster) k.store.keepBest(c.id, run);
  const rv = k.store.rivalOf(c.id);
  const verdict =
    rv && run.time < rv.time
      ? `beat ${esc(rv.nick)}, ${fmtGap(run.time - rv.time)} s`
      : !best
        ? "first run saved"
        : faster
          ? `new best, ${fmtGap(run.time - best.time)} s`
          : `best ${fmtTime(best.time)}`;
  k.plate.set(`<b>${fmtTime(run.time)}</b><i>${c.name ? `${c.name} · ` : ""}${verdict}</i>`);
  k.resultT = RESULT_S;
  k.course = null;
  k.ghost = null;
  k.body.batch.group.visible = false;
};

const follow = (k: Live, c: Course): void => {
  k.course = c;
  k.ghost = k.store.ghostFor(c.id);
  k.versus = k.store.versusOf(c.id);
  k.body.batch.group.visible = !!k.ghost;
  if (!k.ghost) k.plate.hide();
};

const begin = (k: Live, p: Skier): void => {
  const c = k.cands[0];
  k.locked = k.cands.length === 1;
  follow(k, c);
  void k.store.sync(c.id);
  k.t = 0;
  k.off = 0;
  k.sample = 0;
  k.lastX = p.x;
  k.lastZ = p.z;
  k.lastS = 0;
  k.rec.start();
  k.resultT = 0;
};

// false when the run ended and the rest of the frame is not wanted
const sampleRun = (k: Live, p: Skier): boolean => {
  k.sample = SAMPLE_S;
  let c = k.course!;
  if (!k.locked) {
    // pistes that share a top: follow the one the player is actually on, and settle on it after a few metres
    let bestD = Infinity;
    for (const cand of k.cands) {
      project(cand, p.x, p.z, k.hit);
      if (k.hit.d < bestD) {
        bestD = k.hit.d;
        c = cand;
      }
    }
    if (c !== k.course) follow(k, c);
  }
  project(c, p.x, p.z, k.hit);
  if (!k.locked && k.hit.s > LOCK_M) k.locked = true;
  k.off = k.hit.d > OFF_M ? k.off + SAMPLE_S : 0;
  if (k.off > OFF_S) return (void stop(k), false);
  if (k.hit.s > k.lastS) k.lastS = k.hit.s;
  if (k.lastS >= c.len - FINISH_R && k.hit.d < OFF_M) return (void finish(k, c, p), false);
  if (k.ghost) {
    const behind = gap(k.ghost, k.t, k.lastS);
    k.plate.set(`<b class="${behind <= 0 ? "ahead" : ""}">${fmtGap(behind)}</b><i>${fmtTime(k.t)}</i>${k.versus}`);
  }
  return true;
};

const drawGhost = (k: Live, f: FrameInfo): void => {
  const { g, body } = k;
  const world = k.ctx.world;
  if (k.ghost && !ghostAt(k.ghost, k.t, g)) body.batch.group.visible = false;
  else if (k.ghost) {
    const bd = (g[4] & F_BOARD) !== 0;
    resetPose(body.pose);
    const pitch = Math.atan2(world.heightAt(g[0] - Math.sin(g[2]), g[1] - Math.cos(g[2])) - world.heightAt(g[0] + Math.sin(g[2]), g[1] + Math.cos(g[2])), 2);
    if (bd) boardPose(body.pose, g[5], pitch, f.clock, 0.3);
    else skiPose(body.pose, -g[5], (g[4] & F_TUCK) !== 0 ? 1 : 0, (g[4] & F_PLOUGH) !== 0 ? 1 : 0, pitch, f.clock, 0.3);
    body.root.position.set(g[0], world.heightAt(g[0], g[1]), g[1]);
    body.batch.begin();
    body.batch.add(0, 0, 0, g[2] + (bd ? BOARD_STANCE_YAW : 0), body.pose, body.look, 0);
    body.batch.end();
  }
};

const onFrame = (k: Live, f: FrameInfo): void => {
  const dt = f.paused || !f.playing ? 0 : f.dt;
  if (f.state !== k.state) {
    k.state = f.state;
    stop(k);
    k.resultT = 0;
  }
  // a live race against other players has its own readout (src/race): no ghost alongside it
  if (k.ctx.maybe("race")?.busy()) {
    if (k.course || k.resultT > 0) stop(k);
    k.resultT = 0;
    return;
  }
  const p = f.state.player;
  if (k.resultT > 0 && (k.resultT -= dt) <= 0 && !k.course) k.plate.hide();
  k.plate.el.classList.toggle("off", f.paused);

  if (!k.course) {
    if (p.mode !== "ski" || p.speed < 1.5) return;
    k.cands.length = 0;
    for (const c of k.courses) if (nearTop(c, p.x, p.z)) k.cands.push(c);
    if (k.cands.length) begin(k, p);
    if (!k.course) return;
  }

  k.t += dt;
  if (dt > 0) {
    if (p.mode !== "ski" && p.mode !== "crashed") return void stop(k);
    if (Math.hypot(p.x - k.lastX, p.z - k.lastZ) > JUMP_M || k.t > MAX_S) return void stop(k);
    k.lastX = p.x;
    k.lastZ = p.z;
  }

  k.sample -= dt;
  if (k.sample <= 0 && dt > 0 && !sampleRun(k, p)) return;

  if (dt > 0) k.rec.push(k.t, p.x, p.z, p.yaw, k.lastS, flagsOf(k, p), leanOf(p));
  drawGhost(k, f);
};

export default defineFeature("ghost", {
  after: ["scores"],
  mount(ctx) {
    const scores = ctx.get("scores");
    const world = ctx.world;
    const courses: Course[] = [];
    for (const p of world.features.pistes) {
      const c = buildCourse(p, (x, z) => world.heightAt(x, z));
      if (c) courses.push(c);
    }
    const store = createStore(scores);
    const rivalsPage = new RivalsView({
      courses,
      online: scores.link.online,
      uploads: scores.link.uploads,
      call: scores.link.call,
      charId: () => scores.link.char()?.id ?? null,
      myBest: (id) => store.book[id],
      chosen: (id) => {
        const r = store.rivalOf(id);
        return r ? { id: r.id, nick: r.nick, time: r.time } : null;
      },
      choose: store.choose,
    }).extra;
    scores.extras.push(rivalsPage);

    const plate = createPlate();
    const body = createBody(ctx);
    const k: Live = {
      ctx,
      courses,
      store,
      plate,
      body,
      g: [0, 0, 0, 0, 0, 0],
      hit: { s: 0, d: 0 },
      rec: new Recorder(),
      cands: [],
      course: null,
      ghost: null,
      t: 0,
      off: 0,
      sample: 0,
      locked: false,
      resultT: 0,
      lastX: 0,
      lastZ: 0,
      lastS: 0,
      state: null,
      versus: "",
    };
    ctx.onFrame("afterNpcs", (f) => onFrame(k, f));

    const handle = {
      courses,
      book: () => store.book,
      active: () => (k.course ? { id: k.course.id, t: k.t } : null),
      rival: (id: string) => {
        const r = store.rivalOf(id);
        return r ? { id: r.id, nick: r.nick, time: r.time } : null;
      },
      sync: store.sync,
    };
    ctx.debug("ghost", handle);
    ctx.onDispose(() => {
      const at = scores.extras.indexOf(rivalsPage);
      if (at >= 0) scores.extras.splice(at, 1);
      plate.dispose();
      body.root.removeFromParent();
    });
    return handle;
  },
});
