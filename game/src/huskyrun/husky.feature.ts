import { doneEncounters } from "../events/done";
import { defineFeature } from "../features/context";
import { registerAction, PRIORITY } from "../player/actions";
import type { Happening } from "../events/schedule";
import { Actors } from "../events/actors";
import type { Act } from "../events/actors";
import {
  dogAt,
  dogAtDist,
  driveAway,
  MUSHER_ARRIVE_SECS,
  MUSHER_FADE_SECS,
  MUSHER_GREET_SECS,
  MUSHER_HOLD,
  MUSHER_TOTAL_SECS,
  musherGap,
  realSecs,
  runDistance,
  calmPay,
  runSpeed,
  TEAM_SIZE,
} from "./sim";
import { HuskyRunView } from "./view";

declare module "../features/context" {
  interface Handles {
    huskyrun: HuskyRunGlue;
  }
}

export const CALM_R = 4.5;
const CLAIMED_KEY = "levi.husky.calmed";
export const line = (eur: number): string =>
  `🐕 The dogs flop down panting at your feet. A musher jogs up, out of breath, and drives the team home. She presses €${eur} into your hand.`;
const CHASE_NEAR = 150;
const CHASE_SPEED_MAX = 20;

const FUR_HAT = (l: { hatType: number }): void => {
  l.hatType = 2;
};

export class HuskyRunGlue {
  live: Happening | null = null;
  calmedAt = -1;
  private calmTime = 0;
  private claimed = ((): string => {
    try {
      return localStorage.getItem(CLAIMED_KEY) ?? "";
    } catch {
      return "";
    }
  })();
  private forced: Happening | null = null;
  private chased = 0;
  private approach = 0;
  private last = { x: 0, z: 0, t: -1 };
  private readonly a = [0, 0, 0, 0];
  private readonly drv = { dist: 0, speed: 0 };
  readonly musher = { on: false, x: 0, z: 0, yaw: 0, act: "idle" as Act, speed: 0 };

  constructor(
    readonly view: HuskyRunView,
    private o: { active: () => Happening | null; road: () => import("../events/path").Path; stop: () => number; time: () => number },
  ) {}

  update(time: number, camX: number, camZ: number, onFoot = true): void {
    if (this.forced && time >= this.forced.end) this.forced = null;
    // a calm in the last seconds still plays out the handover after the happening itself has ended
    const h = this.forced ?? this.o.active() ?? (this.calmedAt >= 0 ? this.live : null);
    if (!h || h.id === this.claimed) {
      // a reload after calming it: the team is gone, so its beacon and marker are too
      if (h) doneEncounters.add(h.id);
      this.live = null;
      this.musher.on = false;
      this.view.hide();
      this.last.t = -1;
      return;
    }
    if (this.live?.id !== h.id) {
      this.calmedAt = -1;
      this.chased = 0;
      this.approach = 0;
      this.last.t = -1;
    }
    this.live = h;
    const len = realSecs(h.end - h.start);
    const road = this.o.road(),
      stop = this.o.stop();
    if (this.calmedAt < 0) {
      const t = realSecs(time - h.start);
      this.musher.on = false;
      this.view.show(road, stop, runDistance(t, len), runSpeed(t, len), 0, camX, camZ);
      this.track(time, camX, camZ, onFoot);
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
    this.view.show(road, stop, dist, speed, drive > 0 ? 0 : 1, camX, camZ, fade);
    dogAtDist(road, stop, dist - (drive > 0 ? MUSHER_HOLD : musherGap(c)), 0, this.a);
    m.on = this.view.group.visible && fade > 0.2;
    m.x = this.a[0];
    m.z = this.a[1];
    m.yaw = Math.atan2(-this.a[2], -this.a[3]);
    m.speed = drive > 0 ? speed : c < MUSHER_ARRIVE_SECS ? 4.8 : 0;
    m.act = drive > 0 ? "ski" : c < MUSHER_ARRIVE_SECS ? "walk" : "wave";
  }

  private track(time: number, x: number, z: number, onFoot: boolean): void {
    const l = this.last;
    const dt = realSecs(time - l.t);
    if (l.t >= 0 && dt <= 0) return;
    if (l.t >= 0 && onFoot) {
      const step = Math.hypot(x - l.x, z - l.z);
      if (step / dt < CHASE_SPEED_MAX) {
        if (Math.hypot(this.view.lead.x - x, this.view.lead.z - z) < CHASE_NEAR) this.chased += step;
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
    const t = realSecs(this.o.time() - h.start);
    for (let i = 0; i < TEAM_SIZE; i++) {
      dogAt(this.o.road(), this.o.stop(), t, realSecs(h.end - h.start), i, this.a);
      if (Math.hypot(this.a[0] - px, this.a[1] - pz) < CALM_R) return true;
    }
    return false;
  }

  calm(): number {
    const h = this.live;
    if (!h || this.calmedAt >= 0) return 0;
    this.calmTime = this.o.time();
    this.calmedAt = this.calmTime - h.start;
    this.remember(h.id);
    // the HUD line, beacon and map marker stop following the leader at once
    doneEncounters.add(h.id);
    return calmPay({ chased: this.chased, teamSpeed: runSpeed(realSecs(this.calmedAt), realSecs(h.end - h.start)), approachSpeed: this.approach });
  }

  private finish(h: Happening): void {
    this.claimed = h.id;
    doneEncounters.add(h.id);
    this.live = null;
    this.forced = null;
    this.calmedAt = -1;
    this.musher.on = false;
    this.view.hide();
  }

  private remember(id: string): void {
    try {
      localStorage.setItem(CLAIMED_KEY, id);
    } catch {}
  }

  force(time: number, secs = 180): void {
    this.claimed = "";
    this.calmedAt = -1;
    this.forced = {
      id: `debug:husky:${time}`,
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
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const bus = events.places.bus;
    const view = new HuskyRunView((x, z) => ctx.world.heightAt(x, z));
    ctx.scene.add(view.group);
    const actors = new Actors();
    actors.brawl = ctx.npcs.brawl;
    (ctx.npcs as { extras?: ((c: unknown) => void)[] }).extras?.push(actors.draw as (c: unknown) => void);
    let time = 0;
    const glue = new HuskyRunGlue(view, { active: () => events.rules.active(time, "husky"), road: () => bus.path, stop: () => bus.stop, time: () => time });
    ctx.onFrame("afterNpcs", (f) => {
      time = f.state.time;
      glue.update(time, f.pos.x, f.pos.z, f.state.player.mode === "walk" || f.state.player.mode === "ski");
      actors.begin();
      const m = glue.musher;
      if (m.on) {
        const a = actors.get("husky:musher", "local", "local", FUR_HAT);
        actors.set(a, m.x, ctx.world.heightAt(m.x, m.z), m.z, m.yaw, m.act, m.speed);
      } else actors.remove("husky:musher");
      actors.end();
    });
    const off = registerAction({
      id: "huskyrun.calm",
      key: "E",
      priority: PRIORITY.event - 10,
      label: (s) => (!s.interior && (s.player.mode === "walk" || s.player.mode === "ski") && glue.canCalm(s.player.x, s.player.z) ? "Calm the dogs" : null),
      run: (s) => {
        if (!glue.canCalm(s.player.x, s.player.z)) return false;
        const eur = glue.calm();
        if (!eur) return false;
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: line(eur), kind: "good" } });
      },
      at: () => (glue.live && view.group.visible ? { x: view.lead.x, z: view.lead.z, y: ctx.world.heightAt(view.lead.x, view.lead.z) } : null),
    });
    ctx.debug("huskyrun", glue);
    ctx.onDispose(() => {
      off();
      ctx.scene.remove(view.group);
      view.dispose();
    });
    return glue;
  },
});
