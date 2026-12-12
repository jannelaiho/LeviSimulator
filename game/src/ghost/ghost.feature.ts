/**
 * Ghost races: skiing a downhill piste from its top to its bottom records the run, the fastest one per piste is kept on
 * this device, and the next run from the top is raced against a translucent ghost of it. A small readout shows the gap
 * in seconds while a ghost run is on, and the result at the finish. There is nothing to start or open: it is always on
 * for every long downhill piste. New bests are also uploaded (src/ghost/proto.ts), and the Kunniataulu app can swap the
 * ghost on a piste for another player's run (src/ghost/rivals.ts).
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { GHOST_RACES_ENABLED } from "../flags";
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
  /** the packed run, kept so the rival works offline */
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

export default defineFeature(
  "ghost",
  GHOST_RACES_ENABLED && {
    after: ["scores"],
    mount(ctx) {
      const scores = ctx.get("scores");
      const world = ctx.world;
      const courses: Course[] = [];
      for (const p of world.features.pistes) {
        const c = buildCourse(p, (x, z) => world.heightAt(x, z));
        if (c) courses.push(c);
      }

      let book: Book = {};
      try {
        book = parseBook(localStorage.getItem(KEY));
      } catch (e) {
        console.warn("ghost: saved runs unreadable", e);
      }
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
      const esc = (v: string): string => v.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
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
      scores.extra = new RivalsView({
        courses,
        online: scores.link.online,
        uploads: scores.link.uploads,
        call: scores.link.call,
        charId: () => scores.link.char()?.id ?? null,
        myBest: (id) => book[id],
        chosen: (id) => {
          const r = rivalOf(id);
          return r ? { id: r.id, nick: r.nick, time: r.time } : null;
        },
        choose,
      }).extra;

      const style = document.createElement("style");
      style.textContent = CSS;
      document.head.append(style);
      const plate = document.createElement("div");
      plate.className = "ghost-plate";
      plate.setAttribute("aria-live", "off");
      document.body.append(plate);
      const set = (html: string): void => {
        if (plate.innerHTML !== html) plate.innerHTML = html;
        plate.classList.add("on");
      };
      const hide = (): void => plate.classList.remove("on");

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
      const pose = newPose();
      // frosted over, so the ghost reads at a distance whatever the player wears
      const ice = new THREE.Color(GHOST_TINT);
      const look = { ...ctx.avatar.look, jacket: ice, pants: ice, hat: ice, glove: ice, boot: ice, scarf: ice, skin: ice, gear: ice, accent: ice, hair: ice };
      const g = [0, 0, 0, 0, 0, 0];
      const hit: Hit = { s: 0, d: 0 };
      const rec = new Recorder();

      let course: Course | null = null;
      let ghost: Run | null = null;
      let t = 0;
      let off = 0;
      let sample = 0;
      const cands: Course[] = [];
      let locked = false;
      let resultT = 0;
      let lastX = 0;
      let lastZ = 0;
      let lastS = 0;
      let state: unknown = null;
      let versus = "";

      const stop = (): void => {
        course = null;
        ghost = null;
        batch.group.visible = false;
        hide();
      };

      // what the player's own avatar leans by (src/player/avatar.ts), so the ghost does not lean harder than the run did
      const leanOf = (p: { steer: number; speed: number }): number => p.steer * Math.min(1, p.speed / 12) * 0.6;

      const flagsOf = (p: { tuck: boolean; plough: boolean }): number => (p.tuck ? F_TUCK : 0) | (p.plough ? F_PLOUGH : 0) | (ctx.avatar.board ? F_BOARD : 0);

      const finish = (c: Course, p: { x: number; z: number; yaw: number; tuck: boolean; plough: boolean; steer: number; speed: number }): void => {
        const run = rec.finish(t, p.x, p.z, p.yaw, c.len, flagsOf(p), leanOf(p));
        const best = book[c.id];
        const faster = run.d.length > 0 && (!best || run.time < best.time);
        if (faster) {
          delete book[c.id];
          book[c.id] = run;
          save();
          const who = scores.link.char();
          if (who) {
            owner[c.id] = who.id;
            writeJson(OWNER_KEY, owner);
          }
          void sync(c.id);
        }
        const rv = rivalOf(c.id);
        const verdict =
          rv && run.time < rv.time
            ? `beat ${esc(rv.nick)}, ${fmtGap(run.time - rv.time)} s`
            : !best
              ? "first run saved"
              : faster
                ? `new best, ${fmtGap(run.time - best.time)} s`
                : `best ${fmtTime(best.time)}`;
        set(`<b>${fmtTime(run.time)}</b><i>${c.name ? `${c.name} · ` : ""}${verdict}</i>`);
        resultT = RESULT_S;
        course = null;
        ghost = null;
        batch.group.visible = false;
      };

      ctx.onFrame("afterNpcs", (f) => {
        const dt = f.paused || !f.playing ? 0 : f.dt;
        if (f.state !== state) {
          // a new trip or a loaded save replaces the state: whatever was going on is over
          state = f.state;
          stop();
          resultT = 0;
        }
        // a live race against other players has its own readout (src/race): no ghost alongside it
        if (ctx.maybe("race")?.busy()) {
          if (course || resultT > 0) stop();
          resultT = 0;
          return;
        }
        const p = f.state.player;
        if (resultT > 0 && (resultT -= dt) <= 0 && !course) hide();
        plate.classList.toggle("off", f.paused);

        if (!course) {
          if (p.mode !== "ski" || p.speed < 1.5) return;
          cands.length = 0;
          for (const c of courses) if (nearTop(c, p.x, p.z)) cands.push(c);
          if (cands.length) {
            const c = cands[0];
            course = c;
            locked = cands.length === 1;
            ghost = ghostFor(c.id);
            versus = versusOf(c.id);
            void sync(c.id);
            t = 0;
            off = 0;
            sample = 0;
            lastX = p.x;
            lastZ = p.z;
            lastS = 0;
            rec.start();
            resultT = 0;
            batch.group.visible = !!ghost;
            if (!ghost) hide();
          }
          if (!course) return;
        }

        let c: Course = course;
        t += dt;
        if (dt > 0) {
          if (p.mode !== "ski" && p.mode !== "crashed") return void stop();
          if (Math.hypot(p.x - lastX, p.z - lastZ) > JUMP_M || t > MAX_S) return void stop();
          lastX = p.x;
          lastZ = p.z;
        }

        sample -= dt;
        if (sample <= 0 && dt > 0) {
          sample = SAMPLE_S;
          if (!locked) {
            // pistes that share a top: follow the one the player is actually on, and settle on it after a few metres
            let bestD = Infinity;
            for (const k of cands) {
              project(k, p.x, p.z, hit);
              if (hit.d < bestD) {
                bestD = hit.d;
                c = k;
              }
            }
            if (c !== course) {
              course = c;
              ghost = ghostFor(c.id);
              versus = versusOf(c.id);
              batch.group.visible = !!ghost;
              if (!ghost) hide();
            }
          }
          project(c, p.x, p.z, hit);
          if (!locked && hit.s > LOCK_M) locked = true;
          off = hit.d > OFF_M ? off + SAMPLE_S : 0;
          if (off > OFF_S) return void stop();
          if (hit.s > lastS) lastS = hit.s;
          if (lastS >= c.len - FINISH_R && hit.d < OFF_M) return void finish(c, p);
          if (ghost) {
            const behind = gap(ghost, t, lastS);
            set(`<b class="${behind <= 0 ? "ahead" : ""}">${fmtGap(behind)}</b><i>${fmtTime(t)}</i>${versus}`);
          }
        }

        if (dt > 0) rec.push(t, p.x, p.z, p.yaw, lastS, flagsOf(p), leanOf(p));

        if (ghost && !ghostAt(ghost, t, g)) batch.group.visible = false;
        else if (ghost) {
          const bd = (g[4] & F_BOARD) !== 0;
          resetPose(pose);
          const pitch = Math.atan2(
            world.heightAt(g[0] - Math.sin(g[2]), g[1] - Math.cos(g[2])) - world.heightAt(g[0] + Math.sin(g[2]), g[1] + Math.cos(g[2])),
            2,
          );
          if (bd) boardPose(pose, g[5], pitch, f.clock, 0.3);
          else skiPose(pose, g[5], (g[4] & F_TUCK) !== 0 ? 1 : 0, (g[4] & F_PLOUGH) !== 0 ? 1 : 0, pitch, f.clock, 0.3);
          root.position.set(g[0], world.heightAt(g[0], g[1]), g[1]);
          batch.begin();
          batch.add(0, 0, 0, g[2] + (bd ? BOARD_STANCE_YAW : 0), pose, look, 0);
          batch.end();
        }
      });

      const handle = {
        courses,
        book: () => book,
        active: () => (course ? { id: course.id, t } : null),
        rival: (id: string) => {
          const r = rivalOf(id);
          return r ? { id: r.id, nick: r.nick, time: r.time } : null;
        },
        sync,
      };
      ctx.debug("ghost", handle);
      ctx.onDispose(() => {
        scores.extra = null;
        style.remove();
        plate.remove();
        root.removeFromParent();
      });
      return handle;
    },
  },
);
