/**
 * Co-op quests over the multiplayer relay. The Durable Object only validates + relays tiny
 * ["q", op, questId, data] messages (data[0] = the group's host id); every client works out the group
 * state from those messages plus the players' normal state broadcasts (positions, modes, interiors,
 * flags), so the server stays dumb:
 *
 *   open    host started a group (everyone online sees a chat line + 👥 over the giver)
 *   roster  host re-announces the member list (on joins / new arrivals, every 5 s while recruiting and
 *           every 15 s once running, so late arrivals see the group)
 *   join    a player joins: [host] — or REjoins after a reconnect: [host, oldId] (every client swaps the
 *           old id for the new one, so the group survives a dropped connection)
 *   leave   a player leaves; when the host leaves, the lowest remaining id leads (every client agrees)
 *   done    someone saw the goal met: every member gets the reward (data[1] = winner for races)
 *   pass    relay baton handed on: [host, target, metres carried]
 *   mark    shared round: [host, venueId] when a member buys a drink in a bar
 *   prog    progress: [host, value, flag] (butt race metres per member, conga metres from the host;
 *           conga flag 1 = the line broke and the count was reset)
 *
 * Who decides: the host for group photo / shared round / conga / car pool, the baton holder for the
 * relay, each racer for the butt race. Duplicate "done"s are harmless (the group is gone after the first).
 *
 * Robustness (real two-player play):
 *  - messages resolve to a group by key (host:qid) and, failing that, by quest id + sender membership,
 *    so a message sent just before a host hand-over still lands;
 *  - finished / left groups leave a tombstone, so a roster already in flight can't resurrect them;
 *  - a member whose connection drops is "away" for AWAY_GRACE s before being dropped (the host is only
 *    replaced after that), and the dropped player rejoins with its new id when it reconnects in time;
 *  - a "done" that didn't come back from the server is re-sent; "open"/"join" that get no echo say so.
 */
import { F } from "../net/protocol";
import type { SimState } from "../sim";
import { GIVERS, QUEST_BY_ID, type QCtx, type QuestDef, type Target } from "./defs";

export interface CoopNet {
  selfId: number;
  readonly remotes: {
    readonly map: Map<number, { nick: string; cur: { x: number; z: number; interior: string; mode: string; flags: number; veh: number; vcol: number } | null }>;
  };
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
  /** conga / butt race: local "not counting" time (for the warning toast) */
  warnT: number;
  warned: boolean;
  rosterT: number;
  /** local time last heard of (non-member groups expire) */
  seen: number;
  started: boolean;
  doneSent: boolean;
  doneT: number;
  /** member id -> local time they vanished from the room (reconnect grace) */
  away: Map<number, number>;
  /** we rejoined after a reconnect: local time, until another member confirms (0 = confirmed) */
  rejoinT: number;
  /** member id -> local time their join arrived (stale rosters don't kick them) */
  joinedAt: Map<number, number>;
}

interface MemberState {
  x: number;
  z: number;
  mode: string;
  interior: string;
  butt: boolean;
  /** driving their own vehicle (not a taxi / passenger) */
  driving: boolean;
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
const BUTT_NEAR = 50;
const CONGA_GOAL = 150;
/** conga spacing: the quest text says 8 m; remote positions lag a little, so allow a bit more */
const CONGA_GAP = 9.5;
const CONGA_GRACE = 6;
const PHOTO_R = 35;
const CARPOOL_R = 60;
/** a member who vanished from the room stays in the group this long (s) */
const AWAY_GRACE = 45;
/** we rejoin our group after a reconnect if we were gone less than this (s) */
const REJOIN_MAX = 40;
const TOMB_S = 60;
/** a roster that doesn't list a member who joined this recently is older than their join */
const JOIN_FRESH = 5;

export class Coop {
  readonly groups = new Map<string, Group>();
  private s: SimState | null = null;
  /** finished / left group keys -> local time until which late messages about them are ignored */
  private tombs = new Map<string, number>();
  /** last non-zero self id + when we went offline (0 = online) */
  private lastSelf = 0;
  private offSince = 0;
  private offToasted = false;
  /** "open" / "join" sent, waiting for the server echo */
  private pending: { op: string; qid: string; t: number } | null = null;
  private known = new Set<number>();

  constructor(
    private net: CoopNet | null,
    private h: CoopHooks,
  ) {
    if (net) net.onQuest = (id, nick, op, qid, data) => this.receive(id, nick, op, qid, data);
  }

  get online(): boolean {
    return !!this.net?.client.isOnline && !!this.net.sendQuest;
  }
  /** our id; while offline the last id we had (our group is kept for a reconnect) */
  get self(): number {
    return this.net?.selfId || this.lastSelf;
  }

  /** The group the local player is in (at most one). */
  mine(): Group | null {
    const self = this.self;
    if (!self) return null;
    for (const g of this.groups.values()) if (g.members.includes(self)) return g;
    return null;
  }

  /** Open groups for a giver that the local player could join. */
  joinable(giver: string): Group[] {
    const out: Group[] = [];
    for (const g of this.groups.values())
      if (g.def.giver === giver && !g.members.includes(this.self) && (!g.def.coop?.max || g.members.length < g.def.coop.max)) out.push(g);
    return out;
  }

  private send(op: string, qid: string, data: (number | string)[]): boolean {
    if (!this.online) return false;
    return this.net!.sendQuest!(op, qid, data);
  }

  start(def: QuestDef): boolean {
    if (!this.online || this.mine()) return false;
    const ok = this.send("open", def.id, [this.self]);
    if (ok) this.pending = { op: "open", qid: def.id, t: now() };
    else this.h.toast("Couldn't reach the server. Try again in a moment.", "bad");
    return ok;
  }
  join(g: Group): boolean {
    if (this.mine()) return false;
    const ok = this.send("join", g.qid, [g.host]);
    if (ok) this.pending = { op: "join", qid: g.qid, t: now() };
    else this.h.toast("Couldn't reach the server. Try again in a moment.", "bad");
    return ok;
  }
  leave(): void {
    const g = this.mine();
    if (!g) return;
    this.send("leave", g.qid, [g.host]);
    this.bury(g, 5); // short: a roster already in flight still lists us; after that we may join again
    this.h.toast(`You left '${g.def.title}'.`, "info");
  }

  /** Drop a group and ignore late messages about it for `s` seconds. */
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
    // the new conga leader carries on from the last count we heard
    if (g.qid === "conga" && host === this.self) g.myProg = Math.max(g.myProg, g.prog.get(old) ?? 0);
  }

  /** Replace a member id (reconnect): members, host, baton, legs, progress, marks. */
  private swapId(g: Group, oldId: number, id: number): void {
    g.members = g.members.map((m) => (m === oldId ? id : m)).filter((m, i, a) => a.indexOf(m) === i);
    if (!g.members.includes(id)) g.members.push(id);
    if (g.holder === oldId) g.holder = id;
    for (const map of [g.legs, g.prog, g.marks, g.nicks] as Map<number, unknown>[]) {
      if (map.has(oldId)) {
        map.set(id, map.get(oldId));
        map.delete(oldId);
      }
    }
    g.away.delete(oldId);
    g.away.delete(id);
    if (g.host === oldId) this.rekey(g, id);
  }

  /** The group a message is about: by key, else (host changed hands meanwhile) by quest + sender. */
  private resolve(host: number, qid: string, sender: number, alt: number): Group | undefined {
    const g = this.groups.get(`${host}:${qid}`);
    if (g) return g;
    for (const o of this.groups.values())
      if (o.qid === qid && (o.members.includes(sender) || o.members.includes(host) || (alt > 0 && o.members.includes(alt)))) return o;
    return undefined;
  }

  // ------------------------------------------------------------------ messages
  private receive(id: number, nick: string, op: string, qid: string, data: unknown[]): void {
    const def = QUEST_BY_ID.get(qid);
    if (!def?.coop) return;
    const host = Number(data[0]);
    if (!Number.isFinite(host)) return;
    const key = `${host}:${qid}`;
    const self = this.self;
    if (id === self && this.pending && this.pending.op === op && this.pending.qid === qid) this.pending = null;
    if (op !== "open" && (this.tombs.get(key) ?? 0) > now() && !this.groups.has(key)) return; // late message for a finished / left group
    let g = op === "open" ? this.groups.get(key) : this.resolve(host, qid, id, op === "join" && typeof data[1] === "number" ? data[1] : 0);
    const mk = (): Group => {
      const ng: Group = {
        key,
        qid,
        def,
        host,
        members: [host],
        nicks: new Map(),
        holder: host,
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
        seen: now(),
        started: false,
        doneSent: false,
        doneT: 0,
        away: new Map(),
        rejoinT: 0,
        joinedAt: new Map(),
      };
      this.groups.set(key, ng);
      return ng;
    };
    if (g) {
      g.seen = now();
      g.nicks.set(id, nick);
      // a message from another member confirms our rejoin
      if (g.rejoinT && id !== self && g.members.includes(id)) g.rejoinT = 0;
    }
    switch (op) {
      case "open": {
        if (id !== host) return;
        this.tombs.delete(key);
        if (g) this.groups.delete(key);
        g = mk();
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
        // we're already in another group for this quest: ignore (a stale re-announcement)
        const mineG = this.mine();
        if (mineG && mineG !== g && list.includes(self)) return;
        if (!g) g = mk();
        else if (g.host !== host) this.rekey(g, host);
        const wasIn = g.members.includes(self);
        // members whose join is newer than this roster (it crossed their join on the wire) stay in
        const tn = now();
        const keep = g.members.filter((m) => !list.includes(m) && (tn - (g!.joinedAt.get(m) ?? -99) < JOIN_FRESH || (m === self && g!.rejoinT > 0)));
        g.members = [...list, ...keep];
        if (wasIn && !g.members.includes(self)) {
          this.bury(g);
          const full = g.def.coop?.max && list.length >= g.def.coop.max;
          this.h.toast(
            full
              ? `👥 '${def.title}' is full (${g.def.coop!.max} max). Ask the group to finish first, or start your own.`
              : `👥 You're no longer in '${def.title}'. Talk to ${GIVERS[def.giver].name} to join again.`,
            "bad",
          );
          return;
        }
        if (list.includes(self)) g.rejoinT = 0;
        this.checkStart(g);
        return;
      }
      case "join": {
        if (!g) return;
        const oldId = typeof data[1] === "number" ? data[1] : 0;
        if (oldId && oldId !== id && g.members.includes(oldId)) {
          // reconnect: same player, new id
          if (id !== self) {
            this.swapId(g, oldId, id);
            if (g.members.includes(self)) {
              this.h.toast(`📡 ${nick} is back in '${def.title}'.`, "good");
              // the rejoiner leads: confirm with a (harmless) re-join of our own, else the host re-announces
              if (g.host === id) this.send("join", qid, [g.host]);
            }
          }
          if (g.host === self) this.send("roster", qid, [g.host, ...g.members]);
          return;
        }
        const max = def.coop.max ?? 99;
        const was = g.members.includes(id);
        if (!was && g.members.length >= max) {
          if (g.host === self) this.send("roster", qid, [g.host, ...g.members]); // tells the joiner it's full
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
        if (g.host === self) this.send("roster", qid, [g.host, ...g.members]);
        this.checkStart(g);
        return;
      }
      case "leave": {
        if (!g) return;
        if (id === self) return; // we already dropped it locally
        const wasHost = id === g.host;
        g.members = g.members.filter((m) => m !== id);
        g.away.delete(id);
        const iAmIn = g.members.includes(self);
        if (!g.members.length) {
          this.bury(g);
          return;
        }
        if (wasHost) this.rekey(g, Math.min(...g.members));
        if (g.holder === id) g.holder = g.host;
        if (iAmIn) {
          const lead = wasHost ? ` ${g.host === self ? "You lead now" : `${this.name(g, g.host)} leads now`}.` : "";
          const short = g.members.length < def.coop.min ? ` Paused: need ${def.coop.min - g.members.length} more (E at ${GIVERS[def.giver].name}).` : "";
          this.h.toast(`👥 ${nick} left '${def.title}'.${lead}${short}`, short ? "bad" : "info");
        }
        if (g.host === self) this.send("roster", qid, [g.host, ...g.members]);
        return;
      }
      case "done": {
        if (!g) return;
        this.bury(g);
        if (!g.members.includes(self)) return;
        const winner = typeof data[1] === "number" ? data[1] : -1;
        let extra = "";
        let bonus = 0;
        if (qid === "butt_race" && winner > 0) {
          extra = winner === self ? " YOU WON the race!" : ` ${winner === id ? nick : this.name(g, winner)} won the race.`;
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
        if (g.members.includes(self)) {
          const all = g.members.every((q) => (g!.legs.get(q) ?? 0) >= RELAY_LEG);
          const next = all ? "Everyone has skied a leg: bring it to Pirjo at the Front Slope base!" : `Ski ${RELAY_LEG} m with it.`;
          this.h.toast(
            target === self ? `🏃 ${nick} handed YOU the baton! ${next}` : `🏃 ${id === self ? "You" : nick} passed the baton to ${this.name(g, target)}.`,
            target === self ? "good" : "info",
          );
        }
        return;
      }
      case "mark": {
        if (!g || typeof data[1] !== "string") return;
        g.marks.set(id, { venue: data[1], t: now() });
        if (g.members.includes(self) && g.started) {
          const missing = g.members.filter((m) => m !== id && !g!.marks.has(m)).map((m) => this.name(g!, m));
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
      case "prog": {
        if (!g) return;
        const v = Number(data[1]) || 0;
        const prev = g.prog.get(id) ?? 0;
        g.prog.set(id, v);
        if (qid === "conga" && id !== self && id === g.host && g.members.includes(self) && data[2] === 1 && prev > 0) {
          this.h.toast("💃 The conga line broke and the count restarts! Bunch up behind the leader (≤ 8 m, walking, outdoors).", "bad");
        }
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

  /** Offline / reconnect bookkeeping. False = skip the rest of the tick. */
  private connection(t: number): boolean {
    const net = this.net;
    if (!net) return false;
    const id = net.selfId;
    if (!this.online || !id) {
      // offline: drop announcements, keep our own group a while for the reconnect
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
        this.h.toast(`📡 Offline too long: you dropped out of '${g.def.title}'. Rejoin at ${GIVERS[g.def.giver].name} once you're back.`, "bad");
      }
      return false;
    }
    const old = this.lastSelf;
    const away = this.offSince ? t - this.offSince : 0;
    this.offSince = 0;
    this.offToasted = false;
    this.lastSelf = id;
    if (old && old !== id) {
      // new connection, new id: rejoin our group if we were only gone briefly
      let g: Group | null = null;
      for (const o of this.groups.values()) if (o.members.includes(old)) g = o;
      if (g) {
        if (away > REJOIN_MAX) {
          this.groups.delete(g.key);
        } else {
          this.swapId(g, old, id);
          g.rejoinT = t;
          g.joinedAt.set(id, t);
          g.doneSent = false;
          this.send("join", g.qid, [g.host, old]);
          this.h.toast(`📡 Back online: rejoining '${g.def.title}'…`, "info");
        }
      }
      this.known.clear();
    }
    return true;
  }

  tick(s: SimState, c: QCtx): void {
    this.s = s;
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
    const self = this.self;
    const remotes = this.net!.remotes.map;
    // somebody new arrived: hosts re-announce right away so they see the group
    let arrived = false;
    for (const id of remotes.keys())
      if (!this.known.has(id)) {
        this.known.add(id);
        arrived = true;
      }
    for (const id of this.known) if (!remotes.has(id)) this.known.delete(id);

    for (const g of [...this.groups.values()]) {
      // members who vanished from the room: away for a grace period (reconnects), then dropped
      const before = g.members.length;
      const mineG = g.members.includes(self);
      for (const m of g.members) {
        if (m === self) continue;
        if (remotes.has(m)) {
          if (g.away.has(m) && mineG) this.h.toast(`📡 ${this.name(g, m)} is back.`, "good");
          g.away.delete(m);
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
        // host gone for good: the lowest id takes over (every client agrees)
        this.rekey(g, Math.min(...g.members));
        if (mineG) this.h.toast(`👥 ${g.host === self ? "You lead" : `${this.name(g, g.host)} leads`} '${g.def.title}' now.`, "info");
      }
      if (g.holder > 0 && !g.members.includes(g.holder)) g.holder = g.host;
      if (!mineG) {
        if (t - g.seen > 60) this.groups.delete(g.key); // stale announcement
        continue;
      }
      g.seen = t;
      if (g.rejoinT && t - g.rejoinT > 8) {
        // nobody answered our rejoin: the group finished or broke up while we were away
        this.bury(g);
        this.h.toast(`👥 '${g.def.title}' finished or broke up while you were offline. Talk to ${GIVERS[g.def.giver].name} to start again.`, "bad");
        continue;
      }
      if (g.host === self) {
        g.rosterT -= c.dt;
        if (g.rosterT <= 0 || arrived || before !== g.members.length) {
          g.rosterT = g.started ? 15 : 5;
          this.send("roster", g.qid, [g.host, ...g.members]);
        }
      }
      if (g.doneSent && t - g.doneT > 5) g.doneSent = false; // no echo: send it again
      if (!g.started || g.doneSent || g.rejoinT) continue;
      if (g.members.length < (g.def.coop?.min ?? 2)) continue; // paused: somebody left
      if (g.away.size) continue; // paused: waiting for a reconnect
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

  /** Conga: is the line OK? why not (for the tracker / warnings). */
  private congaCheck(g: Group): { ok: boolean; why: string } {
    const ms = g.members.map((m) => this.member(m));
    const bad: string[] = [];
    g.members.forEach((id, i) => {
      const m = ms[i];
      const n = this.name(g, id);
      if (!m) bad.push(`${n} not in sight`);
      else if (m.interior) bad.push(`${n} is indoors`);
      else if (m.mode !== "walk" && m.mode !== "crashed") bad.push(m.mode === "ski" ? `${n}: skis off (Q)` : `${n} must walk`);
      else if (!ms.some((o, j) => j !== i && o && d2(m.x, m.z, o.x, o.z) <= CONGA_GAP)) bad.push(`${n} too far from the line`);
    });
    return { ok: !bad.length, why: bad.slice(0, 2).join(" · ") };
  }

  /** Throttled "this doesn't count right now" toast for the local member. */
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
          if (venue) this.send("mark", g.qid, [g.host, venue.slice(0, 32)]);
        }
        if (!host) break;
        const tt = now();
        const marks = g.members.map((m) => g.marks.get(m));
        if (marks.every((m) => m && tt - m.t < 120) && new Set(marks.map((m) => m!.venue)).size === 1) this.done(g);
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

  // ------------------------------------------------------------------ E: relay hand-off
  passTarget(s: SimState): { id: number; nick: string } | null {
    const g = this.mine();
    if (!g || g.qid !== "relay" || !g.started || g.holder !== this.self || s.interior || !this.online) return null;
    const p = s.player;
    let best: { id: number; nick: string } | null = null,
      bd = 6;
    for (const m of g.members) {
      if (m === this.self) continue;
      const o = this.member(m);
      if (!o || o.interior) continue;
      const d = d2(o.x, o.z, p.x, p.z);
      if (d < bd) {
        bd = d;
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

  // ------------------------------------------------------------------ tracker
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
        if (!me?.butt) step = "Sit down on a slope (no skis: Q) and slide next to a rival";
        break;
      }
    }
    return { title: def.title, step, prog, who, target };
  }
}
