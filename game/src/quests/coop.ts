/**
 * Co-op quests over the multiplayer relay. The Durable Object only validates + relays tiny
 * ["q", op, questId, data] messages (data[0] = the group's host id); every client works out the group
 * state from those messages plus the players' normal state broadcasts (positions, modes, interiors,
 * flags), so the server stays dumb:
 *
 *   open    host started a group (everyone online sees a chat line + 👥 over the giver)
 *   roster  host re-announces the member list (on joins + every 20 s, so late arrivals see the group)
 *   join / leave   a player joins / leaves (the host leaving cancels the group)
 *   done    someone saw the goal met: every member gets the reward (data[1] = winner for races)
 *   pass    relay baton handed on: [host, target, metres carried]
 *   mark    shared round: [host, venueId] when a member buys a drink in a bar
 *   prog    progress: [host, value] (butt race metres per member, conga metres from the host)
 *
 * Who decides: the host for group photo / shared round / conga / car pool, the baton holder for the
 * relay, each racer for the butt race. Duplicate "done"s are harmless (the group is gone after the first).
 */
import { F } from "../net/protocol";
import type { SimState } from "../sim";
import { GIVERS, QUEST_BY_ID, type QCtx, type QuestDef, type Target } from "./defs";

export interface CoopNet {
  selfId: number;
  readonly remotes: { readonly map: Map<number, { nick: string; cur: { x: number; z: number; interior: string; mode: string; flags: number; vcol: number } | null }> };
  readonly client: { readonly isOnline: boolean };
  readonly chat: { line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string): void };
  sendQuest?(op: string, qid: string, data: (number | string)[]): boolean;
  onQuest?: (id: number, nick: string, op: string, qid: string, data: unknown[]) => void;
}

export interface Group {
  key: string;
  qid: string;
  def: QuestDef;
  host: number;
  members: number[];
  nicks: Map<number, string>;
  /** relay */
  holder: number;
  legs: Map<number, number>;
  myLeg: number;
  /** shared round: member -> venue + local receive time (s) */
  marks: Map<number, { venue: string; t: number }>;
  /** butt race metres per member / conga metres (host's entry) */
  prog: Map<number, number>;
  myProg: number;
  progT: number;
  congaBreak: number;
  rosterT: number;
  /** local time last heard of (non-member groups expire) */
  seen: number;
  started: boolean;
  doneSent: boolean;
}

interface MemberState {
  x: number;
  z: number;
  mode: string;
  interior: string;
  butt: boolean;
  rideDriver: number;
}

export interface CoopHooks {
  toast(text: string, kind?: "info" | "good" | "bad" | "drunk"): void;
  reward(def: QuestDef, extra: string, bonus: number, members: number): void;
}

const now = () => performance.now() / 1000;
const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const RELAY_LEG = 100;
const BUTT_GOAL = 150;
const CONGA_GOAL = 150;

export class Coop {
  readonly groups = new Map<string, Group>();
  private s: SimState | null = null;

  constructor(private net: CoopNet | null, private h: CoopHooks) {
    if (net) net.onQuest = (id, nick, op, qid, data) => this.receive(id, nick, op, qid, data);
  }

  get online(): boolean {
    return !!this.net?.client.isOnline && !!this.net.sendQuest;
  }
  get self(): number {
    return this.net?.selfId ?? 0;
  }

  /** The group the local player is in (at most one). */
  mine(): Group | null {
    for (const g of this.groups.values()) if (g.members.includes(this.self)) return g;
    return null;
  }

  /** Open groups for a giver that the local player could join. */
  joinable(giver: string): Group[] {
    const out: Group[] = [];
    for (const g of this.groups.values()) if (g.def.giver === giver && !g.members.includes(this.self) && (!g.def.coop?.max || g.members.length < g.def.coop.max)) out.push(g);
    return out;
  }

  private send(op: string, qid: string, data: (number | string)[]): boolean {
    if (!this.online) return false;
    return this.net!.sendQuest!(op, qid, data);
  }

  start(def: QuestDef): boolean {
    if (!this.online || this.mine()) return false;
    return this.send("open", def.id, [this.self]);
  }
  join(g: Group): boolean {
    if (this.mine()) return false;
    return this.send("join", g.qid, [g.host]);
  }
  leave(): void {
    const g = this.mine();
    if (!g) return;
    this.send("leave", g.qid, [g.host]);
    this.groups.delete(g.key);
    this.h.toast(`You left '${g.def.title}'.`, "info");
  }

  private nick(id: number): string {
    if (id === this.self) return "you";
    return this.net?.remotes.map.get(id)?.nick ?? `player ${id}`;
  }

  // ------------------------------------------------------------------ messages
  private receive(id: number, nick: string, op: string, qid: string, data: unknown[]): void {
    const def = QUEST_BY_ID.get(qid);
    if (!def?.coop) return;
    const host = Number(data[0]);
    if (!Number.isFinite(host)) return;
    const key = `${host}:${qid}`;
    let g = this.groups.get(key);
    const self = this.self;
    const mk = (): Group => {
      const ng: Group = {
        key, qid, def, host, members: [host], nicks: new Map(), holder: host, legs: new Map(), myLeg: 0, marks: new Map(), prog: new Map(), myProg: 0, progT: 0,
        congaBreak: 0, rosterT: 0, seen: now(), started: false, doneSent: false,
      };
      this.groups.set(key, ng);
      return ng;
    };
    if (g) g.seen = now();
    switch (op) {
      case "open": {
        if (id !== host) return;
        if (!g) g = mk();
        g.nicks.set(id, nick);
        const gv = GIVERS[def.giver];
        if (id === self) this.h.toast(`👥 You started '${def.title}'. Waiting for ${def.coop.min - 1} more: friends join by pressing E at ${gv.name}.`, "good");
        else this.net?.chat.line("sys", `👥 ${nick} started '${def.title}' (co-op, ${def.coop.min}+ players). Press E at ${gv.label} to join!`);
        return;
      }
      case "roster": {
        if (id !== host) return;
        const list = data.slice(1).filter((v): v is number => typeof v === "number");
        if (!list.includes(host)) return;
        if (!g) g = mk();
        const wasIn = g.members.includes(self);
        g.members = list;
        if (wasIn && !list.includes(self)) this.groups.delete(key);
        this.checkStart(g);
        return;
      }
      case "join": {
        if (!g) return;
        if (!g.members.includes(id)) g.members.push(id);
        g.nicks.set(id, nick);
        if (g.members.includes(self)) this.h.toast(id === self ? `👥 You joined ${this.nick(g.host)}'s '${def.title}' (${g.members.length}/${def.coop.min}+).` : `👥 ${nick} joined '${def.title}' (${g.members.length}/${def.coop.min}+).`, "good");
        if (g.host === self) this.send("roster", qid, [host, ...g.members]);
        this.checkStart(g);
        return;
      }
      case "leave": {
        if (!g) return;
        if (id === g.host) {
          if (g.members.includes(self) && id !== self) this.h.toast(`👥 ${nick} called off '${def.title}'.`, "bad");
          this.groups.delete(key);
          return;
        }
        g.members = g.members.filter((m) => m !== id);
        if (g.members.includes(self)) this.h.toast(`👥 ${nick} left '${def.title}'.`, "info");
        if (g.host === self) this.send("roster", qid, [host, ...g.members]);
        return;
      }
      case "done": {
        if (!g) return;
        this.groups.delete(key);
        if (!g.members.includes(self)) return;
        const winner = typeof data[1] === "number" ? data[1] : -1;
        let extra = "";
        let bonus = 0;
        if (qid === "butt_race" && winner > 0) {
          extra = winner === self ? " YOU WON the race!" : ` ${winner === id ? nick : this.nick(winner)} won the race.`;
          if (winner === self) bonus = 20;
        }
        this.h.reward(def, extra, bonus, g.members.length);
        return;
      }
      case "pass": {
        if (!g) return;
        const target = Number(data[1]);
        const m = Number(data[2]) || 0;
        g.legs.set(id, Math.max(g.legs.get(id) ?? 0, m));
        g.holder = target;
        if (target === self) g.myLeg = g.legs.get(self) ?? 0;
        if (g.members.includes(self)) this.h.toast(target === self ? `🏃 ${nick} handed YOU the baton! Ski ${RELAY_LEG} m with it.` : `🏃 ${id === self ? "You" : nick} passed the baton to ${this.nick(target)}.`, target === self ? "good" : "info");
        return;
      }
      case "mark": {
        if (!g || typeof data[1] !== "string") return;
        g.marks.set(id, { venue: data[1], t: now() });
        if (g.members.includes(self) && id !== self) this.h.toast(`🍻 ${nick} bought their drink for the shared round!`, "info");
        return;
      }
      case "prog": {
        if (!g) return;
        g.prog.set(id, Number(data[1]) || 0);
        return;
      }
    }
  }

  private checkStart(g: Group): void {
    if (g.started || !g.def.coop || g.members.length < g.def.coop.min) return;
    g.started = true;
    if (g.members.includes(this.self)) this.h.toast(`👥 '${g.def.title}' is ON with ${g.members.length} players! ${g.def.steps[0]}.`, "good");
  }

  // ------------------------------------------------------------------ per-frame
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
        interior: s.interior?.id ?? (p.mode === "inside" ? p.venueId ?? "" : ""),
        butt: p.mode === "ski" && !!p.butt,
        rideDriver: riding ? d!.ride!.driver : -1,
      };
    }
    const c = this.net?.remotes.map.get(id)?.cur;
    if (!c) return null;
    return { x: c.x, z: c.z, mode: c.mode, interior: c.interior, butt: c.mode === "ski" && (c.flags & F.seated) !== 0, rideDriver: c.mode === "ride" ? c.vcol >> 2 : -1 };
  }

  tick(s: SimState, c: QCtx): void {
    this.s = s;
    if (!this.online) {
      if (this.groups.size) this.groups.clear();
      return;
    }
    const self = this.self;
    const t = now();
    for (const g of [...this.groups.values()]) {
      // drop players who left the room; promote a new host if needed
      const before = g.members.length;
      g.members = g.members.filter((m) => m === self || this.net!.remotes.map.has(m));
      if (!g.members.length) {
        this.groups.delete(g.key);
        continue;
      }
      if (!g.members.includes(g.host)) {
        // host vanished: the lowest id takes over (every client agrees)
        this.groups.delete(g.key);
        g.host = Math.min(...g.members);
        g.key = `${g.host}:${g.qid}`;
        this.groups.set(g.key, g);
        if (g.holder > 0 && !g.members.includes(g.holder)) g.holder = g.host;
      }
      if (g.holder > 0 && !g.members.includes(g.holder)) g.holder = g.host;
      if (before !== g.members.length && g.host === self) this.send("roster", g.qid, [g.host, ...g.members]);
      if (!g.members.includes(self)) {
        if (t - g.seen > 60) this.groups.delete(g.key); // stale announcement
        continue;
      }
      g.seen = t;
      if (g.host === self) {
        g.rosterT -= c.dt;
        if (g.rosterT <= 0) {
          g.rosterT = 20;
          this.send("roster", g.qid, [g.host, ...g.members]);
        }
      }
      if (!g.started || g.doneSent) continue;
      this.evaluate(g, s, c);
    }
  }

  private done(g: Group, winner = 0): void {
    if (g.doneSent) return;
    g.doneSent = true;
    this.send("done", g.qid, winner ? [g.host, winner] : [g.host]);
  }

  private evaluate(g: Group, s: SimState, c: QCtx): void {
    const self = this.self;
    const host = g.host === self;
    const ms = g.members.map((m) => this.member(m));
    const all = ms.every((m): m is MemberState => !!m);
    switch (g.qid) {
      case "group_photo": {
        const sp = c.places.summit;
        if (host && all && ms.every((m) => !m!.interior && m!.mode !== "lift" && d2(m!.x, m!.z, sp.x, sp.z) < 35)) this.done(g);
        break;
      }
      case "relay": {
        if (g.holder !== self) break;
        const p = s.player;
        if (p.mode === "ski" && !p.butt) g.myLeg += c.moved;
        const legs = g.members.map((m) => (m === self ? g.myLeg : g.legs.get(m) ?? 0));
        const fb = c.places.frontBase;
        if (legs.every((l) => l >= RELAY_LEG) && !s.interior && d2(p.x, p.z, fb.x, fb.z) < 30) this.done(g);
        break;
      }
      case "shared_round": {
        if (c.drinks > 0) {
          const venue = (s.interior?.id ?? (s.player.mode === "inside" ? s.player.venueId ?? "" : "")).split(":")[0];
          if (venue) this.send("mark", g.qid, [g.host, venue.slice(0, 32)]);
        }
        if (!host) break;
        const tt = now();
        const marks = g.members.map((m) => g.marks.get(m));
        if (marks.every((m) => m && tt - m.t < 120) && new Set(marks.map((m) => m!.venue)).size === 1) this.done(g);
        break;
      }
      case "conga": {
        if (!host) break;
        const me = ms[g.members.indexOf(self)];
        const ok = all && ms.every((m) => m!.mode === "walk" && !m!.interior) && ms.every((m, i) => ms.some((o, j) => j !== i && d2(m!.x, m!.z, o!.x, o!.z) <= 8));
        if (ok && me) {
          g.myProg += c.moved;
          g.congaBreak = 0;
        } else if (g.myProg > 0) {
          g.congaBreak += c.dt;
          if (g.congaBreak > 4) {
            g.myProg = 0;
            g.congaBreak = 0;
            this.h.toast("💃 The conga line broke! Bunch up (≤ 8 m) and start again.", "bad");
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
        const di = ms.findIndex((m) => m!.mode === "drive");
        if (di < 0) break;
        const driver = g.members[di];
        const dm = ms[di]!;
        if (ms.every((m, i) => i === di || (m!.mode === "ride" && m!.rideDriver === driver)) && d2(dm.x, dm.z, ar.x, ar.z) < 50) this.done(g);
        break;
      }
      case "butt_race": {
        const me = this.member(self);
        if (me?.butt) {
          const buddy = g.members.some((m) => {
            if (m === self) return false;
            const o = this.member(m);
            return !!o && o.butt && d2(o.x, o.z, me.x, me.z) < 50;
          });
          if (buddy) g.myProg += c.moved;
        }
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

  // ------------------------------------------------------------------ E: relay hand-off
  passTarget(s: SimState): { id: number; nick: string } | null {
    const g = this.mine();
    if (!g || g.qid !== "relay" || !g.started || g.holder !== this.self || s.interior) return null;
    const p = s.player;
    let best: { id: number; nick: string } | null = null, bd = 5;
    for (const m of g.members) {
      if (m === this.self) continue;
      const o = this.member(m);
      if (!o || o.interior) continue;
      const d = d2(o.x, o.z, p.x, p.z);
      if (d < bd) {
        bd = d;
        best = { id: m, nick: this.nick(m) };
      }
    }
    return best;
  }
  pass(s: SimState): boolean {
    const g = this.mine();
    const t = this.passTarget(s);
    if (!g || !t) return false;
    g.legs.set(this.self, g.myLeg);
    return this.send("pass", g.qid, [g.host, t.id, Math.round(g.myLeg)]);
  }

  // ------------------------------------------------------------------ tracker
  lines(c: QCtx): { title: string; step: string; prog: string; who: string; target: Target | null } | null {
    const g = this.mine();
    if (!g) return null;
    const def = g.def;
    const min = def.coop!.min;
    const who = g.members.map((m) => this.nick(m) + (g.qid === "relay" && g.holder === m ? " 🏃" : "")).join(", ");
    if (!g.started) return { title: def.title, step: `Waiting for players: ${g.members.length}/${min}`, prog: `Friends join with E at ${GIVERS[def.giver].name}`, who, target: { ...c.giver(def.giver), label: GIVERS[def.giver].name, icon: "👥" } };
    let step = def.steps[0];
    let prog = "";
    let target: Target | null = null;
    const p = c.s.player;
    switch (g.qid) {
      case "group_photo": {
        const sp = c.places.summit;
        const n = g.members.filter((m) => {
          const o = this.member(m);
          return o && !o.interior && d2(o.x, o.z, sp.x, sp.z) < 35;
        }).length;
        prog = `${n}/${g.members.length} at the summit`;
        target = { ...sp, label: "Summit (group photo)", icon: "📸" };
        break;
      }
      case "relay": {
        const legs = g.members.map((m) => (m === this.self ? (g.holder === m ? g.myLeg : g.legs.get(m) ?? 0) : g.legs.get(m) ?? 0));
        const doneLegs = legs.filter((l) => l >= RELAY_LEG).length;
        if (g.holder === this.self) {
          step = doneLegs === g.members.length ? def.steps[1] : `You have the baton! Ski ${RELAY_LEG} m, then E near a teammate`;
          prog = `your leg ${Math.min(RELAY_LEG, Math.floor(g.myLeg))}/${RELAY_LEG} m · ${doneLegs}/${g.members.length} legs done`;
          target = doneLegs === g.members.length ? { ...c.places.frontBase, label: "Front Slope base (finish)", icon: "🏁" } : null;
        } else {
          step = `${this.nick(g.holder)} has the baton. Meet them to take it over`;
          prog = `${doneLegs}/${g.members.length} legs done`;
          const o = this.member(g.holder);
          target = o && !o.interior ? { x: o.x, z: o.z, label: `Baton: ${this.nick(g.holder)}`, icon: "🏃" } : null;
        }
        break;
      }
      case "shared_round": {
        const tt = now();
        const n = g.members.filter((m) => {
          const k = g.marks.get(m);
          return k && tt - k.t < 120;
        }).length;
        prog = `${n}/${g.members.length} drinks in the last 2 min`;
        break;
      }
      case "conga": {
        const v = g.host === this.self ? g.myProg : g.prog.get(g.host) ?? 0;
        prog = `${Math.floor(v)}/${CONGA_GOAL} m · leader ${this.nick(g.host)}`;
        if (g.host !== this.self) {
          const o = this.member(g.host);
          target = o && !o.interior && d2(o.x, o.z, p.x, p.z) > 10 ? { x: o.x, z: o.z, label: `Conga leader ${this.nick(g.host)}`, icon: "💃" } : null;
        }
        break;
      }
      case "carpool": {
        const ar = c.places.areena;
        target = ar ? { ...ar, label: "Areena (car pool)", icon: "🎸" } : null;
        prog = g.members.map((m) => {
          const o = this.member(m);
          return o?.mode === "drive" ? "🚗" : o?.mode === "ride" ? "💺" : "🚶";
        }).join(" ");
        break;
      }
      case "butt_race": {
        const best = Math.max(0, ...g.members.filter((m) => m !== this.self).map((m) => g.prog.get(m) ?? 0));
        prog = `you ${Math.floor(g.myProg)} m · best rival ${Math.floor(best)} m / ${BUTT_GOAL}`;
        break;
      }
    }
    return { title: def.title, step, prog, who, target };
  }
}
