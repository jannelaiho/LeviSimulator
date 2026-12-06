// (intro3) The new shots: coming in by plane, the drinking (shots at the bar counter, the shot ski, a round for
// the house), the shooting (a rifle in the forest, the moose it wakes, a flare at night, the pistol that brings
// the poliisi) and the fighting (a street brawl with a thrown bottle, the bouncer's carry-out, a shove, the
// arrest), plus the drunk walk home and the blackout. Each is a pure function of its own time, like the rest of
// the film (src/intro/shots.ts), and on the beat grid of the score (src/intro/score.ts): hits land on beats.
import * as THREE from "three";
import type { Pt } from "../types";
import { crashPose, drunkOverlay, idlePose, stridePhase, walkPose } from "../npc/anim";
import { resetPose, type Look } from "../npc/rig";
import { applyEmote, cuffPose } from "../player/emotes";
import { lakeAt } from "../sim/iceField";
import { forestRegistry } from "../world/trees";
import { rand, yawOf } from "./cast";
import { clamp01, easeInOut, easeOut, lerp, smooth } from "./camera";
import type { Cue } from "./audio";
import type { CardDef } from "./overlay";
import { BEAT } from "./score";
import { carriedPose, Drinks, flarePose, gunPose, Guns, Hands, Jet, Moose, Runway, swingPose } from "./props";
import type { Particles } from "./particles";
import type { Shot, Stage, Wx } from "./shots";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const B = BEAT;

export interface MayhemCtx {
  add(s: Shot): void;
  cue(t: number, sfx: Cue["sfx"], dur?: number, vol?: number): void;
  /** a game one-shot (src/audio/sfx.ts) at time t, optional music dip [hold, gain] */
  game(t: number, name: string, vol?: number, o?: { variant?: number; pitch?: number; duck?: [number, number] }): void;
  card(c: CardDef): void;
  now(): number;
  WX(o: Partial<Wx>): Wx;
  village: { x: number; z: number };
  club: { door: Pt; ox: number; oz: number; cx: number; cz: number };
}

const rightOf = (dx: number, dz: number): [number, number] => [-dz, dx];

export function buildMayhem(S: Stage, k: MayhemCtx): void {
  const world = S.world,
    f = world.features;
  const cast = S.cast,
    hero = cast.hero,
    p = cast.pose;
  const low = S.low;
  const H = new Hands();
  const drinks = new Drinks(S.root);
  const guns = new Guns(S.root);
  const moose = new Moose(S.root);
  const jet = new Jet(S.root);
  S.extras.push(drinks, guns, moose, jet);
  const flareTrail = S.addParts({
    count: low ? 40 : 90,
    life: 0.7,
    size: 0.5,
    color: "#ff5a3a",
    opacity: 0.8,
    spread: 0.6,
    gravity: 0.5,
    drag: 1.4,
    grow: 2.2,
    additive: true,
  });
  const shards = S.addParts({ count: low ? 30 : 60, life: 0.6, size: 0.05, color: "#e8f4ff", opacity: 0.9, spread: 3.2, gravity: -9.8, drag: 0.6, grow: 1 });
  const WX = k.WX;
  const { door, ox, oz, cx, cz } = k.club;
  /** a point in front of the club: a m out from the door, b m along the facade */
  const cl = (a: number, b: number): [number, number] => [door[0] + ox * a + cx * b, door[1] + oz * a + cz * b];
  const gy = (x: number, z: number) => S.gy(x, z);
  const T0 = () => k.now();
  const looks = (key: string, n: number, seed: number): Look[] =>
    Array.from({ length: n }, (_, i) => cast.look(key + i, i % 3 === 1 ? "street" : i % 3 === 2 ? "local" : "ski", seed + i));
  const big = (key: string, seed: number, jacket: string): Look => {
    const l = { ...cast.look(key, "local", seed) };
    l.jacket = new THREE.Color(jacket);
    l.scale = 1.1;
    l.bulk = 1.32;
    l.hatType = 0;
    return l;
  };
  /** emitter helper: a burst at a fixed point between times a and b */
  const burst = (parts: Particles, t: number, a: number, b: number, pos: THREE.Vector3, vel: THREE.Vector3, rate = 1) => {
    S.particles(parts, "", t, (time, out) => {
      out.pos.copy(pos);
      out.vel.copy(vel);
      out.rate = time >= a && time < b ? rate : 0;
    });
  };
  const shake = (t: number, t0: number, amt: number) => {
    const u = t - t0;
    if (u < 0 || u > 0.4) return;
    const a = amt * Math.exp(-u * 10);
    S.cam.position.x += Math.sin(u * 91) * a;
    S.cam.position.y += Math.sin(u * 77 + 1) * a;
    S.cam.rotateZ(Math.sin(u * 63) * a * 0.15);
  };

  // ============================================================ 1. coming in by plane: a runway on the biggest lake
  const LAKE = { C: [0, 0] as Pt, lvl: 0 };
  {
    const lakes = (f.lakes ?? []).filter((l) => l.kind === "lake").sort((a, b) => b.area - a.area);
    const L = lakes[0];
    let C: Pt = [k.village.x + 900, k.village.z + 900],
      d: Pt = [0, -1],
      len = 900;
    if (L) {
      // the long axis (principal component of the shoreline)
      let mx = 0,
        mz = 0;
      for (const [x, z] of L.outline) {
        mx += x;
        mz += z;
      }
      mx /= L.outline.length;
      mz /= L.outline.length;
      let sxx = 0,
        szz = 0,
        sxz = 0;
      for (const [x, z] of L.outline) {
        sxx += (x - mx) ** 2;
        szz += (z - mz) ** 2;
        sxz += (x - mx) * (z - mz);
      }
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
      d = [Math.cos(ang), Math.sin(ang)];
      // the stretch of the axis that is on the ice
      let a0 = 0,
        a1 = 0;
      for (let s = 0; s < 3000 && lakeAt(f, mx + d[0] * s, mz + d[1] * s); s += 10) a1 = s;
      for (let s = 0; s > -3000 && lakeAt(f, mx + d[0] * s, mz + d[1] * s); s -= 10) a0 = s;
      C = [mx + (d[0] * (a0 + a1)) / 2, mz + (d[1] * (a0 + a1)) / 2];
      len = Math.max(500, a1 - a0 - 20);
    }
    const lvl = gy(C[0], C[1]);
    LAKE.C = C;
    LAKE.lvl = lvl;
    S.info.push(`runway on ${L?.name ?? "-"} len ${Math.round(len)} at ${C.map(Math.round)}`);
    const runway = new Runway(S.root, len, 34);
    S.extras.push(runway);
    const yawR = yawOf(d[0], d[1]);
    const [rx, rz] = rightOf(d[0], d[1]);
    const TD: Pt = [C[0] - d[0] * (len / 2 - Math.min(300, len * 0.3)), C[1] - d[1] * (len / 2 - Math.min(300, len * 0.3))];
    const glide = Math.tan(THREE.MathUtils.degToRad(3));
    const WH = 4.1; // wheels below the root
    const along = (s: number, lat: number): [number, number] => [TD[0] + d[0] * s + rx * lat, TD[1] + d[1] * s + rz * lat];
    const tod = 13.5; // the blue polar noon-twilight
    // ---- approach: lights blazing, over the camera's head
    {
      const v = 74,
        s0 = -330;
      const camS = -215;
      add("approach", 4, tod, WX({ snow: 0.08, cloud: 0.25, windX: 0.8 }), (t) => {
        runway.place(C[0], lvl, C[1], yawR);
        const s = s0 + v * t;
        const [x, z] = along(s, 0);
        const y = lvl + WH + -s * glide;
        jet.place(x, y, z, yawR, 0.05, Math.sin(t * 1.3) * 0.03, t, 1);
        const [qx, qz] = along(camS, 26);
        const cp = V(qx, lvl + 1.6, qz);
        S.aim(cp, V(x + d[0] * 6, y + 1, z + d[1] * 6), 44);
        return S.focus.set(x, lvl, z);
      });
      k.cue(T0() - 4 * B, "jet", 4 * B + 1.1, 1);
    }
    // ---- touchdown: alongside the main gear, snow off the wheels, reverse thrust
    {
      const tTouch = 0.32;
      const sAt = (t: number) => (t < tTouch ? 70 * (t - tTouch) : 70 * (t - tTouch) - 6 * (t - tTouch) ** 2);
      add("touchdown", 3, tod, WX({ snow: 0.08, cloud: 0.25, windX: 0.8 }), (t) => {
        runway.place(C[0], lvl, C[1], yawR);
        const s = sAt(t);
        const [x, z] = along(s, 0);
        const flare = t < tTouch ? (tTouch - t) * 1.6 : 0;
        const pitch = t < tTouch ? 0.09 : 0.09 * (1 - smooth((t - tTouch) / 0.7));
        jet.place(x, lvl + WH + flare + pitch * 1.5, z, yawR, pitch, 0, t, 1);
        const cs = s + 2 - 5 * t;
        const [qx, qz] = along(cs, -24);
        S.aim(V(qx, lvl + 1.1, qz), V(x + d[0] * 1.5, lvl + 2.4, z + d[1] * 1.5), 34);
        // snow off the main gear at touchdown; the reversers kick it up ahead of the engines
        S.particles(S.spray, "", t, (time, out) => {
          const ss = sAt(time);
          const [gx, gz] = along(ss + 1.8, 0);
          out.pos.set(gx + rx * (rand(Math.floor(time * 60)) > 0.5 ? 2.8 : -2.8), lvl + 0.3, gz + rz * (rand(Math.floor(time * 60)) > 0.5 ? 2.8 : -2.8));
          out.vel.set(-d[0] * 14, 2.5, -d[1] * 14);
          out.rate = time > tTouch && time < tTouch + 0.5 ? 1 : 0;
        });
        S.particles(S.puff, "", t, (time, out) => {
          const ss = sAt(time);
          const side = Math.floor(time * 40) % 2 ? 1 : -1;
          const [gx, gz] = along(ss - 4, side * 6.2);
          out.pos.set(gx, lvl + 0.5, gz);
          out.vel.set(d[0] * 9, 2.2, d[1] * 9);
          out.rate = time > tTouch + 0.35 ? 0.8 : time > tTouch ? 0.5 : 0;
        });
        return S.focus.set(x, lvl, z);
      });
      const s0 = T0() - 3 * B;
      k.cue(s0 + tTouch, "chirp", 0, 1);
      k.cue(s0 + tTouch + 0.3, "reverse", 2.0, 1);
      k.card({ t0: s0 + 0.15, t1: s0 + 3 * B + 3 * B, big: "Kittilä Airport → Levi", small: "−24 °C · the sun is not coming up" });
    }
  }

  function add(name: string, beats: number, tod: number, wx: Wx, run: (t: number) => THREE.Vector3, fx?: Shot["fx"]): void {
    k.add({ name, dur: beats * B, tod, wx, run, fx });
  }

  // ---- the bar: an outdoor counter on the club's terrace, the bartender behind it
  const BAR = cl(4.2, -6.5);
  const barF: Pt = [ox, oz]; // the bartender faces the street
  const [brx, brz] = rightOf(barF[0], barF[1]);
  const barYaw = yawOf(barF[0], barF[1]);
  const barY = gy(BAR[0], BAR[1]);
  const tender = cast.look("bartender", "street", 911);
  const drawBar = (t: number) => {
    cast.batch.addCounter(BAR[0], barY, BAR[1], barYaw);
    idlePose(p, t, 0, 3);
    p.shR = 0.9;
    p.elbowR = 1.2; // drying a glass
    p.shL = 0.8 + Math.sin(t * 6) * 0.1;
    p.elbowL = 1.4;
    cast.add(BAR[0], barY, BAR[1], barYaw, p, tender);
  };

  // ============================================================ 2. shots, lined up and downed
  {
    const drinkers = [cast.look("shot0", "ski", 41), hero, cast.look("shot2", "street", 43)];
    const row = [-0.55, 0, 0.55];
    const glassAt = (i: number): [number, number] => [BAR[0] + barF[0] * 0.82 + brx * (-0.65 + i * 0.26), BAR[1] + barF[1] * 0.82 + brz * (-0.65 + i * 0.26)];
    const take = [0, 2, 4];
    const slam = [B, 1.5 * B, 2 * B];
    const axis = V(brx, 0, brz);
    add("shots", 3, 21.2, WX({ snow: 0.2, cloud: 0.4 }), (t) => {
      cast.batch.addCounter(BAR[0], barY, BAR[1], barYaw); // (the bartender is behind the lens)
      const top = barY + 1.06;
      for (let i = 0; i < 6; i++) {
        const g = drinks.shots[i];
        const [gx, gz] = glassAt(i);
        g.visible = true;
        g.position.set(gx, top, gz);
        g.quaternion.identity();
        (g.getObjectByName("fill") as THREE.Mesh).visible = true;
      }
      for (let j = 0; j < 3; j++) {
        const px = BAR[0] + barF[0] * 1.5 + brx * row[j],
          pz = BAR[1] + barF[1] * 1.5 + brz * row[j];
        const yaw = barYaw + Math.PI;
        const u = t - (slam[j] - 0.42); // 0 reach, 0.1 lift, 0.2 swig, 0.36 down, 0.42 slam
        idlePose(p, t, 0, j);
        drunkOverlay(p, 0.35, t, j * 2);
        p.expr = 2;
        let inHand = false,
          tip = 0,
          empty = false;
        if (u >= 0 && u < 0.1) {
          const a = smooth(u / 0.1);
          p.shR = lerp(0.3, 0.95, a);
          p.elbowR = lerp(0.4, 0.3, a);
          p.armOutR = 0.08;
        } else if (u >= 0.1 && u < 0.36) {
          const a = smooth((u - 0.1) / 0.1);
          p.shR = lerp(0.95, 1.3, a);
          p.elbowR = lerp(0.3, 2.35, a);
          p.armOutR = 0.1;
          const b = smooth((u - 0.18) / 0.1);
          p.headPitch = -0.6 * b;
          p.torsoPitch -= 0.1 * b;
          tip = 1.9 * b;
          empty = u > 0.26;
          p.expr = 1;
          inHand = true;
        } else if (u >= 0.36 && u < 0.6) {
          const a = smooth((u - 0.36) / 0.06);
          p.shR = lerp(1.3, 0.95, a);
          p.elbowR = lerp(2.35, 0.3, a);
          p.armOutR = 0.08;
          p.expr = 2;
          tip = Math.PI;
          empty = true;
          inHand = u < 0.42;
        } else if (u >= 0.6) {
          tip = Math.PI;
          empty = true;
        }
        const g = drinks.shots[take[j]];
        if (u >= 0.36) {
          const [gx, gz] = glassAt(take[j]);
          g.position.set(gx, top + (tip > 3 ? 0.06 : 0), gz);
          g.quaternion.setFromAxisAngle(axis, Math.PI);
        }
        (g.getObjectByName("fill") as THREE.Mesh).visible = !empty;
        const y = gy(px, pz);
        cast.add(px, y, pz, yaw, p, drinkers[j]);
        if (inHand) {
          H.set(px, y, pz, yaw, p, drinkers[j]);
          g.position.copy(H.r);
          g.position.y -= 0.03;
          g.quaternion.setFromAxisAngle(axis, -tip);
        }
      }
      // along the counter from the bartender's end: glasses in the foreground, the three of them behind
      // from behind the bar, just over the counter top: the row of glasses in front, the three of them behind it
      const kk = easeInOut(t / (3 * B));
      const cp = V(BAR[0] - brx * lerp(1.25, 1.0, kk) - barF[0] * 0.15, barY + 1.24, BAR[1] - brz * lerp(1.25, 1.0, kk) - barF[1] * 0.15);
      S.aim(cp, V(BAR[0] + barF[0] * 1.4 + brx * 0.1, barY + 1.32, BAR[1] + barF[1] * 1.4 + brz * 0.1), 50, 0.2);
      return S.focus.set(BAR[0], barY, BAR[1]);
    });
    const s0 = T0() - 3 * B;
    for (let j = 0; j < 3; j++) {
      k.game(s0 + slam[j] - 0.2, "gulp", 0.8, { pitch: 0.9 + j * 0.15 });
      k.game(s0 + slam[j], "glass", 1, { pitch: 1.1 - j * 0.1, duck: [0.08, 0.75] });
    }
    k.game(s0 + 2.2 * B, "cheer", 0.5);
  }

  // ============================================================ 3. the shot ski
  {
    const Q = cl(3.0, 4.5);
    const [rr, rz2] = rightOf(ox, oz);
    const crew = [cast.look("ski0", "ski", 51), hero, cast.look("ski2", "street", 53), cast.look("ski3", "ski", 54)];
    const offs = [-0.825, -0.275, 0.275, 0.825];
    const yaw = yawOf(ox, oz);
    const Xa = V(rr, 0, rz2),
      Ya = V(0, 1, 0),
      Za = V().crossVectors(Xa, Ya);
    const basis = new THREE.Matrix4().makeBasis(Xa, Ya, Za);
    const q0 = new THREE.Quaternion().setFromRotationMatrix(basis);
    const hs = V();
    add("shotski", 3, 21.3, WX({ snow: 0.25, cloud: 0.4 }), (t) => {
      const lift = smooth((t - B * 0.75) / 0.22) * (1 - smooth((t - 2.3 * B) / 0.2));
      hs.set(0, 0, 0);
      for (let i = 0; i < 4; i++) {
        const x = Q[0] + rr * offs[i],
          z = Q[1] + rz2 * offs[i];
        idlePose(p, t, 0, i + 5);
        p.shL = p.shR = 0.95 + 0.75 * lift;
        p.elbowL = p.elbowR = 1.25 + 0.55 * lift;
        p.armOutL = p.armOutR = 0.05;
        p.twistL = p.twistR = 0;
        p.headPitch = -0.55 * lift;
        p.torsoPitch -= 0.12 * lift;
        p.expr = lift > 0.5 ? 1 : 2;
        if (t > 2.3 * B) p.expr = 2;
        drunkOverlay(p, 0.2 * (1 - lift), t, i);
        const y = gy(x, z);
        cast.add(x, y, z, yaw + (i - 1.5) * 0.04, p, crew[i]);
        H.set(x, y, z, yaw, p, crew[i]);
        hs.add(H.r).add(H.l);
      }
      hs.multiplyScalar(1 / 8);
      const ski = drinks.ski;
      ski.visible = true;
      ski.position.copy(hs).addScaledVector(V(ox, 0, oz), 0.02);
      ski.quaternion.copy(q0);
      ski.rotateX(1.25 * lift);
      // empty after the swig
      for (const g of ski.children) {
        const fill = g.getObjectByName("fill");
        if (fill) fill.visible = t < 1.6 * B;
      }
      const kk = easeInOut(t / (3 * B));
      const cp = V(Q[0] + ox * lerp(2.9, 2.4, kk) - rr * 1.6, 0, Q[1] + oz * lerp(2.9, 2.4, kk) - rz2 * 1.6);
      cp.y = gy(cp.x, cp.z) + 1.2;
      S.aim(cp, V(Q[0] + rr * 0.2, gy(Q[0], Q[1]) + 1.45, Q[1] + rz2 * 0.2), 44);
      return S.focus.set(Q[0], gy(Q[0], Q[1]), Q[1]);
    });
    const s0 = T0() - 3 * B;
    k.game(s0 + 0.45 * B, "kippis", 1);
    k.game(s0 + 1.3 * B, "gulp", 1);
    k.game(s0 + 2.3 * B, "cheer", 0.7);
  }

  // ============================================================ 4. a round for the house: kippis!
  {
    const hs = cl(5.0, -3.0);
    const n = low ? 6 : 10;
    const ring = Array.from({ length: n }, (_, i) => {
      const a = -1.2 + (i / (n - 1)) * 2.4 + Math.PI; // a half ring on the club side
      const r = 1.9 + (i % 3) * 0.55;
      const x = hs[0] + (ox * Math.cos(a) + cx * Math.sin(a)) * r,
        z = hs[1] + (oz * Math.cos(a) + cz * Math.sin(a)) * r;
      return { x, z, look: cast.look("kip" + i, i % 3 === 1 ? "street" : "ski", 600 + i), lag: rand(i, 3) * 0.12 };
    });
    add("kippis", 4, 20.9, WX({ snow: 0.3, cloud: 0.45 }), (t) => {
      drawBar(t + 1);
      for (const r of ring) {
        idlePose(p, t, 1, r.lag * 10);
        applyEmote(p, 7, Math.max(0, t * 1.15 - 0.3 - r.lag), true);
        drunkOverlay(p, 0.35, t, r.lag * 30);
        cast.add(r.x, gy(r.x, r.z), r.z, yawOf(hs[0] - r.x, hs[1] - r.z), p, r.look);
      }
      // the hero, glass high, turning to the street to shout it
      idlePose(p, t, 1, 0.4);
      applyEmote(p, 7, Math.max(0, t * 1.15 - 0.1), true);
      p.expr = t > 0.3 && t < 1.2 ? 1 : 2;
      cast.add(hs[0], gy(hs[0], hs[1]), hs[1], yawOf(ox, oz) + 0.3, p, hero);
      // low, from the street, craning up as the glasses go up
      const kk = easeInOut(t / (4 * B));
      const cp = V(hs[0] + ox * lerp(3.3, 2.5, kk) - cx * 0.9, 0, hs[1] + oz * lerp(3.3, 2.5, kk) - cz * 0.9);
      cp.y = gy(cp.x, cp.z) + lerp(0.75, 1.05, kk);
      S.aim(cp, V(hs[0] - ox * 0.6, gy(hs[0], hs[1]) + 1.6, hs[1] - oz * 0.6), 50);
      return S.focus.set(hs[0], gy(hs[0], hs[1]), hs[1]);
    });
    const s0 = T0() - 4 * B;
    k.game(s0 + B, "kippis", 1, { pitch: 0.95 });
    k.game(s0 + B + 0.05, "cheer", 0.9);
    k.game(s0 + 2 * B, "toast", 1);
    k.game(s0 + 3.2 * B, "gulp", 0.8);
  }

  // ============================================================ 5. the forest: a rifle, and what it wakes
  const spot = forestSpot();
  {
    const [hx, hz] = spot.hp;
    const [fx, fz] = spot.fw;
    const [rx, rz] = rightOf(fx, fz);
    const yaw = yawOf(fx, fz);
    const hy = gy(hx, hz);
    const tx = spot.tree[0],
      tz = spot.tree[1],
      th = spot.tree[2];
    const dist = Math.hypot(tx - hx, tz - hz);
    const crown = Math.max(4, th * 0.6);
    const pc = Math.atan2(gy(tx, tz) + crown - (hy + 1.45), dist);
    const ts = 2 * B;
    const mz = V();
    // ---- the shot
    add(
      "rifle",
      4,
      12.4,
      WX({ snow: 0.12, cloud: 0.3, windX: 0.3 }),
      (t) => {
        idlePose(p, t, 0, 7);
        gunPose(p, "rifle", pc + Math.sin(t * 2.1) * 0.01);
        const kick = t > ts ? Math.exp(-(t - ts) * 9) : 0;
        p.torsoPitch -= 0.13 * kick;
        p.shR += 0.12 * kick;
        p.shL += 0.12 * kick;
        p.headPitch += 0.08 * kick;
        p.crouch = 0.06;
        p.expr = t > ts && t < ts + 0.35 ? 1 : 0;
        // working the bolt
        const bolt = t > 3 * B ? Math.sin(clamp01((t - 3 * B) / 0.3) * Math.PI) : 0;
        p.elbowR += 0.5 * bolt;
        p.shR -= 0.25 * bolt;
        cast.add(hx, hy, hz, yaw, p, hero);
        H.set(hx, hy, hz, yaw, p, hero);
        H.hold(guns.rifle, true);
        if (t >= ts && t < ts + 0.06) {
          guns.muzzle(guns.rifle, mz);
          guns.flash.position.copy(mz);
          guns.flash.visible = true;
          guns.flash.scale.setScalar(0.6);
        }
        // the snow comes off the tree it hit
        burst(S.puff, t, ts + 0.06, ts + 0.45, V(tx, gy(tx, tz) + crown, tz), V(0, -2.5, 0), 1);
        // three-quarter behind on his right, the rifle side-on, the tree beyond; a slow push
        const kk = easeOut(t / (4 * B));
        const cp = V(hx - fx * lerp(1.6, 1.2, kk) + rx * lerp(2.7, 2.3, kk), hy + 1.55, hz - fz * lerp(1.6, 1.2, kk) + rz * lerp(2.7, 2.3, kk));
        const look = V(hx + fx * 2.2, hy + 1.55 + Math.tan(pc) * 2.2 * 0.6, hz + fz * 2.2);
        S.aim(cp, look, 48, 0.3);
        shake(t, ts, 0.06);
        return S.focus.set(hx, hy, hz);
      },
      (t) => ({ tint: "#fff3d0", tintA: t >= ts && t < ts + 0.05 ? 0.22 : 0 }),
    );
    const s0 = T0() - 4 * B;
    k.game(s0 + ts, "gunshot", 1, { variant: 0, duck: [0.35, 0.45] });
    k.game(s0 + ts + 0.28, "shotEcho", 0.9);
    k.game(s0 + ts + 0.25, "treeCrack", 0.5, { pitch: 1.4 });
    k.game(s0 + 3 * B, "gunAction", 1);

    // ---- the moose it woke: out of the trees, straight at him
    const vM = 11,
      vH = 6.2;
    const mAt = (t: number) => 11 - vM * t; // metres ahead of the hero (along fw)
    const hAt = (t: number) => (t < 0.28 ? 0 : -vH * (t - 0.28)) - (t > 0.95 ? 0 : 0);
    add("moose", 4, 12.5, WX({ snow: 0.15, cloud: 0.3, windX: 0.3 }), (t) => {
      // the moose (a little to the right of his line, so it thunders past the lens)
      const m = mAt(t);
      const side = 1.2 + Math.max(0, 1.2 - m) * 0.25;
      const mx = hx + fx * m + rx * side,
        mzz = hz + fz * m + rz * side;
      moose.place(mx, gy(mx, mzz), mzz, yaw + Math.PI - 0.05, t * 13, 1, 0.6);
      // the hero: turns, drops the rifle, runs at us, trips and goes face first into the snow
      let hp = 0,
        y = hy,
        yawH = yaw;
      if (t < 0.28) {
        idlePose(p, t, 0, 7);
        gunPose(p, "rifle", 0.05);
        const a = smooth(t / 0.28);
        yawH = yaw + Math.PI * a;
        p.expr = 1;
        p.headYaw = 0.6 * (1 - a);
        H.set(hx, hy, hz, yawH, p, hero);
        H.hold(guns.rifle, true);
      } else if (t < 0.98) {
        hp = hAt(t);
        yawH = yaw + Math.PI;
        walkPose(p, stridePhase(-hp, vH), vH);
        p.shL = 2.4 + Math.sin(t * 19) * 0.5; // arms up, screaming
        p.shR = 2.4 - Math.sin(t * 19) * 0.5;
        p.armOutL = p.armOutR = 0.5;
        p.elbowL = p.elbowR = 0.6;
        p.expr = 1;
      } else {
        const u = t - 0.98;
        hp = hAt(0.98) - 1.3 * easeOut(u / 0.35);
        yawH = yaw + Math.PI;
        const a = smooth(u / 0.22);
        crashPose(p, 1, t, 0.9);
        p.rootPitch = (-Math.PI / 2) * a;
        p.rootY = 0.16 * a;
        p.shL = p.shR = lerp(2.4, 2.9, a);
        p.expr = 1;
        y = gy(hx + fx * hp, hz + fz * hp) - 0.05 * a;
      }
      const px = hx + fx * hp,
        pz = hz + fz * hp;
      cast.add(px, t < 0.98 ? gy(px, pz) : y, pz, yawH, p, hero);
      // the rifle, dropped where he stood
      if (t >= 0.28) {
        const r = guns.rifle;
        r.matrixAutoUpdate = true;
        r.visible = true;
        r.position.set(hx + rx * 0.3, hy + 0.05, hz + rz * 0.3);
        r.rotation.set(Math.PI / 2, yaw + 0.4, 0, "YXZ");
        r.updateMatrix();
        r.matrixAutoUpdate = false;
      }
      // the face-plant puff, the moose's snow
      burst(S.puff, t, 1.05, 1.2, V(hx + fx * (hAt(0.98) - 1.6), gy(hx, hz) + 0.2, hz + fz * (hAt(0.98) - 1.6)), V(0, 1.0, 0), 0.35);
      S.particles(S.spray, "", t, (time, out) => {
        const mm = mAt(time);
        out.pos.set(hx + fx * mm + rx * side, gy(hx, hz) + 0.15, hz + fz * mm + rz * side);
        out.vel.set(fx * 3, 1.5, fz * 3);
        out.rate = mm > -4 ? 0.3 : 0;
      });
      // the lens: low, off to his left, panning with the chase as they come past
      const cp = V(hx - fx * 3.5 - rx * 6.5, 0, hz - fz * 3.5 - rz * 6.5);
      cp.y = gy(cp.x, cp.z) + 0.9;
      const mid = V(lerp(px, mx, 0.4), gy(px, pz) + 1.1, lerp(pz, mzz, 0.4));
      S.aim(cp, mid, 48, 0.3);
      shake(t, 1.0, 0.04);
      return S.focus.set(hx, hy, hz);
    });
    const s1 = T0() - 4 * B;
    for (let i = 0; i < 6; i++) k.game(s1 + 0.1 + i * 0.23, "thump", 0.35 + i * 0.08, { pitch: 0.6 });
    k.game(s1 + 0.15, "groan", 0.8, { pitch: 0.45 });
    k.game(s1 + 0.4, "groan", 0.6, { pitch: 1.3 });
    k.cue(s1 + 1.0, "thud", 0, 0.9);
    k.cue(s1 + 1.15, "whoosh", 0.6, 1);
  }

  // ============================================================ 6. a flare, at night, out on the lake (the aurora behind)
  {
    const [vx, vz] = LAKE.C;
    const fwd = V(-1265 - vx, 0, -1420 - vz).normalize();
    const [rx, rz] = rightOf(fwd.x, fwd.z);
    const yaw = yawOf(fwd.x, fwd.z);
    const hy = gy(vx, vz);
    const up = 0.95,
      ts = 0.5 * B;
    const fp = V(),
      m0 = V(),
      v0 = V();
    const flareAt = (u: number, out: THREE.Vector3) => {
      // a drag-y ballistic arc from the muzzle
      const dr = (1 - Math.exp(-0.9 * u)) / 0.9;
      return out
        .copy(m0)
        .addScaledVector(v0, dr)
        .add(V(0, -1.6 * u * u, 0));
    };
    add(
      "flare",
      3,
      22.6,
      WX({ snow: 0.05, cloud: 0.05, activity: 0.8 }),
      (t) => {
        idlePose(p, t, 0, 9);
        flarePose(p, up);
        p.expr = t > ts ? 2 : 0;
        const kick = t > ts ? Math.exp(-(t - ts) * 8) : 0;
        p.shR += 0.2 * kick;
        p.shL = 0.3;
        p.armOutL = 0.5;
        cast.add(vx, hy, vz, yaw, p, hero);
        H.set(vx, hy, vz, yaw, p, hero);
        H.hold(guns.flare, false);
        guns.muzzle(guns.flare, m0);
        v0.set(0, 0, 0).setFromMatrixColumn(guns.flare.matrix, 1).normalize().multiplyScalar(34);
        if (t >= ts) {
          const u = t - ts;
          flareAt(u, fp);
          guns.flareBall.visible = guns.flareCore.visible = true;
          guns.flareBall.position.copy(fp);
          guns.flareCore.position.copy(fp);
          const fl = 1 + 0.15 * Math.sin(t * 40);
          guns.flareBall.scale.setScalar(3.4 * fl);
          guns.flareCore.scale.setScalar(0.8 * fl);
          if (u < 0.05) {
            guns.flash.visible = true;
            guns.flash.position.copy(m0);
          }
        }
        S.particles(flareTrail, "", t, (time, out) => {
          const u = Math.max(0, time - ts);
          flareAt(u, out.pos);
          out.vel.set(0, -1, 0);
          out.rate = time >= ts ? 1 : 0;
        });
        // low, behind and to the side, tilting up after it
        const kk = smooth((t - ts) / 0.9);
        const cp = V(vx - fwd.x * 3.4 + rx * 1.9, hy + 0.7, vz - fwd.z * 3.4 + rz * 1.9);
        const head = V(vx, hy + 1.6, vz);
        const tg = t > ts ? head.clone().lerp(fp, 0.55 * kk) : head.add(V(fwd.x * 3, 1.2, fwd.z * 3));
        S.aim(cp, tg, 56, 0.3);
        return S.focus.set(vx, hy, vz);
      },
      (t) => ({
        tint: "radial-gradient(ellipse at 55% 15%, rgba(255,70,40,.95), rgba(160,20,10,.35) 55%, rgba(0,0,0,0) 85%)",
        tintA: t > ts ? 0.32 * smooth((t - ts) / 0.25) * (0.85 + 0.15 * Math.sin(t * 37)) : 0,
      }),
    );
    const s0 = T0() - 3 * B;
    k.game(s0 + ts, "gunshot", 1, { variant: 2, duck: [0.25, 0.55] });
    k.game(s0 + ts + 0.05, "hiss", 0.8);
    k.cue(s0 + ts + 0.05, "whoosh", 1.1, 0.7);
  }

  // ============================================================ 7. the street brawl (and a bottle)
  {
    const M = cl(6.0, 3.2);
    const ax = cx,
      az = cz;
    const yawH = yawOf(ax, az),
      yawO = yawOf(-ax, -az);
    const opp = big("brawler", 77, "#22262d");
    const pair2 = [cast.look("br2a", "street", 81), cast.look("br2b", "local", 82)];
    const watchers = looks("brw", low ? 3 : 5, 830);
    const tP1 = B,
      tP2 = 2 * B,
      tH = 3 * B; // hits on the beat
    const bThrow = 2.3 * B,
      bHit = 3.5 * B;
    const thrower = cast.look("thrower", "ski", 85);
    const tpos = cl(2.2, 7.5);
    const bottleEnd = V();
    {
      const e = cl(1.0, -1.0);
      bottleEnd.set(e[0], gy(e[0], e[1]) + 0.1, e[1]);
    }
    const P0 = V();
    add("brawl", 5, 23.0, WX({ snow: 0.3, cloud: 0.5 }), (t) => {
      const sway = Math.sin(t * 5) * 0.06;
      // hero
      const hit2 = t > tP2 ? Math.exp(-(t - tP2) * 7) : 0;
      let hx = M[0] - ax * 0.62 - ax * 0.2 * hit2,
        hz = M[1] - az * 0.62 - az * 0.2 * hit2;
      idlePose(p, t, 0, 1);
      swingPose(p, -1, 0, 0);
      const sw = (t0: number, kind: number, wind: number) => {
        if (t > t0 - wind && t < t0 + 0.32) swingPose(p, kind, clamp01((t - (t0 - wind)) / wind), t > t0 ? clamp01((t - t0) / 0.25) : 0);
      };
      sw(tP1, 0, 0.14);
      sw(tH, 1, 0.3);
      p.torsoPitch -= 0.3 * hit2;
      p.headPitch -= 0.5 * hit2;
      if (hit2 > 0.2) p.expr = 1;
      hx += ax * sway;
      cast.add(hx, gy(hx, hz), hz, yawH, p, hero);
      // opponent
      const hit1 = t > tP1 ? Math.exp(-(t - tP1) * 7) : 0;
      const down = t > tH ? clamp01((t - tH) / 0.34) : 0;
      const ox2 = M[0] + ax * (0.62 + 0.25 * hit1 + 1.0 * easeOut(down)),
        oz2 = M[1] + az * (0.62 + 0.25 * hit1 + 1.0 * easeOut(down));
      if (down <= 0) {
        idlePose(p, t, 0, 2);
        swingPose(p, -1, 0, 0);
        sw(tP2, 0, 0.14);
        p.torsoPitch -= 0.3 * hit1;
        p.headPitch -= 0.55 * hit1;
        p.headYaw += 0.4 * hit1;
        if (hit1 > 0.2) p.expr = 1;
        cast.add(ox2 - ax * sway, gy(ox2, oz2), oz2, yawO, p, opp);
      } else {
        // knocked flat on his back, a bounce
        crashPose(p, 0, t, down >= 1 ? 0.5 : 0);
        p.rootPitch = (Math.PI / 2) * easeOut(down);
        p.rootY = 0.16 * down + (down >= 1 ? Math.max(0, Math.sin((t - tH - 0.34) * 14)) * 0.05 * Math.exp(-(t - tH - 0.34) * 6) : 0);
        cast.add(ox2, gy(ox2, oz2), oz2, yawO, p, opp);
      }
      // the second pair, wrestling behind
      const W = cl(8.2, 1.0);
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        const wx = W[0] + ax * s * 0.45 + Math.sin(t * 3 + i) * 0.15,
          wz = W[1] + az * s * 0.45;
        idlePose(p, t, 0, 10 + i);
        swingPose(p, 2, 1, 0.5 + 0.5 * Math.sin(t * 6 + i * 2));
        p.torsoPitch += 0.35;
        cast.add(wx, gy(wx, wz), wz, i ? yawO : yawH, p, pair2[i]);
      }
      // the watchers, against the wall, fists in the air
      watchers.forEach((l, i) => {
        const w = cl(1.6 + (i % 2) * 0.6, 1.2 + i * 1.3);
        idlePose(p, t, 1, i);
        applyEmote(p, i % 2 ? 4 : 7, (t + i * 0.3) % 2.4, i % 2 === 0);
        drunkOverlay(p, 0.4, t, i);
        cast.add(w[0], gy(w[0], w[1]), w[1], yawOf(M[0] - w[0], M[1] - w[1]), p, l);
      });
      // the bottle: thrown from the left, across the frame, smashes on the wall behind the hero
      {
        idlePose(p, t, 0, 12);
        const u = clamp01((t - (bThrow - 0.25)) / 0.25);
        if (t < bThrow + 0.2) {
          p.shR = lerp(-0.3, 2.6, u) - (u >= 1 ? 1.2 * clamp01((t - bThrow) / 0.2) : 0);
          p.elbowR = 0.5;
          p.armOutR = 0.3;
          p.torsoYaw = 0.4 - 0.8 * u;
          p.expr = 1;
        }
        const ty = gy(tpos[0], tpos[1]);
        const yawT = yawOf(bottleEnd.x - tpos[0], bottleEnd.z - tpos[1]);
        cast.add(tpos[0], ty, tpos[1], yawT, p, thrower);
        if (t < bThrow) {
          H.set(tpos[0], ty, tpos[1], yawT, p, thrower);
          drinks.bottle.visible = true;
          drinks.bottle.position.copy(H.r);
          drinks.bottle.rotation.set(0, 0, 0);
          P0.copy(H.r);
        } else if (t < bHit) {
          const a = (t - bThrow) / (bHit - bThrow);
          H.set(tpos[0], ty, tpos[1], yawT, p, thrower);
          const st = V(tpos[0], ty + 2.0, tpos[1]);
          drinks.bottle.visible = true;
          drinks.bottle.position.lerpVectors(st, bottleEnd, a);
          drinks.bottle.position.y += Math.sin(a * Math.PI) * 1.2;
          drinks.bottle.rotation.set(a * 14, yawT, 0, "YXZ");
        }
      }
      burst(shards, t, bHit, bHit + 0.07, bottleEnd, V(-ox * 1.5, 2.2, -oz * 1.5), 1);
      // camera: from the street, side-on, handheld; a step in on the haymaker
      const kk = smooth((t - tH + 0.3) / 0.5);
      const cp = V(M[0] + ox * lerp(3.0, 2.4, kk) - ax * 0.3, 0, M[1] + oz * lerp(3.0, 2.4, kk) - az * 0.3);
      cp.y = gy(cp.x, cp.z) + 1.4 + Math.sin(t * 3.1) * 0.03;
      S.aim(cp, V(M[0] - ox * 0.4 + ax * 0.3 * kk, gy(M[0], M[1]) + 1.15 - 0.25 * kk, M[1] - oz * 0.4 + az * 0.3 * kk), 46, 0.3);
      shake(t, tP1, 0.025);
      shake(t, tP2, 0.025);
      shake(t, tH, 0.05);
      return S.focus.set(M[0], gy(M[0], M[1]), M[1]);
    });
    const s0 = T0() - 5 * B;
    k.game(s0 + tP1, "punch", 1, { duck: [0.12, 0.7] });
    k.game(s0 + tP2, "punch", 1, { pitch: 0.85, duck: [0.12, 0.7] });
    k.game(s0 + tH, "punch", 1.2, { pitch: 0.7, duck: [0.2, 0.55] });
    k.game(s0 + tH + 0.36, "thump", 1);
    k.game(s0 + bHit, "shatter", 0.9, { duck: [0.15, 0.65] });
    k.game(s0 + tH + 0.1, "cheer", 0.8);
    k.game(s0 + 0.2, "laugh", 0.5);
  }

  // ============================================================ 8. the bouncer carries him out
  {
    const bouncer = big("bouncer", 91, "#101214");
    const yawOut = yawOf(ox, oz);
    const tRel = 2 * B; // the throw, on the beat
    const walk = (t: number) => -0.6 + 1.5 * Math.min(t, tRel); // m out of the door
    const rel = V(),
      vel = V(ox * 4.2, 3.4, oz * 4.2);
    let landT = 0.6;
    const relPos = (t: number) => {
      const d0 = walk(t);
      return V(door[0] + ox * d0, gy(door[0] + ox * d0, door[1] + oz * d0), door[1] + oz * d0);
    };
    {
      const r0 = relPos(tRel);
      for (let u = 0.05; u < 1.5; u += 0.01) {
        const x = r0.x + vel.x * u,
          z = r0.z + vel.z * u,
          y = r0.y + vel.y * u - 4.9 * u * u;
        if (y < S.gb(x, z) - 0.1) {
          landT = u;
          break;
        }
      }
    }
    const pal = cast.look("pal", "street", 97);
    add("bouncer", 4, 23.3, WX({ snow: 0.35, cloud: 0.55 }), (t) => {
      const b = relPos(t);
      // the bouncer: walks out with him over the shoulder, heaves him
      if (t < tRel) {
        walkPose(p, stridePhase(walk(t) + 1, 1.5), 1.5);
        p.shL = 2.2;
        p.elbowL = 1.6;
        p.armOutL = 0.1; // holding the legs
      } else {
        idlePose(p, t, 0, 4);
        swingPose(p, 2, 1, clamp01((t - tRel) / 0.3));
        p.shL = p.shR = lerp(2.6, 1.5, clamp01((t - tRel) / 0.3));
        p.expr = 0;
      }
      cast.add(b.x, b.y, b.z, yawOut, p, bouncer);
      // the hero
      resetPose(p);
      if (t < tRel) {
        carriedPose(p, t);
        cast.add(b.x - ox * 0.25, b.y, b.z - oz * 0.25, yawOut, p, hero);
      } else {
        const u = t - tRel;
        const r0 = relPos(tRel);
        if (u < landT) {
          carriedPose(p, t);
          p.rootPitch = -Math.PI / 2 - 0.5 * u;
          rel.set(r0.x + vel.x * u, r0.y + vel.y * u - 4.9 * u * u, r0.z + vel.z * u);
          cast.add(rel.x, rel.y, rel.z, yawOut, p, hero);
        } else {
          const x = r0.x + vel.x * landT,
            z = r0.z + vel.z * landT;
          crashPose(p, 1, t, 0.6);
          p.expr = 1;
          cast.add(x, S.gb(x, z) - 0.25, z, yawOut, p, hero);
        }
      }
      const r0 = relPos(tRel);
      const lx = r0.x + vel.x * landT,
        lz = r0.z + vel.z * landT;
      burst(S.puff, t, tRel + landT, tRel + landT + 0.2, V(lx, S.gb(lx, lz) + 0.2, lz), V(0, 2.2, 0), 1);
      // his mate in the doorway, a cup, laughing
      idlePose(p, t, 1, 6);
      applyEmote(p, 4, t % 2, true);
      drunkOverlay(p, 0.4, t, 3);
      const m = cl(0.6, 1.3);
      cast.add(m[0], gy(m[0], m[1]), m[1], yawOf(ox, oz) - 0.6, p, pal);
      // across the street, at the door
      const cp = V(door[0] + ox * 5.2 - cx * 2.6, 0, door[1] + oz * 5.2 - cz * 2.6);
      cp.y = gy(cp.x, cp.z) + 1.35;
      const tg = V(door[0] + ox * 2.4, gy(door[0], door[1]) + 1.25, door[1] + oz * 2.4);
      S.aim(cp, tg, 48);
      shake(t, tRel + landT, 0.03);
      return S.focus.set(tg.x, tg.y, tg.z);
    });
    const s0 = T0() - 4 * B;
    k.game(s0 + 0.05, "door", 1);
    k.game(s0 + tRel, "groan", 0.8, { pitch: 0.8 });
    k.cue(s0 + tRel + landT, "thud", 0, 1);
    k.game(s0 + tRel + landT + 0.15, "laugh", 0.7);
  }

  // ============================================================ 9. a shove in the snow
  {
    const M = cl(7.5, -2.0);
    const ax = -cx,
      az = -cz;
    const yawH = yawOf(ax, az);
    const victim = cast.look("pvp", "ski", 101);
    const tS = B; // contact on the beat
    add("shove", 3, 23.5, WX({ snow: 0.4, cloud: 0.6 }), (t) => {
      const hx = M[0] - ax * 0.55,
        hz = M[1] - az * 0.55;
      idlePose(p, t, 0, 3);
      drunkOverlay(p, 0.4, t, 2);
      if (t < tS) swingPose(p, 2, clamp01((t - (tS - 0.22)) / 0.22), 0);
      else swingPose(p, 2, 1, clamp01((t - tS) / 0.3));
      if (t > tS + 0.4) p.expr = 2;
      cast.add(hx, gy(hx, hz), hz, yawH, p, hero);
      // the victim: back-pedals, sits down hard in the snow
      const u = Math.max(0, t - tS);
      const back = 1.6 * easeOut(u / 0.55);
      const vx = M[0] + ax * (0.55 + back),
        vz = M[1] + az * (0.55 + back);
      if (u < 0.45) {
        walkPose(p, stridePhase(-back * 2, 3), 3);
        p.torsoPitch -= 0.35 * Math.min(1, u * 5);
        p.shL = p.shR = 1.8 * Math.min(1, u * 6);
        p.armOutL = p.armOutR = 0.9;
        p.expr = 1;
        cast.add(vx, gy(vx, vz), vz, yawH + Math.PI, p, victim);
      } else {
        crashPose(p, 2, t, 0.6);
        p.expr = 1;
        cast.add(vx, gy(vx, vz) - 0.05, vz, yawH + Math.PI, p, victim);
      }
      burst(S.puff, t, tS + 0.45, tS + 0.62, V(vx, gy(vx, vz) + 0.2, vz), V(0, 1.6, 0), 1);
      // low and wide, from the side
      const [sx, sz] = rightOf(ax, az);
      const cp = V(M[0] + sx * 3.2 + ax * 0.6, 0, M[1] + sz * 3.2 + az * 0.6);
      cp.y = gy(cp.x, cp.z) + 0.75;
      S.aim(cp, V(M[0] + ax * 0.7, gy(M[0], M[1]) + 1.0, M[1] + az * 0.7), 56);
      shake(t, tS, 0.03);
      return S.focus.set(M[0], gy(M[0], M[1]), M[1]);
    });
    const s0 = T0() - 3 * B;
    k.game(s0 + tS, "thump", 1, { duck: [0.12, 0.7] });
    k.game(s0 + tS + 0.5, "land", 1);
    k.game(s0 + tS + 0.6, "laugh", 0.6, { pitch: 1.1 });
  }

  // ============================================================ 10. home, very drunk: the walk, the face-plant
  {
    const s0p = cl(5.5, -9);
    const dir: Pt = [cx, cz];
    const [sx, sz] = rightOf(dir[0], dir[1]);
    const v = 1.3,
      tTrip = 2 * B + 0.12;
    const posAt = (t: number): [number, number] => {
      const d = v * Math.min(t, tTrip) + (t > tTrip ? 0.9 * easeOut((t - tTrip) / 0.4) : 0);
      const w = Math.sin(d * 2.2) * 0.45;
      return [s0p[0] + dir[0] * d + sx * w, s0p[1] + dir[1] * d + sz * w];
    };
    add(
      "stumble",
      4,
      23.8,
      WX({ snow: 0.5, cloud: 0.7, windX: 1.0 }),
      (t) => {
        const [x, z] = posAt(t);
        const [x2, z2] = posAt(t + 0.05);
        const yaw = yawOf(x2 - x, z2 - z) + Math.sin(t * 2.6) * 0.3;
        let y = gy(x, z);
        if (t < tTrip) {
          walkPose(p, stridePhase(v * t, v), v);
          drunkOverlay(p, 1, t * 1.4, 4);
          p.shR = 1.2;
          p.elbowR = 1.4;
          p.cup = true;
          p.expr = 2;
        } else {
          const u = t - tTrip;
          const a = smooth(u / 0.28);
          crashPose(p, 1, t, 0.15);
          p.rootPitch = (-Math.PI / 2) * a;
          p.rootY = 0.16 * a;
          p.shL = p.shR = 2.6;
          p.cup = false;
          p.expr = 1;
          y = gy(x, z) - 0.1 * a;
        }
        cast.add(x, y, z, yaw, p, hero);
        const tp = posAt(tTrip + 0.4);
        burst(S.puff, t, tTrip + 0.26, tTrip + 0.42, V(tp[0], gy(tp[0], tp[1]) + 0.2, tp[1]), V(0, 1.5, 0), 1);
        // handheld from in front, drifting, tilted (the drunk camera)
        const [fx, fz] = posAt(Math.min(t, tTrip) + 1.6);
        const cp = V(fx + sx * 0.8, 0, fz + sz * 0.8);
        cp.y = gy(cp.x, cp.z) + 1.25 - 0.4 * smooth((t - tTrip) / 0.5);
        S.aim(cp, V(x, y + (t < tTrip ? 1.3 : 0.35), z), 50, 0.3);
        S.cam.rotateZ(Math.sin(t * 1.7) * 0.12 + 0.06);
        shake(t, tTrip + 0.3, 0.05);
        return S.focus.set(x, y, z);
      },
      (t) => ({ drunk: 0.9 - 0.2 * smooth((t - 3 * B) / 0.3), black: smooth((t - 3.3 * B) / (0.7 * B)) }),
    );
    const s0 = T0() - 4 * B;
    k.game(s0 + 0.2, "laugh", 0.5, { pitch: 0.8 });
    k.game(s0 + tTrip + 0.3, "thump", 1, { duck: [0.2, 0.6] });
    k.game(s0 + tTrip + 0.35, "groan", 0.8, { pitch: 0.9 });
  }

  // ============================================================ 11. blackout
  {
    add(
      "blackout",
      2,
      23.8,
      WX({ snow: 0.5, cloud: 0.7 }),
      () => S.focus,
      () => ({ black: 1 }),
    );
    const s0 = T0() - 2 * B;
    k.game(s0 + 0.12, "heartbeat", 0.9);
    k.game(s0 + 0.45, "snore", 0.6);
  }

  // ============================================================ 12. awake, and a pistol in the air (the poliisi heard that)
  const P = cl(8.0, 6.0);
  const polYaw = yawOf(-cx, -cz);
  {
    const yaw = yawOf(-cx, -cz) + 0.4;
    const shotsT = [0.02, B, 2 * B];
    const mz = V();
    add(
      "pistol",
      3,
      23.9,
      WX({ snow: 0.35, cloud: 0.5 }),
      (t) => {
        const hy = gy(P[0], P[1]);
        idlePose(p, t, 0, 2);
        gunPose(p, "pistol", 0.9);
        drunkOverlay(p, 0.5, t, 1);
        let kick = 0;
        for (const s of shotsT) if (t > s) kick = Math.max(kick, Math.exp(-(t - s) * 10));
        p.shR += 0.25 * kick;
        p.shL += 0.25 * kick;
        p.expr = 1;
        cast.add(P[0], hy, P[1], yaw, p, hero);
        H.set(P[0], hy, P[1], yaw, p, hero);
        H.hold(guns.pistol, true);
        for (const s of shotsT)
          if (t >= s && t < s + 0.05) {
            guns.muzzle(guns.pistol, mz);
            guns.flash.visible = true;
            guns.flash.position.copy(mz);
            guns.flash.scale.setScalar(0.3);
          }
        // the van's blue already on the snow at the end
        if (t > 2.3 * B) S.wash.place((a, b) => S.gb(a, b), P[0] - cx * 9, P[1] - cz * 9, polYaw, t, smooth((t - 2.3 * B) / 0.2));
        // in front of him, a little low: the gun up against the sky, the club behind
        const fx = -Math.sin(yaw),
          fz = -Math.cos(yaw);
        const [rx, rz] = rightOf(fx, fz);
        const cp = V(P[0] + fx * 2.4 + rx * 0.9, 0, P[1] + fz * 2.4 + rz * 0.9);
        cp.y = hy + 1.0;
        S.aim(cp, V(P[0] + rx * 0.15, hy + 1.75, P[1] + rz * 0.15), 50, 0.3);
        for (const s of shotsT) shake(t, s, 0.03);
        return S.focus.set(P[0], hy, P[1]);
      },
      (t) => ({ tint: "#fff3d0", tintA: shotsT.some((s) => t >= s && t < s + 0.045) ? 0.1 : 0 }),
    );
    const s0 = T0() - 3 * B;
    for (const s of shotsT) k.game(s0 + s, "gunshot", 0.9, { variant: 0, pitch: 1.25, duck: [0.15, 0.6] });
    k.game(s0 + 2 * B + 0.3, "shotEcho", 0.8);
    k.cue(s0 + 2.4 * B, "siren", 1.2, 0.8);
  }

  // ============================================================ 13. the poliisi: hands up, cuffs, into the van
  {
    const yawV = polYaw;
    const [vx, vz] = [P[0] - cx * 4.5 + ox * 1.6, P[1] - cz * 4.5 + oz * 1.6];
    const officer = (seed: number): Look => ({
      ...cast.look("officer" + seed, "local", seed),
      jacket: new THREE.Color("#1b2846"),
      pants: new THREE.Color("#141a2a"),
      hat: new THREE.Color("#1b2846"),
      gear: new THREE.Color("#1b2846"),
      accent: new THREE.Color("#dfe8ff"),
      hatType: 0,
      bulk: 1.14,
    });
    const offs = [officer(121), officer(122)];
    const tCuff = 2 * B;
    add("arrest", 4, 23.95, WX({ snow: 0.35, cloud: 0.5 }), (t) => {
      police(t);
      // walked towards the van after the cuffs
      const w = t > tCuff + 0.15 ? 1.4 * (t - tCuff - 0.15) : 0;
      const hx = P[0] - cx * w,
        hz = P[1] - cz * w;
      const hy = gy(hx, hz);
      idlePose(p, t, 0, 2);
      if (w > 0) walkPose(p, stridePhase(w, 1.4), 1.4);
      cuffPose(p, t < tCuff ? 0.2 : 1.0 + t);
      drunkOverlay(p, 0.45, t, 4);
      cast.add(hx, hy, hz, yawV + Math.PI, p, hero);
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        const [rx, rz] = rightOf(-cx, -cz);
        // they come in from the van and take an arm each
        const inK = smooth(t / 0.55);
        const ex = hx + rx * s * 0.55 + cx * lerp(-2.5 - i, 0.25, inK) * 1,
          ez = hz + rz * s * 0.55 + cz * lerp(-2.5 - i, 0.25, inK);
        if (inK < 1) walkPose(p, stridePhase(inK * 3, 2.5), 2.5);
        else if (w > 0) walkPose(p, stridePhase(w, 1.4), 1.4);
        else idlePose(p, t, 0, 7 + i);
        if (inK > 0.8) {
          // a hand on his arm
          if (s > 0) {
            p.shL = 1.0;
            p.elbowL = 0.6;
            p.armOutL = 0.5;
          } else {
            p.shR = 1.0;
            p.elbowR = 0.6;
            p.armOutR = 0.5;
          }
        }
        p.expr = 0;
        cast.add(ex, gy(ex, ez), ez, w > 0 || inK >= 1 ? yawV + Math.PI : yawOf(hx - ex, hz - ez), p, offs[i]);
      }
      const [rx, rz] = rightOf(-cx, -cz);
      const cp = V(P[0] + rx * 4.2 + cx * 1.0, 0, P[1] + rz * 4.2 + cz * 1.0);
      cp.y = gy(cp.x, cp.z) + 1.5;
      const tg = V(P[0] - cx * 1.6, gy(P[0], P[1]) + 1.1, P[1] - cz * 1.6);
      S.aim(cp, tg, 50);
      return S.focus.set(P[0], gy(P[0], P[1]), P[1]);
    });
    function police(t: number): void {
      S.police.place(world, vx, vz, yawV, 0);
      S.police.lights(true, 1);
      S.police.blue(t);
      S.wash.place((a, b) => S.gb(a, b), vx, vz, yawV, t, 1.1);
    }
    const s0 = T0() - 4 * B;
    k.cue(s0, "siren", 4 * B + 0.2, 0.7);
    k.game(s0 + tCuff, "click", 1, { duck: [0.1, 0.75] });
    k.game(s0 + tCuff + 0.12, "click", 0.8, { pitch: 1.2 });
    k.game(s0 + 3.2 * B, "door", 0.8, { pitch: 0.8 });
  }

  // ---------------------------------------------------------------- the forest spot (deterministic search)
  function forestSpot(): { hp: Pt; fw: Pt; tree: [number, number, number] } {
    const F = forestRegistry.current;
    const vx = k.village.x,
      vz = k.village.z;
    if (F) {
      for (let r = 520; r < 1900; r += 45)
        for (let a = 0; a < 32; a++) {
          const ang = (a / 32) * Math.PI * 2 + r * 0.013;
          const x = vx + Math.cos(ang) * r,
            z = vz + Math.sin(ang) * r;
          const dn = F.densityAt(x, z);
          if (dn < 0.5 || dn > 0.97) continue;
          if (world.isOnRoad(x, z) || world.pisteAt(x, z) || lakeAt(f, x, z) || Math.abs(x) > 2500 || Math.abs(z) > 2500) continue;
          const tr: [number, number, number][] = [];
          F.eachTrunk(x, z, 26, (tx, tz, _r, h) => void tr.push([tx, tz, h]));
          if (tr.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 2.2)) continue;
          for (const cand of tr) {
            const dd = Math.hypot(cand[0] - x, cand[1] - z);
            if (dd < 13 || dd > 21 || cand[2] < 7) continue;
            const dx = (cand[0] - x) / dd,
              dz = (cand[1] - z) / dd;
            const [rx, rz] = rightOf(dx, dz);
            // a clear line to it, and behind him (the moose run, the camera)
            const clear = tr.every(([tx, tz]) => {
              if (tx === cand[0] && tz === cand[1]) return true;
              const ux = tx - x,
                uz = tz - z;
              const s = ux * dx + uz * dz,
                lat = Math.abs(ux * rx + uz * rz);
              if (s > -1 && s < dd - 2 && lat < 1.4) return false;
              return true;
            });
            if (!clear) continue;
            let bad = false;
            F.eachTrunk(x - dx * 9, z - dz * 9, 8, (tx, tz) => {
              const ux = tx - x,
                uz = tz - z;
              const s = ux * dx + uz * dz,
                lat = Math.abs(ux * rx + uz * rz);
              if (s < 0 && s > -9.5 && lat < 1.4) bad = true;
            });
            if (bad) continue;
            // the two camera spots (rifle: behind on his right; moose: on his line, behind) clear of canopies
            const cams: Pt[] = [
              [x - dx * 1.4 + rx * 2.5, z - dz * 1.4 + rz * 2.5],
              [x - dx * 3.5 - rx * 6.5, z - dz * 3.5 - rz * 6.5],
            ];
            F.eachTrunk(x - dx * 4, z - dz * 4, 12, (tx, tz) => {
              for (const [qx, qz] of cams) if (Math.hypot(tx - qx, tz - qz) < 4.6) bad = true;
            });
            if (bad) continue;
            let maxDh = 0;
            for (let s = -10; s <= dd; s += 2)
              maxDh = Math.max(maxDh, Math.abs(gy(x + dx * s, z + dz * s) - gy(x, z) - (s * (gy(x + dx * dd, z + dz * dd) - gy(x, z))) / dd));
            const slope = Math.abs(gy(x + dx * 4, z + dz * 4) - gy(x - dx * 4, z - dz * 4)) / 8;
            if (maxDh > 1.2 || slope > 0.12) continue;
            S.info.push(`forest spot ${Math.round(x)},${Math.round(z)} density ${dn.toFixed(2)} tree ${dd.toFixed(1)} m h ${cand[2].toFixed(1)}`);
            return { hp: [x, z], fw: [dx, dz], tree: cand };
          }
        }
    }
    S.info.push(`forest spot: fallback (registry ${F ? "searched" : "missing"})`);
    return { hp: [vx + 400, vz + 300], fw: [0, -1], tree: [vx + 400, vz + 283, 12] };
  }
}
