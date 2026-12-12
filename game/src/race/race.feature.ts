/**
 * Live races between players down a piste, on skis or a snowboard. At the top of a race course (the ghost races'
 * downhill pistes) E hosts a race when other players are online; players at the same start join it with E, and the host
 * starts the 3-2-1 with E once someone is in. Each racer is timed from their own GO to the finish line; leaving the
 * piste, taking the skis off or a teleport is out, and moving off before GO costs a few seconds. A small plate where the
 * ghost readout sits shows the countdown, your place and time, and the standings at the end; the ghost stays away
 * meanwhile. The wire and the bookkeeping are in model.ts.
 */
import { defineFeature } from "../features/context";
import { RACES_ENABLED } from "../flags";
import { buildCourse, fmtTime, project, type Course, type Hit } from "../ghost/model";
import { RACE_MAX, RACE_QID } from "../net/protocol";
import { registerAction, PRIORITY } from "../player/actions";
import type { SimState } from "../sim";
import { escapeHtml } from "../ui/hud";
import { FALSE_M, FALSE_PENALTY_S, FALSE_S_PER_M, Judge, RaceBook, ordinal, type Offer, type Race } from "./model";

declare module "../features/context" {
  interface Handles {
    race: {
      book: RaceBook;
      courses: readonly Course[];
      /** a race is gathering, counting down, on or showing its result */
      busy: () => boolean;
      /** what E would do now, and doing it (the same as pressing E) */
      label: () => string | null;
      act: () => boolean;
    };
  }
}

/** metres from a course's top where a race can be hosted or joined; walking further than LEAVE_R off the start drops out */
const START_R = 25;
const LEAVE_R = 60;
/** a host only takes joiners this close to the start (their last known position) */
const NEAR_R = START_R + 15;
/** seconds between position checks while racing, as the ghost races do */
const SAMPLE_S = 0.25;

const CSS = `
.race-plate{position:fixed;left:50%;top:max(56px,calc(env(safe-area-inset-top) + 44px));transform:translateX(-50%);z-index:40;display:none;align-items:baseline;gap:10px;
  max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;
  padding:6px 14px;border-radius:8px;background:var(--plate);color:var(--paper);font:500 13px/1.2 var(--f-body);font-variant-numeric:tabular-nums;pointer-events:none;white-space:nowrap}
.race-plate.on{display:flex}
.race-plate.off{visibility:hidden}
.race-plate b{font:600 20px/1 var(--f-display)}
.race-plate i{font-style:normal;color:var(--muted);font-size:12px}
.race-plate .me{color:var(--sign)}
`;

export default defineFeature(
  "race",
  RACES_ENABLED && {
    after: ["net", "social", "quests"],
    mount(ctx) {
      const net = ctx.get("net");
      const social = ctx.get("social");
      const world = ctx.world;
      const courses: Course[] = [];
      const byId = new Map<string, Course>();
      for (const p of world.features.pistes) {
        const c = buildCourse(p, (x, z) => world.heightAt(x, z));
        if (c) courses.push(c), byId.set(c.id, c);
      }

      const now = (): number => performance.now() / 1000;
      const book = new RaceBook(
        (op, data) => net.sendQuest(op, RACE_QID, data),
        () => ({ id: net.client.isOnline ? net.selfId : 0, nick: net.id.nick }),
        (id, r) => {
          const c = net.remotes.map.get(id)?.cur;
          return !!c && !c.interior && Math.hypot(c.x - r.x, c.z - r.z) <= NEAR_R;
        },
      );
      const prevQ = net.onQuest;
      net.onQuest = (id, nick, op, qid, data) => {
        if (qid === RACE_QID) book.onMsg(id, nick, op, data, now());
        else prevQ?.(id, nick, op, qid, data);
      };

      const style = document.createElement("style");
      style.textContent = CSS;
      document.head.append(style);
      const plate = document.createElement("div");
      plate.className = "race-plate";
      plate.setAttribute("aria-live", "off");
      document.body.append(plate);
      const set = (html: string): void => {
        if (plate.innerHTML !== html) plate.innerHTML = html;
        plate.classList.add("on");
      };
      const hide = (): void => plate.classList.remove("on");

      const nameOf = (id: number, nick: string): string => (id === book.race?.me.id ? "you" : escapeHtml(nick || net.remotes.map.get(id)?.nick || "a racer"));
      const courseName = (id: string): string => byId.get(id)?.name || "the piste";

      // what E does now: computed by the label and done by run, so the two never disagree
      type Act = "host" | "join" | "start" | "cancel" | "leave" | "done" | null;
      let act: Act = null;
      let actCourse: Course | null = null;
      let actOffer: Offer | null = null;
      const onSkis = (s: SimState): boolean => s.player.mode === "ski" && !s.interior;
      const pick = (s: SimState): string | null => {
        act = null;
        if (!onSkis(s) || !net.client.isOnline) return null;
        const p = s.player;
        const r = book.race;
        if (r) {
          // finished or out: free to go before the slowest racer is down
          if (r.phase === "over" || ((r.phase === "run" || r.phase === "count") && (r.me.out || r.me.time !== null))) return ((act = "done"), "Leave the race");
          if (r.phase !== "gather") return null;
          if (r.me.id !== r.host) return ((act = "leave"), `Leave ${escapeHtml(r.hostNick)}'s race`);
          if (r.racers.length > 1) return ((act = "start"), `Start the race (${r.racers.length} racers)`);
          return ((act = "cancel"), "Call off the race");
        }
        for (const o of book.offers.values()) {
          if (Math.hypot(p.x - o.x, p.z - o.z) > START_R || !byId.has(o.course)) continue;
          actOffer = o;
          return ((act = "join"), `Join ${escapeHtml(o.nick)}'s race down ${escapeHtml(courseName(o.course))}`);
        }
        if (p.speed > 4 || net.remotes.map.size === 0) return null;
        for (const c of courses) {
          if (Math.hypot(p.x - c.pts[0][0], p.z - c.pts[0][1]) > START_R) continue;
          actCourse = c;
          return ((act = "host"), `Host a race down ${escapeHtml(c.name || "the piste")}`);
        }
        return null;
      };
      const doAct = (s: SimState): boolean => {
        pick(s);
        const t = now();
        switch (act) {
          case "host": {
            const c = actCourse!;
            if (!book.host(c.id, c.pts[0][0], c.pts[0][1], 1 + Math.floor(Math.random() * 9_000_000), t)) return false;
            social.offer("race", c.pts[0][0], c.pts[0][1], "", { label: `Race down ${c.name || "the piste"}`, need: RACE_MAX - 1, quiet: true });
            return true;
          }
          case "join":
            return !!book.join(actOffer!, t);
          case "start":
            if (!book.start(t)) return false;
            social.withdraw("race");
            return true;
          case "cancel":
          case "leave":
          case "done":
            book.leave(t);
            if (act === "done") book.race = null;
            social.withdraw("race");
            return true;
        }
        return false;
      };
      const leaving = (): boolean => act === "leave" || act === "cancel" || act === "done";
      const off = registerAction({
        id: "race",
        key: "E",
        priority: PRIORITY.talk - 10,
        label: (s) => {
          const l = pick(s);
          return leaving() ? null : l;
        },
        run: (s) => doAct(s),
      });
      // leaving is a standing control (src/player/promptFade.ts): its own id lets the prompt fade it
      const offLeave = registerAction({
        id: "race:leave",
        key: "E",
        priority: PRIORITY.talk - 11,
        label: (s) => {
          const l = pick(s);
          return leaving() ? l : null;
        },
        run: (s) => doAct(s),
      });

      const hit: Hit = { s: 0, d: 0 };
      let state: unknown = null;
      let sample = 0;
      let wasOnline = false;
      const judge = new Judge();
      let tracking: Race | null = null;
      let lastT = 0;

      const out = (): void => {
        book.leave(now());
        social.withdraw("race");
      };

      const show = (r: Race, t: number): void => {
        const c = byId.get(r.course);
        if (r.phase === "gather") {
          const n = r.racers.length;
          const who = r.me.id === r.host ? "Your race" : `${escapeHtml(r.hostNick)}'s race`;
          set(
            `<b>${n}/${RACE_MAX}</b><i>${who} · ${escapeHtml(c?.name || "the piste")} · ${r.me.id === r.host ? "waiting for racers" : "waiting for the start"}</i>`,
          );
          return;
        }
        if (r.phase === "count") {
          // the time counts from GO wherever the racer stands, so one further down than the start line is told to step up
          const ahead = hit.s > FALSE_M ? ` · back up to the start or lose ${Math.round(FALSE_PENALTY_S + (hit.s - FALSE_M) * FALSE_S_PER_M)} s` : "";
          set(`<b>${Math.max(1, Math.ceil(r.goAt - t))}</b><i>${escapeHtml(c?.name || "the piste")}${ahead}</i>`);
          return;
        }
        const rank = book.ranking();
        if (r.phase === "run") {
          const place = rank.indexOf(r.me) + 1;
          const mine = r.me.time ?? (r.me.out ? null : t - r.goAt + judge.penalty);
          const pen = judge.penalty && r.me.time === null ? ` · jumped the start +${judge.penalty.toFixed(1)} s` : "";
          if (t - r.goAt < 1) return set(`<b>GO</b><i>${escapeHtml(c?.name || "the piste")}${pen}</i>`);
          if (r.me.out) return set(`<b>out</b><i>waiting for the others</i>`);
          return set(`<b>${ordinal(place)}</b><i>${r.me.time !== null ? "finished " : ""}${fmtTime(mine ?? 0)}${pen}</i>`);
        }
        let line = "";
        for (let i = 0; i < rank.length && i < RACE_MAX; i++) {
          const q = rank[i];
          const res = q.time !== null ? fmtTime(q.time) : "out";
          const who = nameOf(q.id, q.nick);
          line += `${i ? " · " : ""}${q.time !== null ? i + 1 : "–"} ${q === r.me ? `<span class="me">${who}</span>` : who} ${res}`;
        }
        set(`<b>${r.me.time !== null ? ordinal(rank.indexOf(r.me) + 1) : "out"}</b><i>${line}</i>`);
      };

      ctx.onFrame("afterNpcs", (f) => {
        const t = now();
        if (f.state !== state) {
          // a new trip or a loaded save: whatever race was on is over for this player
          state = f.state;
          if (book.race) out();
        }
        plate.classList.toggle("off", f.paused);
        const online = net.client.isOnline;
        if (online && !wasOnline) book.reconnected(t);
        wasOnline = online;
        sample -= f.dt;
        if (sample > 0) return;
        sample = SAMPLE_S;

        const r = book.tick(t);
        if (!r) {
          tracking = null;
          return void hide();
        }
        const p = f.state.player;
        const c = byId.get(r.course);
        if (!c) return void out();
        if (r.phase === "gather") {
          if (Math.hypot(p.x - r.x, p.z - r.z) > LEAVE_R || !onSkis(f.state)) return void out();
        } else if (r.phase === "count") {
          project(c, p.x, p.z, hit);
        } else if (r.phase === "run" && !r.me.out && r.me.time === null) {
          if (tracking !== r) {
            // the first look since GO (a tab in the background sees none during the countdown)
            tracking = r;
            judge.reset(p.x, p.z);
            lastT = t;
          }
          project(c, p.x, p.z, hit);
          const el = t - r.goAt;
          const v = judge.step(c.len, hit.s, hit.d, p.x, p.z, p.mode === "ski" || p.mode === "crashed", el, t - lastT);
          lastT = t;
          if (v === "out") return void out();
          if (v === "finish") book.finish(el + judge.penalty, t);
          else book.progress(judge.s, t);
        }
        if (book.race) show(book.race, t);
        else hide();
      });

      const handle = {
        book,
        courses,
        busy: () => book.busy(),
        label: () => pick(ctx.state()),
        act: () => doAct(ctx.state()),
      };
      ctx.debug("race", handle);
      ctx.onDispose(() => {
        off();
        offLeave();
        net.onQuest = prevQ;
        style.remove();
        plate.remove();
      });
      return handle;
    },
  },
);
