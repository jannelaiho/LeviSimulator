/**
 * Runaway husky team: now and then (events/schedule.ts, kind "husky") a sled team slips its stake and bolts up and
 * down the village main road. The phone pings with where, and anyone near enough can press E to calm the dogs; a
 * musher arrives, takes them home and pays a finder's fee. Calming is local to the player who does it, like the lost
 * wallet. Where the team is comes from the clock alone (sim.ts), so every player sees it in the same place.
 * Debug: window.__levi.huskyrun (force(), calmed).
 */
import { doneEncounters } from "../events/done";
import { defineFeature } from "../features/context";
import { registerAction, PRIORITY } from "../player/actions";
import type { Happening } from "../events/schedule";
import { dogAt, realSecs, TEAM_SIZE } from "./sim";
import { HuskyRunView } from "./view";

declare module "../features/context" {
  interface Handles {
    huskyrun: HuskyRunGlue;
  }
}

/** how near a dog the player must be to calm the team, and the finder's fee */
export const CALM_R = 4.5;
export const REWARD = 40;
/** seconds the calmed team sits at the player's feet before the musher takes it */
export const SIT_SECS = 8;
const CLAIMED_KEY = "levi.husky.calmed";
export const LINE = `🐕 The dogs flop down panting at your feet. A musher jogs up, out of breath, and takes the team home. She presses €${REWARD} into your hand.`;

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

  constructor(
    readonly view: HuskyRunView,
    private o: { active: () => Happening | null; road: () => import("../events/path").Path; stop: () => number; time: () => number },
  ) {}

  update(time: number, camX: number, camZ: number): void {
    if (this.forced && time >= this.forced.end) this.forced = null;
    const h = this.forced ?? this.o.active();
    if (!h || h.id === this.claimed) {
      this.live = null;
      this.view.hide();
      return;
    }
    if (this.live?.id !== h.id) this.calmedAt = -1;
    this.live = h;
    const len = realSecs(h.end - h.start);
    if (this.calmedAt >= 0) {
      if (realSecs(time - this.calmTime) > SIT_SECS) return this.finish(h);
      this.view.show(this.o.road(), this.o.stop(), realSecs(this.calmedAt), len, 1, camX, camZ);
    } else this.view.show(this.o.road(), this.o.stop(), realSecs(time - h.start), len, 0, camX, camZ);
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
    return REWARD;
  }

  private finish(h: Happening): void {
    this.claimed = h.id;
    doneEncounters.add(h.id);
    this.live = null;
    this.forced = null;
    this.calmedAt = -1;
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
    let time = 0;
    const glue = new HuskyRunGlue(view, { active: () => events.rules.active(time, "husky"), road: () => bus.path, stop: () => bus.stop, time: () => time });
    ctx.onFrame("afterNpcs", (f) => {
      time = f.state.time;
      glue.update(time, f.pos.x, f.pos.z);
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
