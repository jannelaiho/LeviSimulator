import { deed } from "../sim/deeds";
import { defineFeature, type AppContext, type FrameInfo, type Handles } from "../features/context";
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
      courses: readonly RaceCourse[];
      busy: () => boolean;
      label: () => string | null;
      act: () => boolean;
    };
  }
}

const START_R = 25;
const LEAVE_R = 60;
const SAME_START_M = 3;
const NEAR_R = START_R + 15;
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

type Act = "host" | "join" | "start" | "cancel" | "leave" | "done" | null;

const RIDE: Record<RaceKind, string> = { ski: "", snowmobile: "snowmobile ", kicksled: "kick-sled ", car: "car " };
const OFFER: Record<RaceKind, string> = { ski: "Race", snowmobile: "Snowmobile race", kicksled: "Kick-sled race", car: "Car race" };

const now = (): number => performance.now() / 1000;
const along = (c: RaceCourse | undefined): string => (!c || c.kind === "ski" ? `down ${escapeHtml(c?.name || "the piste")}` : `along ${escapeHtml(c.name)}`);

const rideOf = (s: SimState): RaceKind | null => {
  if (s.interior) return null;
  if (s.player.mode === "ski") return "ski";
  if (s.player.mode !== "drive") return null;
  const v = currentVehicle(s);
  return v ? raceKindOf(v.kind) : null;
};

function buildCourses(world: AppContext["world"]): RaceCourse[] {
  const courses: RaceCourse[] = [];
  for (const p of world.features.pistes) {
    const c = buildCourse(p, (x, z) => world.heightAt(x, z));
    if (c) courses.push({ ...c, kind: "ski", gates: [] });
  }
  courses.push(...buildRoutes(world.features.roads));
  return courses;
}

function createPlate() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const el = document.createElement("div");
  el.className = "race-plate";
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

interface Ctl {
  ctx: AppContext;
  net: Handles["net"];
  social: Handles["social"];
  events: Handles["events"];
  profiles: Handles["profiles"];
  courses: RaceCourse[];
  byId: Map<string, RaceCourse>;
  kept: WeakSet<Race>;
  book: RaceBook;
  plate: ReturnType<typeof createPlate>;
  act: Act;
  actCourse: RaceCourse | null;
  actOffer: Offer | null;
  hit: Hit;
  state: unknown;
  sample: number;
  wasOnline: boolean;
  judge: Judge;
  tracking: Race | null;
  lastT: number;
  target: { x: number; z: number; label: string; icon: string; text: string };
  gateAt: Pt;
  shownGate: number;
}

// a race leaves one result line per player, whether they wait for the standings or walk away after their own finish
const keep = (k: Ctl, r: Race, s: SimState): void => {
  const who = k.profiles.playing?.id;
  if (k.kept.has(r) || !who) return;
  k.kept.add(r);
  const res = resultOf(r, dayOf(s), k.byId.get(r.course)?.name || "the course");
  if (!res) return;
  addResult(who, res);
  deed(s, "race");
  k.profiles.save(s);
};

const nameOf = (k: Ctl, id: number, nick: string): string =>
  id === k.book.race?.me.id ? "you" : escapeHtml(nick || k.net.remotes.map.get(id)?.nick || "a racer");

// what E does now: computed by the label and done by run, so the two never disagree
const pickJoin = (k: Ctl, s: SimState, ride: RaceKind): string | null => {
  const p = s.player;
  for (const o of k.book.offers.values()) {
    const c = k.byId.get(o.course);
    // an offer whose start is not its course's start (a modified client) would send joiners down a line far away
    if (!c || c.kind !== ride || Math.hypot(p.x - o.x, p.z - o.z) > START_R || Math.hypot(c.pts[0][0] - o.x, c.pts[0][1] - o.z) > START_R) continue;
    k.actOffer = o;
    return ((k.act = "join"), `Join ${escapeHtml(o.nick)}'s ${RIDE[ride]}race ${along(c)}`);
  }
  return null;
};

const pickHost = (k: Ctl, s: SimState, ride: RaceKind): string | null => {
  const p = s.player;
  const v = ride === "ski" ? null : currentVehicle(s);
  if ((v ? Math.abs(v.speed) : p.speed) > 4 || k.net.remotes.map.size === 0) return null;
  const yaw = v ? v.yaw : p.yaw;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let near = START_R;
  for (const c of k.courses) if (c.kind === ride) near = Math.min(near, Math.hypot(p.x - c.pts[0][0], p.z - c.pts[0][1]));
  let face = -2;
  k.actCourse = null;
  for (const c of k.courses) {
    if (c.kind !== ride || Math.hypot(p.x - c.pts[0][0], p.z - c.pts[0][1]) > Math.min(START_R, near + SAME_START_M)) continue;
    const dx = c.pts[1][0] - c.pts[0][0];
    const dz = c.pts[1][1] - c.pts[0][1];
    const f = (fx * dx + fz * dz) / (Math.hypot(dx, dz) || 1);
    if (f <= face) continue;
    face = f;
    k.actCourse = c;
  }
  if (!k.actCourse) return null;
  return ((k.act = "host"), `Host a ${RIDE[ride]}race ${along(k.actCourse)}`);
};

const pick = (k: Ctl, s: SimState): string | null => {
  k.act = null;
  if (!k.net.client.isOnline) return null;
  const r = k.book.race;
  // a racer can always walk away from their race, even lying in the snow after the finish
  if (r) {
    // finished or out: free to go before the slowest racer is down
    if (r.phase === "over" || ((r.phase === "run" || r.phase === "count") && (r.me.out || r.me.time !== null))) return ((k.act = "done"), "Leave the race");
    if (r.phase !== "gather") return null;
    if (r.me.id !== r.host) return ((k.act = "leave"), `Leave ${escapeHtml(r.hostNick)}'s race`);
    if (r.racers.length > 1) return ((k.act = "start"), `Start the race (${r.racers.length} racers)`);
    return ((k.act = "cancel"), "Call off the race");
  }
  const ride = rideOf(s);
  if (!ride) return null;
  return pickJoin(k, s, ride) ?? pickHost(k, s, ride);
};

const doAct = (k: Ctl, s: SimState): boolean => {
  pick(k, s);
  const t = now();
  switch (k.act) {
    case "host": {
      const c = k.actCourse!;
      if (!k.book.host(c.id, c.pts[0][0], c.pts[0][1], 1 + Math.floor(Math.random() * 9_000_000), t)) return false;
      k.social.offer("race", c.pts[0][0], c.pts[0][1], "", {
        label: OFFER[c.kind] + (c.kind === "ski" ? ` down ${c.name || "the piste"}` : ` along ${c.name}`),
        need: RACE_MAX - 1,
        quiet: true,
      });
      return true;
    }
    case "join":
      return !!k.book.join(k.actOffer!, t);
    case "start":
      if (!k.book.start(t)) return false;
      k.social.withdraw("race");
      return true;
    case "cancel":
    case "leave":
    case "done":
      if (k.act === "done" && k.book.race) keep(k, k.book.race, s);
      k.book.leave(t);
      if (k.act === "done") k.book.race = null;
      k.social.withdraw("race");
      return true;
  }
  return false;
};

const leaving = (k: Ctl): boolean => k.act === "leave" || k.act === "cancel" || k.act === "done";

function registerActions(k: Ctl): (() => void)[] {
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
          const l = pick(k, s);
          return leaving(k) === leaves ? l : null;
        },
        run: (s) => doAct(k, s),
      }),
    );
  // At the wheel a tap of E stays "Get out" (the seat action, which also drops the driver from a gathering race), so
  offs.push(
    registerAction({
      id: "race.drive",
      key: "E",
      priority: PRIORITY.seat + 5,
      label: (s) => (s.player.mode === "drive" && pick(k, s) !== null && !leaving(k) ? (TOUCH ? (k.ctx.drive.eLabel(s) ?? "") : "") : null),
      holdLabel: (s) => (s.player.mode === "drive" && !leaving(k) ? pick(k, s) : null),
      run: () => false,
      hold: (s) => void doAct(k, s),
    }),
  );
  return offs;
}

const follow = (k: Ctl, c: RaceCourse, x: number, z: number, s: number): Hit =>
  c.kind === "ski" ? project(c, x, z, k.hit) : projectSpan(c, x, z, s - BACK_M, s + AHEAD_M, k.hit);

const aim = (k: Ctl, c: RaceCourse | null, s: number): void => {
  const { target, events } = k;
  if (!c || !c.gates.length) {
    k.shownGate = -1;
    if (events.raceTarget === target) events.raceTarget = null;
    return;
  }
  const g = Math.min(nextGate(c, s), c.gates.length - 1);
  if (g !== k.shownGate) {
    k.shownGate = g;
    pointAt(c, c.gates[g], k.gateAt);
    target.x = k.gateAt[0];
    target.z = k.gateAt[1];
    const last = g === c.gates.length - 1;
    target.icon = last ? "🏁" : "🚩";
    target.label = last ? "Finish" : `Checkpoint ${g + 1}/${c.gates.length - 1}`;
    target.text = `${target.icon} ${target.label}`;
  }
  events.raceTarget = target;
};

const out = (k: Ctl): void => {
  k.book.leave(now());
  k.social.withdraw("race");
};

const showGather = (k: Ctl, r: Race, c: RaceCourse | undefined): void => {
  const n = r.racers.length;
  const who = r.me.id === r.host ? "Your race" : `${escapeHtml(r.hostNick)}'s race`;
  k.plate.set(
    `<b>${n}/${RACE_MAX}</b><i>${who} · ${escapeHtml(c?.name || "the piste")} · ${r.me.id === r.host ? "waiting for racers" : "waiting for the start"}</i>`,
  );
};

const showRun = (k: Ctl, r: Race, c: RaceCourse | undefined, t: number, rank: Race["racers"]): void => {
  const { judge, plate } = k;
  const place = rank.indexOf(r.me) + 1;
  const mine = r.me.time ?? (r.me.out ? null : t - r.goAt + judge.penalty);
  const pen = judge.penalty && r.me.time === null ? ` · jumped the start +${judge.penalty.toFixed(1)} s` : "";
  if (t - r.goAt < 1) return plate.set(`<b>GO</b><i>${escapeHtml(c?.name || "the piste")}${pen}</i>`);
  if (r.me.out) return plate.set(`<b>out</b><i>waiting for the others</i>`);
  const left = c && c.kind !== "ski" && r.me.time === null ? ` · ${((c.len - judge.s) / 1000).toFixed(1)} km to go` : "";
  return plate.set(`<b>${ordinal(place)}</b><i>${r.me.time !== null ? "finished " : ""}${fmtTime(mine ?? 0)}${left}${pen}</i>`);
};

const showStandings = (k: Ctl, r: Race, rank: Race["racers"]): void => {
  let line = "";
  for (let i = 0; i < rank.length && i < RACE_MAX; i++) {
    const q = rank[i];
    const res = q.time !== null ? fmtTime(q.time) : "out";
    const who = nameOf(k, q.id, q.nick);
    line += `${i ? " · " : ""}${q.time !== null ? i + 1 : "–"} ${q === r.me ? `<span class="me">${who}</span>` : who} ${res}`;
  }
  k.plate.set(`<b>${r.me.time !== null ? ordinal(rank.indexOf(r.me) + 1) : "out"}</b><i>${line}</i>`);
};

const show = (k: Ctl, r: Race, t: number): void => {
  const c = k.byId.get(r.course);
  if (r.phase === "gather") return showGather(k, r, c);
  if (r.phase === "count") {
    // the time counts from GO wherever the racer stands, so one further down than the start line is told to step up
    const ahead = k.hit.s > FALSE_M ? ` · back up to the start or lose ${Math.round(FALSE_PENALTY_S + (k.hit.s - FALSE_M) * FALSE_S_PER_M)} s` : "";
    return k.plate.set(`<b>${Math.max(1, Math.ceil(r.goAt - t))}</b><i>${escapeHtml(c?.name || "the piste")}${ahead}</i>`);
  }
  const rank = k.book.ranking();
  if (r.phase === "run") return showRun(k, r, c, t, rank);
  showStandings(k, r, rank);
};

// false when the racer left or was disqualified and the rest of the frame is not wanted
const trackRun = (k: Ctl, r: Race, c: RaceCourse, f: FrameInfo, t: number): boolean => {
  const p = f.state.player;
  const { judge, hit } = k;
  if (r.phase === "gather") {
    if (Math.hypot(p.x - r.x, p.z - r.z) > LEAVE_R || rideOf(f.state) !== c.kind) return (void (out(k), aim(k, null, 0)), false);
  } else if (r.phase === "count") {
    follow(k, c, p.x, p.z, 0);
  } else if (r.phase === "run" && !r.me.out && r.me.time === null) {
    if (k.tracking !== r) {
      // the first look since GO (a tab in the background sees none during the countdown)
      k.tracking = r;
      judge.reset(p.x, p.z, OFF_ROUTE[c.kind].m, OFF_ROUTE[c.kind].s);
      k.lastT = t;
    }
    follow(k, c, p.x, p.z, judge.s);
    const el = t - r.goAt;
    const riding = c.kind === "ski" ? p.mode === "ski" || p.mode === "crashed" : rideOf(f.state) === c.kind;
    const v = judge.step(c.len, hit.s, hit.d, p.x, p.z, riding, el, t - k.lastT);
    k.lastT = t;
    if (v === "out") return (void (out(k), aim(k, null, 0)), false);
    if (v === "finish") k.book.finish(el + judge.penalty, t);
    else k.book.progress(judge.s, t);
  }
  return true;
};

const onFrame = (k: Ctl, f: FrameInfo): void => {
  const { book, judge } = k;
  const t = now();
  if (f.state !== k.state) {
    // a new trip or a loaded save: whatever race was on is over for this player
    k.state = f.state;
    if (book.race) out(k);
  }
  k.plate.el.classList.toggle("off", f.paused);
  const online = k.net.client.isOnline;
  if (online && !k.wasOnline) book.reconnected(t);
  k.wasOnline = online;
  k.sample -= f.dt;
  if (k.sample > 0) return;
  k.sample = SAMPLE_S;

  const r = book.tick(t);
  if (r?.phase === "over") keep(k, r, f.state);
  if (!r) {
    k.tracking = null;
    aim(k, null, 0);
    return void k.plate.hide();
  }
  const c = k.byId.get(r.course);
  if (!c) return void (out(k), aim(k, null, 0));
  if (!trackRun(k, r, c, f, t)) return;
  const going = book.race?.phase === "count" || (book.race?.phase === "run" && !book.race.me.out && book.race.me.time === null);
  aim(k, going ? c : null, book.race?.phase === "run" ? judge.s : 0);
  if (book.race) show(k, book.race, t);
  else k.plate.hide();
};

export default defineFeature("race", {
  after: ["net", "social", "quests", "events", "profiles", "scores"],
  mount(ctx) {
    const net = ctx.get("net");
    const scores = ctx.get("scores");
    const courses = buildCourses(ctx.world);
    const byId = new Map<string, RaceCourse>();
    for (const c of courses) byId.set(c.id, c);
    const profiles = ctx.get("profiles");

    const page = resultsPage(() => (profiles.playing ? loadResults(profiles.playing.id) : []));
    scores.extras.push(page);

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

    const k: Ctl = {
      ctx,
      net,
      social: ctx.get("social"),
      events: ctx.get("events"),
      profiles,
      courses,
      byId,
      kept: new WeakSet<Race>(),
      book,
      plate: createPlate(),
      act: null,
      actCourse: null,
      actOffer: null,
      hit: { s: 0, d: 0 },
      state: null,
      sample: 0,
      wasOnline: false,
      judge: new Judge(),
      tracking: null,
      lastT: 0,
      target: { x: 0, z: 0, label: "", icon: "", text: "" },
      gateAt: [0, 0],
      shownGate: -1,
    };
    const offs = registerActions(k);
    ctx.onFrame("afterNpcs", (f) => onFrame(k, f));

    const handle = {
      book,
      courses,
      busy: () => book.busy(),
      label: () => pick(k, ctx.state()),
      act: () => doAct(k, ctx.state()),
    };
    ctx.debug("race", handle);
    ctx.onDispose(() => {
      for (const o of offs) o();
      net.onQuest = prevQ;
      const at = scores.extras.indexOf(page);
      if (at >= 0) scores.extras.splice(at, 1);
      aim(k, null, 0);
      k.plate.dispose();
    });
    return handle;
  },
});
