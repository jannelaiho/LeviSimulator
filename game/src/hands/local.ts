import type { SimState } from "../sim";
import type { Body } from "../npc/common";
import type { Sway } from "../npc/anim";
import type { Pose } from "../npc/rig";
import { HAND_RING } from "../sim/carry";
import { handPose, type HandFrame } from "./pose";
import {
  ActQueue,
  actPace,
  armsHand,
  BEND_BELOW_M,
  BEND_SPEED_MAX,
  canPlay,
  carriedAt,
  fetches,
  gripAt,
  newAct,
  reachingForWeapon,
  roomBusy,
  roomSide,
  vesselOf,
  type Act,
  type ArmAt,
  type GateIn,
  type HandItem,
} from "./timing";
import { bends, VESSEL, handsToWire, type Vessel } from "./proto";
import { startNpcHand } from "./npcActs";
import type { HandCue, Reached } from "./cue";
import type { HandHintKind } from "../sim/carryTypes";

export interface RightHand {
  cup: boolean;
  weapon: boolean;
}
export interface FightNow {
  swing: boolean;
  down: boolean;
  /** Blows are being traded: no time to kneel. */
  hot: boolean;
}

export interface LocalHandsDeps {
  getState(): SimState;
  bodies(): readonly Body[];
  rightHand(out: RightHand): RightHand;
  fight(out: FightNow): FightNow;
  roomAnim(): string;
  send(data: number[]): boolean;
  sendsBends(): boolean;
}

const PARTNER_R = 3.2;
const CUP = VESSEL.glass;

const GATE: GateIn = { mode: "", speed: 0, grounded: true, fighting: false, down: false, busy: false };
const FRAME: HandFrame = { yaw: 0, turn: true };
const RIGHT: RightHand = { cup: false, weapon: false };
const FIGHT: FightNow = { swing: false, down: false, hot: false };

export class LocalHands {
  readonly q = new ActQueue();
  private seen = -1;
  private stateRef: SimState | null = null;
  private armsBusy = false;
  readonly log: string[] = [];

  constructor(private d: LocalHandsDeps) {}

  update(dt: number, paused: boolean): void {
    const s = this.d.getState();
    if (s !== this.stateRef) {
      this.stateRef = s;
      this.seen = s.carry?.act?.seq ?? 0;
      this.q.clear();
    }
    this.hints(s);
    if (paused) return;
    const next = this.q.step(dt * actPace(this.q.cur, Math.abs(s.player.speed)), this.canCue());
    if (next) this.announce(next);
  }

  get reachingForWeapon(): boolean {
    return reachingForWeapon(this.q.cur);
  }

  /** How far what stood on the ground has come into the hand. */
  get carried(): number {
    return carriedAt(this.q.cur);
  }

  private canFetch(s: SimState): boolean {
    if (this.q.cur && !fetches(this.q.cur)) return false;
    return !s.player.bench && Math.abs(s.player.speed) < BEND_SPEED_MAX && this.canCue() && !FIGHT.hot;
  }

  private canBend(s: SimState, y: number): boolean {
    return s.player.mode === "walk" && y - s.player.y < BEND_BELOW_M && this.canFetch(s);
  }

  private canReach(s: SimState): boolean {
    return (s.player.mode === "walk" || s.player.mode === "ski") && this.canFetch(s);
  }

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

  pose(t: Pose, yaw: number, busy: boolean, turn: boolean): number | null {
    this.armsBusy = busy;
    const a = this.q.cur;
    if (!a || busy) return null;
    FRAME.yaw = yaw;
    FRAME.sway = null;
    FRAME.turn = turn && (armsHand(a) || !this.d.rightHand(RIGHT).weapon);
    return handPose(t, a, FRAME);
  }

  roomPose(t: Pose, yaw: number, turn: boolean, sway: Readonly<Sway> | null): void {
    const a = this.q.cur;
    if (!a) return;
    FRAME.yaw = yaw;
    FRAME.turn = turn;
    FRAME.sway = sway;
    const side = a.side;
    a.side = roomSide(this.d.roomAnim(), side);
    handPose(t, a, FRAME);
    a.side = side;
  }

  cue(c: HandCue): Reached | null {
    const s = this.d.getState();
    if (bends(c.kind) && !this.canBend(s, c.at?.y ?? s.player.y)) return null;
    if (c.stands && !this.canReach(s)) return null;
    const target = c.body ?? ((c.kind === "give" || c.kind === "take") && c.at === undefined ? this.partner(s) : null);
    const at = target ?? c.at ?? null;
    const a = this.start(c.kind, c.item, at ? this.faceTo(s, at.x, at.z) : NaN, c.pocket, target, !!c.carried, c.stands);
    return a && fetches(a) ? () => this.q.cur !== a || a.t >= gripAt(a) : null;
  }

  relay(kind: Act["kind"], vessel: Vessel, face: number, key: string, pocket: boolean, hold: ArmAt | null = null, to: ArmAt | null = null): void {
    const a = newAct(kind, vessel, face, pocket, key);
    if (kind === "give") {
      a.out = this.q.cur?.kind === "offer";
    }
    a.out ||= kind === "clink" && this.q.cur?.kind === "raise";
    a.hold = hold;
    a.to = to;
    a.side = this.sideFor(kind === "raise" || kind === "clink");
    const started = this.q.push(a);
    if (started) this.log.push(`${kind}:${vessel}`);
  }

  endOffer(key: string): void {
    if (this.q.cur?.kind === "offer") this.q.end(key);
  }

  private hints(s: SimState): void {
    const h = s.carry?.act;
    if (!h || h.seq === this.seen) return;
    const from = Math.max(this.seen + 1, h.seq - HAND_RING + 1);
    this.seen = h.seq;
    for (let i = from; i <= h.seq; i++) {
      const e = h.ring[i % HAND_RING];
      if (!e) continue;
      const c = e.indexOf(":");
      const kind = e.slice(0, c) as HandHintKind;
      const item = e.slice(c + 1) as HandItem;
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

  private start(
    kind: HandCue["kind"],
    item: HandItem | undefined,
    face: number,
    pocket: boolean | undefined,
    npc: Body | null,
    carried: boolean,
    stands = false,
  ): Act | null {
    const style = item ? vesselOf(item) : VESSEL.none;
    const vessel = carried ? CUP : bends(kind) ? VESSEL.none : style;
    const pk = pocket ?? (kind === "take" && !carried && !stands && (style >= VESSEL.cig || item === "carrot"));
    const a = newAct(kind, vessel, face, pk, "", style);
    a.side = this.sideFor(carried || armsHand(a));
    const started = this.q.push(a);
    if (npc) {
      const s = this.d.getState();
      npc.onTalk?.(s.player.x, s.player.z);
      if (kind === "give" || kind === "take") startNpcHand(npc, newAct(kind === "give" ? "take" : "give", vessel, NaN, true));
    }
    if (started) this.announce(started);
    return started;
  }

  private sideFor(right: boolean): number {
    if (right) return 1;
    const r = this.d.rightHand(RIGHT);
    return r.weapon || r.cup || this.reachingForWeapon ? -1 : 1;
  }

  private announce(a: Act): void {
    this.log.push(`${a.kind}:${a.vessel}`);
    if (this.log.length > 12) this.log.shift();
    if (a.key || a.kind === "offer" || a.kind === "raise" || a.kind === "clink" || (bends(a.kind) && !this.d.sendsBends())) return;
    this.d.send(handsToWire({ act: a.kind, vessel: a.vessel, face: a.face, pocket: a.pocket }));
  }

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
