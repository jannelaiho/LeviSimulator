import { defineFeature, type AppContext, type FrameInfo, type Handles } from "../features/context";
import { flagsOf, GhostBodies, leanOf } from "./bodies";
import {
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
import { PerPiste } from "./perPiste";
import { pisteKey } from "../scores/beaten";
import { RivalsView } from "./rivals";
import { soupSim } from "../peasoup/sim";
import { escapeHtml as esc } from "../ui/escapeHtml";

declare module "../features/context" {
  interface Handles {
    ghost: {
      courses: readonly Course[];
      book: () => Book;
      active: () => { id: string; t: number } | null;
      rival: (piste: string) => { id: string; nick: string; time: number } | null;
      sync: (piste: string) => Promise<void>;
      /** the saved best of the character being played */
      own: (piste: string) => Run | null;
      /** the next start on that piste races this run; false when it could not be fetched */
      race: (piste: string, run: string) => Promise<boolean>;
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

const CSS = `.ghost-plate .ahead{color:var(--sign)}`;

interface Rival {
  id: string;
  nick: string;
  time: number;
  r: string;
}

const readMap = <T>(raw: string): Record<string, T> => {
  try {
    const j = JSON.parse(raw) as unknown;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, T>) : {};
  } catch {
    return {};
  }
};

const readRivals = (raw: string): Record<string, Rival> =>
  Object.fromEntries(Object.entries(readMap<Rival>(raw)).filter(([, r]) => r && typeof r === "object"));

type Scores = Handles["scores"];
type Skier = { x: number; z: number; yaw: number; tuck: boolean; plough: boolean; steer: number; speed: number };

function createStore(scores: Scores) {
  // which character recorded each saved best: the book is per device, so a second character must not upload the first one's run
  const owner = new PerPiste<string>({ key: OWNER_KEY, read: readMap, text: JSON.stringify });
  // held back until the run itself is stored: an owner without it would claim the older run still on disk
  const unsaved = new Map<string, string>();
  const ownerOf = (id: string): string | undefined => unsaved.get(id) ?? owner.get(id);
  const book = new PerPiste<Run>({
    key: KEY,
    read: parseBook,
    text: stringifyBook,
    max: MAX_COURSES_KEPT,
    // to the hundredth, as they are stored
    beats: (mine, theirs) => Math.round(mine.time * 100) < Math.round(theirs.time * 100),
    onBeaten: (id) => void unsaved.delete(id),
    onOverwritten: (id) => {
      const who = owner.get(id);
      if (who !== undefined) unsaved.set(id, who);
    },
  });
  // another player's run chosen for a piste, and the best time already sent per character and piste
  const rivals = new PerPiste<Rival>({ key: RIVAL_KEY, read: readRivals, text: JSON.stringify, max: MAX_RIVALS });
  const sent = new PerPiste<number>({ key: SENT_KEY, read: readMap, text: JSON.stringify, beats: (mine, theirs) => mine < theirs });
  const refresh = (): void => {
    book.refresh();
    owner.refresh();
    rivals.refresh();
    sent.refresh();
  };
  const rivalRuns = new WeakMap<Rival, Run | null>();
  const rivalRun = (id: string): Run | null => {
    const r = rivals.get(id);
    if (!r) return null;
    let run = rivalRuns.get(r);
    if (run === undefined) {
      run = unpackRun(r.r, r.time);
      rivalRuns.set(r, run);
    }
    return run;
  };
  // the ghost a start races: the chosen rival's run, else this device's best
  const ghostFor = (id: string): Run | null => rivalRun(id) ?? book.get(id) ?? null;
  const rivalOf = (id: string): Rival | null => (rivalRun(id) ? (rivals.get(id) ?? null) : null);
  // the plate's third figure while racing another player: their name, escaped once per start
  const versusOf = (id: string): string => {
    const r = rivalOf(id);
    return r ? `<i>vs ${esc(r.nick)}</i>` : "";
  };
  const syncing = new Set<string>();
  const sync = async (id: string): Promise<void> => {
    const ch = scores.link.char();
    refresh();
    const mine = book.get(id);
    if (!scores.link.uploads || !ch || !mine || !scores.link.online() || syncing.has(id)) return;
    // a best from before owners were recorded goes to the first character that asks
    if (ownerOf(id) === undefined) {
      owner.set(id, ch.id);
      owner.write();
    }
    if (ownerOf(id) !== ch.id) return;
    const k = `${ch.id}/${id}`;
    if ((sent.get(k) ?? Infinity) <= mine.time) return;
    syncing.add(id);
    try {
      const r = await scores.link.call<GhostPutReply>("POST", "/ghost", { p: id, t: mine.time, r: packRun(mine), nick: scores.link.nick() }, { c: ch.id });
      // the server already holding a faster run, or refusing a malformed one, will not change by asking again, so both count as sent; a busy server does not
      if (r?.status === 400) console.warn("[ghost] the server did not take this run:", r.error);
      if (r && (r.status === 200 || r.status === 400)) {
        sent.set(k, mine.time);
        sent.write();
        if (r.ok) scores.placed(pisteKey(id), ch.id);
      }
    } finally {
      syncing.delete(id);
    }
  };
  const choose = async (id: string, row: GhostRow | null): Promise<boolean> => {
    if (!row) {
      rivals.set(id, undefined);
      rivals.write();
      return true;
    }
    const r = await scores.link.call<GhostRun>("GET", "/ghost/run", undefined, { p: id, id: row[3] });
    const run = r?.run ? unpackRun(r.run, r.time) : null;
    if (!r || !run) return false;
    const rival: Rival = { id: row[3], nick: r.nick, time: r.time, r: r.run };
    rivalRuns.set(rival, run);
    rivals.set(id, rival);
    rivals.write();
    return true;
  };
  const keepBest = (id: string, run: Run): void => {
    book.set(id, run);
    const who = scores.link.char();
    if (who) unsaved.set(id, who.id);
    if (book.write()) {
      for (const [piste, char] of unsaved) owner.set(piste, char);
      unsaved.clear();
      owner.write();
    }
    void sync(id);
  };
  const own = (id: string): Run | null => {
    const who = ownerOf(id);
    return who === undefined || who === scores.link.char()?.id ? (book.get(id) ?? null) : null;
  };
  return { book, refresh, ghostFor, rivalOf, versusOf, sync, choose, keepBest, own };
}
type Store = ReturnType<typeof createStore>;

function createPlate() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const el = document.createElement("div");
  el.className = "clock-plate ghost-plate";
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

interface Live {
  ctx: AppContext;
  courses: Course[];
  store: Store;
  plate: ReturnType<typeof createPlate>;
  body: GhostBodies;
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
  resultOf: string;
  lastX: number;
  lastZ: number;
  lastS: number;
  state: unknown;
  soupGained: number;
  versus: string;
}

// the time of the run just finished stays up, also when another piste starts right there
const clearPlate = (k: Live): void => {
  if (k.resultT <= 0) k.plate.hide();
};

const stop = (k: Live): void => {
  k.course = null;
  k.ghost = null;
  k.body.show(false);
  clearPlate(k);
};

const finish = (k: Live, c: Course, p: Skier): void => {
  const run = k.rec.finish(k.t, p.x, p.z, p.yaw, c.len, flagsOf(k.ctx.avatar.board, p), leanOf(p));
  k.store.refresh();
  const best = k.store.book.get(c.id);
  const assisted = soupSim.gained > k.soupGained;
  const faster = !assisted && run.d.length > 0 && (!best || run.time < best.time);
  if (faster) k.store.keepBest(c.id, run);
  const rv = k.store.rivalOf(c.id);
  const verdict = assisted
    ? "wind-assisted, does not count"
    : rv && run.time < rv.time
      ? `beat ${esc(rv.nick)}, ${fmtGap(run.time - rv.time)} s`
      : !best
        ? "first run saved"
        : faster
          ? `new best, ${fmtGap(run.time - best.time)} s`
          : `best ${fmtTime(best.time)}`;
  k.plate.set(`<b>${fmtTime(run.time)}</b><i>${c.name ? `${c.name} · ` : ""}${verdict}</i>`);
  k.resultT = RESULT_S;
  k.resultOf = c.id;
  k.course = null;
  k.ghost = null;
  k.body.show(false);
};

const follow = (k: Live, c: Course): void => {
  k.course = c;
  k.ghost = k.store.ghostFor(c.id);
  k.versus = k.store.versusOf(c.id);
  k.body.show(!!k.ghost);
  if (c.id === k.resultOf) k.resultT = 0;
  if (!k.ghost) clearPlate(k);
};

const begin = (k: Live, p: Skier): void => {
  const c = k.cands[0];
  k.locked = k.cands.length === 1;
  k.store.refresh();
  follow(k, c);
  void k.store.sync(c.id);
  k.t = 0;
  k.off = 0;
  k.sample = 0;
  k.lastX = p.x;
  k.lastZ = p.z;
  k.lastS = 0;
  k.rec.start();
  k.soupGained = soupSim.gained;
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
  if (k.ghost && k.resultT <= 0) {
    const behind = gap(k.ghost, k.t, k.lastS);
    k.plate.set(`<b class="${behind <= 0 ? "ahead" : ""}">${fmtGap(behind)}</b><i>${fmtTime(k.t)}</i>${k.versus}`);
  }
  return true;
};

const drawGhost = (k: Live, f: FrameInfo): void => {
  if (!k.ghost) return;
  if (!ghostAt(k.ghost, k.t, k.g)) return k.body.show(false);
  k.body.begin();
  k.body.add(k.g, f.clock);
  k.body.end();
};

const onFrame = (k: Live, f: FrameInfo): void => {
  const dt = f.paused || !f.playing ? 0 : f.dt;
  if (f.state !== k.state) {
    k.state = f.state;
    k.resultT = 0;
    stop(k);
  }
  // a live race and the run of the day have their own readout: no ghost alongside them
  if (k.ctx.maybe("race")?.busy() || k.ctx.maybe("dayrun")?.busy()) {
    const shown = k.course || k.resultT > 0;
    k.resultT = 0;
    if (shown) stop(k);
    return;
  }
  const p = f.state.player;
  if (k.resultT > 0 && (k.resultT -= dt) <= 0 && !k.ghost) k.plate.hide();
  k.plate.el.classList.toggle("off", f.paused || !!k.ctx.maybe("today")?.isOpen());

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

  if (dt > 0) k.rec.push(k.t, p.x, p.z, p.yaw, k.lastS, flagsOf(k.ctx.avatar.board, p), leanOf(p));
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
      myBest: (id) => store.book.get(id),
      chosen: (id) => {
        const r = store.rivalOf(id);
        return r ? { id: r.id, nick: r.nick, time: r.time } : null;
      },
      choose: store.choose,
    }).extra;
    scores.extras.push(rivalsPage);

    const plate = createPlate();
    const body = new GhostBodies(ctx, 1);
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
      resultOf: "",
      lastX: 0,
      lastZ: 0,
      lastS: 0,
      state: null,
      soupGained: 0,
      versus: "",
    };
    ctx.onFrame("afterNpcs", (f) => onFrame(k, f));

    const handle = {
      courses,
      book: () => store.book.entries(),
      active: () => (k.course ? { id: k.course.id, t: k.t } : null),
      rival: (id: string) => {
        const r = store.rivalOf(id);
        return r ? { id: r.id, nick: r.nick, time: r.time } : null;
      },
      sync: store.sync,
      own: store.own,
      race: (id: string, run: string) => store.choose(id, [0, "", 0, run, 0]),
    };
    ctx.debug("ghost", handle);
    ctx.onDispose(() => {
      const at = scores.extras.indexOf(rivalsPage);
      if (at >= 0) scores.extras.splice(at, 1);
      plate.dispose();
      body.dispose();
    });
    return handle;
  },
});
