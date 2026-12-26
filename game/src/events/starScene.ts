import * as THREE from "three";
import { barExit, ENTOURAGE, exitTime } from "../../../places/levi/content/events/barWalk";
import type { Look } from "../npc/rig";
import { entourageAt, livePos, STAR_AWAY, STAR_COMING, STAR_FAR, STAR_HERE } from "./rules";
import { celebOf, seedDay, type Happening } from "./schedule";
import { C, NEAR, yawOf, type Stage } from "./stage";

const ENTER_MAX = 40;
const LAG_HERE = 0.25;
const o4 = [0, 0, 0, 0];
const o6 = [0, 0, 0, 0, 0, 0];
const starLook = (l: Look) => {
  l.jacket = C("#d4af37");
  l.pants = C("#111111");
  l.hatType = 1;
  l.hat = C("#ffffff");
  l.scale = 1.05;
};

/** The star and their fans, who come into the picture only from where nobody looks or out of a bar's door. */
export class StarScene {
  private star = { id: "", lag: 0, x: 0, z: 0, frame: -1, door: -1, t0: 0 };
  private entryBest = 0;
  private readonly sph = new THREE.Sphere();

  constructor(private readonly stage: Stage) {}

  whereabouts(h: Happening, now: number, out: number[]): number {
    const S = this.star;
    if (S.id === h.id && S.frame >= this.stage.frame - 1) {
      out[0] = S.x;
      out[1] = S.z;
      return S.door >= 0 || S.lag > LAG_HERE ? STAR_COMING : STAR_HERE;
    }
    livePos(this.stage.places, h, now, o4);
    return Math.hypot(o4[0] - this.stage.camPos.x, o4[1] - this.stage.camPos.z) < NEAR ? STAR_AWAY : STAR_FAR;
  }

  private unseen(x: number, z: number): boolean {
    const y = this.stage.y(x, z);
    const c = this.stage.camPos;
    if ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 > 380 * 380) return true;
    this.sph.center.set(x, y + 1, z);
    this.sph.radius = 1.5;
    return !this.stage.frustum.intersectsSphere(this.sph);
  }

  private entrance(h: Happening, now: number): number {
    let best = 0,
      bestD = -1;
    for (let m = 0; m <= ENTER_MAX; m += 5) {
      const lag = m / ENTOURAGE.pace;
      let all = true,
        nearest = Infinity;
      for (let i = 0; i < ENTOURAGE.n; i++) {
        entourageAt(this.stage.places, h, now, i, o6, lag);
        if (!this.unseen(o6[0], o6[1])) all = false;
        nearest = Math.min(nearest, Math.hypot(o6[0] - this.stage.camPos.x, o6[1] - this.stage.camPos.z));
      }
      if (all) return lag;
      if (nearest > bestD) {
        bestD = nearest;
        best = lag;
      }
    }
    this.entryBest = best;
    return -1;
  }

  private exitStop(h: Happening, now: number): number {
    const B = this.stage.places.barWalk;
    let k = -1;
    let T = 0;
    for (let w = 0; w < 2; w++) {
      const t = now + T;
      entourageAt(this.stage.places, h, t, 0, o6);
      if (o6[2] !== 0 || o6[3] !== 0) return -1;
      entourageAt(this.stage.places, h, t, ENTOURAGE.n - 1, o6);
      if (o6[2] !== 0 || o6[3] !== 0) return -1;
      let at = -1;
      for (let j = 0; j < B.stops.length; j++) if (B.stops[j][0] === o6[4] && B.stops[j][1] === o6[5]) at = j;
      if (at < 0 || (k >= 0 && at !== k)) return -1;
      k = at;
      T = exitTime(B, ENTOURAGE, k);
      if (T < 0) return -1;
    }
    return k;
  }

  show(h: Happening, now: number): void {
    const S = this.star;
    if (S.id !== h.id || S.frame < this.stage.frame - 1 || !this.stage.actors.placed(`${h.id}:star`)) {
      S.id = h.id;
      S.door = -1;
      S.lag = this.entrance(h, now);
      if (S.lag < 0) {
        S.door = this.exitStop(h, now);
        S.t0 = now;
        S.lag = S.door >= 0 ? 0 : this.entryBest;
      }
    } else if (S.lag > 0) {
      entourageAt(this.stage.places, h, now, 0, o6, S.lag);
      let still = o6[2] === 0 && o6[3] === 0;
      entourageAt(this.stage.places, h, now, ENTOURAGE.n - 1, o6, S.lag);
      still &&= o6[2] === 0 && o6[3] === 0;
      S.lag = Math.max(0, S.lag - this.stage.dt * (still ? 3 : 0.25));
    }
    let coming = false;
    for (let i = 0; i < ENTOURAGE.n; i++) {
      const star = i === 0;
      const k = i - 1;
      let m = o6;
      if (S.door >= 0) {
        const r = barExit(this.stage.places.barWalk, ENTOURAGE, S.door, i, now - S.t0, o6);
        if (r === 0) {
          coming = true;
          continue;
        }
        if (r === 1) coming = true;
        else entourageAt(this.stage.places, h, now, i, o6);
      } else m = entourageAt(this.stage.places, h, now, i, o6, S.lag);
      const a = star
        ? this.stage.actors.get(`${h.id}:star`, "ski", "skier", starLook)
        : this.stage.actors.get(`${h.id}:f${k}`, k % 3 ? "street" : "kid", k % 3 ? "tourist" : "kid");
      const px = m[0],
        pz = m[1];
      if (star) {
        S.x = px;
        S.z = pz;
        S.frame = this.stage.frame;
      }
      if (!star && (m[2] !== 0 || m[3] !== 0)) this.stage.setClear(a, px, pz, yawOf(m[2], m[3]), "walk", 1.2);
      else if (m[2] !== 0 || m[3] !== 0) this.stage.actors.set(a, px, this.stage.y(px, pz), pz, yawOf(m[2], m[3]), "walk", 1.2);
      else if (star) this.stage.actors.set(a, px, this.stage.y(px, pz), pz, this.stage.time * 0.3, "wave", 1.2);
      else {
        this.stage.setClear(a, px, pz, yawOf(m[4] - px, m[5] - pz), "phone", 1.2);
        if (Math.sin(this.stage.time * 3.1 + k * 2.7) > 0.97) this.stage.flames.add(a.x, a.y + 1.9, a.z, 1.6, 1, 1, 1, 1);
      }
    }
    if (S.door >= 0 && !coming) S.door = -1;
    const x = S.x,
      z = S.z;
    const ce = celebOf(seedDay(h));
    this.stage.chant(
      h.id,
      [`It's ${ce.name.split(" ")[0]}!!`, "Can I get a selfie?!", "Sign my helmet!", "I'm your biggest fan (since today)", "Ho-hoo, autograph!"],
      x,
      this.stage.y(x, z) + 2.5,
      z,
      3.5,
    );
  }
}
