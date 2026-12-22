import { F } from "../net/protocol";
import type { ListenQuest } from "../net/questListeners";
import type { SimState } from "../sim";
import { GIVERS, QUEST_BY_ID, QUESTS, type QCtx, type QuestDef, type Target } from "./defs";
import { SKIS_KEY } from "../sim/keyNames";

export interface CoopNet {
  selfId: number;
  readonly remotes: {
    readonly map: Map<number, { nick: string; cur: { x: number; z: number; interior: string; mode: string; flags: number; veh: number; vcol: number } | null }>;
  };
  readonly client: { readonly isOnline: boolean };
  readonly chat: { line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string): void };
  sendQuest?(op: string, qid: string, data: (number | string)[]): boolean;
  readonly listenQuest: ListenQuest;
}

export interface Group {
  key: string;
  qid: string;
  def: QuestDef;
  host: number;
  members: number[];
  nicks: Map<number, string>;
  holder: number;
  holderGuessed: boolean;
  passes: number;
  legs: Map<number, number>;
  myLeg: number;
  marks: Map<number, { venue: string; t: number }>;
  prog: Map<number, number>;
  myProg: number;
  progT: number;
  congaBreak: number;
  warnT: number;
  warned: boolean;
  rosterT: number;
  rosterAt: number;
  leaderAt: number;
  seen: number;
  started: boolean;
  doneSent: boolean;
  doneT: number;
  away: Map<number, number>;
  rejoinT: number;
  joinedAt: Map<number, number>;
  backAt: number;
  newT: number;
}

interface MemberState {
  x: number;
  z: number;
  mode: string;
  interior: string;
  butt: boolean;
  driving: boolean;
  rideDriver: number;
}

export interface CoopHooks {
  toast(text: string, kind?: "info" | "good" | "bad" | "drunk"): void;
  reward(def: QuestDef, extra: string, bonus: number, members: number): void;
}

const now = () => performance.now() / 1000;

type CoopDef = QuestDef & { coop: NonNullable<QuestDef["coop"]> };
interface Finished {
  host: number;
  qid: string;
  members: number[];
  nicks: Map<number, string>;
  winner: number;
  t: number;
}
interface Recv {
  id: number;
  nick: string;
  qid: string;
  def: CoopDef;
  host: number;
  key: string;
  data: unknown[];
}
const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const PASS_R = 6;
const RELAY_LEG = 100;
const BUTT_GOAL = 150;
const BUTT_NEAR = 50;
const CONGA_GOAL = 150;
const CONGA_GAP = 9.5;
const CONGA_GRACE = 6;
const PHOTO_R = 35;
const CARPOOL_R = 60;
/** the others see a player where they were a moment ago */
const PLACE_SLACK = 60;
const ROUND_S = 120;
const AWAY_GRACE = 45;
const REJOIN_MAX = 40;
const TOMB_S = 60;
const JOIN_FRESH = 5;
/** in a join, with the seconds since the player asked at the giver, so nobody takes them for a friend who went missing before; a text, because older versions read any number as a return */
const NEWCOMER = "new:";
const NEWCOMER_SLACK = 2;
const LEAVE_REPEAT = 2;
const FINISHED_S = 60;
const REJOIN_ANSWER = 8;
const LEADER_SILENT = 35;
const ROSTER_GAP = 1;
const ROSTER_MAX = 7; // the host and these fit the 8 values validQuest allows
const LEGS_PER_TEXT = 3;
const SAVE_KEY = "levisim.coop";

// a member whose number in the room went to somebody else is kept under the negative number until they return
const lead = (members: number[]) => Math.min(...(members.some((m) => m > 0) ? members.filter((m) => m > 0) : members));

const groupMax = (def: QuestDef) => Math.min(def.coop?.max ?? ROSTER_MAX, ROSTER_MAX);

interface SavedGroup {
  at: number;
  self: number;
  host: number;
  qid: string;
  members: number[];
  nicks: [number, string][];
  holder: number;
  passes: number;
  legs: [number, number][];
  myLeg: number;
  marks: [number, { venue: string; t: number }][];
  prog: [number, number][];
  myProg: number;
  started: boolean;
  newFor?: number;
  joined?: [number, number][];
}

function readSaved(): SavedGroup | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? "null") as SavedGroup | null;
    return v && QUEST_BY_ID.get(v.qid)?.coop && Array.isArray(v.members) && v.members.includes(v.self) && v.members.includes(v.host) ? v : null;
  } catch {
    return null;
  }
}

function writeSaved(v: SavedGroup | null): void {
  try {
    if (v) sessionStorage.setItem(SAVE_KEY, JSON.stringify(v));
    else sessionStorage.removeItem(SAVE_KEY);
  } catch {}
}

export class Coop {
  readonly groups = new Map<string, Group>();
  private s: SimState | null = null;
  private places: QCtx["places"] | null = null;
  private tombs = new Map<string, number>();
  private lastSelf = 0;
  private offSince = 0;
  private offToasted = false;
  private pending: { op: string; qid: string; t: number } | null = null;
  private known = new Set<number>();
  private reloaded = false;
  private dropped: { self: number; host: number; qid: string } | null = null;
  private finished: Finished[] = [];
  private leftAt = -99;
  private saveT = 0;
  private hasSave = false;

  constructor(
    private net: CoopNet | null,
    private h: CoopHooks,
  ) {
    if (net) for (const q of QUESTS) if (q.coop) net.listenQuest(q.id, (id, nick, op, data) => this.receive(id, nick, op, q.id, data));
    if (net) this.restore();
  }

  private restore(): void {
    const v = readSaved();
    if (!v) return;
    try {
      this.restoreFrom(v);
    } catch {
      this.groups.clear();
      writeSaved(null);
    }
  }

  private restoreFrom(v: SavedGroup): void {
    const t = now();
    const ago = Math.max(0, (Date.now() - v.at) / 1000);
    const g = this.newGroup(QUEST_BY_ID.get(v.qid)!, v.host);
    g.members = [...v.members];
    g.nicks = new Map(v.nicks);
    g.holder = v.holder;
    g.passes = v.passes;
    g.legs = new Map(v.legs);
    g.myLeg = v.myLeg;
    g.marks = new Map(v.marks.map(([id, m]) => [id, { venue: m.venue, t: t - ago - m.t }]));
    g.prog = new Map(v.prog);
    g.myProg = v.myProg;
    g.started = v.started;
    g.newT = t - ago - (v.newFor ?? AWAY_GRACE);
    g.joinedAt = new Map(v.joined?.map(([id, age]) => [id, t - ago - age]));
    this.lastSelf = v.self;
    this.offSince = t - ago;
    this.offToasted = true;
    this.reloaded = true;
    this.hasSave = true;
  }

  private save(t: number): void {
    const g = this.mine();
    if (!g) {
      if (this.hasSave) writeSaved(null);
      this.hasSave = false;
      return;
    }
    if (t - this.saveT < 1) return;
    this.saveT = t;
    this.hasSave = true;
    writeSaved({
      at: Date.now(),
      self: this.self,
      host: g.host,
      qid: g.qid,
      members: g.members,
      nicks: [...g.nicks],
      holder: g.holder,
      passes: g.passes,
      legs: [...g.legs],
      myLeg: g.myLeg,
      marks: [...g.marks].map(([id, m]) => [id, { venue: m.venue, t: t - m.t }]),
      prog: [...g.prog],
      myProg: g.myProg,
      started: g.started,
      newFor: Math.min(AWAY_GRACE, t - g.newT),
      joined: [...g.joinedAt].map(([id, at]) => [id, t - at]),
    });
  }

  get online(): boolean {
    return !!this.net?.client.isOnline && !!this.net.sendQuest;
  }
  get self(): number {
    return this.net?.selfId || this.lastSelf;
  }

  mine(): Group | null {
    const self = this.self;
    if (!self) return null;
    for (const g of this.groups.values()) if (g.members.includes(self)) return g;
    return null;
  }

  joinable(giver: string): Group[] {
    const out: Group[] = [];
    for (const g of this.groups.values()) if (g.def.giver === giver && !g.members.includes(this.self) && g.members.length < groupMax(g.def)) out.push(g);
    return out;
  }

  private send(op: string, qid: string, data: (number | string)[]): boolean {
    if (!this.online) return false;
    return this.net!.sendQuest!(op, qid, data);
  }

  start(def: QuestDef): boolean {
    if (!this.online || this.mine()) return false;
    this.dropped = null;
    const ok = this.send("open", def.id, [this.self]);
    if (ok) this.pending = { op: "open", qid: def.id, t: now() };
    else this.h.toast("Couldn't reach the server. Try again in a moment.", "bad");
    return ok;
  }
  join(g: Group): boolean {
    if (this.mine()) return false;
    this.dropped = null;
    const ok = this.send("join", g.qid, [g.host, `${NEWCOMER}0`]);
    if (ok) g.newT = now();
    if (ok) this.pending = { op: "join", qid: g.qid, t: now() };
    else this.h.toast("Couldn't reach the server. Try again in a moment.", "bad");
    return ok;
  }
  leave(): void {
    const g = this.mine();
    if (!g) return;
    const self = this.self;
    this.dropped = { self, host: g.host, qid: g.qid };
    this.flushLeave(this.net?.selfId ?? 0);
    writeSaved(null);
    this.leftAt = now();
    g.members = g.members.filter((m) => m !== self);
    g.joinedAt.delete(self);
    g.rejoinT = 0;
    g.doneSent = false;
    if (!g.members.length) this.bury(g, 5);
    else {
      g.seen = now();
      if (g.host === self) this.rekey(g, lead(g.members));
      if (g.holder === self) g.holder = g.host;
    }
    this.h.toast(`You left '${g.def.title}'.`, "info");
  }

  private flushLeave(id: number): void {
    const d = this.dropped;
    if (d && id && (d.self !== id || this.send("leave", d.qid, [d.host]))) this.dropped = null;
  }

  private bury(g: Group, s = TOMB_S): void {
    this.groups.delete(g.key);
    this.tombs.set(g.key, now() + s);
  }

  private nick(id: number): string {
    if (id === this.self) return "you";
    return this.net?.remotes.map.get(id)?.nick ?? `player ${id}`;
  }
  private name(g: Group, id: number): string {
    if (id === this.self) return "you";
    return this.net?.remotes.map.get(id)?.nick ?? g.nicks.get(id) ?? `player ${id}`;
  }

  private rekey(g: Group, host: number): void {
    if (g.host === host) return;
    const old = g.host;
    this.groups.delete(g.key);
    g.host = host;
    g.key = `${host}:${g.qid}`;
    this.groups.set(g.key, g);
    if (g.qid === "conga" && host === this.self) g.myProg = Math.max(g.myProg, g.prog.get(old) ?? 0);
  }

  private swapId(g: Group, oldId: number, id: number): void {
    g.members = g.members.map((m) => (m === oldId ? id : m)).filter((m, i, a) => a.indexOf(m) === i);
    if (!g.members.includes(id)) g.members.push(id);
    if (g.holder === oldId) g.holder = id;
    for (const map of [g.legs, g.prog, g.marks, g.nicks, g.joinedAt] as Map<number, unknown>[]) {
      if (map.has(oldId)) {
        map.set(id, map.get(oldId));
        map.delete(oldId);
      }
    }
    g.away.delete(oldId);
    g.away.delete(id);
    if (g.host === oldId) this.rekey(g, id);
  }

  private resolve(host: number, qid: string, sender: number, nick: string, alt: number): Group | undefined {
    const g = this.groups.get(`${host}:${qid}`);
    if (g) return g;
    for (const o of this.groups.values())
      if (o.qid === qid && (o.members.includes(sender) || o.members.includes(host) || (alt > 0 && o.members.includes(alt)))) return o;
    for (const o of this.groups.values()) if (o.qid === qid && o.members.some((m) => m !== this.self && o.nicks.get(m) === nick)) return o;
    return undefined;
  }

  private receive(id: number, nick: string, op: string, qid: string, data: unknown[]): void {
    const def = QUEST_BY_ID.get(qid);
    if (!def?.coop) return;
    if (this.online && (this.reloaded || this.offSince || this.net?.selfId !== this.lastSelf)) this.connection(now());
    const host = Number(data[0]);
    if (!Number.isFinite(host)) return;
    const key = `${host}:${qid}`;
    const self = this.self;
    if (id === self && this.pending && this.pending.op === op && this.pending.qid === qid) this.pending = null;
    if (op === "join" && id !== self && typeof data[1] === "number" && this.answerFinished(id, nick, qid, data[1])) return;
    if (id !== self && host === self && (op === "join" || op === "prog") && this.mine()?.qid !== qid) this.sayLeft(qid, host);
    if (op !== "open" && (this.tombs.get(key) ?? 0) > now() && !this.groups.has(key)) return;
    const g = op === "open" ? this.groups.get(key) : this.resolve(host, qid, id, nick, op === "join" && typeof data[1] === "number" ? data[1] : 0);
    if (g) {
      g.seen = now();
      if (g.members.includes(id) && g.away.has(id) && !this.same(g, id, nick)) this.vacate(g, id);
      if (op !== "join") g.nicks.set(id, nick);
      if (g.rejoinT && op !== "done" && id !== self && g.members.includes(id)) g.rejoinT = 0;
    }
    const c: Recv = { id, nick, qid, def: def as CoopDef, host, key, data };
    switch (op) {
      case "open":
        this.recvOpen(c, g);
        return;
      case "roster":
        this.recvRoster(c, g);
        return;
      case "join":
        if (g) this.recvJoin(c, g);
        return;
      case "leave":
        if (g) this.recvLeave(c, g);
        return;
      case "done":
        if (g && (g.host === host || g.rejoinT) && this.believesDone(g, id)) this.recvDone(c, g);
        return;
      case "pass":
        if (g?.members.includes(id)) this.recvPass(c, g);
        return;
      case "mark":
        if (g?.members.includes(id)) this.recvMark(c, g);
        return;
      case "prog":
        if (g?.members.includes(id)) this.recvProg(c, g);
        return;
    }
  }

  private newGroup(def: QuestDef, host: number): Group {
    const ng: Group = {
      key: `${host}:${def.id}`,
      qid: def.id,
      def,
      host,
      members: [host],
      nicks: new Map(),
      holder: host,
      holderGuessed: false,
      passes: 0,
      legs: new Map(),
      myLeg: 0,
      marks: new Map(),
      prog: new Map(),
      myProg: 0,
      progT: 0,
      congaBreak: 0,
      warnT: 0,
      warned: false,
      rosterT: 0,
      newT: -99,
      rosterAt: -99,
      leaderAt: now(),
      seen: now(),
      started: false,
      doneSent: false,
      doneT: 0,
      away: new Map(),
      rejoinT: 0,
      joinedAt: new Map(),
      backAt: -99,
    };
    this.groups.set(ng.key, ng);
    return ng;
  }

  private same(g: Group, id: number, nick: string | undefined): boolean {
    const known = g.nicks.get(id);
    return known === undefined || known === nick;
  }

  private present(g: Group, id: number): boolean {
    const r = this.net?.remotes.map.get(id);
    return !!r && this.same(g, id, r.nick);
  }

  private vacate(g: Group, id: number): void {
    const t = g.away.get(id) ?? now();
    let free = -id;
    while (g.members.includes(free)) free -= 1000;
    this.swapId(g, id, free);
    g.away.set(free, t);
  }

  private sayLeft(qid: string, host: number): void {
    if (now() - this.leftAt <= LEAVE_REPEAT) return;
    this.leftAt = now();
    this.send("leave", qid, [host]);
  }

  private answerFinished(id: number, nick: string, qid: string, oldId: number): boolean {
    const t = now();
    this.finished = this.finished.filter((f) => t - f.t < FINISHED_S);
    const f = this.finished.find((q) => q.qid === qid && q.members.includes(oldId) && (q.nicks.get(oldId) ?? nick) === nick);
    if (!f || this.groups.has(`${f.host}:${qid}`)) return false;
    for (const g of this.groups.values()) if (g.qid === qid && (g.members.includes(oldId) || g.members.some((m) => g.nicks.get(m) === nick))) return false;
    const remotes = this.net!.remotes.map;
    const first = Math.min(...f.members.filter((m) => m !== oldId && m !== id && (m === this.self || remotes.has(m))));
    if (first === this.self) this.send("done", qid, f.winner > 0 ? [f.host, f.winner === oldId ? id : f.winner] : [f.host]);
    return true;
  }

  private recvOpen(c: Recv, g: Group | undefined): void {
    const { id, nick, def, host, key } = c;
    const self = this.self;
    if (id !== host) return;
    this.tombs.delete(key);
    if (g) this.groups.delete(key);
    this.newGroup(def, host).nicks.set(id, nick);
    const gv = GIVERS[def.giver];
    if (id === self) this.h.toast(`👥 You started '${def.title}'. Waiting for ${def.coop.min - 1} more: friends join by pressing E at ${gv.name}.`, "good");
    else this.net?.chat.line("sys", `👥 ${nick} started '${def.title}' (co-op, ${def.coop.min}+ players). Press E at ${gv.label} to join!`);
    return;
  }

  private recvRoster(c: Recv, g: Group | undefined): void {
    const { id, def, host, data } = c;
    const self = this.self;
    if (id !== host || id === self) return;
    let list = data.slice(1).filter((v): v is number => typeof v === "number");
    if (!list.includes(host)) return;
    if (list.includes(self) && !g?.members.includes(self)) {
      this.sayLeft(c.qid, host);
      list = list.filter((m) => m !== self);
    }
    if (g?.host === self && id > self && list.includes(self)) {
      this.sendRoster(g);
      return;
    }
    let grp = g;
    if (!grp) grp = this.newGroup(def, host);
    else if (grp.host !== host) this.rekey(grp, host);
    g = grp;
    g.leaderAt = now();
    const wasIn = g.members.includes(self);
    // members whose join is newer than this roster (it crossed their join on the wire) stay in
    const tn = now();
    const keep = g.members.filter(
      (m) =>
        !list.includes(m) &&
        (tn - (g.joinedAt.get(m) ?? -99) < JOIN_FRESH ||
          (m === self && g.rejoinT > 0) ||
          (m < 0 && !list.some((q) => q !== self && this.nick(q) === g.nicks.get(m)))),
    );
    g.members = [...list, ...keep];
    for (const m of g.away.keys()) if (!g.members.includes(m)) g.away.delete(m);
    if (wasIn && !g.members.includes(self)) {
      this.bury(g, 5);
      const full = list.length >= groupMax(def);
      this.h.toast(full ? this.fullText(def) : `👥 You're no longer in '${def.title}'. Talk to ${GIVERS[def.giver].name} to join again.`, "bad");
      return;
    }
    if (list.includes(self)) g.rejoinT = 0;
    this.checkStart(g);
    return;
  }

  private fullText(def: QuestDef): string {
    return `👥 '${def.title}' is full (${groupMax(def)} max). Ask the group to finish first, or start your own.`;
  }

  private recvJoin(c: Recv, g: Group): void {
    const { id, nick, def, host, data } = c;
    const self = this.self;
    const returning = typeof data[1] === "number";
    if (id !== self && returning && data[1] !== id && g.members.includes(id) && !this.same(g, id, nick)) this.vacate(g, id);
    const before = id === self ? 0 : this.formerId(g, id, nick, data[1]);
    if (before) this.swapId(g, before, id);
    if (id !== self || !g.rejoinT) g.nicks.set(id, nick);
    if (before && g.members.includes(self)) this.h.toast(`📡 ${nick} is back in '${def.title}'.`, "good");
    const max = groupMax(def);
    const was = g.members.includes(id);
    if (!was && g.members.length >= max) {
      if (g.host === self) this.sendRoster(g);
      if (id === self) this.h.toast(this.fullText(def), "bad");
      return;
    }
    if (!was) g.members.push(id);
    g.joinedAt.set(id, now());
    g.away.delete(id);
    if (!was && g.members.includes(self))
      this.h.toast(
        id === self
          ? `👥 You joined ${this.name(g, g.host)}'s '${def.title}' (${g.members.length}/${def.coop.min}+).`
          : `👥 ${nick} joined '${def.title}' (${g.members.length}/${def.coop.min}+).`,
        "good",
      );
    if (id !== self && g.members.includes(self)) this.answerJoin(host, g, returning);
    else if (g.host === self && !g.rejoinT) this.sendRoster(g);
    this.checkStart(g);
    return;
  }

  private formerId(g: Group, id: number, nick: string, told: unknown): number {
    if (g.members.includes(id)) return 0;
    const byNick = g.members.find((m) => m !== this.self && g.nicks.get(m) === nick && !this.present(g, m));
    if (byNick) return byNick;
    const oldId = Number(told) || 0;
    if (!oldId && g.members.includes(-id) && !this.joinedAfter(g, -id, told) && now() - g.backAt < JOIN_FRESH) return -id;
    return oldId && oldId !== this.self && g.members.includes(oldId) && this.same(g, oldId, nick) ? oldId : 0;
  }

  private plainJoin(g: Group): (number | string)[] {
    const age = Math.floor(now() - g.newT);
    return age < AWAY_GRACE ? [g.host, `${NEWCOMER}${age}`] : [g.host];
  }

  private joinedAfter(g: Group, missing: number, told: unknown): boolean {
    if (typeof told !== "string" || !told.startsWith(NEWCOMER)) return false;
    return Number(told.slice(NEWCOMER.length)) < now() - (g.joinedAt.get(missing) ?? -99) - NEWCOMER_SLACK;
  }

  private answerJoin(host: number, g: Group, returning: boolean): void {
    const self = this.self;
    if (!returning && host === self) this.rekey(g, self);
    if (g.host === self) this.sendRoster(g);
    else if (returning) {
      g.joinedAt.set(self, now());
      this.send("join", g.qid, this.plainJoin(g));
      this.sendRelay(g);
    }
  }

  private recvLeave(c: Recv, g: Group): void {
    const { id, nick, def } = c;
    const self = this.self;
    if (id === self || !g.members.includes(id)) return;
    const wasHost = id === g.host;
    g.members = g.members.filter((m) => m !== id);
    g.away.delete(id);
    const iAmIn = g.members.includes(self);
    if (!g.members.length) {
      this.bury(g);
      return;
    }
    if (wasHost) this.rekey(g, lead(g.members));
    if (g.holder === id) g.holder = g.host;
    if (iAmIn) {
      const lead = wasHost ? ` ${g.host === self ? "You lead now" : `${this.name(g, g.host)} leads now`}.` : "";
      const short = g.members.length < def.coop.min ? ` Paused: need ${def.coop.min - g.members.length} more (E at ${GIVERS[def.giver].name}).` : "";
      this.h.toast(`👥 ${nick} left '${def.title}'.${lead}${short}`, short ? "bad" : "info");
    }
    if (g.host === self) this.sendRoster(g);
    return;
  }

  private sendRoster(g: Group): void {
    const t = now();
    const sent = t - g.rosterAt >= ROSTER_GAP && this.send("roster", g.qid, [g.host, ...g.members.filter((m) => m > 0)]);
    if (sent) g.rosterAt = t;
    if (!sent || !this.sendRelay(g)) g.rosterT = Math.min(g.rosterT, ROSTER_GAP);
  }

  private sendRelay(g: Group): boolean {
    if (g.qid !== "relay" || !g.started) return true;
    const legs = g.members.filter((m) => m > 0 && g.legs.has(m)).map((m) => `${m}:${Math.min(RELAY_LEG, Math.floor(g.legs.get(m)!))}`);
    const texts: string[] = [];
    for (let i = 0; i < legs.length; i += LEGS_PER_TEXT) texts.push(legs.slice(i, i + LEGS_PER_TEXT).join("."));
    return this.send("prog", g.qid, [g.host, g.passes, Math.max(0, g.holder), ...texts]);
  }

  private recvRelay(g: Group, id: number, data: unknown[]): void {
    const passes = Number(data[1]) || 0;
    const holder = Number(data[2]);
    for (const text of data.slice(3)) {
      if (typeof text !== "string") continue;
      for (const leg of text.split(".")) {
        const [who, m] = leg.split(":").map(Number);
        if (who && m >= 0) g.legs.set(who, Math.max(g.legs.get(who) ?? 0, m));
      }
    }
    const fromLeader = id === g.host;
    const yields = g.holderGuessed && fromLeader;
    if (passes < g.passes && fromLeader && !yields) this.sendRelay(g);
    if ((passes < g.passes && !yields) || (passes === g.passes && !fromLeader) || !g.members.includes(holder)) return;
    g.passes = passes;
    g.holder = holder;
    g.holderGuessed = false;
    if (holder === this.self) g.myLeg = Math.max(g.myLeg, g.legs.get(holder) ?? 0);
  }

  /** Anyone in the room can say that a group has finished, so only the one who judges it is heard, and only if my own part is done. */
  private believesDone(g: Group, id: number): boolean {
    const self = this.self;
    if (id === self) return true;
    if (!g.members.includes(id)) return false;
    if (g.rejoinT || !g.members.includes(self)) return true;
    if (!g.started) return false;
    if (g.qid === "butt_race") return true;
    if (g.qid === "relay") return (id === g.holder || g.holderGuessed) && Math.max(g.myLeg, g.legs.get(self) ?? 0) >= RELAY_LEG - 1;
    if (id !== g.host) return false;
    const me = this.member(self);
    const near = (x: number, z: number, r: number): boolean => !!me && d2(me.x, me.z, x, z) < r + PLACE_SLACK;
    switch (g.qid) {
      case "group_photo":
        return !!this.places && near(this.places.summit.x, this.places.summit.z, PHOTO_R);
      case "carpool":
        return !!this.places?.areena && near(this.places.areena.x, this.places.areena.z, CARPOOL_R);
      case "conga": {
        const leader = this.member(id);
        return !!leader && near(leader.x, leader.z, CONGA_GAP * g.members.length);
      }
      case "shared_round":
        return now() - (g.marks.get(self)?.t ?? -Infinity) < ROUND_S + JOIN_FRESH;
      default:
        return true;
    }
  }

  private recvDone(c: Recv, g: Group): void {
    const { id, nick, qid, def, data } = c;
    const self = this.self;
    this.bury(g);
    if (!g.members.includes(self)) return;
    const winner = typeof data[1] === "number" ? data[1] : -1;
    writeSaved(null);
    this.finished.push({ host: g.host, qid, members: g.members, nicks: g.nicks, winner, t: now() });
    let extra = "";
    let bonus = 0;
    if (qid === "butt_race" && winner > 0) {
      extra = winner === self ? " YOU WON the race!" : ` ${winner === id ? nick : this.name(g, winner)} won the race.`;
      if (winner === self && (id === self || g.rejoinT)) bonus = 20;
    }
    this.h.reward(def, extra, bonus, g.members.length);
    return;
  }

  private recvPass(c: Recv, g: Group): void {
    const { id, nick, data } = c;
    const self = this.self;
    const target = Number(data[1]);
    const m = Number(data[2]) || 0;
    g.passes++;
    g.legs.set(id, Math.max(g.legs.get(id) ?? 0, m));
    g.holder = target;
    g.holderGuessed = false;
    if (target === self) g.myLeg = g.legs.get(self) ?? 0;
    if (g.members.includes(self)) {
      const all = g.members.every((q) => (g.legs.get(q) ?? 0) >= RELAY_LEG);
      const next = all ? "Everyone has skied a leg: bring it to Pirjo at the Front Slope base!" : `Ski ${RELAY_LEG} m with it.`;
      this.h.toast(
        target === self ? `🏃 ${nick} handed YOU the baton! ${next}` : `🏃 ${id === self ? "You" : nick} passed the baton to ${this.name(g, target)}.`,
        target === self ? "good" : "info",
      );
    }
    return;
  }

  private recvMark(c: Recv, g: Group): void {
    const { id, nick, data } = c;
    const self = this.self;
    if (typeof data[1] !== "string") return;
    g.marks.set(id, { venue: data[1], t: now() });
    if (g.members.includes(self) && g.started) {
      const missing = g.members.filter((m) => m !== id && !g.marks.has(m)).map((m) => this.name(g!, m));
      if (id === self)
        this.h.toast(
          missing.length
            ? `🍻 Your drink counts for the shared round! Waiting for ${missing.join(", ")} (same bar, within 2 min).`
            : "🍻 Your drink counts for the shared round!",
          "info",
        );
      else
        this.h.toast(
          `🍻 ${nick} bought their drink for the shared round${missing.includes("you") ? ": your turn! Buy one in the same bar within 2 min." : "!"}`,
          "info",
        );
    }
    return;
  }

  private recvProg(c: Recv, g: Group): void {
    const { id, qid, data } = c;
    const self = this.self;
    if (qid === "relay") {
      if (id !== self && g.members.includes(id)) this.recvRelay(g, id, data);
      return;
    }
    const v = Number(data[1]) || 0;
    const prev = g.prog.get(id) ?? 0;
    g.prog.set(id, v);
    if (qid === "conga" && id !== self && id === g.host && g.members.includes(self) && data[2] === 1 && prev > 0) {
      this.h.toast("💃 The conga line broke and the count restarts! Bunch up behind the leader (≤ 8 m, walking, outdoors).", "bad");
    }
    return;
  }

  private checkStart(g: Group): void {
    if (g.started || !g.def.coop || g.members.length < g.def.coop.min) return;
    g.started = true;
    if (g.members.includes(this.self)) this.h.toast(`👥 '${g.def.title}' is ON with ${g.members.length} players! ${g.def.steps[0]}.`, "good");
  }

  private member(id: number): MemberState | null {
    const s = this.s;
    if (id === this.self && s) {
      const p = s.player;
      const d = s.drive;
      const riding = p.mode === "drive" && !!d?.ride && d.current < 0;
      return {
        x: riding ? d!.ride!.x : p.x,
        z: riding ? d!.ride!.z : p.z,
        mode: riding ? "ride" : p.mode,
        interior: s.interior?.id ?? (p.mode === "inside" ? (p.venueId ?? "") : ""),
        butt: p.mode === "ski" && !!p.butt,
        driving: p.mode === "drive" && !!d && d.current >= 0,
        rideDriver: riding ? d!.ride!.driver : -1,
      };
    }
    const c = this.net?.remotes.map.get(id)?.cur;
    if (!c) return null;
    return {
      x: c.x,
      z: c.z,
      mode: c.mode,
      interior: c.interior,
      butt: c.mode === "ski" && (c.flags & F.seated) !== 0,
      driving: c.mode === "drive" && c.veh > 0,
      rideDriver: c.mode === "ride" ? c.vcol >> 2 : -1,
    };
  }

  private tooLong(g: Group): string {
    return `📡 Offline too long: you dropped out of '${g.def.title}'. Rejoin at ${GIVERS[g.def.giver].name} once you're back.`;
  }

  private connection(t: number): boolean {
    const net = this.net;
    if (!net) return false;
    const id = net.selfId;
    if (!this.online || !id) {
      for (const g of [...this.groups.values()]) if (!g.members.includes(this.lastSelf)) this.groups.delete(g.key);
      const g = this.mine();
      if (!g) {
        this.offSince = 0;
        return false;
      }
      if (!this.offSince) this.offSince = t;
      if (!this.offToasted) {
        this.offToasted = true;
        this.h.toast(`📡 Connection lost: '${g.def.title}' is paused. Reconnecting… (your group waits about ${REJOIN_MAX} s)`, "bad");
      }
      if (t - this.offSince > REJOIN_MAX) {
        this.groups.clear();
        this.dropped = { self: this.lastSelf, host: g.host, qid: g.qid };
        this.h.toast(this.tooLong(g), "bad");
      }
      return false;
    }
    const old = this.lastSelf;
    const away = this.offSince ? t - this.offSince : 0;
    this.offSince = 0;
    this.offToasted = false;
    this.lastSelf = id;
    const reloaded = this.reloaded;
    this.reloaded = false;
    this.flushLeave(id);
    if (old && (old !== id || reloaded || away > 0)) {
      let g: Group | null = null;
      for (const o of this.groups.values()) if (o.members.includes(old)) g = o;
      if (g) {
        if (away > REJOIN_MAX) {
          this.groups.delete(g.key);
          this.dropped = { self: old, host: g.host, qid: g.qid };
          if (reloaded) this.h.toast(this.tooLong(g), "bad");
        } else {
          const host = g.host;
          for (const m of [...g.members]) if (m !== old && !g.away.has(m)) g.away.set(m, t);
          if (old !== id) {
            if (g.members.includes(id)) this.vacate(g, id);
            this.swapId(g, old, id);
          }
          if (g.members.length > 1) g.rejoinT = t;
          g.joinedAt.set(id, t);
          g.backAt = t;
          g.doneSent = false;
          this.send("join", g.qid, [host, old]);
          this.h.toast(`📡 Back online: rejoining '${g.def.title}'…`, "info");
        }
      }
      this.known.clear();
    }
    return true;
  }

  tick(s: SimState, c: QCtx): void {
    this.s = s;
    this.places = c.places;
    const t = now();
    for (const [k, tt] of this.tombs) if (t > tt) this.tombs.delete(k);
    if (this.pending && t - this.pending.t > 5) {
      if (!this.mine())
        this.h.toast(
          `No answer from the server for that ${this.pending.op === "open" ? "co-op start" : "join"}. Check the connection (top right) and try again.`,
          "bad",
        );
      this.pending = null;
    }
    if (!this.connection(t)) return;
    this.save(t);
    const self = this.self;
    const remotes = this.net!.remotes.map;
    let arrived = false;
    for (const id of remotes.keys())
      if (!this.known.has(id)) {
        this.known.add(id);
        arrived = true;
      }
    for (const id of this.known) if (!remotes.has(id)) this.known.delete(id);

    for (const g of [...this.groups.values()]) {
      const before = g.members.length;
      const mineG = g.members.includes(self);
      for (const m of g.members) {
        if (m === self) continue;
        const r = remotes.get(m);
        if (r) {
          if (g.away.has(m) && !this.same(g, m, r.nick)) {
            this.vacate(g, m);
            break;
          }
          g.nicks.set(m, r.nick);
          if (!g.away.delete(m) || !mineG) continue;
          if (m === g.host) g.leaderAt = t - LEADER_SILENT + JOIN_FRESH;
          if (!g.rejoinT) this.h.toast(`📡 ${this.name(g, m)} is back.`, "good");
        } else if (!g.away.has(m)) {
          g.away.set(m, t);
          if (mineG && g.started) this.h.toast(`📡 ${this.name(g, m)} lost the connection. '${g.def.title}' waits up to ${AWAY_GRACE} s for them.`, "info");
        }
      }
      const gone = g.members.filter((m) => m !== self && t - (g.away.get(m) ?? t) > AWAY_GRACE);
      if (gone.length) {
        g.members = g.members.filter((m) => !gone.includes(m));
        for (const m of gone) g.away.delete(m);
        if (mineG) this.h.toast(`👥 ${gone.map((m) => this.name(g, m)).join(", ")} dropped out of '${g.def.title}' (disconnected).`, "bad");
      }
      if (!g.members.length) {
        this.groups.delete(g.key);
        continue;
      }
      if (!g.members.includes(g.host)) {
        this.rekey(g, lead(g.members));
        if (mineG) this.h.toast(`👥 ${g.host === self ? "You lead" : `${this.name(g, g.host)} leads`} '${g.def.title}' now.`, "info");
      }
      if (!g.members.includes(g.holder)) {
        g.holder = g.host;
        g.holderGuessed = true;
      }
      if (!mineG) {
        if (t - g.seen > 60) this.groups.delete(g.key);
        continue;
      }
      g.seen = t;
      if (g.rejoinT && !g.members.some((m) => m !== self && this.present(g, m))) g.rejoinT = g.members.length > 1 ? t : 0;
      if (g.rejoinT && t - g.rejoinT > REJOIN_ANSWER && g.host === self) g.rejoinT = 0; // friends on an older version do not answer
      if (g.rejoinT && t - g.rejoinT > AWAY_GRACE) {
        this.dropped = { self, host: g.host, qid: g.qid };
        this.bury(g, 5);
        this.h.toast(`👥 '${g.def.title}' finished or broke up while you were offline. Talk to ${GIVERS[g.def.giver].name} to start again.`, "bad");
        continue;
      }
      if (g.host === self && !g.rejoinT) {
        g.rosterT -= c.dt;
        if (g.rosterT <= 0 || arrived || before !== g.members.length) {
          g.rosterT = g.started ? 15 : 5;
          this.sendRoster(g);
        }
      }
      if (g.host !== self && !g.away.size && t - g.leaderAt > LEADER_SILENT) {
        g.leaderAt = t;
        this.send("join", g.qid, this.plainJoin(g));
      }
      if (g.doneSent && t - g.doneT > 5) g.doneSent = false;
      if (!g.started || g.doneSent || g.rejoinT) continue;
      if (g.members.length < (g.def.coop?.min ?? 2)) continue;
      if (g.away.size) continue;
      this.evaluate(g, s, c);
    }
  }

  private done(g: Group, winner = 0): void {
    if (g.doneSent) return;
    if (this.send("done", g.qid, winner ? [g.host, winner] : [g.host])) {
      g.doneSent = true;
      g.doneT = now();
    }
  }

  private congaCheck(g: Group): { ok: boolean; why: string } {
    const ms = g.members.map((m) => this.member(m));
    const bad: string[] = [];
    g.members.forEach((id, i) => {
      const m = ms[i];
      const n = this.name(g, id);
      if (!m) bad.push(`${n}: not in sight`);
      else if (m.interior) bad.push(`${n}: indoors, come out`);
      else if (m.mode !== "walk" && m.mode !== "crashed") bad.push(m.mode === "ski" ? `${n}: skis off (${SKIS_KEY})` : `${n} must walk`);
      else if (!ms.some((o, j) => j !== i && o && d2(m.x, m.z, o.x, o.z) <= CONGA_GAP)) bad.push(`${n}: too far from the line`);
    });
    return { ok: !bad.length, why: bad.slice(0, 2).join(" · ") };
  }

  private warn(g: Group, bad: boolean, dt: number, text: string): void {
    if (!bad) {
      g.warnT = 0;
      g.warned = false;
      return;
    }
    g.warnT += dt;
    if (g.warnT > 1.5 && !g.warned) {
      g.warned = true;
      this.h.toast(text, "bad");
    }
  }

  private evaluate(g: Group, s: SimState, c: QCtx): void {
    const self = this.self;
    const host = g.host === self;
    const ms = g.members.map((m) => this.member(m));
    const all = ms.every((m): m is MemberState => !!m);
    switch (g.qid) {
      case "group_photo": {
        const sp = c.places.summit;
        if (host && all && ms.every((m) => !m!.interior && m!.mode !== "lift" && d2(m!.x, m!.z, sp.x, sp.z) < PHOTO_R)) this.done(g);
        break;
      }
      case "relay": {
        if (g.holder !== self) break;
        const p = s.player;
        if (p.mode === "ski" && !p.butt) g.myLeg += c.moved;
        const legs = g.members.map((m) => (m === self ? g.myLeg : (g.legs.get(m) ?? 0)));
        const fb = c.places.frontBase;
        if (legs.every((l) => l >= RELAY_LEG) && !s.interior && d2(p.x, p.z, fb.x, fb.z) < 30) this.done(g);
        break;
      }
      case "shared_round": {
        if (c.drinks > 0) {
          const venue = (s.interior?.id ?? (s.player.mode === "inside" ? (s.player.venueId ?? "") : "")).split(":")[0];
          if (venue && this.send("mark", g.qid, [g.host, venue.slice(0, 32)])) g.marks.set(self, { venue: venue.slice(0, 32), t: now() });
        }
        if (!host) break;
        const tt = now();
        const marks = g.members.map((m) => g.marks.get(m));
        if (marks.every((m) => m && tt - m.t < ROUND_S) && new Set(marks.map((m) => m!.venue)).size === 1) this.done(g);
        break;
      }
      case "conga": {
        const chk = this.congaCheck(g);
        const lead = host ? g.myProg : (g.prog.get(g.host) ?? 0);
        this.warn(g, lead > 0 && !chk.ok, c.dt, `💃 The conga line is breaking: ${chk.why}! Close up within ${CONGA_GRACE} s or the count restarts.`);
        if (!host) break;
        if (chk.ok) {
          g.myProg += c.moved;
          g.congaBreak = 0;
        } else if (g.myProg > 0) {
          g.congaBreak += c.dt;
          if (g.congaBreak > CONGA_GRACE) {
            g.myProg = 0;
            g.congaBreak = 0;
            this.h.toast("💃 The conga line broke! The count restarts: bunch up (≤ 8 m) and walk again.", "bad");
            this.send("prog", g.qid, [g.host, 0, 1]);
            g.progT = 2;
          }
        }
        g.progT -= c.dt;
        if (g.progT <= 0) {
          g.progT = 2;
          this.send("prog", g.qid, [g.host, Math.round(g.myProg)]);
        }
        if (g.myProg >= CONGA_GOAL) this.done(g);
        break;
      }
      case "carpool": {
        if (!host || !all) break;
        const ar = c.places.areena;
        if (!ar) break;
        const di = ms.findIndex((m) => m!.driving);
        if (di < 0) break;
        const driver = g.members[di];
        const dm = ms[di]!;
        if (ms.every((m, i) => i === di || (m!.mode === "ride" && m!.rideDriver === driver)) && d2(dm.x, dm.z, ar.x, ar.z) < CARPOOL_R) this.done(g);
        break;
      }
      case "butt_race": {
        const me = this.member(self);
        let buddy = false;
        if (me?.butt) {
          buddy = g.members.some((m) => {
            if (m === self) return false;
            const o = this.member(m);
            return !!o && o.butt && d2(o.x, o.z, me.x, me.z) < BUTT_NEAR;
          });
          if (buddy) g.myProg += c.moved;
        }
        this.warn(g, !!me?.butt && !buddy && c.moved > 0.01, c.dt, `🍑 Your metres only count with another racer sliding within ${BUTT_NEAR} m of you!`);
        g.progT -= c.dt;
        if (g.progT <= 0 && g.myProg > 0) {
          g.progT = 1.5;
          this.send("prog", g.qid, [g.host, Math.round(g.myProg)]);
        }
        if (g.myProg >= BUTT_GOAL) this.done(g, self);
        break;
      }
    }
  }

  passTarget(s: SimState): { id: number; nick: string } | null {
    const g = this.mine();
    if (!g || g.qid !== "relay" || !g.started || g.holder !== this.self || s.interior || !this.online) return null;
    const p = s.player;
    let best: { id: number; nick: string } | null = null,
      bd = Infinity;
    for (const m of g.members) {
      if (m === this.self) continue;
      const o = this.member(m);
      if (!o || o.interior) continue;
      const d = d2(o.x, o.z, p.x, p.z);
      if (d >= PASS_R) continue;
      const rank = (g.legs.get(m) ?? 0) >= RELAY_LEG ? d + PASS_R : d;
      if (rank < bd) {
        bd = rank;
        best = { id: m, nick: this.name(g, m) };
      }
    }
    return best;
  }
  pass(s: SimState): boolean {
    const g = this.mine();
    const t = this.passTarget(s);
    if (!g || !t) return false;
    g.legs.set(this.self, g.myLeg);
    const ok = this.send("pass", g.qid, [g.host, t.id, Math.round(g.myLeg)]);
    if (!ok) this.h.toast("Couldn't reach the server: the baton stays with you. Try again.", "bad");
    return ok;
  }

  lines(c: QCtx): { title: string; step: string; prog: string; who: string; target: Target | null } | null {
    const g = this.mine();
    if (!g) return null;
    const def = g.def;
    const min = def.coop!.min;
    const who = g.members.map((m) => this.name(g, m) + (g.qid === "relay" && g.holder === m ? " 🏃" : "") + (g.away.has(m) ? " 📡" : "")).join(", ");
    const giverT: Target = { ...c.giver(def.giver), label: GIVERS[def.giver].name, icon: "👥" };
    if (!this.online) return { title: def.title, step: "Paused: reconnecting to the server…", prog: "", who, target: null };
    if (g.rejoinT) return { title: def.title, step: "Rejoining your group…", prog: "", who, target: null };
    if (!g.started)
      return {
        title: def.title,
        step: `Waiting for players: ${g.members.length}/${min}`,
        prog: `Friends join with E at ${GIVERS[def.giver].name}`,
        who,
        target: giverT,
      };
    if (g.members.length < min)
      return {
        title: def.title,
        step: `Paused: need ${min - g.members.length} more player${min - g.members.length > 1 ? "s" : ""}`,
        prog: `Others join with E at ${GIVERS[def.giver].name}`,
        who,
        target: giverT,
      };
    if (g.away.size)
      return {
        title: def.title,
        step: `Paused: waiting for ${[...g.away.keys()].map((m) => this.name(g, m)).join(", ")} to reconnect`,
        prog: "",
        who,
        target: null,
      };
    let step = def.steps[0];
    let prog = "";
    let target: Target | null = null;
    const p = c.s.player;
    switch (g.qid) {
      case "group_photo": {
        const sp = c.places.summit;
        const out = g.members.filter((m) => {
          const o = this.member(m);
          return !(o && !o.interior && o.mode !== "lift" && d2(o.x, o.z, sp.x, sp.z) < PHOTO_R);
        });
        prog = `${g.members.length - out.length}/${g.members.length} at the summit${out.length ? ` · missing: ${out.map((m) => this.name(g, m)).join(", ")}` : ""}`;
        target = { ...sp, label: "Summit (group photo)", icon: "📸" };
        break;
      }
      case "relay": {
        const legs = g.members.map((m) => (m === this.self ? (g.holder === m ? g.myLeg : (g.legs.get(m) ?? 0)) : (g.legs.get(m) ?? 0)));
        const doneLegs = legs.filter((l) => l >= RELAY_LEG).length;
        if (g.holder === this.self) {
          const mine = g.myLeg >= RELAY_LEG;
          step =
            doneLegs === g.members.length
              ? def.steps[1]
              : mine
                ? "Leg done! Ski to a teammate who still needs a leg, then E"
                : `You have the baton! Ski ${RELAY_LEG} m on skis, then E near a teammate`;
          prog = `your leg ${Math.min(RELAY_LEG, Math.floor(g.myLeg))}/${RELAY_LEG} m · ${doneLegs}/${g.members.length} legs done${c.s.player.mode !== "ski" && !mine ? " · put skis on!" : ""}`;
          if (doneLegs === g.members.length) target = { ...c.places.frontBase, label: "Front Slope base (finish)", icon: "🏁" };
          else if (mine) {
            const next = g.members.find((m) => m !== this.self && (g.legs.get(m) ?? 0) < RELAY_LEG);
            const o = next ? this.member(next) : null;
            target = o && !o.interior ? { x: o.x, z: o.z, label: `Hand the baton to ${this.name(g, next!)}`, icon: "🏃" } : null;
          }
        } else {
          step = `${this.name(g, g.holder)} has the baton. Meet them to take it over`;
          prog = `${doneLegs}/${g.members.length} legs done`;
          const o = this.member(g.holder);
          target = o && !o.interior ? { x: o.x, z: o.z, label: `Baton: ${this.name(g, g.holder)}`, icon: "🏃" } : null;
        }
        break;
      }
      case "shared_round": {
        const tt = now();
        const fresh = g.members.filter((m) => {
          const k = g.marks.get(m);
          return k && tt - k.t < 120;
        });
        const venues = new Set(fresh.map((m) => g.marks.get(m)!.venue));
        const left = g.members.filter((m) => !fresh.includes(m)).map((m) => this.name(g, m));
        prog = `${fresh.length}/${g.members.length} drinks in the last 2 min${left.length ? ` · still to buy: ${left.join(", ")}` : ""}${venues.size > 1 ? " · different bars! Same bar only" : ""}`;
        const nb = c.nearestBar();
        if (!c.s.interior && nb) target = { ...nb, label: "Bar (shared round)", icon: "🍻" };
        break;
      }
      case "conga": {
        const v = g.host === this.self ? g.myProg : (g.prog.get(g.host) ?? 0);
        const chk = this.congaCheck(g);
        prog = `${Math.floor(v)}/${CONGA_GOAL} m · leader ${this.name(g, g.host)}${chk.ok ? "" : ` · ⚠ ${chk.why}`}`;
        if (g.host !== this.self) {
          step = `Follow ${this.name(g, g.host)} closely (≤ 8 m), walking`;
          const o = this.member(g.host);
          target = o && !o.interior && d2(o.x, o.z, p.x, p.z) > 10 ? { x: o.x, z: o.z, label: `Conga leader ${this.name(g, g.host)}`, icon: "💃" } : null;
        } else step = "You lead! Walk 150 m with everyone close behind";
        break;
      }
      case "carpool": {
        const ar = c.places.areena;
        const ms = g.members.map((m) => this.member(m));
        const di = ms.findIndex((m) => m?.driving);
        const driver = di >= 0 ? g.members[di] : -1;
        const out = g.members.filter((m, i) => i !== di && !(ms[i]?.mode === "ride" && ms[i]!.rideDriver === driver)).map((m) => this.name(g, m));
        prog = g.members.map((m, i) => (i === di ? "🚗" : ms[i]?.mode === "ride" ? "💺" : "🚶")).join(" ");
        if (di < 0) step = "Somebody take a car (E at a parked car) and drive; the others hop in with E";
        else if (out.length) {
          step =
            driver === this.self
              ? `Wait for ${out.join(", ")} to hop in (stop near them)`
              : out.includes("you")
                ? `Hop into ${this.name(g, driver)}'s car: E right next to it`
                : `Waiting for ${out.join(", ")} to hop into ${this.name(g, driver)}'s car`;
          if (driver !== this.self && out.includes("you")) {
            const o = ms[di];
            target = o ? { x: o.x, z: o.z, label: `${this.name(g, driver)}'s car`, icon: "🚗" } : null;
          }
        } else step = driver === this.self ? "Everyone's in! Drive to the Areena" : `Everyone's in! ${this.name(g, driver)} drives to the Areena`;
        if (!target) target = ar ? { ...ar, label: "Areena (car pool)", icon: "🎸" } : null;
        break;
      }
      case "butt_race": {
        const best = Math.max(0, ...g.members.filter((m) => m !== this.self).map((m) => g.prog.get(m) ?? 0));
        prog = `you ${Math.floor(g.myProg)} m · best rival ${Math.floor(best)} m / ${BUTT_GOAL}`;
        const me = this.member(this.self);
        if (!me?.butt) step = `Sit down on a slope (Shift+${SKIS_KEY}) and slide next to a rival`;
        break;
      }
    }
    return { title: def.title, step, prog, who, target };
  }
}
