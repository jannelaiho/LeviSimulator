import type { QuestOp } from "../net/protocol";
import { BUILT, type Lantern, MAX_MINE, MAX_SHOWN, ROOM_M, isBuilt, nearest, oldestOwnOver, stateOf } from "./rules.ts";
import { ASK, GONE, PUT, type Put, decodePut, encodePut, LANTERN_ROOM_ID, SID_MAX, validLantern } from "./wire.ts";

const SEND_EVERY_S = 0.4;
const ANSWER_MIN_S = 0.3;
const ANSWER_SPREAD_S = 1.2;
const OWNER_AWAY_S = 6;
const TELL_AGAIN_S = 6;
const NEVER_TOLD = -1;
/** For one whose number was given to another lantern: no word can name it, only its place. */
const NO_SID = 0;
const SAME_SPOT_M = 0.005;

export interface BookNet {
  online(): boolean;
  selfId(): number;
  send(op: QuestOp, data: number[]): boolean;
  /** Refused sooner than `send`: for what the player did not just do. */
  sendCatchUp(op: QuestOp, data: number[]): boolean;
  inRoom(id: number): boolean;
}

export interface BookGround {
  heightAt(x: number, z: number): number;
  /** Whether a lantern another player tells of may stand there. */
  free(x: number, z: number): boolean;
}

const _put: Put = { sid: 0, x: 0, z: 0, stage: 0, lit: false };
const sameSpot = (l: Lantern, p: Put): boolean => Math.abs(l.x - p.x) < SAME_SPOT_M && Math.abs(l.z - p.z) < SAME_SPOT_M;
const anyLantern = (): boolean => true;

/** Every snow lantern this page knows, the player's own and those friends told of, and what the room has heard of the own ones. */
export class LanternBook {
  readonly list: Lantern[] = [];
  /** Goes up whenever what is drawn changes. */
  version = 0;
  private nextSid: number;
  private readonly gone: number[] = [];
  private room = "";
  private asking = false;
  private missed = false;
  private sendS = 0;
  private answerS = Number.POSITIVE_INFINITY;

  constructor(
    private readonly net: BookNet,
    private readonly ground: BookGround,
    private readonly random: () => number = Math.random,
  ) {
    this.nextSid = 1 + Math.floor(random() * (SID_MAX - 1000));
  }

  begin(x: number, z: number): Lantern {
    const l = this.add(0, this.nextSid, x, z, 1, false);
    this.nextSid = (this.nextSid % SID_MAX) + 1;
    const over = oldestOwnOver(this.list, MAX_MINE);
    if (over) this.remove(over);
    return l;
  }

  addRing(l: Lantern): void {
    if (isBuilt(l)) return;
    l.stage++;
    l.ringAgeS = 0;
    this.version++;
  }

  light(l: Lantern): void {
    if (!isBuilt(l) || l.lit) return;
    l.lit = true;
    this.version++;
  }

  remove(l: Lantern): void {
    const i = this.list.indexOf(l);
    if (i < 0) return;
    this.list.splice(i, 1);
    this.version++;
    if (l.owner === 0 && l.told !== NEVER_TOLD) this.gone.push(l.sid);
    if (this.missed) {
      this.missed = false;
      this.asking = true;
    }
  }

  /**
   * In a room, again or for the first time: friends' lanterns are learnt anew, and the room hears of the own ones.
   * Back in the same room, as after a server restart, the others' stand until they are told of again or `TELL_AGAIN_S` is over.
   */
  welcome(room: string): void {
    const back = room === this.room;
    this.room = room;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const l = this.list[i];
      if (l.owner !== 0) {
        if (back) {
          l.doubtS = TELL_AGAIN_S;
          l.ownerAwayS = 0;
        } else this.list.splice(i, 1);
      } else {
        l.told = NEVER_TOLD;
        l.retell = true;
      }
    }
    this.gone.length = 0;
    this.missed = false;
    this.asking = true;
    this.answerS = Number.POSITIVE_INFINITY;
    this.version++;
  }

  hear(id: number, op: string, data: readonly unknown[]): void {
    if (id === this.net.selfId() || (id <= 0 && id !== LANTERN_ROOM_ID) || !validLantern(op, data)) return;
    if (op === ASK) {
      if (id === LANTERN_ROOM_ID) return;
      this.doubt(id);
      this.answerS = Math.min(this.answerS, ANSWER_MIN_S + this.random() * ANSWER_SPREAD_S);
      return;
    }
    const named = this.list.find((l) => l.owner === id && l.sid === data[0]);
    if (op === GONE) {
      if (named) this.remove(named);
      return;
    }
    const p = decodePut(data, _put);
    const renumbered = !!named && named.doubtS > 0 && !sameSpot(named, p);
    if (renumbered) named.sid = NO_SID;
    const known = renumbered ? undefined : named;
    if (!this.ground.free(p.x, p.z)) {
      if (known) this.remove(known);
      return;
    }
    if (!known && id === LANTERN_ROOM_ID && this.at(p, true)) return;
    const l = known ?? this.handedOver(id, p) ?? this.heardNew(id, p);
    if (!l) return;
    if (p.stage > l.stage) l.ringAgeS = 0;
    l.doubtS = 0;
    l.x = p.x;
    l.z = p.z;
    l.y = this.ground.heightAt(p.x, p.z);
    l.stage = p.stage;
    l.lit = p.lit;
    this.version++;
  }

  /**
   * Whoever asks tells their own anew. What they do not tell of goes: an arrival may hold the number of one who left.
   * It waits for the telling, since a page that only caught up asks the same way and its lanterns must not blink.
   */
  private doubt(id: number): void {
    for (const l of this.list) if (l.owner === id) l.doubtS = TELL_AGAIN_S;
  }

  private at(p: Put, own: boolean): Lantern | null {
    for (const l of this.list) if ((l.owner === 0) === own && sameSpot(l, p)) return l;
    return null;
  }

  /**
   * The same lantern under another name: the room takes over that of a builder who left, and gives it back to one who returns.
   * One in doubt may also be told of by a builder who came back under another number.
   */
  private handedOver(id: number, p: Put): Lantern | null {
    const l = this.at(p, false);
    if (!l || (l.doubtS <= 0 && (id === LANTERN_ROOM_ID) === (l.owner === LANTERN_ROOM_ID))) return null;
    l.owner = id;
    l.sid = p.sid;
    l.ownerAwayS = 0;
    return l;
  }

  private heardNew(id: number, p: Put): Lantern | null {
    for (let inWay = this.inWay(p); inWay; inWay = this.inWay(p)) {
      const yields = inWay.owner === 0 ? inWay.stage === 1 && id < this.net.selfId() : inWay.ownerAwayS > 0 || inWay.doubtS > 0;
      if (!yields) return this.miss();
      this.remove(inWay);
    }
    let theirs = 0;
    let friends = 0;
    let oldest: Lantern | null = null;
    for (const l of this.list) {
      if (l.owner !== 0) friends++;
      if (l.owner !== id) continue;
      if (!oldest || (l.doubtS > 0 && oldest.doubtS <= 0)) oldest = l;
      theirs++;
    }
    if (oldest && theirs >= MAX_MINE && id !== LANTERN_ROOM_ID) {
      this.remove(oldest);
      friends--;
    }
    if (friends >= MAX_SHOWN - MAX_MINE) return this.miss();
    return this.add(id, p.sid, p.x, p.z, p.stage, p.lit);
  }

  /** A lantern that stands in the room but not here: asked for again once one here goes. */
  private miss(): null {
    this.missed = true;
    return null;
  }

  private inWay(p: Put): Lantern | null {
    return nearest(this.list, p.x, p.z, ROOM_M, anyLantern);
  }

  private add(owner: number, sid: number, x: number, z: number, stage: number, lit: boolean): Lantern {
    const l: Lantern = {
      owner,
      sid,
      x,
      z,
      y: this.ground.heightAt(x, z),
      stage: Math.min(stage, BUILT),
      lit,
      told: NEVER_TOLD,
      retell: false,
      ownerAwayS: 0,
      ringAgeS: 0,
      doubtS: 0,
    };
    this.list.push(l);
    this.version++;
    return l;
  }

  tick(dt: number): void {
    const online = this.net.online();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const l = this.list[i];
      l.ringAgeS += dt;
      if (l.owner === 0) continue;
      l.ownerAwayS = l.owner === LANTERN_ROOM_ID || this.net.inRoom(l.owner) ? 0 : l.ownerAwayS + dt;
      const untold = online && l.doubtS > 0 && (l.doubtS -= dt) <= 0;
      if (untold || l.ownerAwayS > OWNER_AWAY_S) this.remove(l);
    }
    if (!online) return;
    this.answerS -= dt;
    if (this.answerS <= 0) {
      this.answerS = Number.POSITIVE_INFINITY;
      for (const l of this.list) if (l.owner === 0) l.retell = true;
    }
    this.sendS -= dt;
    if (this.sendS > 0) return;
    this.sendS = SEND_EVERY_S;
    this.sendOne();
  }

  private sendOne(): void {
    if (this.asking && this.net.sendCatchUp(ASK, [])) {
      this.asking = false;
      for (const l of this.list) if (l.owner === 0) l.retell = true;
      return;
    }
    if (this.gone.length) {
      if (this.net.send(GONE, [this.gone[0]])) this.gone.shift();
      return;
    }
    for (const l of this.list) {
      if (l.owner !== 0 || l.told === stateOf(l)) continue;
      if (this.net.send(PUT, encodePut(l.sid, l.x, l.z, stateOf(l)))) this.told(l);
      return;
    }
    for (const l of this.list) {
      if (l.owner !== 0 || !l.retell) continue;
      if (this.net.sendCatchUp(PUT, encodePut(l.sid, l.x, l.z, stateOf(l)))) this.told(l);
      return;
    }
  }

  private told(l: Lantern): void {
    l.told = stateOf(l);
    l.retell = false;
  }
}
