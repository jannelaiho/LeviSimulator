/**
 * The local player's hand actions: reads the sim's hints (sim/carry.ts noteHand: ate, drank, was handed, handed
 * over), cues from other code (./cue.ts) and the player-to-player hand-over relay, and plays them on the avatar
 * outdoors and on the room figure indoors, with the NPC on the other side doing its half. Each action that starts is
 * announced to the room (./proto.ts) so other players see it. Changes no game state: the item has already moved.
 */
import type { SimState } from "../sim";
import type { Body } from "../npc/common";
import type { Pose } from "../npc/rig";
import { HAND_RING } from "../sim/carry";
import { handPose, type HandFrame } from "./pose";
import { ActQueue, canPlay, newAct, roomBusy, roomSide, vesselOf, type Act, type GateIn } from "./timing";
import { VESSEL, handsToWire, type Vessel } from "./proto";
import { startNpcHand } from "./npcActs";
import type { HandCue } from "./cue";

export interface RightHand {
  cup: boolean;
  weapon: boolean;
}
export interface FightNow {
  swing: boolean;
  down: boolean;
}

export interface LocalHandsDeps {
  getState(): SimState;
  /** NPCs near the player (src/npc NpcSystem.bodies) */
  bodies(): readonly Body[];
  /** right hand busy: a carried drink / an improvised weapon in it (called every frame: fill `out`, do not allocate) */
  rightHand(out: RightHand): RightHand;
  /** brawling: a swing is being thrown / knocked down (called every frame: fill `out`) */
  fight(out: FightNow): FightNow;
  /** indoors: an animation that owns the whole body (dancing, singing, sleeping…), "" = none */
  roomAnim(): string;
  /** announce an action to the room (false = offline / over the budget: nothing to do) */
  send(data: number[]): boolean;
}

/** how near (m) an NPC must be to count as the one you hand something to / take it from */
const PARTNER_R = 3.2;
/** food and drink bought to go are drawn as the usual carried cup while sipping (src/npc/rig.ts Cup) */
const CUP = VESSEL.glass;

const GATE: GateIn = { mode: "", speed: 0, grounded: true, fighting: false, down: false, busy: false };
const FRAME: HandFrame = { yaw: 0, turn: true };
const RIGHT: RightHand = { cup: false, weapon: false };
const FIGHT: FightNow = { swing: false, down: false };

export class LocalHands {
  readonly q = new ActQueue();
  /** hint ring position already played */
  private seen = -1;
  private stateRef: SimState | null = null;
  /** set by the pose hooks: an emote / ride / climb owns the arms (one frame late, which is fine) */
  private armsBusy = false;
  /** tests: the last few actions started ("kind:vessel") */
  readonly log: string[] = [];

  constructor(private d: LocalHandsDeps) {}

  /** Per frame, before the avatar is posed. */
  update(dt: number, paused: boolean): void {
    const s = this.d.getState();
    if (s !== this.stateRef) {
      // new trip / loaded save: nothing from before plays
      this.stateRef = s;
      this.seen = s.carry?.act?.seq ?? 0;
      this.q.clear();
    }
    this.hints(s);
    if (paused) return;
    const next = this.q.step(dt, this.canCue());
    if (next) this.announce(next);
  }

  /** Whether a new cue can play now, using the same gate as the queue's current action. */
  canCue(): boolean {
    const s = this.d.getState();
    const p = s.player;
    const f = this.d.fight(FIGHT);
    const g = GATE;
    g.mode = p.mode;
    g.speed = Math.abs(p.speed);
    g.grounded = p.grounded || p.mode !== "walk";
    g.fighting = f.swing;
    g.down = f.down || !!p.liftDrop;
    g.busy = this.armsBusy || (p.mode === "inside" && roomBusy(this.d.roomAnim()));
    return canPlay(g);
  }

  /** Avatar hook (outdoors; also runs, unseen, indoors). */
  pose(t: Pose, yaw: number, busy: boolean, turn: boolean): number | null {
    this.armsBusy = busy;
    const a = this.q.cur;
    if (!a || busy) return null;
    FRAME.yaw = yaw;
    FRAME.turn = turn && !this.d.rightHand(RIGHT).weapon;
    return handPose(t, a, FRAME);
  }

  /** Room figure hook (indoors). */
  roomPose(t: Pose, yaw: number, turn: boolean): void {
    const a = this.q.cur;
    if (!a) return;
    FRAME.yaw = yaw;
    FRAME.turn = turn;
    const side = a.side;
    a.side = roomSide(this.d.roomAnim(), side);
    handPose(t, a, FRAME);
    a.side = side;
  }

  // ------------------------------------------------------------------ starting actions

  /** A cue from other code (./cue.ts). */
  cue(c: HandCue): void {
    const s = this.d.getState();
    const target = c.body ?? ((c.kind === "give" || c.kind === "take") && c.at === undefined ? this.partner(s) : null);
    const at = target ?? c.at ?? null;
    this.start(c.kind, c.item, at ? this.faceTo(s, at.x, at.z) : NaN, c.pocket, target, !!c.carried);
  }

  /** The player-to-player relay (src/social/give.ts): hold out / hand over / take, facing the other player. */
  relay(kind: Act["kind"], vessel: Vessel, face: number, key: string, pocket: boolean): void {
    const a = newAct(kind, vessel, face, pocket, key);
    if (kind === "give") {
      // the hand is already out if this follows our own offer
      a.out = this.q.cur?.kind === "offer";
    }
    a.side = this.sideFor(false);
    const started = this.q.push(a);
    if (started) this.log.push(`${kind}:${vessel}`);
  }

  /** End an offer that was taken back / ran out. */
  endOffer(key: string): void {
    if (this.q.cur?.kind === "offer") this.q.end(key);
  }

  private hints(s: SimState): void {
    const h = s.carry?.act;
    if (!h || h.seq === this.seen) return;
    // several in one tick are all played (at most the ring's worth)
    const from = Math.max(this.seen + 1, h.seq - HAND_RING + 1);
    this.seen = h.seq;
    for (let i = from; i <= h.seq; i++) {
      const e = h.ring[i % HAND_RING];
      if (!e) continue;
      const c = e.indexOf(":");
      const kind = e.slice(0, c) as HandCue["kind"];
      const item = e.slice(c + 1);
      if (kind === "give" || kind === "take") {
        const target = s.interior ? null : this.partner(s);
        this.start(
          kind,
          item,
          target ? this.faceTo(s, target.x, target.z) : NaN,
          undefined,
          target,
          kind === "take" && !!s.carry?.hand && s.carry.hand.item === item,
        );
      } else this.start(kind, item, NaN, undefined, null, kind === "drink" && !!s.carry?.hand && s.carry.hand.item === item);
    }
  }

  /**
   * Start (or queue) an action. carried = it is the drink carried in the right hand (sipped, or just put into it):
   * drawn as the usual cup, in the right hand.
   */
  private start(kind: HandCue["kind"], item: string, face: number, pocket: boolean | undefined, npc: Body | null, carried: boolean): void {
    const style = vesselOf(item);
    const vessel = carried ? CUP : style;
    const pk = pocket ?? (kind === "take" && !carried && (style >= VESSEL.cig || item === "carrot"));
    const a = newAct(kind, vessel, face, pk, "", style);
    a.side = this.sideFor(carried);
    const started = this.q.push(a);
    if (npc) {
      // the other half, in step: they take what you give, give what you take
      const s = this.d.getState();
      npc.onTalk?.(s.player.x, s.player.z);
      if (kind === "give" || kind === "take") startNpcHand(npc, newAct(kind === "give" ? "take" : "give", vessel, NaN, true));
    }
    if (started) this.announce(started);
  }

  /** The hand to use: the right one unless it already holds something else (a carried drink, a weapon). */
  private sideFor(carried: boolean): number {
    if (carried) return 1;
    const r = this.d.rightHand(RIGHT);
    return r.weapon || r.cup ? -1 : 1;
  }

  private announce(a: Act): void {
    this.log.push(`${a.kind}:${a.vessel}`);
    if (this.log.length > 12) this.log.shift();
    if (a.key || a.kind === "offer") return; // player-to-player hand-overs play from the relay on every screen
    this.d.send(handsToWire({ act: a.kind, vessel: a.vessel, face: a.face, pocket: a.pocket }));
  }

  /** The nearest person in front within reach (outdoors): who you are handing something to / taking it from. */
  private partner(s: SimState): Body | null {
    if (s.interior) return null;
    const p = s.player;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    let best: Body | null = null,
      bd = Infinity;
    for (const b of this.d.bodies()) {
      if (!b.role || b.fight || b.kind === "deer" || b.kind === "bear" || b.kind === "moose" || b.kind === "wild") continue;
      const dx = b.x - p.x,
        dz = b.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > PARTNER_R) continue;
      // prefer whoever is in front: someone behind counts as twice as far
      const score = d * ((dx * fx + dz * fz) / (d || 1) > 0 ? 1 : 2);
      if (score < bd) {
        bd = score;
        best = b;
      }
    }
    return best;
  }

  private faceTo(s: SimState, x: number, z: number): number {
    const p = s.player;
    const dx = x - p.x,
      dz = z - p.z;
    return Math.hypot(dx, dz) < 0.05 ? NaN : Math.atan2(-dx, -dz);
  }
}
