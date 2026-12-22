import { doneEncounters, loadClaimed, saveClaimed } from "../events/done";
import { seedDay, seedT, type Happening } from "../events/schedule";
import { defineFeature } from "../features/context";
import { CatchNews } from "../huskyrun/share";
import { F } from "../net/protocol";
import { MOOSE_CALM_SPEED, MOOSE_THREAT, type Moose, type MooseHerd } from "../npc/moose";
import { hash01 } from "../npc/rng";
import { ROADMOOSE_QID, validRoadMoose } from "./proto";

declare module "../features/context" {
  interface Handles {
    roadMoose: RoadMooseGlue;
  }
}

const CLAIMED_KEY = "levi.roadmoose.claimed";
const OVER_KEY = "levi.roadmoose.over";
/** the player must be this close to the spot for the moose to be spawned here */
const SPAWN_R = 110;
const SPOT_R = 14;
/** the moose here is the one the others see only while its player is this near; under MOOSE_R in npcshare */
const SHOWN_R = 130;
/** somebody who says it was calmed must be this near the spot for it to pay */
const SAY_R = 200;
const HELP_MIN_SECS = 1.5;
const END_SLACK = 0.2;
const ME = -1;

export const mooseFee = (h: Happening): number => 40 + Math.floor(hash01(seedT(h), 93, 0x6d6f) * 4) * 10;
export const helperFee = (h: Happening): number => Math.round(mooseFee(h) / 10) * 5;
export const MOOSE_LINE = (eur: number) => `🫎 The moose loses interest and ambles off the road. The queue honks politely. A driver tips you €${eur}.`;
export const HELPER_LINE = (nick: string, eur: number) => `🫎 ${nick} bores the moose off the road. A driver saw you helping and tips you €${eur}.`;

const WAITING = new Set(["stand", "alert", "browse"]);

export interface Walker {
  x: number;
  z: number;
  speed: number;
  onFoot: boolean;
}

interface Deps {
  herd: MooseHerd;
  spotTangent: (x: number, z: number) => [number, number];
  /** this player's id in the room, 0 when alone */
  self: () => number;
  present: (id: number) => boolean;
  /** `lead` is the id of the friend who calmed it, or 0 when it was this player */
  pay: (eur: number, lead: number) => void;
}

export class RoadMooseGlue {
  readonly news = new CatchNews();
  private live: Happening | null = null;
  private entered = "";
  /** the event whose moose has already moved on, so a scared or paid-off moose is not replaced */
  private ended = "";
  private claimed = loadClaimed(CLAIMED_KEY);
  /** the moose spawned here, until it has moved on */
  private mine: Moose | null = null;
  private spawned: Moose | null = null;
  private best: Moose | null = null;
  private bestD = SPOT_R;
  /** seconds each player has spent near the waiting moose without rushing it */
  private readonly calm = new Map<number, number>();

  constructor(private o: Deps) {}

  private find(h: Happening): Moose | null {
    this.best = null;
    this.bestD = SPOT_R;
    this.look(this.o.herd.list, h);
    this.look(this.o.herd.mirrors, h);
    return this.best;
  }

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

  /** Whether the moose the others see is the one that is run here. */
  runs(px: number, pz: number): boolean {
    const h = this.live;
    return !!h && !!this.spawned?.active && Math.hypot(px - h.x, pz - h.z) < SHOWN_R && !this.o.herd.suppress?.(h.x, h.z);
  }

  update(now: number, dt: number, me: Walker, h: Happening | null): void {
    this.live = h;
    if (this.mine && (!h || now >= h.end - END_SLACK || !this.mine.active)) this.letGo();
    if (!h) return;
    if (this.entered !== h.id) this.enter(h);
    if (now >= h.end - END_SLACK) return;
    const ceded = !!this.o.herd.suppress?.(h.x, h.z);
    if (ceded && this.mine?.held) this.swap(this.mine, h);
    let m = this.find(h);
    if (!m && !ceded && this.ended !== h.id && Math.hypot(me.x - h.x, me.z - h.z) < SPAWN_R) m = this.spawn(h);
    if (!m) return;
    if (WAITING.has(m.state)) {
      this.credit(ME, m, me, dt);
      if (m === this.mine) {
        const { company, companyN } = this.o.herd;
        for (let i = 0; i < companyN; i++) this.credit(company[i].id, m, company[i], dt);
      }
    } else if (m === this.mine) {
      this.mine = null;
      this.decide(h, m.state === "leave");
    } else this.over(h);
  }

  private enter(h: Happening): void {
    this.entered = h.id;
    this.calm.clear();
    const [id, ...told] = loadClaimed(OVER_KEY).split("|");
    if (id === h.id || this.claimed === h.id) this.over(h);
    const data = told.map(Number);
    if (id === h.id && validRoadMoose("done", data)) this.news.tell(data, h.end);
  }

  private credit(id: number, m: Moose, who: Walker, dt: number): void {
    if (!who.onFoot || who.speed >= MOOSE_CALM_SPEED || Math.hypot(who.x - m.x, who.z - m.z) >= MOOSE_THREAT) return;
    this.calm.set(id, (this.calm.get(id) ?? 0) + dt);
  }

  private calmest(): number | null {
    let top: number | null = null,
      most = 0;
    for (const [id, secs] of this.calm)
      if (secs > most && (id === ME || this.o.present(id))) {
        most = secs;
        top = id;
      }
    return top;
  }

  private decide(h: Happening, calmed: boolean): void {
    const top = calmed ? this.calmest() : null;
    const data = [seedDay(h), top === ME ? this.o.self() : (top ?? 0)];
    this.over(h);
    this.news.tell(data, h.end);
    saveClaimed(OVER_KEY, [h.id, ...data].join("|"));
    if (top !== null) this.settle(h, top === ME, data[1]);
  }

  private over(h: Happening): void {
    this.ended = h.id;
    doneEncounters.add(h.id);
  }

  private settle(h: Happening, lead: boolean, id: number): void {
    const secs = this.calm.get(ME) ?? 0;
    if (this.claimed === h.id || secs <= 0 || (!lead && secs < HELP_MIN_SECS)) return;
    this.claimed = h.id;
    saveClaimed(CLAIMED_KEY, h.id);
    this.o.pay(lead ? mooseFee(h) : helperFee(h), lead ? 0 : id);
  }

  /** Another player's moose has gone. `near`: they are by the spot, so their word is good for the pay too. */
  heard(day: number, lead: number, near: boolean): void {
    const h = this.live;
    if (!h || seedDay(h) !== day) return;
    if (this.ended !== h.id) {
      this.over(h);
      saveClaimed(OVER_KEY, h.id);
    }
    this.letGo();
    if (near && lead) this.settle(h, lead === this.o.self(), lead);
  }

  private letGo(): void {
    if (this.mine?.active && this.mine.held) this.o.herd.release(this.mine);
    this.mine = null;
  }

  /** Two players came with a moose each: the one who does not keep the area gives theirs up for the copy. */
  private swap(m: Moose, h: Happening): void {
    this.best = null;
    this.bestD = SPOT_R;
    this.look(this.o.herd.mirrors, h);
    if (!this.best) return;
    this.o.herd.retire(m);
    this.mine = null;
  }

  private spawn(h: Happening): Moose | null {
    const [tx, tz] = this.o.spotTangent(h.x, h.z);
    const m = this.stand(h.x, h.z, h.x - tz * 30, h.z + tx * 30);
    if (!m) return null;
    m.antlers = Math.floor(hash01(seedDay(h), 94, 0x6d6f) * 3);
    this.o.herd.resize(m, 0.95 + hash01(seedDay(h), 95, 0x6d6f) * 0.2);
    this.mine = this.spawned = m;
    return m;
  }

  private stand(x: number, z: number, tx: number, tz: number): Moose | null {
    const m = this.o.herd.spawnAt(x, z, tx, tz, "bull", "stand");
    if (!m) return null;
    m.held = m.crowd = true;
    m.t = 5;
    return m;
  }

  test(x: number, z: number): Moose | null {
    return this.stand(x, z, x + 30, z);
  }
}

export default defineFeature("roadMoose", {
  after: ["events", "net", "quests"],
  mount(ctx) {
    const events = ctx.get("events");
    const net = ctx.get("net");
    const herd = ctx.npcs.moose;
    const path = events.places.bus.path;
    const out = [0, 0, 0, 0];
    const nickOf = (id: number): string => net.remotes.map.get(id)?.nick ?? "A friend";
    const glue = new RoadMooseGlue({
      herd,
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
      self: () => (net.client.isOnline ? net.selfId : 0),
      present: (id) => net.remotes.map.has(id),
      pay: (eur, lead) =>
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: lead ? HELPER_LINE(nickOf(lead), eur) : MOOSE_LINE(eur), kind: "good" } }),
    });
    let lastMinute = -1;
    let today: Happening | null = null;
    const prevQ = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== ROADMOOSE_QID) return prevQ?.(id, nick, op, qid, data);
      if (id === net.selfId || !today || !validRoadMoose(op, data)) return;
      const from = net.remotes.map.get(id)?.cur;
      glue.heard(data[0], data[1], !!from && Math.hypot(from.x - today.x, from.z - today.z) < SAY_R);
    };
    const gather = (): void => {
      const list = net.remotes.list;
      for (let i = 0; i < list.length; i++) {
        const r = list[i],
          c = r.cur;
        if (c && !c.interior && (c.mode === "walk" || c.mode === "ski")) herd.meet(r.id, c.x, c.z, c.yaw, c.speed, (c.flags & F.down) !== 0);
      }
    };
    const me: Walker = { x: 0, z: 0, speed: 0, onFoot: false };
    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state,
        p = s.player;
      // looked up about once a game minute: it builds the day's list
      const minute = Math.floor(s.time);
      if (minute !== lastMinute) {
        lastMinute = minute;
        today = events.rules.active(s.time, "moose");
      }
      me.x = p.x;
      me.z = p.z;
      me.speed = Math.hypot(p.vx, p.vz);
      me.onFoot = !s.interior && !s.blackout && (p.mode === "walk" || p.mode === "ski");
      glue.update(s.time, f.paused ? 0 : f.dt, me, today && s.time < today.end ? today : null);
      herd.companyN = 0;
      if (!s.interior && glue.runs(p.x, p.z)) gather();
      const news = glue.news.outgoing(f.dt, s.time);
      if (news && !net.sendQuest("done", ROADMOOSE_QID, news)) glue.news.unsent();
    });
    ctx.debug("roadMoose", glue);
    ctx.onDispose(() => {
      net.onQuest = prevQ;
    });
    return glue;
  },
});
