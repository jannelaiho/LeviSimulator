import type { Actor, Actors } from "../events/actors";
import type { Look } from "../npc/rig";
import type { SharedSkier } from "../npc/skiers";
import type { ClassSource } from "../npcshare/share";
import { type Pupil, PUPILS } from "./lesson";

const NEAR_TOP_M = 12;
/** real seconds the top of the slope stays empty after another player's class was last seen there */
const AWAY_S = 20;
/** real seconds a child that has gone is still sent, without the pupil bit, so nobody waits for its next pose */
const GONE_S = 1.5;

export interface WaitingClass {
  school: { top: readonly [number, number] };
  shown: boolean;
  /** seconds until a new class may wait here, after another player led one away */
  away: number;
  /** the class shown here is the one that other player leads now */
  given: boolean;
}

interface Led {
  body: SharedSkier & Actor;
  key: string;
  pupil: Pupil | null;
  goneT: number;
}

export class SharedLesson implements ClassSource {
  private led: Led[] = [];

  constructor(
    private readonly actors: Actors,
    private readonly places: readonly WaitingClass[],
    private readonly own: () => WaitingClass | null,
    private readonly watched: (x: number, z: number) => boolean,
    private readonly clear: (p: WaitingClass) => void,
  ) {}

  start(keys: readonly string[], actors: readonly Actor[], pupils: readonly Pupil[]): void {
    this.end();
    for (let i = 0; i < PUPILS; i++) {
      const extra = { v: 0, board: false, plough: 1, fallT: 0, patrol: false, akja: false, leader: null, pupil: true };
      this.led.push({ key: keys[i], pupil: pupils[i], goneT: 0, body: Object.assign(actors[i], extra) });
    }
  }

  end(): void {
    for (const l of this.led) l.pupil = null;
  }

  frame(dt: number): void {
    for (const p of this.places) {
      p.away = Math.max(0, p.away - dt);
      if (!p.away) p.given = false;
    }
    let kept = 0;
    for (const l of this.led) {
      const { body: b, pupil } = l;
      const here = this.actors.has(l.key);
      if (!here) l.goneT += dt;
      if (l.goneT > GONE_S) continue;
      b.watched = this.watched(b.x, b.z);
      b.pupil = here;
      b.onFoot = pupil === null;
      b.v = pupil ? pupil.v : b.speed;
      b.fallT = pupil ? pupil.down : 0;
      this.led[kept++] = l;
    }
    this.led.length = kept;
  }

  shareable(fn: (b: SharedSkier) => void): void {
    for (const l of this.led) fn(l.body);
  }

  teaches(look: Look, same: (a: Look, b: Look) => boolean): boolean {
    return this.led.some((l) => same(l.body.look, look));
  }

  giveWay(x: number, z: number): boolean {
    for (const p of this.places) {
      const [tx, tz] = p.school.top;
      if (Math.hypot(tx - x, tz - z) > NEAR_TOP_M || p === this.own()) continue;
      p.away = AWAY_S;
      if (p.shown) {
        p.given = true;
        this.clear(p);
      }
      return p.given;
    }
    return false;
  }
}
