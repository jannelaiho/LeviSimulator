import { Claim, doneEncounters, noteOn, saveNote } from "../events/done";
import { defineFeature } from "../features/context";
import { registerAction, PRIORITY } from "../player/actions";
import { seedDay, type Happening } from "../events/schedule";
import type { SimState } from "../sim";
import { TIME_SCALE } from "../sim/timeScale";
import { Actors } from "../events/actors";
import type { Act, Actor } from "../events/actors";
import { type MushOpts, mushPose } from "../../../places/levi/content/tours/pose";
import { SLED } from "../../../places/levi/content/tours/dims";
import {
  dogAtDist,
  driveAway,
  helperPay,
  fillWay,
  type Held,
  holdTraffic,
  MUSHER_ARRIVE_SECS,
  MUSHER_FADE_SECS,
  MUSHER_GREET_SECS,
  MUSHER_HOLD,
  MUSHER_TOTAL_SECS,
  musherAboard,
  musherGap,
  realSecs,
  runDistance,
  calmPay,
  runSpeed,
  sledLag,
  TEAM_SIZE,
  wayAt,
} from "./sim";
import { HuskyNoise } from "./noise";
import { HUSKY_QID } from "./proto";
import { CatchNews, listenForCatches } from "./share";
import { HuskyRunView } from "./view";
import { Witness } from "../net/witness";
import { worldShift } from "../net/worldClock";
import type { TeamWay } from "../npc/teamWay";

declare module "../features/context" {
  interface Handles {
    huskyrun: HuskyRunGlue;
  }
}

export const CALM_R = 4.5;
const CLAIMED_KEY = "levi.husky.calmed";
const CATCH_KEY = "levi.husky.catch";
export const line = (eur: number): string => `🐕 A musher jogs up, out of breath, and gives you €${eur}.`;
export const helperLine = (nick: string, eur: number): string => `🐕 ${nick} calms the dogs. You helped: €${eur}.`;
const CHASE_NEAR = 150;
const HELP_NEAR = 80;
const CHASE_SPEED_MAX = 20;

const CLOCK_SLACK_SECS = 5;

export const freeHands = (s: SimState): boolean =>
  !s.interior && !s.blackout && (s.player.mode === "walk" || s.player.mode === "ski") && !s.player.bench && !(s.brawl?.downT ?? 0);

const MUSHER_LOOK = (l: { hatType: number; scale: number }): void => {
  l.hatType = 2;
  l.scale = 1;
};
const MUSH: MushOpts = { lean: 0, brake: 0, kick: -1, running: false, speed: 0, dist: 0, time: 0 };
const onRunners: NonNullable<Actor["own"]> = (pose, a, time) => {
  MUSH.speed = a.speed;
  MUSH.time = time;
  mushPose(pose, MUSH, a.look);
};

/** Who first sees the team later than this after it got loose may have missed who was near it. */
const SAW_START_SECS = 3;

export class HuskyRunGlue {
  live: Happening | null = null;
  calmedAt = -1;
  private calmTime = 0;
  private readonly claimed = new Claim(CLAIMED_KEY);
  /** Handed over to the musher in front of the player, which takes some seconds after the claim. */
  private readonly gone = new Set<string>();
  private forced: Happening | null = null;
  private runId = "";
  private chased = 0;
  private gained = 0;
  private toldId = "";
  private approach = 0;
  private last = { x: 0, z: 0, t: -1 };
  private readonly a = [0, 0, 0, 0];
  private readonly drv = { dist: 0, speed: 0 };
  readonly news = new CatchNews();
  readonly witness = new Witness();
  private sightAt = 0;
  private readonly sight = (id: number, x: number, z: number): void => this.witness.sample(id, this.sightAt, x, z, this.view.lead.x, this.view.lead.z);
  readonly musher = { on: false, x: 0, z: 0, yaw: 0, act: "idle" as Act, speed: 0, aboard: 0 };

  constructor(
    readonly view: HuskyRunView,
    private o: {
      active: () => Happening | null;
      road: () => import("../events/path").Path;
      stop: () => number;
      time: () => number;
      others?: (seen: (id: number, x: number, z: number) => void) => void;
    },
  ) {}

  update(time: number, camX: number, camZ: number, onFoot = true): void {
    if (this.forced && time >= this.forced.end) this.forced = null;
    // a calm in the last seconds still plays out the handover after the happening itself has ended
    const h = this.forced ?? this.o.active() ?? (this.calmedAt >= 0 ? this.live : null);
    if (!h || this.gone.has(h.id) || (this.runId !== h.id && this.claimed.has(h.id))) {
      // a reload after calming it: the team is gone, so its beacon and marker are too
      if (h) {
        doneEncounters.add(h.id);
        this.resumeNews(h);
      } else this.toldId = "";
      this.live = null;
      this.musher.on = false;
      this.view.hide();
      this.last.t = -1;
      return;
    }
    if (this.runId !== h.id) {
      if (this.calmedAt >= 0) this.gone.add(this.runId);
      this.runId = h.id;
      this.calmedAt = -1;
      this.chased = 0;
      this.gained = 0;
      this.approach = 0;
      this.last.t = -1;
      const since = realSecs(time - h.start);
      this.witness.start(since, since < SAW_START_SECS);
    }
    this.live = h;
    const len = realSecs(h.end - h.start);
    const road = this.o.road(),
      stop = this.o.stop();
    if (this.calmedAt < 0) {
      const t = realSecs(time - h.start);
      this.musher.on = false;
      this.view.show(road, stop, runDistance(t, len), runSpeed(t, len), 0, camX, camZ, realSecs(time));
      this.track(time, camX, camZ, onFoot);
      if (this.witness.due(t)) {
        this.sightAt = t;
        this.o.others?.(this.sight);
      }
      return;
    }
    const c = realSecs(time - this.calmTime);
    if (c > MUSHER_TOTAL_SECS) return this.finish(h);
    const t0 = realSecs(this.calmedAt);
    const dist0 = runDistance(t0, len);
    const drive = c - MUSHER_ARRIVE_SECS - MUSHER_GREET_SECS;
    const m = this.musher;
    let dist = dist0,
      speed = 0,
      fade = 1;
    if (drive > 0) {
      const d = driveAway(drive, this.drv);
      dist += d.dist;
      speed = d.speed;
      fade = Math.min(1, (MUSHER_TOTAL_SECS - c) / MUSHER_FADE_SECS);
    }
    this.view.show(road, stop, dist, speed, drive > 0 ? 0 : 1, camX, camZ, realSecs(time), fade);
    const gap = drive > 0 ? MUSHER_HOLD : musherGap(c);
    wayAt(road, stop, dist, sledLag(road, stop, dist, this.view.lean) + gap, this.a, this.view.lean);
    m.on = this.view.group.visible && fade > 0.2;
    m.x = this.a[0];
    m.z = this.a[1];
    m.yaw = Math.atan2(-this.a[2], -this.a[3]);
    m.speed = drive > 0 ? speed : c < MUSHER_ARRIVE_SECS ? 4.8 : 0;
    m.aboard = musherAboard(c);
    m.act = drive > 0 ? "ride" : c < MUSHER_ARRIVE_SECS || m.aboard > 0 ? "walk" : "wave";
    if (!m.aboard) return;
    const { position, rotation } = this.view.sled;
    m.x += (position.x + Math.sin(rotation.y) * SLED.footZ - m.x) * m.aboard;
    m.z += (position.z + Math.cos(rotation.y) * SLED.footZ - m.z) * m.aboard;
    if (drive > 0) m.yaw = rotation.y;
  }

  holdTraffic(traffic: Held & { readonly team: TeamWay }): void {
    traffic.team.clear();
    if (!this.view.group.visible) return;
    const road = this.o.road(),
      stop = this.o.stop(),
      { dist, lean, lead } = this.view;
    holdTraffic(road, stop, dist, lean, traffic);
    fillWay(road, stop, dist, lead.speed, lean, traffic.team);
  }

  private track(time: number, x: number, z: number, onFoot: boolean): void {
    const l = this.last;
    const dt = realSecs(time - l.t);
    if (l.t >= 0 && dt <= 0) return;
    if (l.t >= 0 && onFoot) {
      const step = Math.hypot(x - l.x, z - l.z);
      if (step / dt < CHASE_SPEED_MAX) {
        const d = Math.hypot(this.view.lead.x - x, this.view.lead.z - z);
        if (d < CHASE_NEAR) this.chased += step;
        if (d < HELP_NEAR) this.gained = Math.max(0, this.gained + Math.hypot(this.view.lead.x - l.x, this.view.lead.z - l.z) - d);
        this.approach += (step / dt - this.approach) * Math.min(1, dt * 3);
      }
    }
    l.x = x;
    l.z = z;
    l.t = time;
  }

  canCalm(px: number, pz: number): boolean {
    const h = this.live;
    if (!h || this.calmedAt >= 0 || !this.view.group.visible) return false;
    const dist = runDistance(realSecs(this.o.time() - h.start), realSecs(h.end - h.start));
    for (let i = 0; i < TEAM_SIZE; i++) {
      dogAtDist(this.o.road(), this.o.stop(), dist, i, this.a, this.view.lean);
      if (Math.hypot(this.a[0] - px, this.a[1] - pz) < CALM_R) return true;
    }
    return false;
  }

  calm(): number {
    const h = this.live;
    if (!h || this.calmedAt >= 0) return 0;
    this.settle(h, this.o.time() - h.start);
    const centisecs = Math.round(realSecs(this.calmedAt) * 100);
    this.toldId = h.id;
    this.news.tell(seedDay(h), centisecs, h.end);
    saveNote(CATCH_KEY, h.id, `${h.id}|${centisecs}`);
    return calmPay({ chased: this.chased, teamSpeed: runSpeed(realSecs(this.calmedAt), realSecs(h.end - h.start)), approachSpeed: this.approach });
  }

  private resumeNews(h: Happening): void {
    if (this.toldId === h.id) return;
    this.toldId = h.id;
    const mine = noteOn(CATCH_KEY, h.id)
      .split(",")
      .find((c) => c.startsWith(`${h.id}|`));
    if (mine) this.news.tell(seedDay(h), Number(mine.split("|")[1]), h.end);
  }

  heard(from: number, day: number, centisecs: number): number {
    const h = this.live;
    if (!h || seedDay(h) !== day) return 0;
    const at = (centisecs / 100) * TIME_SCALE;
    const now = this.o.time() - h.start;
    if (!(at >= 0 && at <= h.end - h.start) || at > now + CLOCK_SLACK_SECS * TIME_SCALE) return 0;
    if (this.witness.doubts(from, centisecs / 100) || this.witness.neverNear(from, realSecs(now))) return 0;
    if (this.calmedAt >= 0) {
      if (at < this.calmedAt) this.settle(h, at);
      return 0;
    }
    const near = this.last.t >= 0 && Math.hypot(this.view.lead.x - this.last.x, this.view.lead.z - this.last.z) < CHASE_NEAR;
    this.settle(h, at);
    return near ? helperPay(this.gained, runSpeed(realSecs(this.calmedAt), realSecs(h.end - h.start))) : 0;
  }

  private settle(h: Happening, at: number): void {
    this.calmedAt = at;
    this.calmTime = h.start + at;
    // the HUD line, beacon and map marker stop following the leader at once
    this.claimed.set(h.id);
  }

  private finish(h: Happening): void {
    this.gone.add(h.id);
    doneEncounters.add(h.id);
    this.live = null;
    this.forced = null;
    this.calmedAt = -1;
    this.musher.on = false;
    this.view.hide();
  }

  force(time: number, secs = 180): void {
    this.claimed.forget();
    this.gone.clear();
    this.calmedAt = -1;
    this.forced = {
      id: `debug:husky:${time + worldShift()}`,
      wofs: worldShift(),
      kind: "husky",
      icon: "🐕",
      title: "",
      place: "",
      blurb: "",
      x: 0,
      z: 0,
      start: time,
      end: time + secs,
      announce: -1,
      surprise: true,
    };
  }
}

export default defineFeature("huskyrun", {
  after: ["events", "net", "quests", "join"],
  mount(ctx) {
    const events = ctx.get("events");
    const net = ctx.get("net");
    const join = ctx.get("join");
    const bus = events.places.bus;
    const view = new HuskyRunView(
      (x, z) => ctx.world.heightAt(x, z),
      () => ctx.npcs.traffic.props,
    );
    ctx.scene.add(view.group);
    const noise = new HuskyNoise((x, z) => ctx.world.heightAt(x, z));
    const actors = new Actors();
    actors.brawl = ctx.npcs.brawl;
    (ctx.npcs as { extras?: ((c: unknown) => void)[] }).extras?.push(actors.draw as (c: unknown) => void);
    let time = 0;
    const glue = new HuskyRunGlue(view, {
      active: () => events.rules.active(time, "husky"),
      road: () => bus.path,
      stop: () => bus.stop,
      time: () => time,
      others: (seen) =>
        net.remotes.map.forEach((p, id) => {
          if (p.cur) seen(id, p.cur.x, p.cur.z);
        }),
    });
    events.holdsTraffic.push((traffic) => glue.holdTraffic(traffic));
    const gain = (amount: number, text: string): void => ctx.push({ type: "crime", cmd: { a: "gain", amount, text, kind: "good" } });
    const stopListening = listenForCatches(net, (id, nick, day, centisecs) => {
      const eur = glue.heard(id, day, centisecs);
      if (eur) gain(eur, helperLine(nick, eur));
    });
    ctx.onFrame("afterNpcs", (f) => {
      time = f.state.time;
      if (!net.client.isOnline) glue.witness.missedSome();
      glue.update(time, f.pos.x, f.pos.z, f.state.player.mode === "walk" || f.state.player.mode === "ski");
      const news = glue.news.outgoing(f.dt, time);
      if (news && !net.sendQuest("done", HUSKY_QID, news)) glue.news.unsent();
      noise.update(f.paused || !f.playing ? 0 : f.dt, view.lead, glue.musher);
      actors.begin();
      const m = glue.musher;
      if (m.on) {
        const a = actors.get("husky:musher", "local", "local", MUSHER_LOOK);
        const ground = ctx.world.heightAt(m.x, m.z);
        a.own = m.act === "ride" ? onRunners : undefined;
        a.pinned = m.act === "ride";
        actors.set(a, m.x, ground + (view.sled.position.y + SLED.footY - ground) * m.aboard, m.z, m.yaw, m.act, m.speed);
      } else actors.remove("husky:musher");
      actors.end();
    });
    const canCalm = (s: SimState): boolean => freeHands(s) && !join.busy && glue.canCalm(s.player.x, s.player.z);
    const off = registerAction({
      id: "huskyrun.calm",
      key: "E",
      priority: PRIORITY.event - 10,
      label: (s) => (canCalm(s) ? "Calm the dogs" : null),
      run: (s) => {
        if (!canCalm(s)) return false;
        const eur = glue.calm();
        if (!eur) return false;
        gain(eur, line(eur));
      },
      at: () => (glue.live && view.group.visible ? { x: view.lead.x, z: view.lead.z, y: ctx.world.heightAt(view.lead.x, view.lead.z) } : null),
    });
    ctx.debug("huskyrun", glue);
    ctx.onDispose(() => {
      stopListening();
      off();
      ctx.scene.remove(view.group);
      view.dispose();
    });
    return glue;
  },
});
