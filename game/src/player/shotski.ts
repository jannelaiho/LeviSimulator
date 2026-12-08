/**
 * (shotski) Shot ski glue: an old downhill ski with 4–6 shot glasses screwed on top, ordered at the bar
 * (outdoor après-ski bar counters: E "Order at the bar"; inside bars / clubs: appended to the bar menu),
 * held at chest height by a row of people and tipped together on "now". The sim side (money, slots,
 * countdown, timing, intox, NPC invitations) is src/sim/shotski.ts; this file draws the ski, the NPC
 * guests who fill empty slots, the arm / head poses, the speech bubbles and the small HUD line, and
 * syncs rounds over the quest relay (qid "shotski", src/net/protocol.ts validShotski).
 *
 *   const shotski = new ShotSkiGlue({ ... });   // main.ts, after quests (chains net.onQuest)
 *   shotski.update(dt, clock)                   // each frame, before npcs.update / interiors.frame
 *   shotski.onKey(code)                         // Space = drink on "KIPPIS"
 *   shotski.extendMenu(sub, entries) / onPick(e)  // indoor bar menu
 *   shotski.onOpenSlots = (x, z, interior, free) => …  // a ski with free slots is out (for social.offer)
 */
import * as THREE from "three";
import type { Command, SimState, SimWorld } from "../sim";
import type { MenuEntry } from "../sim/items";
import { ITEMS } from "../sim/items";
import type { ItemId } from "../sim/types";
import {
  GO_T,
  INVITE_LINES,
  SKI_AFTER,
  SKI_BEAT,
  SKI_GOOD,
  SKI_READY,
  SKI_LINES,
  SKI_MAX,
  SKI_MIN,
  SKI_MISS,
  SKI_SPACING,
  SKI_TIP_END,
  glassPrice,
  lineIndex,
  outcomeOf,
  packRes,
  rowCentre,
  slotPos,
  unpackRes,
  type ShotRun,
  type SkiOutcome,
} from "../sim/shotski";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body, Ctx } from "../npc/common";
import { lodFor } from "../npc/common";
import { Bubbles } from "../npc/talk";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { makeLook } from "../npc/look";
import { Rng } from "../npc/rng";
import { stridePhase, walkPose } from "../npc/anim";
import type { Spot } from "../interiors/layout";
import type { InteriorSystem } from "../interiors";
import type { Avatar } from "./avatar";
import { available, PRIORITY, registerAction } from "./actions";
import { inSpot, outdoorCounter, scratchSpot, SPOT_SLACK, spotDistance } from "../world/spots";
import { remoteSki, shotSkiPose, skiTip, type SkiPoseState } from "./shotskiPose";
import { SHOTSKI_QID, wireToYaw, yawToWire } from "../net/protocol";

/** what the glue needs from the multiplayer layer (src/net/index.ts Net) */
interface NetLike {
  selfId: number;
  sendQuest(op: string, qid: string, data: (number | string)[]): boolean;
  onQuest?: (id: number, nick: string, op: string, qid: string, data: unknown[]) => void;
  remotes: { map: Map<number, { id: number; nick: string; cur: { x: number; y: number; z: number; interior: string; mode: string } | null }> };
}

export interface ShotSkiOptions {
  scene: THREE.Scene;
  world: World;
  simWorld: SimWorld;
  npcs: NpcSystem;
  avatar: Avatar;
  interiors: InteriorSystem;
  net: NetLike;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  /** (round 4) the camera rig: a side view of the row during the countdown, restored afterwards */
  rig?: { yaw: number; pitch: number; dist: number; autoFollow: boolean };
  hooks: {
    /** a counter on the choice wheel (main.ts openCounter: picks go through pickEntry, so onPick below sees ours) */
    openCounter(title: string, idle: string, line: string, rows: () => MenuEntry[], keep: () => boolean): void;
  };
}

/** one ski on this client's screen: the local sim's round, or a remote player's (from messages) */
interface View {
  key: string;
  host: number;
  id: number;
  local: boolean;
  x: number;
  z: number;
  yaw: number;
  slots: number;
  inside: string;
  /** -2 me, -1 empty, 0 NPC, >0 player id */
  who: number[];
  phase: "gather" | "count" | "after";
  t: number;
  /** per slot outcome (0 unknown) and press offset (s) */
  res: number[];
  offs: number[];
}

/** a remote player's round as seen from here */
interface RemoteRun {
  host: number;
  id: number;
  x: number;
  z: number;
  yaw: number;
  slots: number;
  inside: string;
  who: number[];
  /** performance.now() of the last "open" (gather), the "prog" (count start) */
  seen: number;
  t0: number;
  prog: number;
  npc: number;
}

interface Walker {
  sx: number;
  sz: number;
  t0: number;
  look: Look;
  seed: number;
  phase: number;
  /** indoor: the room's NPC who walked over (src/interiors/life.ts spot) */
  spot?: Spot;
  /** walking back after the round */
  back?: { x: number; z: number; t0: number; yaw: number };
}

interface ViewData {
  mesh: SkiMesh;
  walkers: Map<number, Walker>;
  said: Set<number>;
  born: number;
  from: { x: number; z: number } | null;
  inside: string;
}

/** reused for each outdoor counter checked */
const _barSpot = scratchSpot("counter");
const now = () => performance.now() / 1000;
const sm = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
/** (shotski) players joining each other's ski with E: off for this release until it's tested with two browsers (viewing remote skis stays on) */
const JOIN_ON = true;
const WALK = 1.35;
/** a ski is held this far in front of the row (m) and this high above the floor (m) */
const SKI_FWD = 0.32;
const SKI_Y = 1.2;
/** roles in a room that never leave their post for a shot ski */
const STAFF_ROLE = /bartender|DJ|bouncer|singer|guitar|bass|drum|keyboard|chef|waiter|barista|reception|cashier|clerk|arm wrestler|darts|band|toilet/i;

export class ShotSkiGlue {
  private bubbles = new Bubbles(document.body);
  private hud: HTMLDivElement;
  /** the centred minigame overlay (get ready, 3 · 2 · 1 · KIPPIS, timing meter, result) */
  private mg: {
    root: HTMLDivElement;
    kick: HTMLDivElement;
    big: HTMLDivElement;
    sub: HTMLDivElement;
    meter: HTMLDivElement;
    marker: HTMLDivElement;
    hit: HTMLDivElement;
    key: string;
    fade: number;
  };
  /** the camera as it was before the round (restored after) */
  private cam: { yaw: number; pitch: number; dist: number; follow: boolean } | null = null;
  /** the last round this client ran (for "Toinen kierros?") */
  private prev: {
    slots: number;
    me: number;
    x: number;
    z: number;
    yaw: number;
    inside: string;
    phase: string;
    host: number;
    from: { x: number; z: number } | null;
  } | null = null;
  private again: { slots: number; me: number; x: number; z: number; yaw: number; inside: string; until: number; from: { x: number; z: number } | null } | null =
    null;
  private remote = new Map<string, RemoteRun>();
  private data = new Map<string, ViewData>();
  private views: View[] = [];
  private marks = new Map<string, number>();
  private pendingJoin: { key: string; t: number } | null = null;
  private sent = { key: "", open: 0, roster: "", phase: "", mark: false, free: -1 };
  private lastLocal: { key: string; host: number; id: number; me: number; phase: string } | null = null;
  private nearT = 0;
  private nearSent = false;
  private inviter: { body?: Body; spot?: Spot; said: boolean } | null = null;
  private indoorBatch = new CharacterBatch(SKI_MAX, "shotski-indoor");
  private batchIn: THREE.Scene | null = null;
  private pose = newPose();
  private local: SkiPoseState | null = null;
  private clock = 0;
  private bubblesWhere = "";
  /** called when a ski with free slots is out on this client (local host, gathering): x/z world or interior-local */
  onOpenSlots: ((x: number, z: number, interior: string | null, free: number) => void) | null = null;

  constructor(private o: ShotSkiOptions) {
    this.hud = document.createElement("div");
    this.hud.className = "panel hud-shotski";
    this.hud.style.cssText =
      "position:absolute;left:50%;bottom:124px;transform:translateX(-50%);padding:4px 12px;font:600 14px/20px var(--f-body);white-space:nowrap;display:none;letter-spacing:.02em;opacity:.92";
    o.hudRoot.append(this.hud);
    this.mg = this.buildOverlay(o.hudRoot);

    // multiplayer: shot ski messages ride on the quest relay; everything else goes on to the quests
    const net = o.net;
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid === SHOTSKI_QID) this.receive(id, op, data);
      else prev?.(id, nick, op, qid, data);
    };

    // local player's pose outdoors (wraps whatever was there: emotes, minigames)
    const prevEmote = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const L = this.local;
      if (L && !this.o.getState().interior && (mode === "walk" || mode === "ski")) {
        const skis = t.skis;
        shotSkiPose(t, L, time);
        t.skis = skis === 1 ? 1 : 0;
        return 14;
      }
      return prevEmote ? prevEmote(t, mode, time) : null;
    };
    // indoors: the local figure (last word after bar fights) and the room's NPCs who walk over to the ski
    const life = o.interiors.lifeView;
    const prevP = life.pFight;
    life.pFight = (p, d, t, look) => {
      const snap = prevP ? prevP(p, d, t, look) : false;
      if (!snap && this.local && this.o.getState().interior) shotSkiPose(p, this.local, this.clock);
      return snap;
    };
    const prevN = life.npcFight;
    life.npcFight = (spot, p, d, t, look) => {
      prevN?.(spot, p, d, t, look);
      this.npcHook(spot, p, d);
    };

    // outdoor NPC guests at the ski
    o.npcs.extras.push((c) => this.drawOutdoor(c));

    // E: order at an outdoor bar counter while facing it (above cars parked by the bar; below things at your feet)
    registerAction({
      id: "shotski:bar",
      priority: PRIORITY.pickUp - 5,
      label: (s) => (!s.shotski?.run && this.counterNear(s) ? "Order at the bar" : null),
      at: (s) => {
        // (prompt2) competing targets: the counter point (a venue door you walk into wins)
        const b = this.counterNear(s) as (Body & { hx?: number; hz?: number }) | null;
        return b ? { x: b.hx ?? b.x, z: b.hz ?? b.z } : null;
      },
      run: (s) => {
        const b = this.counterNear(s);
        if (!b) return false;
        b.onTalk?.(s.player.x, s.player.z);
        this.openOutdoorMenu();
      },
    });
    // E: join a remote player's ski with a free slot
    registerAction({
      id: "shotski:join",
      priority: PRIORITY.interior + 20,
      where: "both",
      label: (s) => {
        const v = this.joinable(s);
        return v ? `Join the shot ski${this.pendingJoin?.key === v.key ? "…" : ""}` : null;
      },
      run: (s) => {
        const v = this.joinable(s);
        if (!v) return false;
        const me = this.here(s);
        let best = -1,
          bd = Infinity;
        for (let i = 0; i < v.slots; i++) {
          if (v.who[i] !== -1) continue;
          const sp = slotPos(v.x, v.z, v.yaw, v.slots, i);
          const d = Math.hypot(sp.x - me.x, sp.z - me.z);
          if (d < bd) (bd = d), (best = i);
        }
        if (best < 0) return false;
        if (this.o.net.sendQuest("join", SHOTSKI_QID, [v.host, v.id, best])) this.pendingJoin = { key: v.key, t: now() };
      },
    });
    // E while holding a ski: nothing (hides the bar's "Order at the bar" and friends until the round is over)
    registerAction({
      id: "shotski:busy",
      priority: PRIORITY.interior + 30,
      where: "both",
      label: (s) => (s.shotski?.run ? "" : null),
      run: () => {},
    });
    // Q: let go of the ski before the countdown (walking away does the same)
    registerAction({
      id: "shotski:leave",
      key: "Q",
      priority: PRIORITY.drive + 50,
      where: "both",
      label: (s) => (s.shotski?.run?.phase === "gather" ? "Let go of the shot ski" : null),
      run: (s, cmds) => {
        if (s.shotski?.run?.phase !== "gather") return false;
        cmds.push({ type: "shotski", cmd: { a: "leave" } });
      },
    });
    // E: an NPC group invited you
    registerAction({
      id: "shotski:accept",
      priority: PRIORITY.interior + 25,
      where: "both",
      label: (s) => (s.shotski?.inv && !s.shotski.run ? "Join their shot ski" : null),
      run: (s) => {
        const inv = s.shotski?.inv;
        if (!inv) return false;
        const me = 1;
        const h = this.here(s);
        const yaw = s.interior ? s.interior.yaw : s.player.yaw;
        const c = rowCentre(h.x, h.z, yaw, inv.slots, me);
        this.o.commands.push({
          type: "shotski",
          cmd: { a: "accept", me, x: c.x, z: c.z, yaw, inside: s.interior?.id ?? "", mp: this.othersNear(s, c.x, c.z) },
        });
      },
    });
    // E right after a round you ran: same row, same ski, paid again
    registerAction({
      id: "shotski:again",
      priority: PRIORITY.interior + 22,
      where: "both",
      label: (s) => {
        const a = this.againHere(s);
        return a ? `Toinen kierros? Another shot ski (€${glassPrice(s, this.o.simWorld) * a.slots})` : null;
      },
      run: (s) => {
        const a = this.againHere(s);
        if (!a) return false;
        this.again = null;
        this.pendingFrom = a.from;
        this.o.commands.push({
          type: "shotski",
          cmd: { a: "order", slots: a.slots, me: a.me, x: a.x, z: a.z, yaw: a.yaw, inside: a.inside, mp: this.othersNear(s, a.x, a.z) },
        });
      },
    });
  }

  // ------------------------------------------------------------------ menus

  /** Indoor bar menus: the shot ski goes at the very end (drink number keys stay as they were). */
  extendMenu(sub: string, entries: MenuEntry[]): MenuEntry[] {
    if (sub !== "at the bar") return entries;
    const s = this.o.getState();
    if (!s.interior) return entries;
    return [...entries, this.entry(s)];
  }

  /** Menu pick: true if it was the shot ski. */
  onPick(e: MenuEntry): boolean {
    if (e.id !== "shotski") return false;
    // the counter's wheel closes after this row by itself (src/ui/counterChoices.ts)
    this.order(this.o.getState());
    return true;
  }

  private slotsFor(s: SimState): number {
    const h = this.here(s);
    let n = 0;
    for (const r of this.o.net.remotes.map.values()) {
      const c = r.cur;
      if (c && (c.interior || "") === (s.interior?.id ?? "") && Math.hypot(c.x - h.x, c.z - h.z) < 8) n++;
    }
    return Math.max(SKI_MIN, Math.min(SKI_MAX, n + 2));
  }

  private entry(s: SimState): MenuEntry {
    const n = this.slotsFor(s);
    const g = glassPrice(s, this.o.simWorld);
    return { kind: "action", id: "shotski", label: `Shot ski: ${n} glasses on an old downhill ski (€${g} a glass)`, short: "Shot ski", price: g * n };
  }

  private openOutdoorMenu(): void {
    // the bar menu's drinks (same order as indoors; the outdoor till charges list price) + the ski last
    const ids: ItemId[] = ["beer", "lonkero", "cider", "kossu", "salmari", "fisu", "jager", "vissy", "teraglogi", "minttu", "kuohari", "metri", "water"];
    this.o.hooks.openCounter(
      "Après-ski bar",
      "Outdoor bar",
      'The bartender blows on her fingers. "Quick, before the beer freezes."',
      () => {
        const rows = ids.map((id): MenuEntry => ({ kind: "item", id, label: ITEMS[id].name, price: ITEMS[id].price }));
        rows.push(this.entry(this.o.getState()));
        return rows;
      },
      () => !!this.counterNear(this.o.getState()),
    );
  }

  /** Row placement for an order: facing the counter, the buyer near the middle. */
  private order(s: SimState): void {
    const slots = this.slotsFor(s);
    const h = this.here(s);
    let yaw: number;
    let from: { x: number; z: number } | null = null;
    if (s.interior) {
      const lay = this.o.interiors.layout(s.interior.id);
      const bar = lay?.points.filter((q) => q.kind === "bar").sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))[0];
      yaw = bar && Math.hypot(bar.x - h.x, bar.z - h.z) > 0.3 ? Math.atan2(-(bar.x - h.x), -(bar.z - h.z)) : s.interior.yaw;
      if (bar) {
        from = { x: bar.x, z: bar.z };
        // the bar point is at the counter's edge: stand far enough back that the ski (held SKI_FWD out) clears it
        const dx = h.x - bar.x,
          dz = h.z - bar.z,
          dd = Math.hypot(dx, dz);
        const ux = dd > 0.2 ? dx / dd : Math.sin(yaw),
          uz = dd > 0.2 ? dz / dd : Math.cos(yaw);
        if (dd < 1.05) {
          h.x = bar.x + ux * 1.05;
          h.z = bar.z + uz * 1.05;
        }
      }
    } else {
      const b = this.counterNear(s) as (Body & { hx?: number; hz?: number; hyaw?: number }) | null;
      if (b) {
        const hx = b.hx ?? b.x,
          hz = b.hz ?? b.z;
        yaw = Math.atan2(-(hx - h.x), -(hz - h.z));
        from = { x: hx, z: hz };
      } else yaw = s.player.yaw;
    }
    const me = Math.floor((slots - 1) / 2);
    if (from && !s.interior) {
      // outdoors: step back from the counter a little, so the row doesn't stand in the counter crowd
      const dx = h.x - from.x,
        dz = h.z - from.z,
        dd = Math.hypot(dx, dz);
      if (dd > 0.2 && dd < 2.7) {
        h.x = from.x + (dx / dd) * 2.7;
        h.z = from.z + (dz / dd) * 2.7;
      }
    }
    const c = rowCentre(h.x, h.z, yaw, slots, me);
    this.pendingFrom = from;
    this.o.commands.push({
      type: "shotski",
      cmd: { a: "order", slots, me, x: c.x, z: c.z, yaw, inside: s.interior?.id ?? "", mp: this.othersNear(s, c.x, c.z) },
    });
  }
  private pendingFrom: { x: number; z: number } | null = null;

  // ------------------------------------------------------------------ helpers

  private here(s: SimState): { x: number; z: number } {
    return s.interior ? { x: s.interior.x, z: s.interior.z } : { x: s.player.x, z: s.player.z };
  }

  /** other players close enough to join (then the host waits a few seconds before NPCs fill the slots) */
  private othersNear(s: SimState, x: number, z: number): boolean {
    if (!this.o.net.selfId) return false;
    const inside = s.interior?.id ?? "";
    for (const r of this.o.net.remotes.map.values()) {
      const c = r.cur;
      if (c && (c.interior || "") === inside && Math.hypot(c.x - x, c.z - z) < 25) return true;
    }
    return false;
  }

  /** the outdoor bartender at a counter within reach (src/npc/pedestrians.ts "bartender" standers) */
  /** the outdoor bar counter the player stands at (its customer side, src/npc/rig.ts counterGeo), or null */
  private counterNear(s: SimState): Body | null {
    if (s.interior || (s.player.mode !== "walk" && s.player.mode !== "ski")) return null;
    const p = s.player;
    let best: Body | null = null,
      bd = Infinity;
    for (const b of this.o.npcs.hittables(this.tmpBodies)) {
      if (b.role !== "bartender" || b.fight) continue;
      const q = b as Body & { hx?: number; hz?: number; hyaw?: number };
      // the counter stands at the bartender's post, not where they wander to
      outdoorCounter(_barSpot, q.hx ?? b.x, q.hz ?? b.z, q.hyaw ?? b.yaw);
      if (!inSpot(_barSpot, p.x, p.z, b === this.barShown ? SPOT_SLACK : 0)) continue;
      const d = spotDistance(_barSpot, p.x, p.z);
      if (d < bd) (bd = d), (best = b);
    }
    this.barShown = best;
    return best;
  }
  private barShown: Body | null = null;
  private tmpBodies: Body[] = [];

  /** a remote ski still gathering with a free slot, right next to us */
  private joinable(s: SimState): View | null {
    if (!JOIN_ON || s.shotski?.run || !this.o.net.selfId) return null;
    const h = this.here(s);
    const inside = s.interior?.id ?? "";
    for (const v of this.views) {
      if (v.local || v.phase !== "gather" || v.inside !== inside || !v.who.includes(-1)) continue;
      if (Math.hypot(v.x - h.x, v.z - h.z) < 4) return v;
    }
    return null;
  }

  /** "Toinen kierros?" is on offer: a few seconds after your round, still standing in the row */
  private againHere(s: SimState): NonNullable<ShotSkiGlue["again"]> | null {
    const a = this.again;
    if (!a || s.shotski?.run || now() > a.until || (s.interior?.id ?? "") !== a.inside) return null;
    const h = this.here(s);
    const sp = slotPos(a.x, a.z, a.yaw, a.slots, a.me);
    return Math.hypot(sp.x - h.x, sp.z - h.z) < 1.6 ? a : null;
  }

  /** Space = drink on "KIPPIS". Consumed while holding a ski (no jumping with a ski in your hands). */
  onKey(code: string): boolean {
    const r = this.o.getState().shotski?.run;
    if (!r || code !== "Space") return false;
    if (r.phase === "count") this.o.commands.push({ type: "shotski", cmd: { a: "press" } });
    return true;
  }

  // ------------------------------------------------------------------ network

  private send(op: string, data: (number | string)[]): void {
    if (this.o.net.selfId) this.o.net.sendQuest(op, SHOTSKI_QID, data);
  }

  private receive(id: number, op: string, data: unknown[]): void {
    const self = this.o.net.selfId;
    const host = Number(data[0]),
      rid = Number(data[1]);
    if (!Number.isFinite(host) || !Number.isFinite(rid)) return;
    const key = `${host}:${rid}`;
    const s = this.o.getState();
    const run = s.shotski?.run ?? null;
    const mine = run && ((run.host === 0 && host === self && run.id === rid) || (run.host === host && run.id === rid));
    const num = (i: number, d = 0) => (typeof data[i] === "number" ? (data[i] as number) : d);
    switch (op) {
      case "open": {
        if (host === self || id !== host) return;
        let r = this.remote.get(key);
        if (!r) {
          r = { host, id: rid, x: 0, z: 0, yaw: 0, slots: 4, inside: "", who: [], seen: 0, t0: now(), prog: 0, npc: 0 };
          this.remote.set(key, r);
        }
        r.x = num(2) / 100;
        r.z = num(3) / 100;
        r.yaw = wireToYaw(num(4));
        r.slots = Math.max(SKI_MIN, Math.min(SKI_MAX, num(5, 4)));
        r.inside = typeof data[6] === "string" ? data[6] : "";
        if (r.who.length !== r.slots) r.who = new Array(r.slots).fill(-1);
        r.seen = now();
        return;
      }
      case "roster": {
        if (id !== host) return;
        const who = data.slice(2).map((v) => (typeof v === "number" ? v : -1));
        const r = this.remote.get(key);
        if (r) for (let i = 0; i < r.slots; i++) r.who[i] = who[i] ?? -1;
        if (mine && run!.host) this.o.commands.push({ type: "shotski", cmd: { a: "roster", host, id: rid, who: who.map((w) => (w === self ? -2 : w)) } });
        else if (r && this.pendingJoin?.key === key && !run) {
          const slot = who.indexOf(self);
          if (slot >= 0) {
            this.pendingJoin = null;
            this.o.commands.push({ type: "shotski", cmd: { a: "join", host, id: rid, slots: r.slots, slot, x: r.x, z: r.z, yaw: r.yaw, inside: r.inside } });
          } else if (!who.includes(-1)) this.pendingJoin = null; // full
        }
        return;
      }
      case "join": {
        // someone wants a slot on my ski: only while gathering, a free slot, and they really are next to it
        if (!mine || run!.host || run!.phase !== "gather" || id === self) return;
        if (run!.who.includes(id)) return;
        const rp = this.o.net.remotes.map.get(id)?.cur;
        if (!rp || (rp.interior || "") !== run!.inside || Math.hypot(rp.x - run!.x, rp.z - run!.z) > 6) return;
        let slot = num(2, -1);
        if (slot < 0 || slot >= run!.slots || run!.who[slot] !== -1) slot = run!.who.indexOf(-1);
        if (slot < 0) return;
        this.o.commands.push({ type: "shotski", cmd: { a: "slot", slot, who: id } });
        return;
      }
      case "prog": {
        if (id !== host) return;
        const r = this.remote.get(key);
        if (r) {
          r.prog = now();
          r.npc = num(2);
        }
        if (mine && run!.host) this.o.commands.push({ type: "shotski", cmd: { a: "start", host, id: rid, npc: num(2) } });
        return;
      }
      case "mark": {
        if (id === self) return;
        this.marks.set(`${key}:${num(2, -1)}`, num(3, 9999));
        return;
      }
      case "leave": {
        if (id === host) {
          const r = this.remote.get(key);
          if (r && !r.prog) this.remote.delete(key);
          if (this.pendingJoin?.key === key) this.pendingJoin = null;
          if (mine && run!.host && run!.phase === "gather") this.o.commands.push({ type: "shotski", cmd: { a: "leave" } }); // the host walked off
          return;
        }
        // a joiner walked off my ski before the countdown
        if (mine && !run!.host && run!.phase === "gather") {
          const slot = run!.who.indexOf(id);
          if (slot >= 0) this.o.commands.push({ type: "shotski", cmd: { a: "slot", slot, who: -1 } });
        }
        return;
      }
    }
  }

  /** Host / participant side: tell the room what the local sim did. */
  private sync(s: SimState): void {
    const self = this.o.net.selfId;
    const run = s.shotski?.run ?? null;
    const L = this.lastLocal;
    if (!run) {
      if (L) {
        if (L.host === 0 || L.phase === "gather") this.send("leave", [L.host || self, L.id]);
        this.lastLocal = null;
      }
      this.sent.key = "";
      return;
    }
    const host = run.host || self;
    const key = `${run.host || self || 0}:${run.id}`;
    if (this.sent.key !== key) this.sent = { key, open: 0, roster: "", phase: "", mark: false, free: -1 };
    this.lastLocal = { key, host: run.host, id: run.id, me: run.me, phase: run.phase };
    const t = now();
    if (!run.host) {
      // hosting: (re)announce while gathering, roster on every change, then the countdown
      if (run.phase === "gather" && t - this.sent.open > 2.5) {
        this.sent.open = t;
        this.send("open", [host, run.id, Math.round(run.x * 100), Math.round(run.z * 100), yawToWire(run.yaw), run.slots, run.inside]);
        this.sent.roster = "";
      }
      const who = run.who.map((w) => (w === -2 ? host : w));
      const rs = who.join(",");
      if (rs !== this.sent.roster) {
        this.sent.roster = rs;
        this.send("roster", [host, run.id, ...who]);
      }
      const free = run.phase === "gather" ? run.who.filter((w) => w === -1).length : 0;
      if (free !== this.sent.free) {
        this.sent.free = free;
        if (free > 0 && run.fillAt > 0) this.onOpenSlots?.(run.x, run.z, run.inside || null, free);
      }
      if (run.phase !== this.sent.phase && run.phase === "count")
        this.send("prog", [host, run.id, packRes(run.res.map((r, i) => (run.who[i] === 0 ? r : 0)) as SkiOutcome[])]);
    }
    this.sent.phase = run.phase;
    if (!this.sent.mark && run.res[run.me] !== 0) {
      this.sent.mark = true;
      this.send("mark", [host, run.id, run.me, run.off === null ? 9999 : Math.max(-9998, Math.min(9998, Math.round(run.off * 1000)))]);
    }
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, clock: number): void {
    this.clock = clock;
    const s = this.o.getState();
    const t = now();
    this.sync(s);
    if (this.pendingJoin && t - this.pendingJoin.t > 4) this.pendingJoin = null;

    // near a bar? (for the NPC invitations, sim/shotski.ts)
    this.nearT -= dt;
    if (this.nearT <= 0) {
      this.nearT = 0.5;
      const near = this.nearBar(s);
      if (near !== this.nearSent) {
        this.nearSent = near;
        this.o.commands.push({ type: "shotski", cmd: { a: "near", on: near } });
      }
    }

    // ---- what's on screen
    const views: View[] = [];
    const run = s.shotski?.run ?? null;
    const self = this.o.net.selfId;
    let localKey = "";
    if (run) {
      localKey = `${run.host || self || 0}:${run.id}`;
      const offs = run.who.map((w, i) => this.offFor(localKey, i, w, run.res[i], i === run.me ? run.off : null));
      const res = run.res.map((r, i) => (run.who[i] > 0 ? this.remoteRes(localKey, i, run.phase === "count" ? run.t : 0) : r));
      views.push({
        key: localKey,
        host: run.host || self,
        id: run.id,
        local: true,
        x: run.x,
        z: run.z,
        yaw: run.yaw,
        slots: run.slots,
        inside: run.inside,
        who: run.who.slice(),
        phase: run.phase,
        t: run.t,
        res,
        offs,
      });
    }
    for (const [k, r] of this.remote) {
      let phase: View["phase"] = "gather",
        rt = t - r.t0;
      if (r.prog) {
        rt = t - r.prog;
        phase = "count";
        if (rt > SKI_TIP_END) {
          phase = "after";
          rt -= SKI_TIP_END;
          if (rt > SKI_AFTER) {
            this.remote.delete(k);
            continue;
          }
        }
      } else if (t - r.seen > 6.5) {
        this.remote.delete(k);
        continue;
      }
      if (k === localKey) continue;
      const res = r.who.map((w, i) => (w === 0 ? (r.prog ? unpackRes(r.npc, i) || 1 : 0) : w > 0 ? this.remoteRes(k, i, phase === "count" ? rt : 0) : 0));
      const offs = r.who.map((w, i) => this.offFor(k, i, w, res[i], null));
      views.push({
        key: k,
        host: r.host,
        id: r.id,
        local: false,
        x: r.x,
        z: r.z,
        yaw: r.yaw,
        slots: r.slots,
        inside: r.inside,
        who: r.who.map((w) => (w === self && self ? -2 : w)),
        phase,
        t: rt,
        res,
        offs,
      });
    }
    this.views = views;

    // local player's pose state (avatar.emote / life.pFight wrappers read it)
    this.local = null;
    remoteSki.clear();
    const lv = run ? views[0] : null;
    if (lv && run) this.local = { phase: run.phase, t: run.t, out: run.res[run.me] || (run.phase === "after" ? 3 : 0), off: run.off ?? 0.5, seed: 0.7 };
    for (const v of views)
      for (let i = 0; i < v.slots; i++)
        if (v.who[i] > 0) remoteSki.set(v.who[i], { phase: v.phase, t: v.t, out: v.res[i], off: v.offs[i], seed: i * 1.7 + 0.3 });

    // ---- meshes, walkers, bubbles
    const inside = s.interior?.id ?? "";
    const keep = new Set<string>();
    for (const v of views) {
      keep.add(v.key);
      let d = this.data.get(v.key);
      if (!d) {
        d = { mesh: new SkiMesh(v.slots), walkers: new Map(), said: new Set(), born: t, from: v.local ? this.pendingFrom : null, inside: v.inside };
        this.pendingFrom = null;
        this.data.set(v.key, d);
      }
      this.placeMesh(v, d, inside);
      this.walkersFor(v, d, s);
      this.bubblesFor(v, d, s, inside);
    }
    for (const [k, d] of this.data) {
      if (keep.has(k)) continue;
      d.mesh.group.removeFromParent();
      d.mesh.dispose();
      // NPC guests walk back where they came from
      for (const w of d.walkers.values()) this.leaving.push({ w, inside: d.inside, t0: t });
      this.data.delete(k);
    }
    this.leaving = this.leaving.filter((l) => t - l.t0 < 12);

    this.updateIndoorBatch(s, t);
    this.invite(s);
    this.hudLine(s, run);
    this.overlay(run, dt);
    this.camera(run, dt, s);
    // a round of yours just ended: offer another one for a few seconds
    if (run)
      this.prev = {
        slots: run.slots,
        me: run.me,
        x: run.x,
        z: run.z,
        yaw: run.yaw,
        inside: run.inside,
        phase: run.phase,
        host: run.host,
        from: this.data.get(localKey)?.from ?? null,
      };
    else if (this.prev) {
      const q = this.prev;
      this.prev = null;
      if (q.phase === "after" && !q.host)
        this.again = { slots: q.slots, me: q.me, x: q.x, z: q.z, yaw: q.yaw, inside: q.inside, from: q.from, until: now() + 9 };
    }
    // bubbles live in the current scene's frame (world outdoors, interior-local inside)
    if (this.bubblesWhere !== inside) {
      this.bubbles.clear();
      this.bubblesWhere = inside;
    }
  }

  /** Bubbles after the camera has been placed (main.ts calls this after the interiors frame). */
  late(dt: number, camera: THREE.Camera): void {
    this.bubbles.update(dt, camera, innerWidth, innerHeight);
  }

  private leaving: { w: Walker; inside: string; t0: number }[] = [];

  private offFor(key: string, slot: number, who: number, out: number, mine: number | null): number {
    if (who === -2) return mine ?? 0.5;
    if (who > 0) {
      const m = this.marks.get(`${key}:${slot}`);
      return m === undefined || m >= 9999 ? 0.5 : m / 1000;
    }
    // NPCs: a stable, believable miss
    const h = lineIndex(Number(key.split(":")[1]) || 0, slot, 7, 1000) / 1000;
    return out === 2 ? -0.3 - h * 0.25 : out === 3 ? 0.35 + h * 0.3 : 0;
  }

  private remoteRes(key: string, slot: number, t: number): number {
    const m = this.marks.get(`${key}:${slot}`);
    if (m === undefined) return t > SKI_MISS + 0.6 ? 1 : 0;
    return outcomeOf(m >= 9999 ? null : m / 1000);
  }

  private nearBar(s: SimState): boolean {
    if (s.interior) {
      const lay = this.o.interiors.layout(s.interior.id);
      if (!lay || (lay.kind !== "bar" && lay.kind !== "club")) return false;
      return lay.points.some((q) => q.kind === "bar" && Math.hypot(q.x - s.interior!.x, q.z - s.interior!.z) < 5);
    }
    if (s.player.mode !== "walk") return false;
    for (const b of this.o.npcs.hittables(this.tmpBodies)) if (b.role === "bartender" && Math.hypot(b.x - s.player.x, b.z - s.player.z) < 8) return true;
    return false;
  }

  // ------------------------------------------------------------------ the ski

  private floorY(v: { x: number; z: number; inside: string }): number {
    if (v.inside) return this.o.interiors.interiorWorld(v.inside)?.floorAt(v.x, v.z) ?? 0;
    return this.o.world.heightAt(v.x, v.z);
  }

  private placeMesh(v: View, d: ViewData, inside: string): void {
    const m = d.mesh;
    const parent = v.inside ? this.o.interiors.scene : this.o.scene;
    const show = v.inside === inside;
    if (m.group.parent !== parent) parent.add(m.group);
    m.group.visible = show;
    if (!show) return;
    // the bartender brings it over from the counter during the first second
    const age = v.local ? (v.phase === "gather" ? v.t : 99) : now() - d.born;
    const k = sm(0.2, 1.3, age);
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const ex = v.x + fx * SKI_FWD,
      ez = v.z + fz * SKI_FWD;
    const from = d.from ?? { x: v.x + fx * 1.6, z: v.z + fz * 1.6 };
    const cx = from.x + (ex - from.x) * k,
      cz = from.z + (ez - from.z) * k;
    const tip = skiTip(v.phase, v.t);
    const lower = v.phase === "after" ? sm(0.9, 1.8, v.t) : 0;
    m.group.position.set(cx - fx * 0.1 * tip, this.floorY(v) + SKI_Y - 0.12 * (1 - k) + 0.26 * tip - 0.18 * lower, cz - fz * 0.1 * tip);
    m.group.rotation.set(0, v.yaw, 0);
    m.tilt.rotation.x = 1.05 * tip;
    m.group.visible = show && age > 0.15 && !(v.phase === "after" && v.t > SKI_AFTER - 0.3);
    // glasses: full until their drinker tipped (early ones go when they jumped the gun)
    for (let i = 0; i < v.slots; i++) {
      const at = GO_T + (v.res[i] === 1 || v.res[i] === 0 ? 0.15 : v.offs[i]);
      const empty = v.phase === "after" || (v.phase === "count" && v.res[i] !== 0 && v.t > at + 0.12) || (v.phase === "count" && v.t > GO_T + 0.5);
      m.setFull(i, !empty);
    }
  }

  // ------------------------------------------------------------------ NPC guests

  private walkersFor(v: View, d: ViewData, s: SimState): void {
    const t = now();
    for (let i = 0; i < v.slots; i++) {
      if (v.who[i] !== 0) {
        if (d.walkers.has(i)) d.walkers.delete(i);
        continue;
      }
      if (d.walkers.has(i)) continue;
      const seed = lineIndex(v.id + v.host * 31, i, 3, 1 << 20);
      const r = new Rng(seed + 17);
      const sp = slotPos(v.x, v.z, v.yaw, v.slots, i);
      let sx: number, sz: number, spot: Spot | undefined;
      if (v.inside) {
        spot = this.claimSpot(v, sp, s);
        sx = spot ? spot.x : sp.x + Math.sin(v.yaw) * 3;
        sz = spot ? spot.z : sp.z + Math.cos(v.yaw) * 3;
      } else {
        // guests come out of the nearest bar door (or from the crowd behind the row)
        const door = this.nearestDoor(v.x, v.z);
        sx = door ? door[0] + r.range(-0.6, 0.6) : sp.x + Math.sin(v.yaw) * 4 + r.range(-1, 1);
        sz = door ? door[1] + r.range(-0.6, 0.6) : sp.z + Math.cos(v.yaw) * 4 + r.range(-1, 1);
      }
      // solo: they are already "nearby" (walking over takes the ski's serving time)
      const look = makeLook(r, r.chance(0.55) ? "ski" : "street");
      if (look.hatType === 1 && v.inside) look.hatType = 0;
      d.walkers.set(i, { sx, sz, t0: t, look, seed: r.next() * 10, phase: r.next() * 6, spot });
    }
  }

  private nearestDoor(x: number, z: number): [number, number] | null {
    let best: [number, number] | null = null,
      bd = 30;
    for (const v of this.o.world.features.venues) {
      const d = Math.hypot(v.door[0] - x, v.door[1] - z);
      if (d < bd) (bd = d), (best = [v.door[0], v.door[1]]);
    }
    return best;
  }

  private claimSpot(v: View, sp: { x: number; z: number }, s: SimState): Spot | undefined {
    if (s.interior?.id !== v.inside) return undefined;
    const taken = new Set<Spot>();
    for (const d of this.data.values()) for (const w of d.walkers.values()) if (w.spot) taken.add(w.spot);
    for (const l of this.leaving) if (l.w.spot) taken.add(l.w.spot);
    if (this.inviter?.spot) {
      const sp0 = this.inviter.spot;
      this.inviter.spot = undefined; // the guest who invited you comes first
      if (!taken.has(sp0)) return sp0;
    }
    let best: Spot | undefined,
      bd = 14;
    for (const q of this.o.interiors.lifeView.activeSpots) {
      if (taken.has(q) || !this.eligible(q)) continue;
      const dd = Math.hypot(q.x - sp.x, q.z - sp.z);
      if (dd < bd) (bd = dd), (best = q);
    }
    return best;
  }

  private eligible(q: Spot): boolean {
    return q.outfit !== "staff" && q.outfit !== "towel" && !STAFF_ROLE.test(q.role) && ["sit", "stand", "drink", "talk", "dance", "phone"].includes(q.act);
  }

  /** Where walker i of view v is and how it's posed. Returns false when it should not be drawn. */
  private walkerPose(v: View | null, i: number, w: Walker, p: Pose, out: { x: number; z: number; yaw: number }, time: number, dt: number): boolean {
    const t = now();
    if (w.back || !v) {
      const b = w.back!;
      const dx = w.sx - b.x,
        dz = w.sz - b.z,
        L = Math.hypot(dx, dz);
      const u = L < 0.05 ? 1 : Math.min(1, ((t - b.t0) * WALK) / L);
      out.x = b.x + dx * u;
      out.z = b.z + dz * u;
      out.yaw = L > 0.05 ? Math.atan2(-dx, -dz) : b.yaw;
      if (u >= 1) return false;
      w.phase += stridePhase(WALK * dt, WALK);
      walkPose(p, w.phase, WALK);
      return true;
    }
    const sp = slotPos(v.x, v.z, v.yaw, v.slots, i);
    const dx = sp.x - w.sx,
      dz = sp.z - w.sz,
      L = Math.hypot(dx, dz);
    const u = L < 0.05 ? 1 : Math.min(1, ((t - w.t0) * WALK) / L);
    out.x = w.sx + dx * u;
    out.z = w.sz + dz * u;
    if (u < 1) {
      out.yaw = Math.atan2(-dx, -dz);
      w.phase += stridePhase(WALK * dt, WALK);
      walkPose(p, w.phase, WALK);
      return true;
    }
    out.yaw = v.yaw;
    shotSkiPose(p, { phase: v.phase, t: v.t, out: v.res[i], off: v.offs[i], seed: w.seed }, time);
    return true;
  }

  /** outdoor NPC guests (NpcSystem.extras: shares the crowd's batch) */
  private drawOutdoor(c: Ctx): void {
    const s = this.o.getState();
    if (s.interior) return;
    const p = this.pose,
      o = { x: 0, z: 0, yaw: 0 };
    for (const v of this.views) {
      if (v.inside) continue;
      const d = this.data.get(v.key);
      if (!d) continue;
      for (const [i, w] of d.walkers) {
        if (!this.walkerPose(v, i, w, p, o, c.time, c.dt)) continue;
        const y = this.o.world.heightAt(o.x, o.z);
        const lod = lodFor(c, o.x, y, o.z);
        if (lod >= 0) c.batch.add(o.x, y, o.z, o.yaw, p, w.look, lod);
      }
    }
    for (const l of this.leaving) {
      if (l.inside) continue;
      if (!l.w.back) l.w.back = this.backFrom(l.w);
      if (!this.walkerPose(null, 0, l.w, p, o, c.time, c.dt)) continue;
      const y = this.o.world.heightAt(o.x, o.z);
      const lod = lodFor(c, o.x, y, o.z);
      if (lod >= 0) c.batch.add(o.x, y, o.z, o.yaw, p, l.w.look, lod);
    }
  }

  /** where a walker stood when its round ended (start of the walk back) */
  private backFrom(w: Walker): { x: number; z: number; t0: number; yaw: number } {
    const lp = w as Walker & { lx?: number; lz?: number; lyaw?: number };
    return { x: lp.lx ?? w.sx, z: lp.lz ?? w.sz, t0: now(), yaw: lp.lyaw ?? 0 };
  }

  /** indoor: the room's own NPCs who walked over (src/interiors/life.ts, via the npcFight hook) */
  private npcHook(spot: Spot, p: Pose, d: { x: number; y: number; z: number; yaw: number }): void {
    const s = this.o.getState();
    const inside = s.interior?.id;
    if (!inside) return;
    const o = { x: 0, z: 0, yaw: 0 };
    // the guest inviting you turns to you
    if (this.inviter?.spot === spot && s.shotski?.inv && s.interior && spot.act !== "sit") {
      d.yaw = Math.atan2(-(s.interior.x - d.x), -(s.interior.z - d.z));
      p.shR = 2.4;
      p.elbowR = 0.4;
      p.expr = 2;
    }
    for (const v of this.views) {
      if (v.inside !== inside) continue;
      const dd = this.data.get(v.key);
      if (!dd) continue;
      for (const [i, w] of dd.walkers) {
        if (w.spot !== spot) continue;
        this.walkerPose(v, i, w, p, o, this.clock, 1 / 60);
        (w as Walker & { lx?: number; lz?: number; lyaw?: number }).lx = o.x;
        (w as Walker & { lz?: number }).lz = o.z;
        (w as Walker & { lyaw?: number }).lyaw = o.yaw;
        d.x = o.x;
        d.z = o.z;
        d.yaw = o.yaw;
        d.y = this.o.interiors.interiorWorld(inside)?.floorAt(o.x, o.z) ?? 0;
        return;
      }
    }
    for (const l of this.leaving) {
      if (l.w.spot !== spot || l.inside !== inside) continue;
      if (!l.w.back) l.w.back = this.backFrom(l.w);
      if (this.walkerPose(null, 0, l.w, p, o, this.clock, 1 / 60)) {
        d.x = o.x;
        d.z = o.z;
        d.yaw = o.yaw;
        d.y = this.o.interiors.interiorWorld(inside)?.floorAt(o.x, o.z) ?? 0;
      } else l.t0 = -1e9; // home: drop it
      return;
    }
  }

  /** indoor guests without a spot of their own (busy room, or a viewer whose room is emptier) */
  private updateIndoorBatch(s: SimState, _t: number): void {
    const inside = s.interior?.id ?? "";
    const b = this.indoorBatch;
    const scene = this.o.interiors.scene;
    if (this.batchIn !== scene) {
      scene.add(b.group);
      this.batchIn = scene;
    }
    b.begin();
    if (inside) {
      const p = this.pose,
        o = { x: 0, z: 0, yaw: 0 };
      for (const v of this.views) {
        if (v.inside !== inside) continue;
        const d = this.data.get(v.key);
        if (!d) continue;
        for (const [i, w] of d.walkers) {
          if (w.spot) continue;
          if (!this.walkerPose(v, i, w, p, o, this.clock, 1 / 60)) continue;
          (w as Walker & { lx?: number; lz?: number; lyaw?: number }).lx = o.x;
          (w as Walker & { lz?: number }).lz = o.z;
          b.add(o.x, this.o.interiors.interiorWorld(inside)?.floorAt(o.x, o.z) ?? 0, o.z, o.yaw, p, w.look, 0);
        }
      }
    }
    b.end();
    // outdoor walkers remember where they were for the walk back
    for (const v of this.views) {
      if (v.inside) continue;
      const d = this.data.get(v.key);
      if (!d) continue;
      for (const [i, w] of d.walkers) {
        const sp = slotPos(v.x, v.z, v.yaw, v.slots, i);
        const dx = sp.x - w.sx,
          dz = sp.z - w.sz,
          L = Math.hypot(dx, dz);
        const u = L < 0.05 ? 1 : Math.min(1, ((now() - w.t0) * WALK) / L);
        const q = w as Walker & { lx?: number; lz?: number; lyaw?: number };
        q.lx = w.sx + dx * u;
        q.lz = w.sz + dz * u;
        q.lyaw = v.yaw;
      }
    }
  }

  // ------------------------------------------------------------------ bubbles + HUD

  private headOf(v: View, i: number, s: SimState): THREE.Vector3 {
    const sp = slotPos(v.x, v.z, v.yaw, v.slots, i);
    return new THREE.Vector3(sp.x, this.floorY({ x: sp.x, z: sp.z, inside: v.inside }) + 2.05, sp.z);
  }

  private bubblesFor(v: View, d: ViewData, s: SimState, inside: string): void {
    if (v.inside !== inside || v.phase === "gather") return;
    for (let i = 0; i < v.slots; i++) {
      const out = v.res[i];
      if (!out || d.said.has(i) || v.who[i] === -1) continue;
      const at = GO_T + (out === 1 ? 0.3 : Math.max(0.1, v.offs[i] + 0.25));
      if (v.phase === "count" && v.t < at) continue;
      d.said.add(i);
      // spills always get a line; clean drinks: only yours, plus one cheer from the row
      const cheer = out === 1 && (v.who[i] === -2 || (i === v.slots - 1 && v.res.every((r) => r === 1 || r === 0)));
      if (out === 1 && !cheer) continue;
      const lines = SKI_LINES[out as 1 | 2 | 3];
      const text = lines[lineIndex(v.id + v.host * 13, i, out, lines.length)];
      const pos = this.headOf(v, i, s);
      const who = v.who[i] === -2 ? "You" : v.who[i] > 0 ? this.o.net.remotes.map.get(v.who[i])?.nick : undefined;
      this.bubbles.say(text, pos, { who, small: true, seconds: 3.2 });
    }
  }

  private invite(s: SimState): void {
    const inv = s.shotski?.inv ?? null;
    if (!inv) {
      if (!s.shotski?.run) this.inviter = null; // lapsed (or the round is over)
      return;
    }
    if (!this.inviter) {
      this.inviter = { said: false };
      if (s.interior) {
        let best: Spot | undefined,
          bd = 9;
        for (const q of this.o.interiors.lifeView.activeSpots) {
          if (!this.eligible(q)) continue;
          const d = Math.hypot(q.x - s.interior.x, q.z - s.interior.z);
          if (d < bd && d > 0.8) (bd = d), (best = q);
        }
        this.inviter.spot = best;
      } else {
        let best: Body | undefined,
          bd = 10;
        for (const b of this.o.npcs.hittables(this.tmpBodies)) {
          if (!b.role || /bartender|bouncer|police|patrol|reindeer|driver/.test(b.role) || b.fight || b.kind === "deer") continue;
          const d = Math.hypot(b.x - s.player.x, b.z - s.player.z);
          if (d < bd && d > 0.6) (bd = d), (best = b);
        }
        this.inviter.body = best;
        best?.onTalk?.(s.player.x, s.player.z);
      }
    }
    const I = this.inviter;
    if (I.said) return;
    I.said = true;
    const text = INVITE_LINES[inv.n % INVITE_LINES.length];
    if (I.spot)
      this.bubbles.say(text, new THREE.Vector3(I.spot.x, (I.spot.y ?? 0) + (I.spot.act === "sit" ? 1.6 : 2.05), I.spot.z), { small: true, seconds: 5 });
    else if (I.body) {
      const b = I.body;
      const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
      this.bubbles.say(text, pos, { small: true, seconds: 5, speaker: b, follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z) });
    } else {
      // nobody in particular: a voice from the crowd by the counter
      const p = s.player;
      this.bubbles.say(text, new THREE.Vector3(p.x - Math.sin(p.yaw) * 2.5, p.y + 2.1, p.z - Math.cos(p.yaw) * 2.5), { small: true, seconds: 5 });
    }
  }

  private hudLine(s: SimState, run: ShotRun | null): void {
    const el = this.hud;
    // the countdown and the result are on the centred overlay (below)
    if (!run || run.phase !== "gather") {
      el.style.display = "none";
      return;
    }
    const free = run.who.filter((w) => w === -1).length;
    let html = run.host
      ? "Shot ski · waiting for the countdown…"
      : free > 0 && run.fillAt > 0 && run.t < run.fillAt
        ? `Shot ski · ${free} free · others can join with <b>E</b>`
        : "Shot ski · grip it…";
    html += ` · <b>Q</b> let go`;
    el.innerHTML = html;
    el.style.display = "block";
    void s;
  }

  // ------------------------------------------------------------------ the minigame overlay

  private buildOverlay(root: HTMLElement): ShotSkiGlue["mg"] {
    if (!document.getElementById("shotski-css")) {
      const st = document.createElement("style");
      st.id = "shotski-css";
      st.textContent = `
.shotski-mg{position:absolute;left:50%;top:13%;transform:translateX(-50%);min-width:340px;padding:12px 22px 14px;text-align:center;display:none;pointer-events:none;z-index:5;transition:opacity .35s}
.shotski-mg .k{font:600 12px/14px var(--f-body);letter-spacing:.18em;text-transform:uppercase;opacity:.7}
.shotski-mg .big{font:700 64px/68px var(--f-display);letter-spacing:.04em;color:var(--paper);margin:2px 0 0}
.shotski-mg .big.go{color:var(--good)}
.shotski-mg .big.num{color:var(--sign)}
.shotski-mg .big.bad{color:var(--bad)}
.shotski-mg .big.pop{animation:shotski-pop .22s ease-out}
.shotski-mg .big.ready{font-size:40px;line-height:48px}
.shotski-mg .sub{font:600 15px/20px var(--f-body);letter-spacing:.03em;opacity:.92;min-height:20px}
.shotski-mg .sub b{color:var(--sign)}
.shotski-mg .meter{position:relative;height:12px;margin:10px 2px 2px;border-radius:2px;background:rgba(255,255,255,.14);overflow:visible}
.shotski-mg .zone{position:absolute;top:0;bottom:0;background:var(--good);opacity:.75;border-radius:2px}
.shotski-mg .tick{position:absolute;top:-3px;bottom:-3px;width:1px;background:rgba(255,255,255,.45)}
.shotski-mg .marker{position:absolute;top:-6px;bottom:-6px;width:3px;margin-left:-1px;background:var(--paper);box-shadow:0 0 4px rgba(0,0,0,.6)}
.shotski-mg .hit{position:absolute;top:-7px;bottom:-7px;width:5px;margin-left:-2px;display:none;border-radius:1px}
@keyframes shotski-pop{from{transform:scale(1.22);opacity:.35}to{transform:scale(1);opacity:1}}`;
      document.head.append(st);
    }
    const el = (cls: string, parent: HTMLElement): HTMLDivElement => {
      const d = document.createElement("div");
      d.className = cls;
      parent.append(d);
      return d;
    };
    const r = el("panel shotski-mg", root);
    const kick = el("k", r);
    kick.textContent = "Shot ski";
    const big = el("big", r);
    const sub = el("sub", r);
    const meter = el("meter", r);
    // the meter runs from the end of "get ready" to the miss time; green = the clean window round KIPPIS
    const span = SKI_MISS - SKI_READY;
    const zone = el("zone", meter);
    zone.style.left = `${((GO_T - SKI_GOOD - SKI_READY) / span) * 100}%`;
    zone.style.width = `${((2 * SKI_GOOD) / span) * 100}%`;
    for (let i = 1; i < 3; i++) el("tick", meter).style.left = `${((i * SKI_BEAT) / span) * 100}%`;
    const marker = el("marker", meter);
    const hit = el("hit", meter);
    return { root: r, kick, big, sub, meter, marker, hit, key: "", fade: 0 };
  }

  /** what the local player's spill hit: the neighbour's name (players: nick; NPCs: a name from the row) */
  private neighbourName(run: ShotRun): string {
    const i = run.me + 1 < run.slots ? run.me + 1 : run.me - 1;
    const w = run.who[i];
    if (w > 0) return this.o.net.remotes.map.get(w)?.nick || "your neighbour";
    if (w !== 0) return "the floor";
    const names = ["Pentti", "Tiina", "Jussi", "Marjut", "Arto", "Sanna", "Kalle", "Riikka", "Teemu", "Aino"];
    return names[lineIndex(run.id + 7, i, 2, names.length)];
  }

  private overlay(run: ShotRun | null, dt: number): void {
    const M = this.mg;
    const on = !!run && (run.phase === "count" || run.phase === "after");
    if (!on || !run) {
      if (M.root.style.display !== "none") M.root.style.display = "none";
      M.key = "";
      return;
    }
    const touch = matchMedia("(pointer: coarse)").matches;
    const key = touch ? "<b>DRINK</b>" : "<b>SPACE</b>";
    const out = run.res[run.me];
    const t = run.phase === "count" ? run.t : SKI_TIP_END + run.t;
    let big: string, cls: string, sub: string;
    if (out) {
      big = out === 1 ? "Clean!" : out === 2 ? `Spilled on ${this.neighbourName(run)}!` : "Down your chin!";
      cls = out === 1 ? "go" : "bad";
      sub =
        out === 1
          ? "Bottoms up with the whole ski"
          : out === 2
            ? `Too early · ${Math.abs(run.off ?? 0).toFixed(2)} s`
            : run.off !== null && run.off < SKI_MISS - GO_T - 0.01
              ? `Too late · ${run.off.toFixed(2)} s`
              : "Too late · you never pressed";
    } else if (t < SKI_READY) {
      big = "Shot ski!";
      cls = "ready";
      sub = `Press ${key} on SKÅL / KIPPIS`;
    } else if (t < GO_T) {
      big = String(3 - Math.floor((t - SKI_READY) / SKI_BEAT));
      cls = "num";
      sub = `${key} on KIPPIS`;
    } else {
      big = "KIPPIS!";
      cls = "go";
      sub = `${key} now!`;
    }
    if (big.length > 14) cls += " ready"; // long names: smaller type
    const k = big + "|" + cls;
    if (k !== M.key) {
      M.key = k;
      M.big.textContent = big;
      M.big.className = "big " + cls;
      void M.big.offsetWidth; // restart the pop
      M.big.classList.add("pop");
      M.sub.innerHTML = sub;
      M.kick.textContent = cls === "ready" && !out ? "Get ready" : out ? "Shot ski · result" : "Shot ski";
    }
    // timing meter: the marker sweeps from "3" to the miss time; freezes where you pressed
    const span = SKI_MISS - SKI_READY;
    const at = out && run.off !== null ? GO_T + run.off : Math.min(SKI_MISS, t);
    const u = Math.max(0, Math.min(1, (at - SKI_READY) / span));
    M.marker.style.left = `${u * 100}%`;
    M.hit.style.display = out ? "block" : "none";
    if (out) {
      M.hit.style.left = `${u * 100}%`;
      M.hit.style.background = out === 1 ? "var(--good)" : "var(--bad)";
    }
    // fade out at the very end of the round
    const fade = run.phase === "after" && run.t > SKI_AFTER - 0.35 ? 0 : 1;
    M.root.style.opacity = String(fade);
    if (M.root.style.display !== "block") M.root.style.display = "block";
    void dt;
  }

  // ------------------------------------------------------------------ camera

  /** A raised three-quarter view of the row from behind (the bar crowd is in front of it) while the round runs (own screen only), then back to how it was. */
  private camera(run: ShotRun | null, dt: number, s: SimState): void {
    const rig = this.o.rig;
    if (!rig || dt <= 0) return;
    const on = !!run && (run.phase === "count" || run.phase === "after");
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    if (on && run) {
      if (!this.cam) this.cam = { yaw: rig.yaw, pitch: rig.pitch, dist: rig.dist, follow: rig.autoFollow };
      rig.autoFollow = false;
      // the side of the row with more people on it (the buyer stands near the middle)
      const side = run.me < run.slots / 2 - 0.5 ? 1 : -1;
      const k = 1 - Math.exp(-3.2 * dt);
      rig.yaw += wrap(run.yaw + side * 0.45 - rig.yaw) * k;
      rig.dist += ((s.interior ? 3.2 : 4.4) - rig.dist) * k;
      rig.pitch += (0.3 - rig.pitch) * k;
    } else if (this.cam) {
      const c = this.cam;
      if (run) {
        // a new round is gathering: just hand the camera back
        Object.assign(rig, { yaw: c.yaw, pitch: c.pitch, dist: c.dist, autoFollow: c.follow });
        this.cam = null;
        return;
      }
      const k = 1 - Math.exp(-4 * dt);
      const dy = wrap(c.yaw - rig.yaw);
      rig.yaw += dy * k;
      rig.dist += (c.dist - rig.dist) * k;
      rig.pitch += (c.pitch - rig.pitch) * k;
      if (Math.abs(dy) < 0.02 && Math.abs(c.dist - rig.dist) < 0.05) {
        Object.assign(rig, { yaw: rig.yaw, pitch: c.pitch, dist: c.dist, autoFollow: c.follow });
        this.cam = null;
      }
    }
  }

  /** debug / tests */
  get debug(): unknown {
    return {
      e: available("E", this.o.getState()).map((x) => `${x.a.id}:${x.label}`),
      views: this.views.map((v) => ({
        key: v.key,
        local: v.local,
        phase: v.phase,
        t: +v.t.toFixed(2),
        who: v.who,
        res: v.res,
        slots: v.slots,
        inside: v.inside,
      })),
      remote: [...this.remote.keys()],
      leaving: this.leaving.length,
      walkers: [...this.data.values()].map((d) =>
        [...d.walkers.entries()].map(([i, w]) => ({
          i,
          sx: +w.sx.toFixed(1),
          sz: +w.sz.toFixed(1),
          age: +(now() - w.t0).toFixed(1),
          lx: (w as { lx?: number }).lx?.toFixed(1),
          lz: (w as { lz?: number }).lz?.toFixed(1),
        })),
      ),
      p: [+this.o.getState().player.x.toFixed(1), +this.o.getState().player.z.toFixed(1)],
    };
  }
}

// ------------------------------------------------------------------ the ski mesh

const MATS = (() => {
  const top = new THREE.MeshStandardMaterial({ color: "#b3262c", roughness: 0.42, metalness: 0.05 });
  const side = new THREE.MeshStandardMaterial({ color: "#1c1c1f", roughness: 0.55 });
  const stripe = new THREE.MeshStandardMaterial({ color: "#efe9dc", roughness: 0.5 });
  const band = new THREE.MeshStandardMaterial({ color: "#f2c230", roughness: 0.5 });
  const edge = new THREE.MeshStandardMaterial({ color: "#9aa0a6", roughness: 0.3, metalness: 0.8 });
  const plate = new THREE.MeshStandardMaterial({ color: "#5c6066", roughness: 0.35, metalness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: "#eef7fa", roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.42, depthWrite: false });
  const base = new THREE.MeshStandardMaterial({ color: "#dfeef2", roughness: 0.1, transparent: true, opacity: 0.6 });
  const drink = new THREE.MeshStandardMaterial({ color: "#3a1408", roughness: 0.25, emissive: "#1a0703", emissiveIntensity: 0.4 }); // Jägerhirvi brown
  return { top, side, stripe, band, edge, plate, glass, base, drink };
})();

class SkiMesh {
  readonly group = new THREE.Group();
  /** rotates about the ski's long axis (tipping the glasses towards the row) */
  readonly tilt = new THREE.Group();
  private drinks: THREE.Mesh[] = [];
  private geos: THREE.BufferGeometry[] = [];

  constructor(slots: number) {
    this.group.name = "shotski";
    this.group.add(this.tilt);
    const L = slots * SKI_SPACING + 0.55;
    const W = 0.074,
      T = 0.018;
    // side profile: flat body, gentle camber, tail kick and the upturned shovel at the tip (+x)
    const sh = new THREE.Shape();
    const x0 = -L / 2,
      x1 = L / 2;
    const tipL = 0.26;
    sh.moveTo(x0, 0.012);
    sh.quadraticCurveTo(x0 + 0.06, 0, x0 + 0.14, 0);
    sh.quadraticCurveTo(0, -0.004, x1 - tipL, 0);
    sh.quadraticCurveTo(x1 - 0.06, 0.004, x1, 0.085);
    sh.lineTo(x1 - 0.012, 0.09);
    sh.quadraticCurveTo(x1 - 0.08, T + 0.008, x1 - tipL, T);
    sh.quadraticCurveTo(0, T + 0.002, x0 + 0.14, T);
    sh.quadraticCurveTo(x0 + 0.05, T, x0, 0.012 + T * 0.8);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 10 });
    g.translate(0, 0, -W / 2);
    this.geos.push(g);
    // ExtrudeGeometry groups: 0 = the caps (the ski's sidewalls here), 1 = the swept faces (top sheet / base)
    const ski = new THREE.Mesh(g, [MATS.side, MATS.top]);
    this.tilt.add(ski);
    // worn top-sheet graphics: a cream racing stripe, a yellow band before the shovel
    const st = new THREE.BoxGeometry(L - tipL - 0.25, 0.0015, 0.018);
    this.geos.push(st);
    const stripe = new THREE.Mesh(st, MATS.stripe);
    stripe.position.set(-0.05, T + 0.0012, 0);
    this.tilt.add(stripe);
    const bd = new THREE.BoxGeometry(0.07, 0.0016, W * 0.98);
    this.geos.push(bd);
    const band = new THREE.Mesh(bd, MATS.band);
    band.position.set(x1 - tipL - 0.06, T + 0.0013, 0);
    this.tilt.add(band);
    // steel edges along the base
    const eg = new THREE.BoxGeometry(L - 0.3, 0.004, 0.003);
    this.geos.push(eg);
    for (const sz of [-1, 1]) {
      const e = new THREE.Mesh(eg, MATS.edge);
      e.position.set(-0.08, 0.001, sz * (W / 2 + 0.001));
      this.tilt.add(e);
    }
    // the glasses, screwed down through a little steel plate each
    const pg = new THREE.CylinderGeometry(0.029, 0.029, 0.004, 16);
    const gg = new THREE.CylinderGeometry(0.026, 0.021, 0.07, 18, 1, true);
    const bg = new THREE.CylinderGeometry(0.021, 0.021, 0.014, 16);
    const dg = new THREE.CylinderGeometry(0.0235, 0.0205, 0.045, 16);
    this.geos.push(pg, gg, bg, dg);
    for (let i = 0; i < slots; i++) {
      const x = (i - (slots - 1) / 2) * SKI_SPACING - 0.06;
      const y0 = T + 0.002;
      const plate = new THREE.Mesh(pg, MATS.plate);
      plate.position.set(x, y0, 0);
      const glass = new THREE.Mesh(gg, MATS.glass);
      glass.position.set(x, y0 + 0.002 + 0.035, 0);
      glass.renderOrder = 2;
      const base = new THREE.Mesh(bg, MATS.base);
      base.position.set(x, y0 + 0.008, 0);
      const drink = new THREE.Mesh(dg, MATS.drink);
      drink.position.set(x, y0 + 0.016 + 0.0225, 0);
      this.tilt.add(plate, base, drink, glass);
      this.drinks.push(drink);
    }
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    // the row holds it from the +z side: the ski lies across in front of them
    this.tilt.position.set(0, 0, 0);
  }

  setFull(i: number, full: boolean): void {
    const d = this.drinks[i];
    if (d) d.visible = full;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
  }
}
