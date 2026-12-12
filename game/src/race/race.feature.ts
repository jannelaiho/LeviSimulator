/**
 * Live races between players: down a piste on skis or a snowboard, or along a route on a snowmobile, a kick sled or in a
 * car. At the top of a race course (the ghost races' downhill pistes) or at either end of a vehicle route (routes.ts) E
 * hosts a race when other players are online; players at the same start on the same kind of ride join it with E, and the
 * host starts the 3-2-1 with E once someone is in. Each racer is timed from their own GO to the finish line; leaving the
 * course, getting off what they race on or a teleport is out, and moving off before GO costs a few seconds. On a route
 * the waypoint arrow leads from checkpoint to checkpoint. A small plate where the ghost readout sits shows the
 * countdown, your place and time, and the standings at the end; the ghost stays away meanwhile. The wire and the
 * bookkeeping are in model.ts.
 */
import { defineFeature } from "../features/context";
import { buildCourse, fmtTime, project, type Hit } from "../ghost/model";
import { RACE_MAX, RACE_QID } from "../net/protocol";
import { registerAction, PRIORITY } from "../player/actions";
import { day as dayOf } from "../sim/state";
import type { SimState } from "../sim";
import { currentVehicle } from "../sim/vehicle";
import type { Pt } from "../types";
import { TOUCH } from "../ui/device";
import { escapeHtml } from "../ui/hud";
import { FALSE_M, FALSE_PENALTY_S, FALSE_S_PER_M, Judge, RaceBook, ordinal, type Offer, type Race } from "./model";
import { addResult, loadResults, resultOf } from "./results";
import { resultsPage } from "./resultsPage";
import { AHEAD_M, BACK_M, OFF_ROUTE, buildRoutes, nextGate, pointAt, projectSpan, raceKindOf, type RaceCourse, type RaceKind } from "./routes";

declare module "../features/context" {
  interface Handles {
    race: {
      book: RaceBook;
      /** pistes first (kind "ski"), then the vehicle routes */
      courses: readonly RaceCourse[];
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
/** starts this close to each other count as the same one */
const SAME_START_M = 3;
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

export default defineFeature("race", {
  after: ["net", "social", "quests", "events", "profiles", "scores"],
  mount(ctx) {
    const net = ctx.get("net");
    const social = ctx.get("social");
    const world = ctx.world;
    const events = ctx.get("events");
    const profiles = ctx.get("profiles");
    const scores = ctx.get("scores");
    const courses: RaceCourse[] = [];
    for (const p of world.features.pistes) {
      const c = buildCourse(p, (x, z) => world.heightAt(x, z));
      if (c) courses.push({ ...c, kind: "ski", gates: [] });
    }
    courses.push(...buildRoutes(world.features.roads));
    const byId = new Map<string, RaceCourse>();
    for (const c of courses) byId.set(c.id, c);

    // a race leaves one result line per player, whether they wait for the standings or walk away after their own finish
    const kept = new WeakSet<Race>();
    const keep = (r: Race, s: SimState): void => {
      const who = profiles.playing?.id;
      if (kept.has(r) || !who) return;
      kept.add(r);
      const res = resultOf(r, dayOf(s), byId.get(r.course)?.name || "the course");
      if (res) addResult(who, res);
    };
    const page = resultsPage(() => (profiles.playing ? loadResults(profiles.playing.id) : []));
    scores.extras.push(page);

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
    const along = (c: RaceCourse | undefined): string =>
      !c || c.kind === "ski" ? `down ${escapeHtml(c?.name || "the piste")}` : `along ${escapeHtml(c.name)}`;
    const RIDE: Record<RaceKind, string> = { ski: "", snowmobile: "snowmobile ", kicksled: "kick-sled ", car: "car " };
    const OFFER: Record<RaceKind, string> = { ski: "Race", snowmobile: "Snowmobile race", kicksled: "Kick-sled race", car: "Car race" };

    // what E does now: computed by the label and done by run, so the two never disagree
    type Act = "host" | "join" | "start" | "cancel" | "leave" | "done" | null;
    let act: Act = null;
    let actCourse: RaceCourse | null = null;
    let actOffer: Offer | null = null;
    /** what the player races on now: skis or a board, or the class of the vehicle they drive */
    const rideOf = (s: SimState): RaceKind | null => {
      if (s.interior) return null;
      if (s.player.mode === "ski") return "ski";
      if (s.player.mode !== "drive") return null;
      const v = currentVehicle(s);
      return v ? raceKindOf(v.kind) : null;
    };
    const pick = (s: SimState): string | null => {
      act = null;
      if (!net.client.isOnline) return null;
      const p = s.player;
      const r = book.race;
      // a racer can always walk away from their race, even lying in the snow after the finish
      if (r) {
        // finished or out: free to go before the slowest racer is down
        if (r.phase === "over" || ((r.phase === "run" || r.phase === "count") && (r.me.out || r.me.time !== null))) return ((act = "done"), "Leave the race");
        if (r.phase !== "gather") return null;
        if (r.me.id !== r.host) return ((act = "leave"), `Leave ${escapeHtml(r.hostNick)}'s race`);
        if (r.racers.length > 1) return ((act = "start"), `Start the race (${r.racers.length} racers)`);
        return ((act = "cancel"), "Call off the race");
      }
      const ride = rideOf(s);
      if (!ride) return null;
      for (const o of book.offers.values()) {
        const c = byId.get(o.course);
        // an offer whose start is not its course's start (a modified client) would send joiners down a line far away
        if (!c || c.kind !== ride || Math.hypot(p.x - o.x, p.z - o.z) > START_R || Math.hypot(c.pts[0][0] - o.x, c.pts[0][1] - o.z) > START_R) continue;
        actOffer = o;
        return ((act = "join"), `Join ${escapeHtml(o.nick)}'s ${RIDE[ride]}race ${along(c)}`);
      }
      const v = ride === "ski" ? null : currentVehicle(s);
      if ((v ? Math.abs(v.speed) : p.speed) > 4 || net.remotes.map.size === 0) return null;
      // the nearest start; where routes share one (a road end, a junction) the one the player faces down
      const yaw = v ? v.yaw : p.yaw;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      let near = START_R;
      for (const c of courses) if (c.kind === ride) near = Math.min(near, Math.hypot(p.x - c.pts[0][0], p.z - c.pts[0][1]));
      let face = -2;
      actCourse = null;
      for (const c of courses) {
        if (c.kind !== ride || Math.hypot(p.x - c.pts[0][0], p.z - c.pts[0][1]) > Math.min(START_R, near + SAME_START_M)) continue;
        const dx = c.pts[1][0] - c.pts[0][0];
        const dz = c.pts[1][1] - c.pts[0][1];
        const f = (fx * dx + fz * dz) / (Math.hypot(dx, dz) || 1);
        if (f <= face) continue;
        face = f;
        actCourse = c;
      }
      if (!actCourse) return null;
      return ((act = "host"), `Host a ${RIDE[ride]}race ${along(actCourse)}`);
    };
    const doAct = (s: SimState): boolean => {
      pick(s);
      const t = now();
      switch (act) {
        case "host": {
          const c = actCourse!;
          if (!book.host(c.id, c.pts[0][0], c.pts[0][1], 1 + Math.floor(Math.random() * 9_000_000), t)) return false;
          social.offer("race", c.pts[0][0], c.pts[0][1], "", {
            label: OFFER[c.kind] + (c.kind === "ski" ? ` down ${c.name || "the piste"}` : ` along ${c.name}`),
            need: RACE_MAX - 1,
            quiet: true,
          });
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
          if (act === "done" && book.race) keep(book.race, s);
          book.leave(t);
          if (act === "done") book.race = null;
          social.withdraw("race");
          return true;
      }
      return false;
    };
    const leaving = (): boolean => act === "leave" || act === "cancel" || act === "done";
    // leaving is a standing control (src/player/promptFade.ts): its own id lets the prompt fade it
    const offs: (() => void)[] = [];
    for (const [id, priority, leaves] of [
      ["race", PRIORITY.talk - 10, false],
      ["race:leave", PRIORITY.talk - 11, true],
    ] as const)
      offs.push(
        registerAction({
          id,
          key: "E",
          priority,
          label: (s) => {
            if (s.player.mode === "drive") return null;
            const l = pick(s);
            return leaving() === leaves ? l : null;
          },
          run: (s) => doAct(s),
        }),
      );
    // At the wheel a tap of E stays "Get out" (the seat action, which also drops the driver from a gathering race), so
    // hosting, joining and starting are on Hold E there: this ranks above the seat, and a tap falls through to it.
    offs.push(
      registerAction({
        id: "race.drive",
        key: "E",
        priority: PRIORITY.seat + 5,
        // on touch the tap's own label (the seat's "Get out") keeps this first on the E button, which drops empty-labelled
        // holds behind labelled actions; on desktop it stays empty, so the line's offer is not faded as a standing exit
        label: (s) => (s.player.mode === "drive" && pick(s) !== null && !leaving() ? (TOUCH ? (ctx.drive.eLabel(s) ?? "") : "") : null),
        holdLabel: (s) => (s.player.mode === "drive" && !leaving() ? pick(s) : null),
        run: () => false,
        hold: (s) => void doAct(s),
      }),
    );

    const hit: Hit = { s: 0, d: 0 };
    let state: unknown = null;
    let sample = 0;
    let wasOnline = false;
    const judge = new Judge();
    let tracking: Race | null = null;
    let lastT = 0;
    // the waypoint arrow on a route: the next checkpoint, or the finish
    const target = { x: 0, z: 0, label: "", icon: "", text: "" };
    const gateAt: Pt = [0, 0];
    let shownGate = -1;
    /** where the racer is along the course: a piste anywhere on its line, a route only near where they have got to */
    const follow = (c: RaceCourse, x: number, z: number, s: number): Hit =>
      c.kind === "ski" ? project(c, x, z, hit) : projectSpan(c, x, z, s - BACK_M, s + AHEAD_M, hit);
    const aim = (c: RaceCourse | null, s: number): void => {
      if (!c || !c.gates.length) {
        shownGate = -1;
        if (events.raceTarget === target) events.raceTarget = null;
        return;
      }
      const g = Math.min(nextGate(c, s), c.gates.length - 1);
      if (g !== shownGate) {
        shownGate = g;
        pointAt(c, c.gates[g], gateAt);
        target.x = gateAt[0];
        target.z = gateAt[1];
        const last = g === c.gates.length - 1;
        target.icon = last ? "🏁" : "🚩";
        target.label = last ? "Finish" : `Checkpoint ${g + 1}/${c.gates.length - 1}`;
        target.text = `${target.icon} ${target.label}`;
      }
      events.raceTarget = target;
    };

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
        const left = c && c.kind !== "ski" && r.me.time === null ? ` · ${((c.len - judge.s) / 1000).toFixed(1)} km to go` : "";
        return set(`<b>${ordinal(place)}</b><i>${r.me.time !== null ? "finished " : ""}${fmtTime(mine ?? 0)}${left}${pen}</i>`);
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
      if (r?.phase === "over") keep(r, f.state);
      if (!r) {
        tracking = null;
        aim(null, 0);
        return void hide();
      }
      const p = f.state.player;
      const c = byId.get(r.course);
      if (!c) return void (out(), aim(null, 0));
      if (r.phase === "gather") {
        if (Math.hypot(p.x - r.x, p.z - r.z) > LEAVE_R || rideOf(f.state) !== c.kind) return void (out(), aim(null, 0));
      } else if (r.phase === "count") {
        follow(c, p.x, p.z, 0);
      } else if (r.phase === "run" && !r.me.out && r.me.time === null) {
        if (tracking !== r) {
          // the first look since GO (a tab in the background sees none during the countdown)
          tracking = r;
          judge.reset(p.x, p.z, OFF_ROUTE[c.kind].m, OFF_ROUTE[c.kind].s);
          lastT = t;
        }
        follow(c, p.x, p.z, judge.s);
        const el = t - r.goAt;
        // on a piste a fall still counts as skiing; a vehicle racer has to stay at the wheel (or bars) of the same kind
        const riding = c.kind === "ski" ? p.mode === "ski" || p.mode === "crashed" : rideOf(f.state) === c.kind;
        const v = judge.step(c.len, hit.s, hit.d, p.x, p.z, riding, el, t - lastT);
        lastT = t;
        if (v === "out") return void (out(), aim(null, 0));
        if (v === "finish") book.finish(el + judge.penalty, t);
        else book.progress(judge.s, t);
      }
      const going = book.race?.phase === "count" || (book.race?.phase === "run" && !book.race.me.out && book.race.me.time === null);
      aim(going ? c : null, book.race?.phase === "run" ? judge.s : 0);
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
      for (const o of offs) o();
      net.onQuest = prevQ;
      const at = scores.extras.indexOf(page);
      if (at >= 0) scores.extras.splice(at, 1);
      aim(null, 0);
      style.remove();
      plate.remove();
    });
    return handle;
  },
});
