import { doneEncounters, loadClaimed, saveClaimed } from "../events/done";
import { seedDay, seedT, type Happening } from "../events/schedule";
import { defineFeature } from "../features/context";
import { CatchNews } from "../huskyrun/share";
import { F } from "../net/protocol";
import { Witness, type Players } from "../net/witness";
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
/** MOOSE_R in npcshare: the others see the moose that is run here while its player is this near */
const SHOWN_R = 140;
/** who goes further than this, or gets into a car, has given up on it */
const STAY_R = 45;
/** somebody who says it was calmed must be this near the spot for it to pay */
const SAY_R = 200;
/** game minutes: who comes to the event later than this may have missed who was near the moose */
const SAW_START = 1;
const HELP_MIN_SECS = 1.5;
/** the news goes on without whoever told it first: the lowest id left takes over after this long, plus a second per id */
const SILENT_SECS = 20;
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

interface Told {
  data: [number, number];
  /** this player calmed it: their id is filled in when the news is sent, since a reconnect may change it */
  led: boolean;
  /** ids mean nothing in another room, and that room may still have its moose */
  room: string;
}

interface Deps {
  herd: MooseHerd;
  spotTangent: (x: number, z: number) => [number, number];
  /** this player's id in the room, 0 when alone */
  self: () => number;
  /** the room last joined, "" when none was */
  room: () => string;
  players: () => Players;
  /** real seconds, running on while the game does not */
  clock: () => number;
  /** `lead` is the id of the friend who calmed it, or 0 when it was this player */
  pay: (eur: number, lead: number) => void;
}

export class RoadMooseGlue {
  private readonly news = new CatchNews();
  /** whoever runs the moose may stand well away from it, so only those out of earshot are doubted */
  private readonly witness = new Witness(SAY_R);
  private told: Told | null = null;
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
    return !!h && !!this.spawned?.active && Math.hypot(px - h.x, pz - h.z) < SHOWN_R;
  }

  update(now: number, dt: number, me: Walker, h: Happening | null, indoors = false): void {
    this.live = h;
    if (this.mine && (!h || now >= h.end - END_SLACK || !this.mine.active)) this.letGo();
    if (!h) return;
    if (this.entered !== h.id) this.enter(h, now);
    this.watch(h);
    if (indoors) {
      // nobody sees it now, so it must not decide anything for the others
      if (this.mine) this.o.herd.retire(this.mine);
      this.mine = null;
      this.calm.clear();
      return;
    }
    if (now >= h.end - END_SLACK) return;
    const ceded = !!this.o.herd.suppress?.(h.x, h.z);
    if (ceded && this.mine?.held) this.swap(this.mine, h);
    let m = this.find(h);
    if (!m && !ceded && this.ended !== h.id && Math.hypot(me.x - h.x, me.z - h.z) < SPAWN_R) m = this.spawn(h);
    if (!m) return;
    const waits = WAITING.has(m.state);
    if (waits || m === this.mine) this.credit(ME, m, me, waits ? dt : 0);
    if (m === this.mine) {
      const { company, companyN } = this.o.herd;
      this.calm.forEach(this.forgetGone);
      for (let i = 0; i < companyN; i++) this.credit(company[i].id, m, company[i], waits ? dt : 0);
    }
    if (waits) return;
    if (m === this.mine) {
      this.mine = null;
      this.decide(h, m.state === "leave");
    } else this.over(h);
  }

  private watch(h: Happening): void {
    // the others stay where they were last seen while the connection is down
    if (!this.o.self()) this.witness.missedSome();
    this.witness.watch(this.o.players(), this.o.clock(), h.x, h.z);
  }

  private enter(h: Happening, now: number): void {
    this.entered = h.id;
    this.witness.start(this.o.clock(), now - h.start < SAW_START);
    this.calm.clear();
    const [id, room, led, ...rest] = loadClaimed(OVER_KEY).split("|");
    if (id === h.id || this.claimed === h.id) this.over(h);
    const data = rest.map(Number);
    if (id === h.id && validRoadMoose("done", data)) this.tell(h, { data, led: led === "me", room });
  }

  private tell(h: Happening, told: Told): void {
    this.told = told;
    this.news.tell(told.data[0], told.data[1], h.end);
    saveClaimed(OVER_KEY, [h.id, told.room, told.led ? "me" : "", ...told.data].join("|"));
  }

  /** What to tell the room now, if anything. */
  outgoing(dt: number, now: number): number[] | null {
    const t = this.told;
    if (!t || !this.o.self() || !t.room || t.room !== this.o.room()) return null;
    const data = this.news.outgoing(dt, now);
    return data && t.led ? [data[0], this.o.self()] : data;
  }

  unsent(): void {
    this.news.unsent();
  }

  private credit(id: number, m: Moose, who: Walker, dt: number): void {
    const d = Math.hypot(who.x - m.x, who.z - m.z);
    if (!who.onFoot || d > STAY_R) this.calm.delete(id);
    else if (who.speed < MOOSE_CALM_SPEED && d < MOOSE_THREAT) this.calm.set(id, (this.calm.get(id) ?? 0) + dt);
  }

  private calmest(): number | null {
    let top: number | null = null,
      most = 0;
    for (const [id, secs] of this.calm)
      if (secs > most) {
        most = secs;
        top = id;
      }
    return top;
  }

  private readonly forgetGone = (_secs: number, id: number): void => {
    if (id !== ME && !this.isOut(id)) this.calm.delete(id);
  };

  private isOut(id: number): boolean {
    const { company, companyN } = this.o.herd;
    for (let i = 0; i < companyN; i++) if (company[i].id === id) return true;
    return false;
  }

  private decide(h: Happening, calmed: boolean): void {
    const top = calmed ? this.calmest() : null;
    const lead = top === null || top === ME ? 0 : top;
    this.over(h);
    this.tell(h, { data: [seedDay(h), lead], led: top === ME, room: this.o.room() });
    if (top !== null) this.settle(h, top === ME, lead);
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
  heard(from: number, day: number, lead: number, near: boolean): void {
    const h = this.live;
    if (!h || seedDay(h) !== day || this.witness.neverNear(from, this.o.clock())) return;
    this.over(h);
    this.letGo();
    if (this.told?.data[0] !== day || this.told.room !== this.o.room()) this.tell(h, { data: [day, lead], led: false, room: this.o.room() });
    this.news.hush(SILENT_SECS + this.o.self());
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
      room: () => room,
      players: () => net.remotes.map,
      clock: () => performance.now() / 1000,
      pay: (eur, lead) =>
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: lead ? HELPER_LINE(nickOf(lead), eur) : MOOSE_LINE(eur), kind: "good" } }),
    });
    let room = "";
    let lastMinute = -1;
    let today: Happening | null = null;
    const prevQ = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== ROADMOOSE_QID) return prevQ?.(id, nick, op, qid, data);
      if (id === net.selfId || !today || !validRoadMoose(op, data)) return;
      const from = net.remotes.map.get(id)?.cur;
      glue.heard(id, data[0], data[1], !!from && Math.hypot(from.x - today.x, from.z - today.z) < SAY_R);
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
      if (net.client.isOnline) room = net.client.room;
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
      glue.update(s.time, f.paused ? 0 : f.dt, me, today && s.time < today.end ? today : null, !!s.interior);
      herd.companyN = 0;
      if (!s.interior && glue.runs(p.x, p.z)) gather();
      const news = glue.outgoing(f.dt, s.time);
      if (news && !net.sendQuest("done", ROADMOOSE_QID, news)) glue.unsent();
    });
    ctx.debug("roadMoose", glue);
    ctx.onDispose(() => {
      net.onQuest = prevQ;
    });
    return glue;
  },
});
