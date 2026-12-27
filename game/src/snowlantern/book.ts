import { BUILT, type Lantern, MAX_MINE, MAX_SHOWN, hasRoom, isBuilt, oldestOwnOver, stateOf } from "./rules.ts";
import { ASK, GONE, PUT, type Put, decodePut, encodePut, SID_MAX, validLantern } from "./wire.ts";

const SEND_EVERY_S = 0.4;
const ANSWER_MIN_S = 0.3;
const ANSWER_SPREAD_S = 1.2;
const OWNER_AWAY_S = 6;
const NEVER_TOLD = -1;

export interface BookNet {
  online(): boolean;
  selfId(): number;
  send(op: string, data: number[]): boolean;
  /** Refused sooner than `send`: for what the player did not just do. */
  sendCatchUp(op: string, data: number[]): boolean;
  inRoom(id: number): boolean;
}

export interface BookGround {
  heightAt(x: number, z: number): number;
  /** Whether a lantern another player tells of may stand there. */
  free(x: number, z: number): boolean;
}

const _put: Put = { sid: 0, x: 0, z: 0, stage: 0, lit: false };

/** Every snow lantern this page knows, the player's own and those friends told of, and what the room has heard of the own ones. */
export class LanternBook {
  readonly list: Lantern[] = [];
  /** Goes up whenever what is drawn changes. */
  version = 0;
  private nextSid: number;
  private readonly gone: number[] = [];
  private asking = false;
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
  }

  /** In a room, again or for the first time: friends' lanterns are learnt anew, and the room hears of the own ones. */
  welcome(): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const l = this.list[i];
      if (l.owner !== 0) this.list.splice(i, 1);
      else {
        l.told = NEVER_TOLD;
        l.retell = true;
      }
    }
    this.gone.length = 0;
    this.asking = true;
    this.answerS = Number.POSITIVE_INFINITY;
    this.version++;
  }

  hear(id: number, op: string, data: readonly unknown[]): void {
    if (id === this.net.selfId() || id <= 0 || !validLantern(op, data)) return;
    if (op === ASK) {
      this.answerS = Math.min(this.answerS, ANSWER_MIN_S + this.random() * ANSWER_SPREAD_S);
      return;
    }
    const known = this.list.find((l) => l.owner === id && l.sid === data[0]);
    if (op === GONE) {
      if (known) this.remove(known);
      return;
    }
    const p = decodePut(data, _put);
    if (!this.ground.free(p.x, p.z)) {
      if (known) this.remove(known);
      return;
    }
    const l = known ?? this.heardNew(id, p);
    if (!l) return;
    if (p.stage > l.stage) l.ringAgeS = 0;
    l.x = p.x;
    l.z = p.z;
    l.y = this.ground.heightAt(p.x, p.z);
    l.stage = p.stage;
    l.lit = p.lit;
    this.version++;
  }

  private heardNew(id: number, p: Put): Lantern | null {
    if (!hasRoom(this.list, p.x, p.z)) return null;
    let theirs = 0;
    let oldest: Lantern | null = null;
    for (const l of this.list) {
      if (l.owner !== id) continue;
      oldest ??= l;
      theirs++;
    }
    if (oldest && theirs >= MAX_MINE) this.remove(oldest);
    if (this.list.length >= MAX_SHOWN) return null;
    return this.add(id, p.sid, p.x, p.z, p.stage, p.lit);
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
    };
    this.list.push(l);
    this.version++;
    return l;
  }

  tick(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const l = this.list[i];
      l.ringAgeS += dt;
      if (l.owner === 0) continue;
      l.ownerAwayS = this.net.inRoom(l.owner) ? 0 : l.ownerAwayS + dt;
      if (l.ownerAwayS > OWNER_AWAY_S) this.remove(l);
    }
    if (!this.net.online()) return;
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
      return;
    }
    if (this.gone.length) {
      if (this.net.send(GONE, [this.gone[0]])) this.gone.shift();
      return;
    }
    for (const l of this.list) {
      if (l.owner !== 0) continue;
      const state = stateOf(l);
      if (l.told === state && !l.retell) continue;
      const data = encodePut(l.sid, l.x, l.z, state);
      if (l.retell ? this.net.sendCatchUp(PUT, data) : this.net.send(PUT, data)) {
        l.told = state;
        l.retell = false;
      }
      return;
    }
  }
}
