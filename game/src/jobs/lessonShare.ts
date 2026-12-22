import type { Actor, Actors } from "../events/actors";
import type { SharedSkier } from "../npc/skiers";
import type { ClassSource } from "../npcshare/share";
import { type Pupil, PUPILS } from "./lesson";

const NEAR_TOP_M = 12;
/** real seconds the top of the slope stays empty after another player's class was last seen there */
const AWAY_S = 20;
/** real seconds the children are sent walking after the lesson, also when they are already gone here: whoever still sees them takes them over */
const WALK_OFF_S = 1.5;

export interface WaitingClass {
  school: { top: readonly [number, number] };
  shown: boolean;
  /** seconds until a new class may wait here, after another player led one away */
  away: number;
  /** the class shown here is the one that other player leads now */
  given: boolean;
}

interface Led {
  body: SharedSkier;
  key: string;
  actor: Actor;
  pupil: Pupil | null;
  walkT: number;
}

export class SharedLesson implements ClassSource {
  private led: Led[] = [];

  constructor(
    private readonly actors: Actors,
    private readonly places: readonly WaitingClass[],
    private readonly own: () => WaitingClass | null,
    private readonly clear: (p: WaitingClass) => void,
  ) {}

  start(keys: readonly string[], actors: readonly Actor[], pupils: readonly Pupil[]): void {
    this.end();
    for (let i = 0; i < PUPILS; i++) {
      const a = actors[i];
      this.led.push({
        key: keys[i],
        actor: a,
        pupil: pupils[i],
        walkT: 0,
        body: {
          x: a.x,
          y: a.y,
          z: a.z,
          yaw: a.yaw,
          r: a.r,
          h: a.h,
          role: a.role,
          kind: a.kind,
          fight: null,
          look: a.look,
          v: 0,
          board: false,
          plough: true,
          fallT: 0,
          patrol: false,
          akja: false,
          leader: null,
          pupil: true,
        },
      });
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
      const { body: b, actor: a, pupil } = l;
      const here = this.actors.has(l.key);
      if (!pupil) {
        l.walkT += dt;
        if (!here && l.walkT > WALK_OFF_S) continue;
      }
      if (here) {
        b.x = a.x;
        b.y = a.y;
        b.z = a.z;
        b.yaw = a.yaw;
        b.fight = a.fight;
      }
      b.v = pupil ? pupil.v : 0;
      b.fallT = pupil ? pupil.down : 0;
      this.led[kept++] = l;
    }
    this.led.length = kept;
  }

  shareable(fn: (b: SharedSkier, skiing: boolean) => void): void {
    for (const l of this.led) if (!l.body.fight) fn(l.body, l.pupil !== null);
  }

  release(b: object): void {
    const i = this.led.findIndex((l) => l.body === b && !l.pupil);
    if (i < 0) return;
    this.actors.remove(this.led[i].key);
    this.led.splice(i, 1);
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
