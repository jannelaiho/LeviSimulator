import { dayOf } from "../daily/clock";
import { defineFeature, type AppContext, type FrameInfo } from "../features/context";
import { DAY_RUN_ENABLED } from "../flags";
import { flagsOf, GhostBodies, leanOf } from "../ghost/bodies";
import { buildCourse, fmtTime, ghostAt, ghostSpeed, ghostTimeAt, project, Recorder, START_R, type Hit, type Run } from "../ghost/model";
import { packRun, unpackRun } from "../ghost/proto";
import { addTodayLine, refreshTodayLines } from "../menu/todayLines";
import { PRIORITY, registerAction } from "../player/actions";
import { COUNT_S, FALSE_M, Judge, ordinal } from "../race/model";
import { AHEAD_M, BACK_M, buildRoutes, nextGate, OFF_ROUTE, pointAt, projectSpan, raceKindOf, type RaceCourse } from "../race/routes";
import { skidding } from "../sim/physics";
import type { SimState } from "../sim/types";
import { currentVehicle } from "../sim/vehicle";
import { countDeed } from "../telemetry/send";
import type { TodayRun } from "../today/model";
import type { Pt } from "../types";
import { TOUCH } from "../ui/device";
import { escapeHtml } from "../ui/hud";
import { popCard } from "../ui/popCard";
import { CARD_CSS, renderCard } from "./card";
import { COURSES, isSled, nextLine, planOf, RULE_TEXT, scoreOf, shareText, standing, Tally, type DayPlan } from "./plan";
import { DAY_GHOSTS, type DayReply } from "./proto";
import { type Answer, DayStore, KEY, merged, type Mine, readable, RETRY_MAX_MS, RETRY_MIN_MS, settle } from "./store";

declare module "../features/context" {
  interface Handles {
    dayrun: { busy: () => boolean; today: () => TodayRun | null; ran: (who: string, day: number) => boolean; showResult: () => void };
  }
}

const SAMPLE_S = 0.25;
const CHECK_S = 2;
const STALE_MS = 120_000;
const LOAD_R = 200;
const CARD_S = 25;
const SLOW = 4;
const OUT_S = 5;

const PLATE_CSS = `
.dayrun-plate{position:fixed;left:50%;top:max(56px,calc(env(safe-area-inset-top) + 44px));transform:translateX(-50%);z-index:41;display:none;align-items:baseline;gap:10px;
  max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;
  padding:6px 14px;border-radius:8px;background:var(--plate);color:var(--paper);font:500 13px/1.2 var(--f-body);font-variant-numeric:tabular-nums;pointer-events:none;white-space:nowrap}
.dayrun-plate.on{display:flex}
.dayrun-plate.off{visibility:hidden}
.dayrun-plate b{font:600 20px/1 var(--f-display)}
.dayrun-plate i{font-style:normal;color:var(--muted);font-size:12px}
`;

interface Rival {
  nick: string;
  run: Run;
}

type Phase = "idle" | "count" | "run";

class DayRun {
  phase: Phase = "idle";
  private plan: DayPlan | null = null;
  private course: RaceCourse | null = null;
  private readonly store = new DayStore();
  private readonly judge = new Judge();
  private readonly tally = new Tally();
  private readonly rec = new Recorder();
  private readonly hit: Hit = { s: 0, d: 0 };
  private readonly g = [0, 0, 0, 0, 0, 0];
  private readonly gateAt: Pt = [0, 0];
  private readonly target = { x: 0, z: 0, label: "Finish", icon: "🏁", text: "🏁 Finish" };
  private readonly bodies: GhostBodies;
  private rivals: Rival[] = [];
  private table: DayReply | null = null;
  private tableAt = 0;
  private asked = 0;
  private wait = RETRY_MIN_MS;
  private gone = false;
  private lastDay = Number.NaN;
  private shownMine: Mine | null = null;
  private loading = false;
  private sending = false;
  private el = 0;
  private sample = 0;
  private check = 0;
  private outT = 0;
  private shown = 0;
  private state: unknown = null;
  private readonly plate = document.createElement("div");
  private readonly card = document.createElement("div");
  private readonly pop;

  constructor(
    private readonly ctx: AppContext,
    private readonly courses: Map<string, RaceCourse>,
  ) {
    this.bodies = new GhostBodies(ctx, DAY_GHOSTS, "dayrun-ghosts");
    this.plate.className = "dayrun-plate";
    document.body.append(this.plate);
    this.card.className = "dayrun pop-card";
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-label", "Run of the day");
    ctx.hud.root.append(this.card);
    this.pop = popCard(this.card, CARD_S);
    this.refreshPlan();
    window.addEventListener("storage", this.otherTab);
  }

  private readonly otherTab = (e: StorageEvent): void => {
    if (e.key !== KEY) return;
    this.store.sync();
    this.redraw();
  };

  private now(): number {
    return this.ctx.maybe("daily")?.now() ?? Date.now();
  }

  private who(): string {
    const p = this.ctx.get("profiles");
    return (p.playing ?? p.store.active)?.id ?? "";
  }

  private refreshPlan(): void {
    if (this.phase !== "idle") return;
    const day = dayOf(this.now());
    if (this.lastDay === day) return;
    this.lastDay = day;
    this.plan = planOf(day);
    this.course = (this.plan && this.courses.get(this.plan.id)) ?? null;
    this.table = null;
    this.tableAt = 0;
    this.rivals = [];
    refreshTodayLines();
  }

  private mine(): Mine | null {
    const m = this.plan && this.store.of(this.who(), this.plan.day);
    return m && m.id === this.plan?.id ? m : null;
  }

  private riding(s: SimState, crashedToo: boolean): boolean {
    if (!this.plan || s.interior) return false;
    if (!isSled(this.plan)) return s.player.mode === "ski" || (crashedToo && s.player.mode === "crashed");
    const v = s.player.mode === "drive" ? currentVehicle(s) : null;
    return !!v && raceKindOf(v.kind) === "kicksled";
  }

  private label(s: SimState): string | null {
    if (this.phase === "count") return "Call off the run";
    const c = this.course;
    if (this.phase !== "idle" || !c || !this.riding(s, false)) return null;
    const p = s.player;
    if (Math.hypot(p.x - c.pts[0][0], p.z - c.pts[0][1]) > FALSE_M || this.mine()) return null;
    const race = this.ctx.maybe("race");
    if (race?.busy()) return null;
    if (race) for (const o of race.book.offers.values()) if (Math.hypot(p.x - o.x, p.z - o.z) < START_R) return null;
    const speed = p.mode === "drive" ? Math.abs(currentVehicle(s)?.speed ?? 0) : p.speed;
    return speed > SLOW ? null : "Start the Run of the day";
  }

  private act(s: SimState): boolean {
    if (this.label(s) === null) return false;
    if (this.phase === "count") {
      this.stop();
      return true;
    }
    if (this.course!.kind !== "ski") this.bodies.loadSleds();
    this.phase = "count";
    this.el = -COUNT_S;
    this.shown = 0;
    this.outT = 0;
    this.pop.hide();
    void this.load(true);
    return true;
  }

  actions(): (() => void)[] {
    const drive = (s: SimState) => s.player.mode === "drive";
    return [
      registerAction({
        id: "dayrun",
        key: "E",
        priority: PRIORITY.talk - 9,
        label: (s) => (drive(s) ? null : this.label(s)),
        run: (s) => this.act(s),
      }),
      registerAction({
        id: "dayrun.drive",
        key: "E",
        priority: PRIORITY.seat + 6,
        label: (s) => (drive(s) && this.label(s) !== null ? (TOUCH ? (this.ctx.drive.eLabel(s) ?? "") : "") : null),
        holdLabel: (s) => (drive(s) ? this.label(s) : null),
        run: () => false,
        hold: (s) => void this.act(s),
      }),
    ];
  }

  private set(html: string): void {
    if (this.plate.innerHTML !== html) this.plate.innerHTML = html;
    this.plate.classList.add("on");
  }

  private stop(): void {
    this.phase = "idle";
    this.bodies.show(false);
    this.plate.classList.remove("on");
    const events = this.ctx.get("events");
    if (events.raceTarget === this.target) events.raceTarget = null;
  }

  private aim(c: RaceCourse): void {
    const at = c.gates.length ? c.gates[Math.min(nextGate(c, this.judge.s), c.gates.length - 1)] : c.len;
    pointAt(c, at, this.gateAt);
    this.target.x = this.gateAt[0];
    this.target.z = this.gateAt[1];
    const last = at >= c.len - 1;
    this.target.icon = last ? "🏁" : "🚩";
    this.target.label = last ? "Finish" : "Checkpoint";
    this.target.text = last ? "🏁 Finish" : "🚩 Checkpoint";
    this.ctx.get("events").raceTarget = this.target;
  }

  frame(f: FrameInfo): void {
    const dt = f.paused || !f.playing ? 0 : f.dt;
    if (f.state !== this.state) {
      this.state = f.state;
      if (this.phase !== "idle") this.stop();
      this.check = 0;
    }
    if (this.pop.isOpen() && this.ctx.ui.overlayOpen()) this.pop.hide();
    this.plate.classList.toggle("off", f.paused);
    if (this.outT > 0 && (this.outT -= dt) <= 0) this.plate.classList.remove("on");
    this.check -= f.dt;
    if (this.check <= 0 && f.playing) {
      this.check = CHECK_S;
      this.housekeep(f.state);
    }
    const c = this.course;
    if (this.phase === "idle" || !c || dt === 0) return;
    this.el += dt;
    if (this.phase === "count") this.count(f.state, c);
    else this.running(f, c, dt);
  }

  private count(s: SimState, c: RaceCourse): void {
    if (!this.riding(s, false)) return this.stop();
    if (this.el < 0) {
      const left = Math.ceil(-this.el);
      if (left === this.shown) return;
      this.shown = left;
      return this.set(`<b>${left}</b><i>${escapeHtml(RULE_TEXT[this.plan!.rule])}</i>`);
    }
    const p = s.player;
    this.phase = "run";
    this.el = 0;
    this.sample = 0;
    this.judge.reset(p.x, p.z, OFF_ROUTE[c.kind].m, OFF_ROUTE[c.kind].s);
    this.tally.reset(s.record.crashes);
    this.rec.start();
    this.follow(c, p.x, p.z);
    this.aim(c);
  }

  private follow(c: RaceCourse, x: number, z: number): Hit {
    return c.kind === "ski" ? project(c, x, z, this.hit) : projectSpan(c, x, z, this.judge.s - BACK_M, this.judge.s + AHEAD_M, this.hit);
  }

  private running(f: FrameInfo, c: RaceCourse, dt: number): void {
    const s = f.state;
    const p = s.player;
    this.tally.step(dt, s.record.crashes, p, skidding());
    this.sample -= dt;
    if (this.sample <= 0) {
      this.sample = SAMPLE_S;
      this.follow(c, p.x, p.z);
      const v = this.judge.step(c.len, this.hit.s, this.hit.d, p.x, p.z, this.riding(s, true), this.el, SAMPLE_S);
      if (v === "out") return this.giveUp();
      if (v === "finish") return this.finish(s, c);
      this.aim(c);
      this.readout();
    }
    this.rec.push(this.el, p.x, p.z, p.yaw, this.judge.s, flagsOf(this.ctx.avatar.board, p), leanOf(p));
    this.drawRivals(f.clock, c.kind !== "ski");
  }

  private giveUp(): void {
    this.stop();
    this.set("<b>Not counted</b><i>You left the course. You can start again.</i>");
    this.outT = OUT_S;
  }

  private notFirst(): void {
    this.set("<b>Not counted</b><i>Your first run of the day is the one that counts.</i>");
    this.outT = OUT_S;
    this.showResult(true);
  }

  private readout(): void {
    const plan = this.plan!;
    const now = scoreOf(this.el, this.judge.penalty + this.tally.delta(plan.rule));
    if (this.el < 1) return this.set("<b>GO</b>");
    let ahead = 0;
    for (const r of this.rivals) if (ghostTimeAt(r.run, this.judge.s) < this.el) ahead++;
    const place = this.rivals.length && this.judge.s > 30 ? `${ordinal(ahead + 1)} of ${this.rivals.length + 1}` : "";
    const start = this.judge.penalty ? `jumped the start +${this.judge.penalty.toFixed(1)} s` : "";
    this.set(`<b>${fmtTime(now)}</b><i>${[place, this.tally.note(plan.rule), start].filter(Boolean).join(" · ")}</i>`);
  }

  private drawRivals(clock: number, sled: boolean): void {
    this.bodies.begin();
    for (const r of this.rivals) {
      if (!ghostAt(r.run, this.el, this.g)) continue;
      if (sled) this.bodies.addSled(this.g, ghostSpeed(r.run, this.el), clock);
      else this.bodies.add(this.g, clock);
    }
    this.bodies.end();
  }

  private finish(s: SimState, c: RaceCourse): void {
    const p = s.player;
    const plan = this.plan!;
    const run = this.rec.finish(this.el, p.x, p.z, p.yaw, c.len, flagsOf(this.ctx.avatar.board, p), leanOf(p));
    const time = Math.round(run.time * 100) / 100;
    const score = scoreOf(time, this.judge.penalty + this.tally.delta(plan.rule));
    this.stop();
    const mine: Mine = { who: this.who(), day: plan.day, id: plan.id, score, note: this.tally.note(plan.rule), unsent: { time, run: packRun(run) } };
    if (!this.store.putFirst(mine)) return this.notFirst();
    countDeed("dayrun", this.ctx.debugOn);
    this.ctx.maybe("daily")?.ranToday();
    this.wait = RETRY_MIN_MS;
    this.showResult(true, mine);
    refreshTodayLines();
    void this.submit();
  }

  private housekeep(s: SimState): void {
    this.refreshPlan();
    const { plan, course: c } = this;
    if (!plan || !c || this.gone || !this.ctx.get("scores").link.online()) return;
    const at = Date.now();
    if (at - this.asked < this.wait) return;
    if (this.store.unsent(plan.day) && this.ctx.get("scores").link.uploads) return void this.submit();
    const near = !this.mine() && Math.hypot(s.player.x - c.pts[0][0], s.player.z - c.pts[0][1]) < LOAD_R;
    if (!this.table || (near && at - this.tableAt > STALE_MS)) void this.load(near);
  }

  private answered(retry: "no" | "later" | "never"): void {
    if (retry === "never") this.gone = true;
    this.wait = retry === "later" ? Math.min(RETRY_MAX_MS, this.wait * 2) : RETRY_MIN_MS;
  }

  private async load(ghosts: boolean): Promise<void> {
    const { link } = this.ctx.get("scores");
    const plan = this.plan;
    const who = this.who();
    if (!plan || this.gone || this.loading || !link.online() || (ghosts && this.rivals.length && Date.now() - this.tableAt < STALE_MS)) return;
    this.loading = true;
    this.asked = Date.now();
    try {
      const r: Answer = await link.call<DayReply>("GET", "/dayrun", undefined, { d: String(plan.day), k: plan.id, c: who, g: ghosts ? "1" : "0" });
      if (!readable(r)) return this.answered(r?.status === 404 || r?.status === 403 ? "never" : "later");
      this.answered("no");
      if (this.plan !== plan) return;
      if (ghosts && this.phase !== "run")
        this.rivals = r.ghosts.flatMap(([nick, time, text]) => {
          const run = unpackRun(text, time);
          return run ? [{ nick, run }] : [];
        });
      this.keepTable(r);
      const had = this.store.of(who, r.day);
      if (r.me && who && !had?.unsent) this.store.put(merged(had ?? { who, day: r.day, id: r.id, score: r.me.score, note: "" }, r));
      this.redraw();
    } finally {
      this.loading = false;
    }
  }

  private keepTable(r: DayReply): void {
    if (r.day !== this.plan?.day || r.id !== this.plan.id) return;
    this.table = r;
    this.tableAt = Date.now();
  }

  private redraw(): void {
    refreshTodayLines();
    if (this.shownMine && this.pop.isOpen()) this.draw(this.store.of(this.shownMine.who, this.shownMine.day) ?? this.shownMine);
  }

  private async submit(): Promise<void> {
    const { link } = this.ctx.get("scores");
    const m = this.plan && this.store.unsent(this.plan.day);
    if (!m?.unsent || this.gone || this.sending || !link.uploads || !link.online()) return;
    this.sending = true;
    this.asked = Date.now();
    try {
      const body = { d: m.day, k: m.id, t: m.unsent.time, v: m.score, r: m.unsent.run, nick: this.nickOf(m.who) };
      const r: Answer = await link.call<DayReply>("POST", "/dayrun", body, { c: m.who });
      const { mine, retry } = settle(m, r);
      this.answered(retry);
      if (mine !== m) this.store.put(mine);
      if (mine.refused) console.warn("dayrun: the server did not take the run:", mine.refused);
      if (readable(r)) this.keepTable(r);
      this.redraw();
    } finally {
      this.sending = false;
    }
  }

  private nickOf(who: string): string {
    return who === this.who() ? this.ctx.get("scores").link.nick() : (this.ctx.get("profiles").store.list.find((c) => c.id === who)?.name ?? "");
  }

  private standingOf(m: Mine): string {
    if (m.refused) return "not counted";
    if (m.table) return standing(m.table.place, m.table.n, m.day < dayOf(this.now()) ? "yesterday" : "today");
    const { link } = this.ctx.get("scores");
    if (!link.uploads) return "practice, not sent";
    return m.unsent ? "not sent yet" : "";
  }

  private courseName(id: string): string {
    const c = this.courses.get(id);
    if (!c) return "";
    if (c.kind !== "ski") return "Kick sled through the village";
    return /^\d/.test(c.name) ? `Piste ${c.name}` : c.name;
  }

  private tomorrow(): string {
    return this.shownMine ? nextLine(this.shownMine.day, dayOf(this.now())) : "";
  }

  today(): TodayRun | null {
    this.refreshPlan();
    const { plan, course } = this;
    if (!plan || !course) return null;
    const m = this.mine();
    return {
      id: "dayrun",
      title: plan.title,
      course: this.courseName(plan.id),
      rule: isSled(plan) ? `Bring a kick sled. ${RULE_TEXT[plan.rule]}` : RULE_TEXT[plan.rule],
      result: m ? [fmtTime(m.score), this.standingOf(m)].filter(Boolean).join(" · ") : "",
      x: course.pts[0][0],
      z: course.pts[0][1],
    };
  }

  ran(who: string, day: number): boolean {
    return !!this.store.of(who, day);
  }

  line(): string | null {
    const t = this.today();
    if (!t) return null;
    if (t.result) return `Run of the day: ${t.result}`;
    const n = this.table?.n ?? 0;
    return `Run of the day: ${t.title}${n ? ` · ${n} ${n === 1 ? "has" : "have"} been down` : ""}`;
  }

  showResult(auto = false, m = this.mine()): void {
    if (!m) return;
    this.draw(m);
    this.pop.show(auto);
    if (!m.unsent && Date.now() - this.tableAt > STALE_MS) void this.load(false);
  }

  private draw(m: Mine): void {
    const plan = planOf(m.day);
    if (!plan) return;
    this.shownMine = m;
    const place = this.standingOf(m);
    this.card.innerHTML = renderCard({
      plan,
      course: this.courseName(plan.id),
      score: m.score,
      note: m.note,
      standing: m.refused ? `Not counted. ${m.refused}` : place,
      rows: m.table?.rows ?? [],
      place: m.table?.place ?? 0,
      nick: this.ctx.get("scores").link.nick(),
      streak: this.ctx.maybe("daily")?.streakResult() ?? "",
      tomorrow: this.tomorrow(),
    });
    this.card.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-a]");
      if (b?.dataset.a === "close") this.pop.hide();
      if (b?.dataset.a === "copy") void this.copy(b, shareText(plan, fmtTime(m.score), m.note, m.table ? place : "", location.origin));
    };
  }

  private async copy(b: HTMLButtonElement, text: string): Promise<void> {
    countDeed("daycopy", this.ctx.debugOn);
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = "Copied";
    } catch {
      const box = document.createElement("textarea");
      box.readOnly = true;
      box.rows = 3;
      box.value = text;
      b.closest(".in")?.append(box);
      box.select();
      b.textContent = "Copy it from the box";
    }
  }

  debug() {
    return { phase: this.phase, el: this.el, s: this.judge.s, plan: this.plan, start: this.course?.pts[0], rivals: this.rivals.length, mine: this.mine() };
  }

  dispose(): void {
    window.removeEventListener("storage", this.otherTab);
    this.stop();
    this.pop.hide();
    this.bodies.dispose();
    this.plate.remove();
    this.card.remove();
  }
}

function dayCourses(ctx: AppContext): Map<string, RaceCourse> {
  const want = new Set(COURSES.map((c) => c.id));
  const out = new Map<string, RaceCourse>();
  for (const p of ctx.world.features.pistes) {
    const c = want.has(p.id) ? buildCourse(p, (x, z) => ctx.world.heightAt(x, z)) : null;
    if (c) out.set(c.id, { ...c, kind: "ski", gates: [] });
  }
  for (const c of buildRoutes(ctx.world.features.roads)) if (want.has(c.id)) out.set(c.id, c);
  return out;
}

export default defineFeature(
  "dayrun",
  DAY_RUN_ENABLED && {
    after: ["profiles", "scores", "events", "race", "ghost"],
    mount(ctx) {
      const style = document.createElement("style");
      style.textContent = PLATE_CSS + CARD_CSS;
      document.head.append(style);
      const run = new DayRun(ctx, dayCourses(ctx));
      const offs = run.actions();
      offs.push(addTodayLine({ id: "dayrun", order: 10, text: () => run.line() }));
      ctx.onFrame("afterNpcs", (f) => run.frame(f));
      ctx.debug("dayrun", { get: () => run.debug(), today: () => run.today(), showResult: () => run.showResult() });
      ctx.onDispose(() => {
        for (const off of offs) off();
        run.dispose();
        style.remove();
      });
      return { busy: () => run.phase !== "idle", today: () => run.today(), ran: (who, day) => run.ran(who, day), showResult: () => run.showResult() };
    },
  },
);
