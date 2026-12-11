/**
 * Cross-country skiers on the latu: fit locals in racing suits who overtake you ("Latu!"), slow tourists, and
 * Pappa Pertti (82) when you race him on the course. Drawn into the shared NPC batch through NpcSystem.extras.
 * Daytime on every trail, evenings only on the lit ones. Spawn / despawn only where the camera can't see.
 */
import * as THREE from "three";
import type { World } from "../types";
import { newPose, type Look } from "./rig";
import { makeLook } from "./look";
import { Rng } from "./rng";
import { lodFor, unseen, type Body, type Ctx } from "./common";
import type { Brawl } from "./fight";
import { newXcAnim, xcAdvance, xcPose, type XcAnim } from "./xcAnim";
import { xcNet, type XcHit, type XcNet, type XcTrail } from "../sim/xcTrack";
import { BUDGET } from "../render/budget";

type Kind = "local" | "tourist" | "pappa";
/** A Body so vehicles, rides and skiers can knock it down (NpcSystem.hittables) and the brawl can fling it. */
interface Sk extends Body {
  id: number;
  on: boolean;
  type: Kind;
  skate: boolean;
  trail: number;
  s: number;
  dir: number;
  cruise: number;
  v: number;
  u: number;
  uWant: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  tech: number;
  look: Look;
  an: XcAnim;
  sayT: number;
  passT: number;
  /** where place() last put it: anything that moved it since (a vehicle's shove, a dodge) carries over onto the trail */
  px: number;
  pz: number;
  /** knocked over or in a scuffle: off the trail until it can rejoin it */
  hurt: boolean;
}

const LATU = ["Latu!", "LATU!", "Latu, latu!", "Latua, kiitos!"];
const LOCAL_PASS = ["Hyvää päivää.", "Nice weather. Only −20.", "Kiitos.", "Double-pole, tourist. Double-pole.", "…"];
const TOURIST = ["How do people DO this?", "Is it always uphill?", "My thighs are on fire.", "Is the kota far?", "I think my wax is wrong. Or my legs."];
const PAPPA_START = ["Pappa Pertti: Mennään. I did this in '68 with wooden skis.", "Pappa Pertti: No sauna for the loser."];
const PAPPA_PASS = ["Pappa Pertti: Latu! Hehe.", "Pappa Pertti: Too much glögi, young one?", "Pappa Pertti: Kick from the hip, not from the phone."];
const PAPPA_PASSED = ["Pappa Pertti: Hyvä, hyvä! …the wax, it's the wax.", "Pappa Pertti: I let you. Respect for elders.", "Pappa Pertti: Perkele."];

const P = { x: 0, z: 0, tx: 0, tz: 0 };
const POSE = newPose();
const SUITS = ["#d81b2b", "#1b4fd8", "#f2c200", "#111111", "#0aa36b", "#ff5a1f", "#ffffff"].map((c) => new THREE.Color(c));
const PLAYER_CLEAR_M = 0.9;
/** how far from a trail a skier that got up may be and still ski back onto it, instead of waiting to vanish unseen */
const REJOIN_M = 6;
const HIT = {} as XcHit;
const STAND = { tech: 0, phase: 0, lean: 0, slopePitch: 0, speed: 0, time: 0, seed: 0.5, sink: 0, tired: 1 };

export interface XcRaceView {
  pappa: boolean;
  pappaD: number;
  playerD: number;
}

export class XcSkiers {
  private net: XcNet;
  private rng = new Rng(9091);
  private list: Sk[] = [];
  private pappa: Sk;
  private t = 0;
  private spawnT = 0;
  race: XcRaceView = { pappa: false, pappaD: -1, playerD: 0 };
  private pappaAhead = 0;
  player = { x: 0, z: 0, v: 0, solid: false };
  readonly remote = new Float64Array(64);
  readonly remoteSpeed = new Float32Array(32);
  remoteN = 0;

  constructor(
    private world: World,
    private brawl: Brawl | null = null,
  ) {
    this.net = xcNet(world.features);
    const n = BUDGET.on ? 5 : 10;
    for (let i = 0; i < n; i++) this.list.push(this.make("tourist", i));
    this.pappa = this.make("pappa", -1);
  }

  private make(kind: Kind, id = -1): Sk {
    const r = this.rng;
    const look = makeLook(r, kind === "tourist" ? "ski" : "local");
    if (kind !== "tourist") {
      const suit = kind === "pappa" ? new THREE.Color("#2a4a9a") : r.pick(SUITS);
      look.jacket = suit;
      look.pants = kind === "pappa" ? new THREE.Color("#1d2f5c") : suit;
      look.accent = kind === "pappa" ? new THREE.Color("#ffffff") : r.pick(SUITS);
      look.bulk = 0.84;
      look.hatType = kind === "pappa" ? 2 : 0;
      if (kind === "pappa") {
        look.stoop = 0.12;
        look.hair = new THREE.Color("#d6d4d0");
      }
    }
    return {
      id,
      on: false,
      type: kind,
      skate: false,
      trail: 0,
      s: 0,
      dir: 1,
      cruise: 3,
      v: 0,
      u: 0,
      uWant: 0,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      tech: 1,
      look,
      an: newXcAnim(),
      sayT: 5,
      passT: 0,
      px: 0,
      pz: 0,
      hurt: false,
      fight: null,
      kind: "person",
      role: "skier",
      r: 0.32,
      h: 1.9 * (look.scale ?? 1),
    };
  }

  private respawn(sk: Sk, c: Ctx, evening: boolean): boolean {
    const r = this.rng;
    const trails = this.net.trails;
    for (let tries = 0; tries < 6; tries++) {
      const ti = r.int(trails.length);
      const t = trails[ti];
      if (t.len < 80 || (evening && !t.lit)) continue;
      const s = r.range(10, t.len - 10);
      this.net.pointAt(ti, s, P);
      const d = Math.hypot(P.x - c.px, P.z - c.pz);
      if (d < 70 || d > 420) continue;
      const y = this.world.heightAt(P.x, P.z);
      if (!unseen(c, P.x, y, P.z)) continue;
      const local = r.chance(0.45);
      sk.on = true;
      sk.type = local ? "local" : "tourist";
      const nl = makeLook(r, local ? "local" : "ski");
      if (local) {
        const suit = r.pick(SUITS);
        nl.jacket = nl.pants = suit;
        nl.accent = r.pick(SUITS);
        nl.bulk = 0.84;
        nl.hatType = 0;
      }
      sk.look = nl;
      sk.h = 1.9 * (nl.scale ?? 1);
      sk.fight = null;
      sk.hurt = false;
      sk.px = sk.x;
      sk.pz = sk.z;
      sk.skate = t.wide && r.chance(local ? 0.5 : 0.15);
      sk.trail = ti;
      sk.s = s;
      sk.dir = r.chance(0.5) ? 1 : -1;
      sk.cruise = local ? r.range(5.6, 7.0) : r.range(2.2, 3.6);
      sk.v = sk.cruise * 0.8;
      sk.uWant = sk.u = this.laneU(sk);
      sk.sayT = r.range(4, 12);
      sk.passT = 0;
      return true;
    }
    return false;
  }

  private laneU(sk: Sk): number {
    const t = this.net.trails[sk.trail];
    if (!t.wide) return 0;
    return sk.skate ? (t.uc - 0.65 - t.hw) / 2 : t.uc;
  }

  update = (c: Ctx): void => {
    const dt = c.dt;
    this.t += dt;
    const h = ((c.hour % 24) + 24) % 24;
    const day = h >= 8.5 && h < 19.5;
    const evening = !day && h >= 6.5 && h < 22.5;
    const want = day ? this.list.length : evening ? Math.ceil(this.list.length * 0.5) : 0;
    this.spawnT -= dt;
    let active = 0;
    for (const sk of this.list) if (sk.on) active++;
    for (const sk of this.list) {
      if (!sk.on) continue;
      const d = Math.hypot(sk.x - c.px, sk.z - c.pz);
      const tl = this.net.trails[sk.trail];
      if ((d > 520 || active > want || (!day && !tl.lit)) && unseen(c, sk.x, sk.y, sk.z)) {
        this.off(sk);
        active--;
      }
    }
    if (this.spawnT <= 0 && active < want && dt > 0) {
      this.spawnT = 0.7;
      for (const sk of this.list)
        if (!sk.on) {
          this.respawn(sk, c, !day);
          break;
        }
    }
    for (const sk of this.list) if (sk.on) this.move(sk, c, dt);
    for (const sk of this.list) if (sk.on && (sk.fight || sk.hurt)) c.bodies.push(sk);
    const rc = this.race;
    if (rc.pappa && rc.pappaD >= 0 && this.net.course) this.movePappa(c, dt);
    else this.pappa.on = false;
    for (const sk of this.list) if (sk.on) this.draw(sk, c, dt);
    if (this.pappa.on) this.draw(this.pappa, c, dt);
  };

  private off(sk: Sk): void {
    sk.on = false;
    sk.fight = null;
    sk.hurt = false;
  }

  /** Once the brawl lets go of a knocked-over skier: back onto the nearest trail, or stand until unseen and vanish. */
  private rejoin(sk: Sk, c: Ctx): void {
    const h = this.net.at(sk.x, sk.z, HIT, REJOIN_M);
    if (!h) {
      if (unseen(c, sk.x, sk.y, sk.z)) this.off(sk);
      return;
    }
    const t = this.net.trails[h.trail];
    sk.hurt = false;
    sk.trail = h.trail;
    sk.s = Math.max(2, Math.min(t.len - 2, h.s));
    sk.u = h.u;
    sk.dir = h.tx * -Math.sin(sk.yaw) + h.tz * -Math.cos(sk.yaw) >= 0 ? 1 : -1;
    sk.v = 0;
    sk.passT = 0;
    sk.uWant = this.laneU(sk);
    sk.px = sk.x;
    sk.pz = sk.z;
  }

  private move(sk: Sk, c: Ctx, dt: number): void {
    if (sk.fight) {
      sk.hurt = true;
      return;
    }
    if (sk.hurt) {
      this.rejoin(sk, c);
      if (sk.hurt || !sk.on) return;
    }
    const t = this.net.trails[sk.trail];
    this.net.pointAt(sk.trail, sk.s, P);
    const mx = sk.x - sk.px,
      mz = sk.z - sk.pz;
    if (mx !== 0 || mz !== 0) {
      sk.s = Math.max(2, Math.min(t.len - 2, sk.s + mx * P.tx + mz * P.tz));
      sk.u = Math.max(-t.hw - 1.5, Math.min(t.hw + 1.5, sk.u + mx * -P.tz + mz * P.tx));
    }
    this.net.pointAt(sk.trail, sk.s, P);
    const x0 = P.x,
      z0 = P.z;
    const ahead = Math.min(t.len, Math.max(0, sk.s + sk.dir * 3));
    this.net.pointAt(sk.trail, ahead, P);
    const run = Math.hypot(P.x - x0, P.z - z0) || 1;
    const grade = (this.world.heightAt(P.x, P.z) - this.world.heightAt(x0, z0)) / run;
    let target = sk.cruise * Math.max(0.3, 1 - grade * 4.5);
    if (grade < -0.03) target = Math.min(13, sk.cruise + -grade * 60);
    const fx = sk.dir * P.tx,
      fz = sk.dir * P.tz;
    const dx = this.player.x - sk.x,
      dz = this.player.z - sk.z;
    const along = dx * fx + dz * fz;
    const side = Math.abs(dx * -fz + dz * fx);
    sk.sayT -= dt;
    let obstacle = this.player.solid && along > 0 && along < 14 && side < 1.6;
    let obstacleAlong = obstacle ? along : Infinity;
    let obstacleSpeed = this.player.v;
    for (let i = 0; i < this.remoteN; i++) {
      const rx = this.remote[i * 2] - sk.x;
      const rz = this.remote[i * 2 + 1] - sk.z;
      const ra = rx * fx + rz * fz;
      const rs = Math.abs(rx * -fz + rz * fx);
      if (ra > 0 && ra < 14 && ra < obstacleAlong && rs < 1.6) {
        obstacle = true;
        obstacleAlong = ra;
        obstacleSpeed = this.remoteSpeed[i];
      }
    }
    if (obstacle) {
      if (sk.sayT <= 0 && obstacleAlong < 11) {
        sk.sayT = 18;
        c.say(this.rng.pick(LATU), sk.x, sk.y + 1.9, sk.z, true, sk.type === "local" ? "Local skier" : "Skier");
      }
      sk.passT = 3;
      if (obstacleAlong < 4 && sk.v > obstacleSpeed + 0.3) target = Math.min(target, obstacleSpeed + 0.3);
    }
    if (sk.passT > 0) {
      sk.passT -= dt;
      sk.uWant = t.wide ? (Math.abs(this.laneU(sk) - t.uc) < 0.5 ? -1.2 : t.uc) : (sk.uWant || 1) > 0 ? 1.1 : -1.1;
      if (along < -3 && sk.passT < 2.5 && sk.sayT < 14 && this.rng.chance(0.02)) {
        sk.sayT = 20;
        c.say(this.rng.pick(sk.type === "local" ? LOCAL_PASS : TOURIST), sk.x, sk.y + 1.9, sk.z, true, sk.type === "local" ? "Local skier" : "Skier");
      }
    } else sk.uWant = this.laneU(sk);
    if (sk.type === "tourist" && sk.sayT <= 0 && Math.hypot(dx, dz) < 12) {
      sk.sayT = 25;
      c.say(this.rng.pick(TOURIST), sk.x, sk.y + 1.9, sk.z, true, "Tourist");
    }
    sk.v += (target - sk.v) * Math.min(1, dt * 0.8);
    sk.s += sk.dir * sk.v * dt;
    if (sk.s < 2 || sk.s > t.len - 2) {
      sk.s = Math.max(2, Math.min(t.len - 2, sk.s));
      sk.dir = -sk.dir;
      sk.v *= 0.3;
    }
    sk.u += (sk.uWant - sk.u) * Math.min(1, dt * 1.5);
    sk.tech =
      grade > 0.12
        ? 4
        : grade < -0.04 && sk.v > 6
          ? 5
          : grade < -0.02
            ? 0
            : sk.skate
              ? 3
              : sk.type === "local" && grade < 0.03 && Math.sin(sk.s * 0.02) > 0.3
                ? 2
                : 1;
    this.place(sk);
  }

  private place(sk: Sk): void {
    this.net.pointAt(sk.trail, sk.s, P);
    sk.x = P.x - P.tz * sk.u;
    sk.z = P.z + P.tx * sk.u;
    const t = this.net.trails[sk.trail];
    if (this.player.solid) this.separate(sk, t, this.player.x, this.player.z);
    for (let i = 0; i < this.remoteN; i++) this.separate(sk, t, this.remote[i * 2], this.remote[i * 2 + 1]);
    sk.y = this.world.heightAt(sk.x, sk.z);
    sk.yaw = Math.atan2(-P.tx * sk.dir, -P.tz * sk.dir);
    sk.px = sk.x;
    sk.pz = sk.z;
  }

  private separate(sk: Sk, t: XcTrail, playerX: number, playerZ: number): void {
    const dx = sk.x - playerX;
    const dz = sk.z - playerZ;
    const d2 = dx * dx + dz * dz;
    if (d2 >= PLAYER_CLEAR_M * PLAYER_CLEAR_M) return;
    const side = dx * -P.tz + dz * P.tx;
    const sign = Math.abs(side) > 0.05 ? Math.sign(side) : sk.uWant >= t.uc ? 1 : -1;
    const push = PLAYER_CLEAR_M - Math.sqrt(Math.max(d2, 1e-8));
    sk.u = Math.max(-t.hw + 0.15, Math.min(t.hw - 0.15, sk.u + sign * push));
    sk.x = P.x - P.tz * sk.u;
    sk.z = P.z + P.tx * sk.u;
  }

  private movePappa(c: Ctx, dt: number): void {
    const pp = this.pappa;
    const co = this.net.course!;
    const d = this.race.pappaD;
    const was = pp.on;
    pp.on = true;
    pp.trail = co.trail;
    const back = d > co.out;
    pp.dir = back ? -co.dir : co.dir;
    pp.s = co.s0 + co.dir * (back ? 2 * co.out - d : d);
    const t = this.net.trails[co.trail];
    pp.uWant = t.uc + (Math.abs(this.race.playerD - d) < 6 ? (t.wide ? -1.6 : 0.9) : 0);
    pp.u += (pp.uWant - pp.u) * Math.min(1, dt * 2);
    pp.v = 4.35;
    pp.tech = 1;
    this.place(pp);
    if (!was) {
      pp.sayT = 6;
      c.say(this.rng.pick(PAPPA_START), pp.x, pp.y + 1.9, pp.z, false, "Pappa Pertti");
    }
    const ahead = d > this.race.playerD ? 1 : -1;
    pp.sayT -= dt;
    if (this.pappaAhead !== 0 && ahead !== this.pappaAhead && pp.sayT <= 0 && Math.abs(d - this.race.playerD) < 20) {
      pp.sayT = 8;
      c.say(this.rng.pick(ahead > 0 ? PAPPA_PASS : PAPPA_PASSED), pp.x, pp.y + 1.9, pp.z, false, "Pappa Pertti");
    }
    this.pappaAhead = ahead;
  }

  private draw(sk: Sk, c: Ctx, dt: number): void {
    const lod = lodFor(c, sk.x, sk.y, sk.z, 420);
    if (lod < 0) return;
    if (sk.fight || sk.hurt) {
      if (!this.brawl?.pose(sk, POSE, c.time)) {
        STAND.time = c.time;
        STAND.seed = sk.look.seed ?? 0.5;
        xcPose(POSE, sk.an, STAND, dt);
      }
      POSE.skis = 1;
      POSE.xc = true;
      c.batch.add(sk.x, sk.y, sk.z, sk.yaw, POSE, sk.look, lod);
      return;
    }
    const per = Math.max(0.5, Math.min(1.15, 1.45 - 0.13 * sk.v)) * (sk.tech === 2 ? 1.3 : 1);
    const ph = xcAdvance(sk.an, sk.tech, per, dt);
    xcPose(
      POSE,
      sk.an,
      {
        tech: sk.tech,
        phase: ph,
        lean: 0,
        slopePitch: 0,
        speed: sk.v,
        time: c.time,
        seed: sk.look.seed ?? 0.5,
        sink: 0,
        tired: sk.type === "tourist" ? 0.5 : 0,
      },
      dt,
    );
    c.batch.add(sk.x, sk.y, sk.z, sk.yaw, POSE, sk.look, lod);
  }

  /** Skiers a vehicle, a ride or a fast skier can knock over (Pappa's race position is scripted, so not him). */
  moving(out: Body[]): void {
    for (const sk of this.list) if (sk.on && !sk.fight && !sk.hurt) out.push(sk);
  }

  owns(b: Body): boolean {
    for (const sk of this.list) if (sk === b) return true;
    return false;
  }

  get active(): { id: number; kind: Kind; x: number; z: number; v: number; tech: number; fight: string | null; hurt: boolean }[] {
    return this.list
      .filter((s) => s.on)
      .map((s) => ({ id: s.id, kind: s.type, x: s.x, z: s.z, v: s.v, tech: s.tech, fight: s.fight?.mode ?? null, hurt: s.hurt }));
  }
  testPassPoint(wide = false): { trail: number; s: number; dir: number; x: number; z: number; yaw: number } | null {
    const before = { x: 0, z: 0, tx: 0, tz: 0 };
    const after = { x: 0, z: 0, tx: 0, tz: 0 };
    for (let trail = 0; trail < this.net.trails.length; trail++) {
      const t = this.net.trails[trail];
      if (t.wide !== wide || t.len < 80) continue;
      for (let s = 20; s <= t.len - 20; s += 20) {
        this.net.pointAt(trail, s - 8, before);
        this.net.pointAt(trail, s + 8, after);
        if (before.tx * after.tx + before.tz * after.tz < 0.9995) continue;
        return {
          trail,
          s,
          dir: 1,
          x: before.x + (after.x - before.x) * 0.5 - after.tz * t.uc,
          z: before.z + (after.z - before.z) * 0.5 + after.tx * t.uc,
          yaw: Math.atan2(-after.tx, -after.tz),
        };
      }
    }
    return null;
  }
  spawnBehind(trail: number, s: number, dir: number, back: number): number {
    const sk = this.list.find((q) => !q.on) ?? this.list[0];
    sk.on = true;
    sk.fight = null;
    sk.hurt = false;
    sk.type = "local";
    sk.trail = trail;
    sk.dir = dir;
    sk.s = s - dir * back;
    sk.cruise = 6.8;
    sk.v = 6.5;
    sk.skate = false;
    sk.uWant = sk.u = this.laneU(sk);
    sk.sayT = 0;
    this.place(sk);
    return sk.id;
  }
}
