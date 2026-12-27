import type { QuestOp } from "../net/protocol";
import { GAME_KINDS, MAX_DMG, validParty, type GameKind } from "./huntPartyWire";

/** metres from the leader at which a member has wandered off, as the leader's own party has it */
const STAY_R = 150;
/** seconds to wait for the leader's game to answer */
const ANSWER_S = 4;
/** seconds between a guest's repeated joins, so that neither side can miss for long that the other is out */
const RENEW_S = 20;
/** seconds without a join, or without an answer to one, that end it */
const QUIET_S = 50;
/** seconds the leader may be missing from the room */
const LEADER_GONE_S = 10;
/** stands for my own id in what I send, for when I am offline and do not have one */
const ME = -1;
/** where that may stand in a message; elsewhere -1 is a number like any other */
const DONE_IDS = [0, 1];
const PASS_IDS = [6];
const NO_IDS: number[] = [];
/** seconds that the news of a kill waits for a connection */
const KEEP_DOWN_S = 30;
/** seconds in which the news of a kill must follow my shot */
const FIRED_S = 15;
/** seconds a message that could not go out yet is still worth sending */
const KEEP_S = 10;
/** seconds in which the party's leader tells the others of my new id; they take no news of a kill before that */
const NEW_ID_S = 2;
/** seconds in which the same dead animal is not shared again: a second player may tell of it as late as their queue keeps it */
const SAME_DOWN_S = 2 * KEEP_DOWN_S;

export type PartyEnd = "left" | "over" | "silent";

export interface Hit {
  slot: number;
  kind: GameKind;
  dmg: number;
  fx: number;
  fz: number;
  party: number;
}

export interface Down {
  shooter: number;
  party: number;
  kind: GameKind;
  x: number;
  z: number;
  kg: number;
  flags: number;
}

export interface PartyDeps {
  /** my id in the room, 0 when offline */
  self: () => number;
  send: (op: QuestOp, data: number[]) => boolean;
  /** where a player of this room is, or null when they are not in it */
  friend: (id: number) => { x: number; z: number } | null;
  nick: (id: number) => string;
  /** I may shoot a moose today */
  permit: () => boolean;
  /** I have joined hunters that my own game runs */
  leads: () => boolean;
  onIn: (leader: number, drive: boolean) => void;
  onOut: (leader: number, why: PartyEnd) => void;
  /** somebody walks with my party, `fresh` when they were not in it; returns whether its moose is still to come */
  onMember: (id: number, permit: boolean, fresh: boolean) => boolean;
  onNews: (what: number, x: number, z: number) => void;
  onHit: (from: number, h: Hit) => void;
  /** a friend's animal is dead: I shot it, or it is my party's */
  onDown: (d: Down, mine: boolean) => void;
}

interface Guest {
  leader: number;
  nick: string;
  /** the id I last asked under, 0 when I have been offline since */
  as: number;
  /** seconds the leader has been missing, since I last asked, and since the leader last answered */
  lost: number;
  asked: number;
  quiet: number;
}

interface Fired {
  owner: number;
  slot: number;
  kind: GameKind;
  party: number;
  age: number;
}

interface Shared {
  kind: GameKind;
  /** centimetres */
  x: number;
  z: number;
  age: number;
}

interface Waiting {
  op: QuestOp;
  data: number[];
  age: number;
}

const c100 = (v: number): number => Math.round(v * 100);

/** Who hunts with whom: I lead the party of my own hunters, or I am a guest in a friend's. */
export class HuntParty {
  private guest: Guest | null = null;
  private asking: { leader: number; t: number } | null = null;
  /** the others in the party I am in, and the seconds since I last heard that they are */
  private readonly mates = new Map<number, number>();
  private led = 0;
  private leading = false;
  private readonly fired: Fired[] = [];
  private readonly shared: Shared[] = [];
  private readonly out: Waiting[] = [];
  /** seconds since I came to the room under this id */
  private known = 0;

  constructor(private readonly o: PartyDeps) {}

  /** the leader whose guest I am, or 0 */
  get leader(): number {
    return this.guest?.leader ?? 0;
  }
  /** the party I am in, by its leader's id (below 0: my own, while I am offline), or 0 */
  get id(): number {
    return this.o.leads() ? this.o.self() || ME : this.leader;
  }
  get in(): boolean {
    return this.o.leads() || !!this.guest;
  }
  /** how many walk with the party I lead */
  get size(): number {
    return this.o.leads() ? this.mates.size : 0;
  }

  ask(leader: number): void {
    if (this.asking || this.in) return;
    if (!this.o.self()) return this.o.onOut(leader, "silent");
    this.asking = { leader, t: 0 };
    this.join(leader);
  }

  quit(): void {
    const g = this.guest;
    this.asking = null;
    if (!g) return;
    this.guest = null;
    this.mates.clear();
    this.post("leave", [g.leader]);
  }

  news(what: number, x: number, z: number): void {
    if (this.size) this.post("prog", [what, c100(x), c100(z)]);
  }

  /** I shot a friend's animal. Pellets and quick shots that wait to be sent go as one. */
  shoot(owner: number, h: Hit): void {
    const dmg = Math.max(1, Math.min(MAX_DMG, c100(h.dmg)));
    const kind = GAME_KINDS.indexOf(h.kind);
    const shot = this.fired.find((f) => f.owner === owner && f.slot === h.slot && f.kind === h.kind && f.party === h.party);
    if (shot) shot.age = 0;
    else this.fired.push({ owner, slot: h.slot, kind: h.kind, party: h.party, age: 0 });
    for (const w of this.out)
      if (w.op === "pass" && w.data[0] === owner && w.data[1] === h.slot && w.data[2] === kind && w.data[6] === h.party) {
        w.data[3] = Math.min(MAX_DMG, w.data[3] + dmg);
        return;
      }
    this.post("pass", [owner, h.slot, kind, dmg, c100(h.fx), c100(h.fz), h.party]);
  }

  /** An animal of mine is dead: tell whoever shot it, and the party it was shot for. */
  down(d: Down): void {
    this.share(d);
    const mine = !d.shooter || d.shooter === this.o.self();
    if (mine && (!d.party || (d.party === this.id && this.o.leads() && !this.size))) return;
    const self = this.o.self();
    const own = (id: number): number => (id && id === self ? ME : id);
    this.post("done", [own(d.shooter) || ME, own(d.party), GAME_KINDS.indexOf(d.kind), c100(d.x), c100(d.z), Math.round(d.kg * 10), d.flags]);
  }

  hear(from: number, op: string, d: readonly unknown[]): void {
    const self = this.o.self();
    if (!self || from === self || !validParty(op, d)) return;
    if (op === "join" && d[0] === self) this.asked(from, d[1] === 1);
    else if (op === "roster" && d[0] === self) this.welcomed(from, d[1] === 1);
    else if (op === "roster" && from === this.leader) this.mates.set(d[0], 0);
    else if (op === "leave") this.heardLeave(from, d[0]);
    else if (op === "prog" && from === this.leader) this.o.onNews(d[0], d[1] / 100, d[2] / 100);
    else if (op === "pass" && d[0] === self)
      this.o.onHit(from, { slot: d[1], kind: GAME_KINDS[d[2]], dmg: d[3] / 100, fx: d[4] / 100, fz: d[5] / 100, party: d[6] });
    else if (op === "done")
      this.heardDown(from, { shooter: d[0], party: d[1], kind: GAME_KINDS[d[2]], x: d[3] / 100, z: d[4] / 100, kg: d[5] / 10, flags: d[6] });
  }

  /** Only my own shot makes a kill mine, whatever its owner says, and only those I hunt with give me a share. */
  private heardDown(from: number, d: Down): void {
    if (d.shooter === this.o.self()) {
      const mine = (f: Fired): boolean => f.owner === from && f.kind === d.kind;
      const shot = this.fired.find((f) => mine(f) && f.party === d.party) ?? this.fired.find(mine);
      if (!shot) return;
      this.fired.splice(this.fired.indexOf(shot), 1);
      const down = { ...d, party: shot.party };
      // the others take a share from one of the party only, and its owner may not be
      if (down.party && down.party === this.id && from !== this.leader && !this.mates.has(from)) this.down(down);
      this.o.onDown(down, true);
    } else if (d.party && d.party === this.id && (from === this.leader || this.mates.has(from)) && this.share(d)) this.o.onDown(d, false);
  }

  /** Whether this dead animal has not been shared yet. */
  private share(d: Down): boolean {
    const x = c100(d.x);
    const z = c100(d.z);
    if (this.shared.some((a) => a.kind === d.kind && a.x === x && a.z === z)) return false;
    this.shared.push({ kind: d.kind, x, z, age: 0 });
    return true;
  }

  private asked(from: number, permit: boolean): void {
    if (!this.o.leads()) return this.post("leave", [this.o.self()]);
    const fresh = !this.mates.has(from);
    this.mates.set(from, 0);
    this.post("roster", [from, this.o.onMember(from, permit, fresh) ? 1 : 0]);
    if (fresh) for (const id of this.mates.keys()) if (id !== from) this.post("roster", [id, 0]);
  }

  private welcomed(from: number, drive: boolean): void {
    const g = this.guest;
    if (this.asking?.leader === from && !this.o.leads()) {
      this.asking = null;
      this.mates.clear();
      this.guest = { leader: from, nick: this.o.nick(from), as: this.o.self(), lost: 0, asked: 0, quiet: 0 };
      this.o.onIn(from, drive);
      return;
    }
    // the leader came back to the room under a new id
    const gone = g && (!this.o.friend(g.leader) || this.o.nick(g.leader) !== g.nick);
    if (gone && g.leader !== from && this.o.nick(from) === g.nick) g.leader = from;
    if (g?.leader === from) (g.lost = g.quiet = 0), (g.nick = this.o.nick(from));
    else this.post("leave", [from]);
  }

  private heardLeave(from: number, leader: number): void {
    if (from !== leader) {
      if (leader === this.id) this.mates.delete(from);
      return;
    }
    if (this.asking?.leader === leader) this.asking = null;
    else if (this.guest?.leader === leader) this.end();
    else return;
    this.o.onOut(leader, "over");
  }

  private end(): void {
    this.guest = null;
    this.mates.clear();
  }

  /** `free`: I am outdoors and not in a car. */
  update(dt: number, x: number, z: number, free: boolean): void {
    const self = this.o.self();
    this.lead(self);
    if (this.asking && (this.asking.t += dt) > ANSWER_S) {
      const { leader } = this.asking;
      this.asking = null;
      this.o.onOut(leader, "silent");
    }
    if (this.guest) this.follow(this.guest, self, dt, x, z, free);
    if (self) {
      this.step = dt;
      this.mates.forEach(this.forget);
    }
    for (let i = this.fired.length - 1; i >= 0; i--) if ((this.fired[i].age += dt) > FIRED_S) this.fired.splice(i, 1);
    for (let i = this.shared.length - 1; i >= 0; i--) if ((this.shared[i].age += dt) > SAME_DOWN_S) this.shared.splice(i, 1);
    this.known += dt;
    this.flush(self, dt);
  }

  private step = 0;
  private readonly forget = (quiet: number, id: number): void => {
    if (quiet + this.step > QUIET_S) this.mates.delete(id);
    else this.mates.set(id, quiet + this.step);
  };

  private lead(self: number): void {
    const leads = this.o.leads();
    if (this.leading !== leads) {
      if (this.leading && this.mates.size && self) this.post("leave", [self]);
      this.mates.clear();
      this.leading = leads;
    }
    if (!self || this.led === self) return;
    this.led = self;
    this.known = 0;
    if (leads) for (const id of this.mates.keys()) this.out.unshift({ op: "roster", data: [id, 0], age: 0 });
  }

  private follow(g: Guest, self: number, dt: number, x: number, z: number, free: boolean): void {
    const at = self ? this.o.friend(g.leader) : null;
    if (!free || (at && Math.hypot(at.x - x, at.z - z) > STAY_R)) {
      this.quit();
      this.o.onOut(g.leader, "left");
      return;
    }
    if (!self) {
      if (g.as) g.as = g.lost = 0;
      if ((g.lost += dt) <= QUIET_S) return;
      this.quit();
      this.o.onOut(g.leader, "over");
      return;
    }
    g.asked += dt;
    g.quiet += dt;
    g.lost = at ? 0 : g.lost + dt;
    if (g.as !== self) g.quiet = g.lost = 0;
    if (g.as !== self || g.asked > RENEW_S) {
      g.as = self;
      g.asked = 0;
      this.out.unshift({ op: "join", data: [g.leader, this.o.permit() ? 1 : 0], age: 0 });
    }
    if (g.lost <= LEADER_GONE_S && g.quiet <= QUIET_S) return;
    this.quit();
    this.o.onOut(g.leader, "over");
  }

  private join(leader: number): void {
    this.post("join", [leader, this.o.permit() ? 1 : 0]);
  }

  private post(op: QuestOp, data: number[]): void {
    this.out.push({ op, data, age: 0 });
  }

  private flush(self: number, dt: number): void {
    if (!this.out.length) return;
    const held = this.known < NEW_ID_S;
    if (self)
      for (let i = 0; i < this.out.length; ) {
        const { op, data } = this.out[i];
        if (held && op === "done") {
          i++;
          continue;
        }
        if (held && op === "leave" && i > 0) break;
        let mine = 0;
        for (const at of op === "done" ? DONE_IDS : op === "pass" ? PASS_IDS : NO_IDS) if (data[at] === ME) (data[at] = self), (mine |= 1 << at);
        if (!this.o.send(op, data)) {
          for (let at = 0; mine >> at; at++) if ((mine >> at) & 1) data[at] = ME;
          break;
        }
        this.out.splice(i, 1);
      }
    for (let i = this.out.length - 1; i >= 0; i--) {
      const w = this.out[i];
      if (held && w.op === "done") continue;
      if ((w.age += dt) > (w.op === "done" ? KEEP_DOWN_S : KEEP_S)) this.out.splice(i, 1);
    }
  }
}
