/**
 * Runaway husky team: now and then (events/schedule.ts, kind "husky") a sled team slips its stake and bolts up and
 * down the village main road. The phone pings with where, and anyone near enough can press E to calm the dogs; a
 * musher jogs up, takes the team, drives off and pays a finder's fee (the team fades out of sight down the road). Calming is local to the player who does it, like the lost
 * wallet. Where the team is comes from the clock alone (sim.ts), so every player sees it in the same place.
 * Debug: window.__levi.huskyrun (force(), calmed).
 */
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
  runSpeed,
  TEAM_SIZE,
} from "./sim";
import { HuskyRunView } from "./view";

declare module "../features/context" {
  interface Handles {
    huskyrun: HuskyRunGlue;
  }
}

/** how near a dog the player must be to calm the team, and the finder's fee */
export const CALM_R = 4.5;
export const REWARD = 40;
const CLAIMED_KEY = "levi.husky.calmed";
export const LINE = `🐕 The dogs flop down panting at your feet. A musher jogs up, out of breath, and drives the team home. She presses €${REWARD} into your hand.`;

const FUR_HAT = (l: { hatType: number }): void => {
  l.hatType = 2;
};

export class HuskyRunGlue {
  live: Happening | null = null;
  /** game minutes into the happening when the player calmed it, or -1 */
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
  private readonly a = [0, 0, 0, 0];
  private readonly drv = { dist: 0, speed: 0 };
  /** the musher for the actor system to place this frame, or null while she is not about */
  readonly musher = { on: false, x: 0, z: 0, yaw: 0, act: "idle" as Act, speed: 0 };

  constructor(
    readonly view: HuskyRunView,
    private o: { active: () => Happening | null; road: () => import("../events/path").Path; stop: () => number; time: () => number },
  ) {}

  update(time: number, camX: number, camZ: number): void {
    if (this.forced && time >= this.forced.end) this.forced = null;
    // a calm in the last seconds still plays out the handover after the happening itself has ended
    const h = this.forced ?? this.o.active() ?? (this.calmedAt >= 0 ? this.live : null);
    if (!h || h.id === this.claimed) {
      // a reload after calming it: the team is gone, so its beacon and marker are too
      if (h) doneEncounters.add(h.id);
      this.live = null;
      this.musher.on = false;
      this.view.hide();
      return;
    }
    if (this.live?.id !== h.id) this.calmedAt = -1;
    this.live = h;
    const len = realSecs(h.end - h.start);
    const road = this.o.road(),
      stop = this.o.stop();
    if (this.calmedAt < 0) {
      const t = realSecs(time - h.start);
      this.musher.on = false;
      this.view.show(road, stop, runDistance(t, len), runSpeed(t, len), 0, camX, camZ);
      return;
    }
    const c = realSecs(time - this.calmTime);
    if (c > MUSHER_TOTAL_SECS) return this.finish(h);
    // the team sits where it was calmed; the musher jogs up, greets, takes it and drives off, fading out down the road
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

  /** Whether the player stands within reach of a dog of the running team. */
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

  /** Calms the team where it is; returns the fee, or 0 when there is no team to calm. */
  calm(): number {
    const h = this.live;
    if (!h || this.calmedAt >= 0) return 0;
    this.calmTime = this.o.time();
    this.calmedAt = this.calmTime - h.start;
    this.remember(h.id);
    // the HUD line, beacon and map marker stop following the leader at once
    doneEncounters.add(h.id);
    return REWARD;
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

  /** Written at once, so a reload while the dogs sit cannot pay the fee again. */
  private remember(id: string): void {
    try {
      localStorage.setItem(CLAIMED_KEY, id);
    } catch {}
  }

  /** Debug: start a runaway team now, ending `secs` game minutes later. */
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
      glue.update(time, f.pos.x, f.pos.z);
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
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINE, kind: "good" } });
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
