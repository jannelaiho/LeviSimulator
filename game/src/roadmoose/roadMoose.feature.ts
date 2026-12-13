/**
 * The moose on the road (events/schedule.ts: kind "moose"). On some days a moose stands across the village main road
 * for a few hours; the cars queue behind it as they do for any moose on a road. The schedule is a pure function of the
 * day, so every client agrees on when and where without network traffic. The moose is a real moose (npc/moose.ts):
 * only the keeper of the area spawns it (npcshare), everyone else sees the keeper's copy, and it stands until a
 * calm approach makes it lose interest. Whoever is near when that happens is paid once per event, on their own client.
 */
import { doneEncounters } from "../events/done";
import { defineFeature } from "../features/context";
import type { Moose } from "../npc/moose";
import { hash01 } from "../npc/rng";
import { seedT, type Happening } from "../events/schedule";

declare module "../features/context" {
  interface Handles {
    roadMoose: RoadMooseGlue;
  }
}

const CLAIMED_KEY = "levi.roadmoose.claimed";
/** the player must be this close to the spot for the moose to be spawned here, and to be paid when it goes */
const SPAWN_R = 110;
const PAY_R = 45;
/** a moose that has drifted this far from the spot is not the road moose any more */
const SPOT_R = 14;

export const mooseFee = (h: Happening): number => 40 + Math.floor(hash01(seedT(h), 93, 0x6d6f) * 4) * 10;
export const MOOSE_LINE = (eur: number) => `🫎 The moose loses interest and ambles off the road. The queue honks politely. A driver tips you €${eur}.`;

/** States in which the moose is still standing its ground; leaving them calmly is what pays. */
const WAITING = new Set(["stand", "alert", "browse"]);

export class RoadMooseGlue {
  /** the event whose moose has already moved on, so a scared or paid-off moose is not replaced */
  private ended = "";
  private claimed = ((): string => {
    try {
      return localStorage.getItem(CLAIMED_KEY) ?? "";
    } catch {
      return "";
    }
  })();
  private lastState = "";
  private charged = false;

  constructor(
    private o: {
      herd: import("../npc/moose").MooseHerd;
      spotTangent: (x: number, z: number) => [number, number];
    },
  ) {}

  /** the moose standing at the spot: my own, or the keeper's copy */
  private find(h: Happening): Moose | null {
    this.best = null;
    this.bestD = SPOT_R;
    this.look(this.o.herd.list, h);
    this.look(this.o.herd.mirrors, h);
    return this.best;
  }

  private best: Moose | null = null;
  private bestD = SPOT_R;
  /** the moose this client spawned and still holds in place */
  private mine: Moose | null = null;

  private look(list: readonly Moose[], h: Happening): void {
    for (const m of list) {
      if (!m.active || m.calf) continue;
      const d = Math.hypot(m.x - h.x, m.z - h.z);
      if (d < this.bestD) {
        this.bestD = d;
        this.best = m;
      }
    }
  }

  /** Returns the fee when the moose has just been calmly seen off by a player close enough to claim it. */
  update(now: number, px: number, pz: number, h: Happening | null): number {
    // however the event ended (its time ran out, a sleep or a clock jump skipped past it), a moose held here is let go
    if (this.mine && (!h || now >= h.end - 0.2)) {
      if (this.mine.held) this.o.herd.release(this.mine);
      this.mine = null;
    }
    if (!h) {
      this.lastState = "";
      this.charged = false;
      return 0;
    }
    const near = Math.hypot(px - h.x, pz - h.z);
    let m = this.find(h);
    if (!m && near < SPAWN_R && this.ended !== h.id && !this.o.herd.suppress?.(h.x, h.z)) m = this.spawn(h);
    if (now >= h.end - 0.2) return 0;
    if (!m) {
      this.lastState = "";
      return 0;
    }
    if (!WAITING.has(m.state)) {
      this.ended = h.id;
      doneEncounters.add(h.id);
    }
    if (m.state === "charge" || m.state === "kick") this.charged = true;
    let fee = 0;
    if (m.state === "leave" && WAITING.has(this.lastState) && !this.charged && near < PAY_R && this.claimed !== h.id) {
      this.claimed = h.id;
      doneEncounters.add(h.id);
      try {
        localStorage.setItem(CLAIMED_KEY, h.id);
      } catch {}
      fee = mooseFee(h);
    }
    this.lastState = m.state;
    return fee;
  }

  /** Stands a moose crosswise on the road at the spot (once per event on the keeper's client). */
  private spawn(h: Happening): Moose | null {
    const [tx, tz] = this.o.spotTangent(h.x, h.z);
    const m = this.o.herd.spawnAt(h.x, h.z, h.x - tz * 30, h.z + tx * 30, "bull", "stand");
    if (!m) return null;
    m.held = true;
    m.t = 5;
    this.mine = m;
    this.lastState = "stand";
    return m;
  }

  /** Debug, `__levi.roadMoose.test(x, z)`: stands a held moose there at once, as the event would. */
  test(x: number, z: number): Moose | null {
    const m = this.o.herd.spawnAt(x, z, x + 30, z, "bull", "stand");
    if (m) {
      m.held = true;
      m.t = 5;
    }
    return m;
  }
}

export default defineFeature("roadMoose", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const path = events.places.bus.path;
    const out = [0, 0, 0, 0];
    const glue = new RoadMooseGlue({
      herd: ctx.npcs.moose,
      spotTangent: (x, z) => {
        const stop = events.places.bus.stop;
        let bestS = stop,
          bestD = 1e9;
        for (let s = stop - 60; s <= stop + 60; s += 1) {
          path.at(s, out);
          const d = Math.hypot(out[0] - x, out[1] - z);
          if (d < bestD) {
            bestD = d;
            bestS = s;
          }
        }
        path.at(bestS, out);
        return [out[2], out[3]];
      },
    });
    let lastMinute = -1;
    let today: Happening | null = null;
    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state;
      // looked up about once a game minute: it builds the day's list
      const minute = Math.floor(s.time);
      if (minute !== lastMinute) {
        lastMinute = minute;
        today = events.rules.active(s.time, "moose");
      }
      const fee = glue.update(s.time, s.player.x, s.player.z, today && s.time < today.end ? today : null);
      if (fee) ctx.push({ type: "crime", cmd: { a: "gain", amount: fee, text: MOOSE_LINE(fee), kind: "good" } });
    });
    ctx.debug("roadMoose", glue);
    return glue;
  },
});
