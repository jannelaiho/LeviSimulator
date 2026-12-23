import { deed } from "../sim/deeds";
import { defineFeature, type AppContext, type FrameInfo, type Handles, type TickInfo } from "../features/context";
import { buildCourse, FINISH_R, fmtTime, project, type Hit } from "../ghost/model";
import { RACE_MAX, RACE_QID } from "../net/protocol";
import { registerAction, PRIORITY } from "../player/actions";
import { day as dayOf } from "../sim/state";
import type { SimState } from "../sim";
import { currentVehicle } from "../sim/vehicle";
import type { Pt } from "../types";
import { TOUCH } from "../ui/device";
import { escapeHtml } from "../ui/hud";
import { FALSE_M, FALSE_PENALTY_S, FALSE_S_PER_M, Judge, RaceBook, ordinal, type Offer, type Race } from "./model";
import { audio } from "../audio";
import { RaceEar } from "./raceEar";
import { StartHold } from "./standStill";
import { addResult, loadResults, resultOf } from "./results";
import { resultsPage } from "./resultsPage";
import { drawField, type Entrant } from "./villagers";
import { AHEAD_M, BACK_M, OFF_ROUTE, buildRoutes, nextGate, pointAt, projectSpan, raceKindOf, type RaceCourse, type RaceKind } from "./routes";

declare module "../sim/deeds" {
  interface Deeds {
    race: true;
  }
}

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
const LEFT_SHOW_S = 4;
const COME_MAX_S = 25;
const COME_NONE_S = 45;

/** a line judge is heard over the whole start area and a little beyond */
const LINE_REF = 8;

const CSS = `.race-plate .me{color:var(--sign)}`;

type Act = "host" | "villagers" | "join" | "start" | "cancel" | "leave" | "done" | null;

/** The button at the wheel holds one short line; the plate names the course and the host. */
const AT_WHEEL: Partial<Record<NonNullable<Act>, string>> = { host: "Host a race", join: "Join the race", start: "Start the race" };

const RIDE: Record<RaceKind, string> = { ski: "", snowmobile: "snowmobile ", kicksled: "kick-sled ", car: "car " };
const OFFER: Record<RaceKind, string> = { ski: "Race", snowmobile: "Snowmobile race", kicksled: "Kick-sled race", car: "Car race" };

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
  el.className = "clock-plate race-plate";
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

interface Field {
  race: Race;
  entrants: Entrant[];
  since: number;
  going: boolean;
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
  field: Field | null;
  leftT: number;
  hold: StartHold;
  held: number;
  lastRaw: number;
  ear: RaceEar;
}

const rawNow = (): number => performance.now() / 1000;
// stands still while a race against villagers is paused, as they do
const now = (k: Ctl): number => rawNow() - k.held;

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
  const alone = k.net.remotes.map.size === 0;
  if ((v ? Math.abs(v.speed) : p.speed) > 4 || (alone && ride !== "ski")) return null;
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
  if (alone) return ((k.act = "villagers"), `Race the villagers ${along(k.actCourse)}`);
  return ((k.act = "host"), `Host a ${RIDE[ride]}race ${along(k.actCourse)}`);
};

const pick = (k: Ctl, s: SimState): string | null => {
  k.act = null;
  if (k.ctx.maybe("dayrun")?.busy()) return null;
  const r = k.book.race;
  const online = k.net.client.isOnline;
  if (!online && (r ? !r.solo : k.net.remotes.map.size > 0)) return null;
  // a racer can always walk away from their race, even lying in the snow after the finish
  if (r) {
    // finished or out: free to go before the slowest racer is down
    if (r.phase === "over" || ((r.phase === "run" || r.phase === "count") && (r.me.out || r.me.time !== null))) return ((k.act = "done"), "Leave the race");
    if (r.phase !== "gather") return null;
    if (r.me.id !== r.host) return ((k.act = "leave"), `Leave ${escapeHtml(r.hostNick)}'s race`);
    if (r.racers.length > 1 && !r.solo) return ((k.act = "start"), `Start the race (${r.racers.length} racers)`);
    return ((k.act = "cancel"), "Call off the race");
  }
  const ride = rideOf(s);
  if (!ride) return null;
  return (online ? pickJoin(k, s, ride) : null) ?? pickHost(k, s, ride);
};

const callVillagers = (k: Ctl, s: SimState, c: RaceCourse, t: number): boolean => {
  const entrants = drawField(c.len);
  const skiers = k.ctx.npcs.pisteSkiers;
  if (
    !skiers.callRacers(
      c.id,
      entrants.map((e) => e.racer),
      s.player.x,
      s.player.z,
    )
  )
    return false;
  const race = k.book.against(
    entrants.map((e) => e.who.name),
    c.id,
    c.pts[0][0],
    c.pts[0][1],
    t,
  );
  if (!race) {
    for (const e of entrants) skiers.freeRacer(e.racer);
    return false;
  }
  k.field = { race, entrants, since: t, going: false };
  return true;
};

const gatherField = (k: Ctl, f: Field, t: number): void => {
  const missing = f.entrants.filter((e) => e.racer.phase !== "ready");
  const waited = t - f.since;
  if (missing.length && (waited < COME_MAX_S || (missing.length === f.entrants.length && waited < COME_NONE_S))) return;
  for (const e of missing) {
    k.book.dropVillager(-1 - f.entrants.indexOf(e));
    k.ctx.npcs.pisteSkiers.freeRacer(e.racer);
  }
  if (!k.book.start(t)) return k.book.leave(t);
  const talker = f.entrants.find((e) => e.racer.phase === "ready");
  if (talker) talker.racer.line = talker.who.hello;
};

const runField = (k: Ctl, f: Field, t: number): void => {
  if (!f.going) {
    f.going = true;
    k.ctx.npcs.pisteSkiers.startRacers();
  }
  const len = k.byId.get(f.race.course)?.len ?? 0;
  for (let i = 0; i < f.entrants.length; i++) {
    const { racer, who } = f.entrants[i];
    if (racer.phase !== "run") continue;
    if (racer.s < len - FINISH_R) {
      k.book.villager(-1 - i, racer.s, t);
      continue;
    }
    k.book.villagerDone(-1 - i, t - f.race.goAt, t);
    const first = k.book.ranking()[0]?.id === -1 - i;
    racer.line = first ? who.win : who.done;
    racer.phase = "done";
  }
};

const syncField = (k: Ctl, t: number): void => {
  const f = k.field;
  if (!f) return;
  const { race } = f;
  if (k.book.race === race && race.phase === "gather") gatherField(k, f, t);
  else if (k.book.race === race && race.phase === "run") runField(k, f, t);
  if (k.book.race === race && race.phase !== "over") return;
  for (const e of f.entrants) if (e.racer.phase !== "done") k.ctx.npcs.pisteSkiers.freeRacer(e.racer);
  k.field = null;
};

const doAct = (k: Ctl, s: SimState): boolean => {
  pick(k, s);
  const t = now(k);
  switch (k.act) {
    case "host": {
      const c = k.actCourse!;
      if (!k.book.host(c.id, c.pts[0][0], c.pts[0][1], 1 + Math.floor(Math.random() * 9_000_000), t)) return false;
      k.social.offer("race", c.pts[0][0], c.pts[0][1], "", {
        label: OFFER[c.kind] + (c.kind === "ski" ? ` down ${c.name || "the piste"}` : ` along ${c.name}`),
        need: 1,
        quiet: true,
      });
      return true;
    }
    case "villagers":
      return callVillagers(k, s, k.actCourse!, t);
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
          return leaving(k) === leaves && k.act !== "villagers" ? l : null;
        },
        run: (s) => doAct(k, s),
      }),
    );
  offs.push(
    registerAction({
      id: "race:villagers",
      key: "E",
      priority: PRIORITY.lift - 10,
      label: (s) => {
        if (s.player.mode !== "ski") return null;
        const l = pick(k, s);
        return k.act === "villagers" ? l : null;
      },
      run: (s) => doAct(k, s),
    }),
  );
  // At the wheel a tap of E stays "Get out" (the seat action, which also drops the driver from a gathering race), so this one is only held.
  offs.push(
    registerAction({
      id: "race.drive",
      key: "E",
      priority: PRIORITY.seat + 5,
      label: (s) => (s.player.mode === "drive" && pick(k, s) !== null && !leaving(k) ? (TOUCH ? (k.ctx.drive.eLabel(s) ?? "") : "") : null),
      holdLabel: (s) => {
        if (s.player.mode !== "drive") return null;
        const l = pick(k, s);
        if (l === null || leaving(k)) return null;
        return (TOUCH && k.act && AT_WHEEL[k.act]) || l;
      },
      run: () => false,
      hold: (s) => void doAct(k, s),
    }),
  );
  return offs;
}

const follow = (k: Ctl, c: RaceCourse, x: number, z: number, s: number): Hit =>
  c.kind === "ski" ? project(c, x, z, k.hit) : projectSpan(c, x, z, s - BACK_M, s + AHEAD_M, k.hit);

const atLine = (k: Ctl, p: Pt, pitch: number): void =>
  void audio.playOutdoors("whistle", p[0], k.ctx.world.heightAt(p[0], p[1]) + 1.6, p[1], { gain: 0.6, ref: LINE_REF, pitch });

const listen = (k: Ctl, t: number, paused: boolean): void => {
  const r = k.book.race;
  const heard = k.ear.hear(r, t);
  const c = r && k.byId.get(r.course);
  if (!heard || !r || !c || paused) return;
  if (heard === "finish") atLine(k, c.pts[c.pts.length - 1], 0.8);
  else atLine(k, c.pts[0], 1);
};

const aim = (k: Ctl, c: RaceCourse | null, s: number, paused = false): void => {
  const { target, events } = k;
  if (!c || !c.gates.length) {
    k.ear.passed(-1);
    k.shownGate = -1;
    if (events.raceTarget === target) events.raceTarget = null;
    return;
  }
  const g = Math.min(nextGate(c, s), c.gates.length - 1);
  if (k.ear.passed(g) && !paused) audio.play("beep", null, { gain: 0.6 });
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
  k.book.leave(now(k));
  k.social.withdraw("race");
};

const showGather = (k: Ctl, r: Race, c: RaceCourse | undefined): void => {
  const n = r.racers.length;
  if (r.solo) {
    const here = k.field ? k.field.entrants.filter((e) => e.racer.phase === "ready").length + 1 : n;
    return k.plate.set(`<b>${here}/${n}</b><i>${escapeHtml(c?.name || "the piste")} · the villagers are on their way</i>`);
  }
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
  if (r.solo && r.me.out) return k.plate.set(`<b>out</b><i>${escapeHtml(k.byId.get(r.course)?.name || "the piste")}</i>`);
  let line = "";
  for (let i = 0; i < rank.length && i < RACE_MAX; i++) {
    const q = rank[i];
    const res = q.time !== null ? fmtTime(q.time) : "out";
    const who = nameOf(k, q.id, q.nick);
    line += `${i ? " · " : ""}<span>${q.time !== null ? i + 1 : "–"} ${q === r.me ? `<span class="me">${who}</span>` : who} ${res}</span>`;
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
    if (Math.hypot(p.x - r.x, p.z - r.z) > LEAVE_R || rideOf(f.state) !== c.kind) {
      k.leftT = LEFT_SHOW_S;
      return (void (out(k), aim(k, null, 0)), false);
    }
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

const holdAtStart = (k: Ctl, { state, input, dt }: TickInfo): void => {
  const r = k.book.race;
  if (!r || (r.phase !== "gather" && r.phase !== "count") || k.byId.get(r.course)?.kind !== "ski") return k.hold.reset();
  const p = state.player;
  if (Math.hypot(p.x - r.x, p.z - r.z) <= NEAR_R) k.hold.step(state, input, dt);
};

const onFrame = (k: Ctl, f: FrameInfo): void => {
  const { book, judge } = k;
  const raw = rawNow();
  if (book.race?.solo) k.held += raw - k.lastRaw - (f.paused ? 0 : f.dt);
  k.lastRaw = raw;
  const t = now(k);
  if (f.state !== k.state) {
    // a new trip or a loaded save: whatever race was on is over for this player
    k.state = f.state;
    if (book.race) out(k);
  }
  k.plate.el.classList.toggle("off", f.paused);
  const online = k.net.client.isOnline;
  if (online && !k.wasOnline) k.net.resumed ? book.reconnected(t) : book.strangers(t);
  k.wasOnline = online;
  k.sample -= f.dt;
  if (k.sample > 0) return;
  k.sample = SAMPLE_S;

  book.tick(t);
  syncField(k, t);
  const r = book.race;
  if (r?.phase === "over") keep(k, r, f.state);
  if (!r) {
    k.tracking = null;
    aim(k, null, 0);
    if (k.leftT <= 0) return void k.plate.hide();
    k.leftT -= SAMPLE_S;
    return k.plate.set("<b>out</b><i>you left the start</i>");
  }
  k.leftT = 0;
  const c = k.byId.get(r.course);
  if (!c) return void (out(k), aim(k, null, 0));
  if (!trackRun(k, r, c, f, t)) return;
  const going = book.race?.phase === "count" || (book.race?.phase === "run" && !book.race.me.out && book.race.me.time === null);
  aim(k, going ? c : null, book.race?.phase === "run" ? judge.s : 0, f.paused);
  listen(k, t, f.paused);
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
    const stopListening = net.listenQuest(RACE_QID, (id, nick, op, data) => book.onMsg(id, nick, op, data, now(k)));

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
      field: null,
      leftT: 0,
      hold: new StartHold(),
      held: 0,
      lastRaw: rawNow(),
      ear: new RaceEar(),
    };
    const offs = registerActions(k);
    ctx.onTick("beforeStep", (t) => holdAtStart(k, t));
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
      stopListening();
      const at = scores.extras.indexOf(page);
      if (at >= 0) scores.extras.splice(at, 1);
      aim(k, null, 0);
      k.plate.dispose();
    });
    return handle;
  },
});
