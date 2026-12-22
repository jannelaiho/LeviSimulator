import { GAME_KINDS, MAX_DMG, validParty, type GameKind } from "./huntPartyWire";

/** metres from the leader at which a member has wandered off, as the leader's own party has it */
const STAY_R = 150;
/** seconds to wait for the leader's game to answer */
const ANSWER_S = 4;
/** seconds the leader may be missing from the room, and a member may be, before the other gives up on them */
const LEADER_GONE_S = 10;
const MEMBER_GONE_S = 35;
/** seconds a message that could not go out yet is still worth sending */
const KEEP_S = 10;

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
  send: (op: string, data: number[]) => boolean;
  /** where a player of this room is, or null when they are not in it */
  friend: (id: number) => { x: number; z: number } | null;
  /** I have joined hunters that my own game runs */
  leads: () => boolean;
  onIn: (leader: number, drive: boolean) => void;
  onOut: (leader: number, why: PartyEnd) => void;
  /** somebody asks to walk with my party; returns whether its moose is still to come */
  onMember: (id: number, permit: boolean) => boolean;
  onNews: (what: number, x: number, z: number) => void;
  onHit: (from: number, h: Hit) => void;
  onDown: (d: Down) => void;
}

interface Waiting {
  op: string;
  data: number[];
  age: number;
}

const c100 = (v: number): number => Math.round(v * 100);

/** Who hunts with whom: I lead the party of my own hunters, or I am a guest in a friend's. */
export class HuntParty {
  private guest: { leader: number; as: number; permit: boolean; lost: number } | null = null;
  private asking: { leader: number; permit: boolean; t: number } | null = null;
  private readonly members = new Map<number, number>();
  private led = 0;
  private leading = false;
  private readonly out: Waiting[] = [];

  constructor(private readonly o: PartyDeps) {}

  /** the leader whose guest I am, or 0 */
  get leader(): number {
    return this.guest?.leader ?? 0;
  }
  /** the party I am in, by its leader's id, or 0 */
  get id(): number {
    return this.o.leads() ? this.o.self() : this.leader;
  }
  get in(): boolean {
    return this.o.leads() || !!this.guest;
  }
  get size(): number {
    return this.members.size;
  }

  ask(leader: number, permit: boolean): void {
    if (this.asking || this.in || !this.o.self()) return;
    this.asking = { leader, permit, t: 0 };
    this.post("join", [leader, permit ? 1 : 0]);
  }

  quit(): void {
    const g = this.guest;
    this.guest = null;
    if (g) this.post("leave", [g.leader]);
  }

  news(what: number, x: number, z: number): void {
    if (this.members.size) this.post("prog", [what, c100(x), c100(z)]);
  }

  /** I shot a friend's animal. Pellets and quick shots that wait to be sent go as one. */
  shoot(owner: number, h: Hit): void {
    const dmg = Math.max(1, Math.min(MAX_DMG, c100(h.dmg)));
    const kind = GAME_KINDS.indexOf(h.kind);
    for (const w of this.out)
      if (w.op === "pass" && w.data[0] === owner && w.data[1] === h.slot && w.data[2] === kind && w.data[6] === h.party) {
        w.data[3] = Math.min(MAX_DMG, w.data[3] + dmg);
        return;
      }
    this.post("pass", [owner, h.slot, kind, dmg, c100(h.fx), c100(h.fz), h.party]);
  }

  /** An animal of mine is dead: tell whoever shot it, and the party it was shot for. */
  down(d: Down): void {
    const self = this.o.self();
    if (!self || (d.shooter === self && (!d.party || (d.party === self && !this.members.size)))) return;
    this.post("done", [d.shooter, d.party, GAME_KINDS.indexOf(d.kind), c100(d.x), c100(d.z), Math.round(d.kg * 10), d.flags]);
  }

  hear(from: number, op: string, d: readonly unknown[]): void {
    const self = this.o.self();
    if (!self || from === self || !validParty(op, d)) return;
    if (op === "join" && d[0] === self) this.asked(from, d[1] === 1);
    else if (op === "roster" && d[0] === self) this.welcomed(from, d[1] === 1);
    else if (op === "leave") this.heardLeave(from, d[0]);
    else if (op === "prog" && from === this.leader) this.o.onNews(d[0], d[1] / 100, d[2] / 100);
    else if (op === "pass" && d[0] === self)
      this.o.onHit(from, { slot: d[1], kind: GAME_KINDS[d[2]], dmg: d[3] / 100, fx: d[4] / 100, fz: d[5] / 100, party: d[6] });
    else if (op === "done") this.o.onDown({ shooter: d[0], party: d[1], kind: GAME_KINDS[d[2]], x: d[3] / 100, z: d[4] / 100, kg: d[5] / 10, flags: d[6] });
  }

  private asked(from: number, permit: boolean): void {
    if (!this.o.leads()) return this.post("leave", [this.o.self()]);
    const known = this.members.has(from);
    this.members.set(from, 0);
    this.post("roster", [from, !known && this.o.onMember(from, permit) ? 1 : 0]);
  }

  private welcomed(from: number, drive: boolean): void {
    const self = this.o.self();
    const g = this.guest;
    if (this.asking?.leader === from && !this.o.leads()) {
      this.guest = { leader: from, as: self, permit: this.asking.permit, lost: 0 };
      this.asking = null;
      this.o.onIn(from, drive);
    } else if (g?.leader === from) g.lost = 0;
    // the leader came back to the room as somebody else
    else if (g && !this.o.friend(g.leader)) (g.leader = from), (g.lost = 0);
    else this.post("leave", [from]);
  }

  private heardLeave(from: number, leader: number): void {
    if (leader === this.o.self()) this.members.delete(from);
    if (from !== leader) return;
    if (this.asking?.leader === leader) this.asking = null;
    else if (this.guest?.leader === leader) this.guest = null;
    else return;
    this.o.onOut(leader, "over");
  }

  /** `free`: I am outdoors and not in a car. */
  update(dt: number, x: number, z: number, free: boolean): void {
    const self = this.o.self();
    this.lead(self, dt);
    if (this.asking && (this.asking.t += dt) > ANSWER_S) {
      const { leader } = this.asking;
      this.asking = null;
      this.o.onOut(leader, "silent");
    }
    if (this.guest) this.follow(self, dt, x, z, free);
    this.flush(self, dt);
  }

  private lead(self: number, dt: number): void {
    const leads = this.o.leads();
    if (this.leading && !leads) {
      if (this.members.size && self) this.post("leave", [self]);
      this.members.clear();
    }
    this.leading = leads;
    if (!self) return;
    if (this.led !== self) {
      this.led = self;
      for (const id of this.members.keys()) this.post("roster", [id, 0]);
    }
    this.step = dt;
    this.members.forEach(this.missing);
  }

  private step = 0;
  private readonly missing = (lost: number, id: number): void => {
    if (this.o.friend(id)) this.members.set(id, 0);
    else if (lost + this.step > MEMBER_GONE_S) this.members.delete(id);
    else this.members.set(id, lost + this.step);
  };

  private follow(self: number, dt: number, x: number, z: number, free: boolean): void {
    const g = this.guest!;
    const at = self ? this.o.friend(g.leader) : null;
    if (!free || (at && Math.hypot(at.x - x, at.z - z) > STAY_R)) {
      this.quit();
      this.o.onOut(g.leader, "left");
      return;
    }
    if (!self) return;
    if (g.as !== self) {
      g.as = self;
      this.post("join", [g.leader, g.permit ? 1 : 0]);
    }
    g.lost = at ? 0 : g.lost + dt;
    if (g.lost <= LEADER_GONE_S) return;
    this.guest = null;
    this.o.onOut(g.leader, "over");
  }

  private post(op: string, data: number[]): void {
    this.out.push({ op, data, age: 0 });
  }

  private flush(self: number, dt: number): void {
    if (!this.out.length) return;
    if (self) while (this.out.length && this.o.send(this.out[0].op, this.out[0].data)) this.out.shift();
    for (let i = this.out.length - 1; i >= 0; i--) if ((this.out[i].age += dt) > KEEP_S) this.out.splice(i, 1);
  }
}
