// The night-out sets: shots at the bar, a cartoon bar brawl, the bouncer, a "borrowed" snowmobile chased by
// a reindeer, a kebab blackout and the hangover morning. Same contract as scenes.ts (pure functions of time).
import * as THREE from "three";
import type { VenueData, World } from "../types";
import { BEAT } from "./audio";
import { GroundPath, clamp01, lerp, lookFrom, placeOnGround, smooth } from "./camera";
import { Particles, type EmitterSample } from "./particles";
import {
  buildChair,
  buildCharacter,
  buildKebab,
  buildKebabKiosk,
  buildPylon,
  buildReindeer,
  buildShotGlass,
  buildSkiBoot,
  buildSnowbank,
  buildSnowmobile,
  buildStringLights,
  buildTable,
  dancePose,
  resetPose,
  textTexture,
  walkPose,
  type Character,
} from "./props";
import { V, dancers, fwd, grade, right, roadPts, type IntroScene } from "./scenes";

/** Open ground next to the après deck (no buildings within ~50 m). */
const DECK: [number, number] = [-1300, -1660];

function venue(world: World, kind: string, index: number, fallback: string): Pick<VenueData, "name" | "x" | "z"> {
  const list = world.features.venues.filter((v) => v.kind === kind && v.name.length > 3);
  return list[index % Math.max(1, list.length)] ?? { name: fallback, x: DECK[0], z: DECK[1] };
}

function neonSign(text: string, color: string, w: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, w / 4),
    new THREE.MeshBasicMaterial({ map: textTexture(text, { w: 1024, h: 256, fg: "#ffffff", glow: color }), transparent: true, toneMapped: false, fog: false }),
  );
}

// ---------------------------------------------------------------- the bar interior (sealed room above its venue)

interface BarRoom {
  set: THREE.Group;
  L: (x: number, y: number, z: number, out?: THREE.Vector3) => THREE.Vector3;
}

function buildBarRoom(world: World, group: THREE.Group, lift: number): BarRoom {
  const v = venue(world, "bar", 0, "The Bar");
  const C = V(v.x, world.heightAt(v.x, v.z) + lift, v.z);
  const set = new THREE.Group();
  set.position.copy(C);
  group.add(set);
  const room = new THREE.Mesh(new THREE.BoxGeometry(16, 5.5, 13), new THREE.MeshLambertMaterial({ color: "#6a3e22", side: THREE.BackSide }));
  room.position.y = 2.75;
  set.add(room);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(16, 0.05, 13), new THREE.MeshLambertMaterial({ color: "#3a2214" }));
  set.add(floor);
  // counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(9, 1.06, 0.8), new THREE.MeshLambertMaterial({ color: "#4a2412" }));
  counter.position.set(0, 0.53, -2);
  set.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.06, 0.95), new THREE.MeshLambertMaterial({ color: "#9a6a3a" }));
  top.position.set(0, 1.08, -2);
  set.add(top);
  // back bar: shelves of glowing bottles
  const shelfM = new THREE.MeshLambertMaterial({ color: "#2a160a" });
  const bottleCols = ["#ffb347", "#7dff8a", "#7fd8ff", "#ff6a8a", "#fff1a0"];
  for (let r = 0; r < 3; r++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(8, 0.05, 0.35), shelfM);
    shelf.position.set(0, 1.5 + r * 0.6, -6.25);
    set.add(shelf);
    for (let i = 0; i < 16; i++) {
      const b = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.06, 0.32, 6),
        new THREE.MeshBasicMaterial({ color: bottleCols[(i + r * 2) % 5], toneMapped: false }),
      );
      b.position.set(-3.7 + i * 0.5, 1.7 + r * 0.6, -6.2);
      set.add(b);
    }
  }
  const sign = neonSign(v.name.toUpperCase(), "#ff8a2a", 6);
  sign.position.set(0, 4.15, -6.4);
  set.add(sign);
  set.add(buildStringLights(V(-7.8, 5.1, -6.3), V(7.8, 5.1, -6.3), 30, 0.3, ["#ffcf6a", "#ff5a8a"]));
  set.add(buildStringLights(V(-7.8, 5.1, 6.3), V(7.8, 5.1, 6.3), 30, 0.3, ["#ffcf6a", "#6ad7ff"]));
  for (const x of [-3, 0, 3]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffd38a", toneMapped: false }));
    lamp.position.set(x, 3.6, -1.5);
    set.add(lamp);
  }
  // stools
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.75, 8), new THREE.MeshLambertMaterial({ color: "#222" }));
    st.position.set(-3.6 + i * 1.45, 0.37, -1.25);
    if (Math.abs(st.position.x - 0.5) > 1) set.add(st);
  }
  const L = (x: number, y: number, z: number, out = V()) => out.set(C.x + x, C.y + y, C.z + z);
  return { set, L };
}

function bartender(): Character {
  return buildCharacter({ jacket: "#e8e4da", pants: "#151515", noHat: true, hair: "#c8c8c8", mustache: true });
}

/** Ballistic prop: rests at p0 until t0, then flies and settles on the floor. */
interface Flyer {
  obj: THREE.Object3D;
  t0: number;
  p0: THREE.Vector3;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  rest: THREE.Euler;
  floor: number;
}
function fly(f: Flyer, t: number): void {
  if (t < f.t0) {
    f.obj.position.copy(f.p0);
    f.obj.rotation.copy(f.rest);
    return;
  }
  const g = 9.8;
  const disc = f.v.y * f.v.y + 2 * g * Math.max(0, f.p0.y - f.floor);
  const tl = (f.v.y + Math.sqrt(disc)) / g;
  const tau = Math.min(t - f.t0, tl);
  f.obj.position.set(f.p0.x + f.v.x * tau, f.p0.y + f.v.y * tau - 0.5 * g * tau * tau, f.p0.z + f.v.z * tau);
  f.obj.rotation.set(f.rest.x + f.spin.x * tau, f.rest.y + f.spin.y * tau, f.rest.z + f.spin.z * tau);
}

// ---------------------------------------------------------------- shots, one per beat

export const SHOT_COUNT = 7;

function shotsScene(world: World): IntroScene {
  const group = new THREE.Group();
  const room = buildBarRoom(world, group, 170);
  const { set, L } = room;
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  hero.group.position.set(0.3, 0, -1.25);
  hero.group.rotation.y = Math.PI;
  set.add(hero.group);
  const barman = bartender();
  barman.group.position.set(-1.4, 0, -2.9);
  set.add(barman.group);
  const rag = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.25), new THREE.MeshLambertMaterial({ color: "#eeeeee" }));
  barman.handR.add(rag);
  const crowd = dancers(5, 1, 1.5, { silhouette: true });
  crowd.forEach((c, i) => {
    c.group.position.set(-4.5 + i * 2.2, 0, 2.5 + (i % 2));
    set.add(c.group);
  });
  const glasses: THREE.Group[] = [];
  const slot = (i: number) => V(0.3 + (i - 3) * 0.16, 1.15, -1.78);
  for (let i = 0; i < SHOT_COUNT; i++) {
    const g = buildShotGlass();
    set.add(g);
    glasses.push(g);
  }
  const mouth = V(0.3, 1.62, -1.48);
  const cp = V(), tgt = V();
  return {
    id: "shots",
    group,
    tod: 22,
    grade: grade({ tint: [1.12, 1.0, 0.85], sat: 1.4, high: [1, 0.5, 0.1] }),
    particles: [],
    update(t) {
      const b = t / BEAT;
      resetPose(hero);
      const done = Math.min(SHOT_COUNT, Math.floor(b) + (b >= 5 ? 1 : 0));
      hero.body.rotation.z = Math.sin(t * 2.3) * 0.025 * done;
      hero.head.rotation.z = Math.sin(t * 1.7) * 0.03 * done;
      for (let i = 0; i < SHOT_COUNT; i++) {
        // shots 1-5: one per beat; on beat 6 the last two go down together (double-fisted)
        const beat = i < 5 ? i : 5;
        const p = b - beat;
        const g = glasses[i];
        const s = slot(i);
        const side = i === 6 ? -0.12 : i === 5 ? 0.12 : 0;
        const liq = g.getObjectByName("liquid")!;
        if (p < 0) {
          g.position.copy(s);
          g.rotation.set(0, 0, 0);
          liq.visible = true;
        } else if (p < 0.25) {
          g.position.lerpVectors(s, mouth, p / 0.25).x += side;
          g.rotation.set(0, 0, 0);
        } else if (p < 0.6) {
          g.position.copy(mouth).x += side;
          g.rotation.set(((p - 0.25) / 0.35) * 2.2, 0, 0);
          liq.visible = p < 0.45;
        } else if (p < 0.8) {
          g.position.lerpVectors(mouth, s, (p - 0.6) / 0.2).x += side * (1 - (p - 0.6) / 0.2);
          g.rotation.set(Math.PI, 0, 0);
          liq.visible = false;
        } else {
          g.position.copy(s);
          g.position.y += 0.08;
          g.rotation.set(Math.PI, 0, 0); // slammed upside down
          liq.visible = false;
        }
        if (p >= 0 && p < 0.8) {
          const up = p < 0.25 ? p / 0.25 : p < 0.6 ? 1 : 1 - (p - 0.6) / 0.2;
          const tilt = p < 0.25 ? 0 : p < 0.6 ? (p - 0.25) / 0.35 : 1 - (p - 0.6) / 0.2;
          const arm = i === 6 ? hero.armL : hero.armR;
          arm.rotation.set(-2.3 * up, 0, (i === 6 ? -0.4 : 0.4) * up);
          if (i === 5 || i < 5) hero.head.rotation.x = -0.6 * tilt;
        }
      }
      if (b > 6) {
        hero.armR.rotation.set(0, 0, -2.8);
        hero.armL.rotation.set(0, 0, 2.8);
      }
      // the bartender polishes a glass and does not care
      resetPose(barman);
      barman.armR.rotation.set(-1.3, 0, Math.sin(t * 7) * 0.3);
      barman.armL.rotation.set(-1.1, 0, -0.3);
      barman.head.rotation.set(-0.05, 0.3, b > 5 ? 0.12 : 0);
      crowd.forEach((c, i) => {
        resetPose(c);
        dancePose(c, b + i * 0.3, i);
      });
    },
    views: {
      drink(t, cam) {
        L(1.0 - t * 0.06, 1.6, -3.4, cp);
        L(0.25, 1.42, -1.4, tgt);
        lookFrom(world, cam, cp, tgt, 48, 0.05);
      },
      bartender(_t, cam) {
        L(-0.55, 1.55, -0.9, cp);
        L(-1.4, 1.68, -2.9, tgt);
        lookFrom(world, cam, cp, tgt, 36, -0.06);
      },
    },
    light(rig) {
      rig.set(rig.key, L(0.8, 3.0, 0.2), "#ffd0a0", 30, 10);
      rig.set(rig.fill, L(-2, 3, -3.5), "#ff9a40", 18, 9);
      rig.set(rig.accent, L(3, 2.5, 3), "#ff5aa0", 12, 9);
    },
  };
}

// ---------------------------------------------------------------- the brawl

export const DUCK_T = 2.88; // scene time when the haymaker whistles over his head

function brawlScene(world: World): IntroScene {
  const group = new THREE.Group();
  const room = buildBarRoom(world, group, 200);
  const { set, L } = room;
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  set.add(hero.group);
  const big = buildCharacter({ jacket: "#b3261e", pants: "#2b2b2b", noHat: true, hair: "#d9a441", mustache: true, beer: "R", scale: 1.3 });
  set.add(big.group);
  const barman = bartender();
  barman.group.position.set(-2.4, 0, -2.9);
  set.add(barman.group);
  // furniture
  const tableA = buildTable();
  tableA.group.position.set(-3, 0, 2);
  set.add(tableA.group);
  const tableB = buildTable();
  tableB.group.position.set(2.8, 0, 2.2);
  set.add(tableB.group);
  const flyers: Flyer[] = [];
  const add = (obj: THREE.Object3D, t0: number, p0: THREE.Vector3, v: THREE.Vector3, spin: THREE.Vector3, rest = new THREE.Euler()) => {
    set.add(obj);
    flyers.push({ obj, t0, p0, v, spin, rest, floor: 0.02 });
  };
  add(buildChair(), 1.05, V(-2.3, 0, 2.6), V(3.5, 6.5, -1.5), V(6, 3, 4), new THREE.Euler(0, 0.4, 0));
  add(buildChair(), 1.35, V(-3.6, 0, 1.4), V(4.5, 5.5, 1), V(-5, 2, 7));
  add(buildChair("#5a3a22"), 1.7, V(3.6, 0, 2.8), V(-5, 6, -2), V(4, -6, 3), new THREE.Euler(0, -0.6, 0));
  add(buildChair("#5a3a22"), 2.05, V(-1.5, 0, 3.8), V(2.5, 7, -3.5), V(-7, 1, -3));
  add(buildSkiBoot("#2a7fff"), 1.2, V(-4.5, 1.2, 3.5), V(6, 4.5, -2.5), V(9, 6, 2));
  add(buildSkiBoot("#ffd400"), 1.5, V(4.5, 1.2, 1.3), V(-6.5, 4, 0.5), V(-8, 4, 6));
  add(buildSkiBoot("#ff3b8d"), 1.9, V(-0.8, 1.2, 4.5), V(1, 5.5, -4), V(10, -3, 4));
  // background brawlers (cartoon jabs, nobody gets hurt... much)
  const fighters = dancers(6, 1, 1, { silhouette: true });
  const spots: [number, number, number][] = [
    [-3.8, 3.6, Math.PI / 2],
    [-3.0, 3.6, -Math.PI / 2],
    [-1.2, 4.6, Math.PI / 2],
    [-0.4, 4.6, -Math.PI / 2],
    [4.2, 0.6, Math.PI],
    [4.2, -0.2, 0],
  ];
  fighters.forEach((f, i) => {
    f.group.position.set(spots[i][0], 0, spots[i][1]);
    f.group.rotation.y = spots[i][2];
    set.add(f.group);
  });
  // the unlucky one who goes through table B
  const victim = buildCharacter({ silhouette: true });
  set.add(victim.group);
  const spill = new Particles({ count: 80, life: 0.7, size: 0.12, color: "#ffc23a", opacity: 0.9, spread: 1.6, gravity: -9, drag: 0.6, grow: 1.2 });
  set.add(spill.points);
  const emitSpill = (time: number, out: EmitterSample) => {
    out.pos.set(0.95, 1.6, -1.1);
    out.vel.set(-1.2, 1.8, 0.6);
    out.rate = time > 0.42 && time < 0.7 ? 1 : 0;
  };
  const cp = V(), tgt = V();
  return {
    id: "brawl",
    group,
    tod: 22.5,
    grade: grade({ tint: [1.1, 1.0, 0.86], sat: 1.45, contrast: 1.25 }),
    particles: [spill],
    update(t) {
      const b = t / BEAT;
      resetPose(hero);
      resetPose(big);
      // --- hero: stumbles into the big guy, then turns, then the matrix duck
      if (t < 1.0) {
        hero.group.position.set(lerp(0.0, 0.35, smooth(t / 0.45)), 0, -1.2);
        hero.group.rotation.y = Math.PI;
        hero.body.rotation.z = Math.sin(t * 6) * 0.12;
        hero.armL.rotation.z = t > 0.3 && t < 0.55 ? -1.6 : 0.3; // the fateful elbow
      } else if (t < 2.4) {
        hero.group.position.set(0.25, 0, -1.0);
        hero.group.rotation.y = lerp(Math.PI, Math.PI / 2, smooth((t - 1.0) / 0.25));
        hero.armL.rotation.z = 2.5; // "my bad!" hands up
        hero.armR.rotation.z = -2.5;
        hero.body.rotation.z = Math.sin(t * 5) * 0.08;
      } else {
        hero.group.position.set(0.25, 0, -1.0);
        hero.group.rotation.y = Math.PI / 2;
        const k = smooth((t - 2.6) / 0.25);
        hero.body.rotation.x = -0.75 * k; // the duck
        hero.armL.rotation.z = lerp(2.5, 1.5, k);
        hero.armR.rotation.z = lerp(-2.5, -1.5, k);
        hero.head.rotation.x = -0.4 * k;
      }
      // --- big guy
      big.group.position.set(t < 1.0 ? 1.2 : lerp(1.2, 1.0, smooth((t - 1.0) / 0.5)), 0, t < 1.0 ? -1.2 : -1.0);
      big.group.rotation.y = t < 0.8 ? Math.PI : lerp(Math.PI, -Math.PI / 2 + 2 * Math.PI, smooth((t - 0.8) / 0.3));
      if (t > 0.42 && t < 0.75) big.armR.rotation.x = -1.2; // beer jolts up
      if (t > 0.5 && t < 0.9) big.head.rotation.x = 0.5; // looks at his shirt
      if (t > 1.2) {
        // wind up... and swing
        const wind = smooth((t - 2.3) / 0.35);
        const swing = smooth((t - 2.7) / 0.18);
        big.armR.rotation.set(lerp(lerp(-0.3, 0.9, wind), -1.65, swing), 0, lerp(0, 0.25, swing));
        big.torso.rotation.y = lerp(lerp(0, -0.5, wind), 0.4, swing);
        big.armL.rotation.set(-0.8, 0, 0.3);
      }
      // --- props
      for (const f of flyers) fly(f, t);
      // victim flies through table B
      resetPose(victim);
      const vt = clamp01((t - 1.25) / 0.4);
      if (t < 1.25) {
        victim.group.position.set(0.6, 0, 3.4);
        victim.group.rotation.set(0, 0.8, 0);
        victim.armR.rotation.x = Math.sin(t * 12) * 1.2 - 1;
      } else {
        victim.group.position.set(lerp(0.6, 2.8, vt), Math.sin(vt * Math.PI) * 1.4 + (1 - vt) * 0 + vt * 0.05, lerp(3.4, 2.4, vt));
        victim.group.rotation.set(-Math.PI / 2 * vt, 0.8, 0, "YXZ");
        victim.armL.rotation.z = 2.8;
        victim.armR.rotation.z = -2.8;
      }
      const broken = smooth((t - 1.62) / 0.15);
      tableB.halves[0].rotation.z = 1.1 * broken;
      tableB.halves[0].position.x = -0.35 * broken;
      tableB.halves[1].rotation.z = -1.1 * broken;
      tableB.halves[1].position.x = 0.35 * broken;
      for (const h of tableB.halves) h.position.y = -0.3 * broken;
      // fighters: jabs on the beat
      fighters.forEach((f, i) => {
        resetPose(f);
        if (t < 0.9) {
          dancePose(f, b + i * 0.2, i);
          return;
        }
        const phase = b * 2 + (i % 2);
        const jab = Math.max(0, Math.sin(phase * Math.PI));
        (i % 2 ? f.armL : f.armR).rotation.x = -1.5 * jab;
        f.body.rotation.x = (i % 2 ? -0.25 : 0.1) * jab;
        f.body.position.y = Math.abs(Math.sin(b * Math.PI)) * 0.08;
      });
      resetPose(barman);
      barman.armL.rotation.z = t > 1.0 ? 0.3 : 0;
      barman.head.rotation.y = 0.4;
      spill.update(t, emitSpill);
    },
    views: {
      wide(t, cam) {
        L(4.9 - t * 0.3, 2.7, 5.4, cp);
        L(0.2, 1.0, 0.6, tgt);
        lookFrom(world, cam, cp, tgt, 58, -0.05);
      },
      counter(t, cam) {
        L(-1.6 + t * 0.2, 1.55, 1.6, cp);
        L(0.7, 1.45, -1.2, tgt);
        lookFrom(world, cam, cp, tgt, 42, 0.04);
      },
      duck(t, cam) {
        L(0.6, 1.5, 3.8 - (t - 2) * 0.3, cp);
        L(0.6, 1.45, -1.0, tgt);
        lookFrom(world, cam, cp, tgt, 46, -0.03);
      },
    },
    light(rig) {
      rig.set(rig.key, L(0.5, 3.4, 1.2), "#ffd0a0", 35, 12);
      rig.set(rig.fill, L(-3, 3, 3), "#ff7a40", 20, 10);
      rig.set(rig.accent, L(3.5, 3, 2.5), "#7fb0ff", 18, 10);
    },
  };
}

// ---------------------------------------------------------------- the bouncer

export const BOUNCER_CARD_T = 2.6;

function bouncerScene(world: World): IntroScene {
  const group = new THREE.Group();
  const E = V(DECK[0] + 24, 0, DECK[1] + 4);
  E.y = world.heightAt(E.x, E.z);
  const set = new THREE.Group();
  set.position.copy(E);
  group.add(set);
  const v = venue(world, "bar", 1, "The Bar");
  const wall = new THREE.Mesh(new THREE.BoxGeometry(11, 7, 0.6), new THREE.MeshLambertMaterial({ color: "#3b2a22" }));
  wall.position.set(0, 2.5, -0.3);
  set.add(wall);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), new THREE.MeshBasicMaterial({ color: "#ffb35a", toneMapped: false }));
  door.position.set(0, 1.2, 0.02);
  set.add(door);
  const sign = neonSign(v.name.toUpperCase(), "#ff2d7a", 5);
  sign.position.set(0, 3.5, 0.05);
  set.add(sign);
  set.add(buildStringLights(V(-5.4, 5.0, 0.1), V(5.4, 5.0, 0.1), 26, 0.35, ["#ffcf6a", "#ff5a8a", "#6ad7ff"]));
  const rope = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.06), new THREE.MeshLambertMaterial({ color: "#c8102e" }));
  rope.position.set(-2.2, 0.85, 1.4);
  set.add(rope);
  const bank = buildSnowbank(5);
  bank.position.set(3.4, 0, 6.3);
  bank.rotation.y = 0.3;
  set.add(bank);
  const bouncer = buildCharacter({ jacket: "#2a2e38", pants: "#1a1a1a", beanie: "#2a2e38", shades: true, scale: 1.45 });
  set.add(bouncer.group);
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  set.add(hero.group);
  const puff = new Particles({ count: 120, life: 0.9, size: 0.3, color: "#ffffff", opacity: 0.95, spread: 4.5, gravity: -9, drag: 1.4, grow: 2 });
  set.add(puff.points);
  const LAND = 1.6;
  const target = V(3.3, 0.9, 6.2);
  const emitPuff = (time: number, out: EmitterSample) => {
    out.pos.copy(target);
    out.vel.set(0, 2.5, 0);
    out.rate = time > LAND && time < LAND + 0.3 ? 1 : 0;
  };
  const cp = V(), tgt = V();
  const L = (x: number, y: number, z: number, out = V()) => out.set(E.x + x, E.y + y, E.z + z);
  return {
    id: "bouncer",
    group,
    tod: 23.5,
    grade: grade({ tint: [1.0, 0.98, 1.1], shadow: [0.2, 0.1, 1] }),
    particles: [puff],
    update(t) {
      resetPose(bouncer);
      resetPose(hero);
      const bz = lerp(0.6, 2.1, smooth(t / 0.55));
      bouncer.group.position.set(0, 0, bz);
      if (t < 0.55) walkPose(bouncer, t * 9, 0.5);
      const overhead = 1.45 * 2.1;
      if (t < 0.85) {
        // carried overhead like a rolled-up carpet
        bouncer.armL.rotation.z = 3.0;
        bouncer.armR.rotation.z = -3.0;
        const wind = smooth((t - 0.55) / 0.3);
        bouncer.body.rotation.x = -0.25 * wind;
        hero.group.position.set(0.9, overhead - wind * 0.2, bz - wind * 0.5);
        hero.group.rotation.set(0, 0, Math.PI / 2);
        hero.legL.rotation.x = Math.sin(t * 22) * 0.6;
        hero.legR.rotation.x = -Math.sin(t * 22) * 0.6;
        hero.armL.rotation.x = Math.sin(t * 18) * 1;
      } else if (t < LAND) {
        const k = (t - 0.85) / (LAND - 0.85);
        const p0 = V(0.9, overhead, bz);
        hero.group.position.lerpVectors(p0, target, k);
        hero.group.position.y += Math.sin(k * Math.PI) * 1.6;
        hero.group.rotation.set(k * 5, 0, Math.PI / 2 + k * 1.2);
        hero.armL.rotation.z = 2.8;
        hero.armR.rotation.z = -2.8;
        bouncer.body.rotation.x = 0.2 * (1 - k);
        bouncer.armL.rotation.set(-1.4 * (1 - k), 0, 0);
        bouncer.armR.rotation.set(-1.4 * (1 - k), 0, 0);
      } else {
        // head-first in the snowbank, legs kicking
        hero.group.position.copy(target).y += 1.2;
        hero.group.rotation.set(Math.PI, 0.3, 0);
        hero.legL.rotation.x = Math.sin(t * 18) * 0.5;
        hero.legR.rotation.x = -Math.sin(t * 18) * 0.5;
        // bouncer dusts off his hands, then folds his arms
        const fold = smooth((t - 2.0) / 0.25);
        const clap = Math.sin(t * 25) * 0.15 * (1 - fold);
        bouncer.armL.rotation.set(lerp(-1.1, -1.45, fold), 0, lerp(-0.25 + clap, -1.0, fold));
        bouncer.armR.rotation.set(lerp(-1.1, -1.35, fold), 0, lerp(0.25 - clap, 1.0, fold));
        bouncer.head.rotation.y = lerp(0.4, 0, fold);
      }
      puff.update(t, emitPuff);
    },
    views: {
      toss(t, cam) {
        L(-5.5 + t * 0.4, 1.8, 10.5, cp);
        L(1.5, 1.8, 3.4, tgt);
        lookFrom(world, cam, cp, tgt, 50, 0.04);
      },
      bouncer(_t, cam) {
        L(-1.0, 1.0, 5.6, cp);
        L(0, 2.45, 2.1, tgt);
        lookFrom(world, cam, cp, tgt, 40, -0.07);
      },
    },
    light(rig) {
      rig.set(rig.key, L(-0.5, 3.0, 4.6), "#ffc890", 70, 14);
      rig.set(rig.fill, L(4, 3, 8), "#8fbfff", 30, 14);
    },
  };
}

// ---------------------------------------------------------------- snowmobile joyride + vengeful reindeer

export const DEER_CARD_T = 2.0;

function snowmobileScene(world: World): IntroScene {
  const group = new THREE.Group();
  const path = new GroundPath(GroundPath.slice(roadPts(world, "r10743837", [[-1414, -2460], [-1492, -2235]]), [-1414.3, -2460.8], [-1492.5, -2235.6]));
  const sm = buildSnowmobile();
  group.add(sm.group);
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  hero.group.position.set(0, sm.seatY - 0.95, -0.45);
  sm.group.add(hero.group);
  const deer = buildReindeer();
  group.add(deer.group);
  const spray = new Particles({ count: 160, life: 0.8, size: 0.35, color: "#ffffff", opacity: 0.85, spread: 1.5, gravity: -5, drag: 1.4, grow: 2.2 });
  group.add(spray.points);
  const p2 = new THREE.Vector2();
  const sAt = (t: number) => 12 + 17 * t;
  const dAt = (t: number) => sAt(t) - 5.5 + Math.sin(t * 2.2) * 1.2;
  const placeAlong = (obj: THREE.Object3D, s: number, lat: number, len: number) => {
    path.at(s, p2);
    const h = path.heading(s, 5);
    const r = right(h);
    placeOnGround(world, obj, p2.x + r.x * lat, p2.y + r.z * lat, h, len);
    return h;
  };
  const emit = (time: number, out: EmitterSample) => {
    const h = placeAlong(sm.group, sAt(time), 0.6, 2.4);
    sm.group.updateMatrixWorld();
    out.pos.set(0, 0.2, -1.3);
    sm.group.localToWorld(out.pos);
    out.vel.copy(fwd(h)).multiplyScalar(-5);
    out.vel.y = 2.5;
    out.rate = 1;
  };
  const cp = V(), tgt = V(), head = V();
  return {
    id: "snowmobile",
    group,
    tod: 22,
    grade: grade({ tint: [0.95, 1.02, 1.12], sat: 1.45 }),
    particles: [spray],
    update(t) {
      spray.update(t, emit); // (also leaves the sled placed at an earlier time; re-place below)
      placeAlong(sm.group, sAt(t), 0.6, 2.4);
      sm.group.rotation.z = Math.sin(t * 4) * 0.08; // wobbly driving
      resetPose(hero);
      hero.legL.rotation.x = -1.45;
      hero.legR.rotation.x = -1.45;
      hero.armL.rotation.set(-1.35, 0, -0.15);
      hero.armR.rotation.set(-1.35, 0, 0.15);
      hero.torso.rotation.x = 0.2;
      // panicked looks over the shoulder
      hero.head.rotation.y = Math.sin(t * 3.2) > 0.2 ? 1.3 : 0;
      placeAlong(deer.group, dAt(t), 0.2, 1.4);
      deer.group.position.y += Math.abs(Math.sin(t * 9)) * 0.25;
      deer.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 18 + (i < 2 ? 0 : Math.PI)) * 0.8));
      // head down, antlers first; for the card he lifts it and stares
      if (t >= DEER_CARD_T - 0.01 && t <= DEER_CARD_T + 0.01) deer.head.rotation.set(0.05, 0, 0.12);
      else deer.head.rotation.set(0.45, 0, Math.sin(t * 6) * 0.1);
    },
    views: {
      front(t, cam) {
        const s = sAt(t) + 11 - t * 1.5;
        path.at(s, p2);
        const h = path.heading(s, 5);
        cp.set(p2.x, 0, p2.y).addScaledVector(right(h), 2.2);
        cp.y = world.heightAt(cp.x, cp.z) + 1.0;
        tgt.lerpVectors(sm.group.position, deer.group.position, 0.35);
        tgt.y += 1.1;
        lookFrom(world, cam, cp, tgt, 46, 0.06);
      },
      side(t, cam) {
        const s = sAt(t) - 2.5;
        path.at(s, p2);
        const h = path.heading(s, 5);
        cp.set(p2.x, 0, p2.y).addScaledVector(right(h), -8.5);
        cp.y = world.heightAt(cp.x, cp.z) + 1.4;
        tgt.lerpVectors(sm.group.position, deer.group.position, 0.45);
        tgt.y += 1.0;
        lookFrom(world, cam, cp, tgt, 44, -0.05);
      },
      deer(_t, cam) {
        deer.group.updateMatrixWorld(true);
        deer.head.getWorldPosition(head);
        const h = deer.group.rotation.y;
        cp.copy(head).addScaledVector(fwd(h), 1.9).addScaledVector(right(h), -0.5);
        cp.y = head.y + 0.1;
        tgt.copy(head).addScaledVector(right(h), 0.55);
        tgt.y -= 0.45;
        lookFrom(world, cam, cp, tgt, 42, 0.08);
      },
    },
    light(rig, _t, cam) {
      rig.set(rig.key, cam.position.clone().add(V(0, 2.5, 0)), "#e0ecff", 40, 18);
      rig.set(rig.fill, sm.group.position.clone().add(V(0, 4, 0)), "#ffd9a0", 30, 14);
    },
  };
}

// ---------------------------------------------------------------- kebab blackout

export const FACEPLANT_T = 1.6;

function kebabScene(world: World): IntroScene {
  const group = new THREE.Group();
  const K = V(DECK[0] - 24, 0, DECK[1] + 6);
  K.y = world.heightAt(K.x, K.z);
  const set = new THREE.Group();
  set.position.copy(K);
  group.add(set);
  set.add(buildKebabKiosk());
  const kebab = buildKebab();
  kebab.position.set(0, 1.09, 0.5);
  set.add(kebab);
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400" });
  hero.group.position.set(0, 0, 1.05);
  hero.group.rotation.y = Math.PI;
  set.add(hero.group);
  const splat = new Particles({ count: 70, life: 0.7, size: 0.1, color: "#fff4e0", opacity: 0.95, spread: 2.4, gravity: -9, drag: 0.5, grow: 1 });
  set.add(splat.points);
  const emitSplat = (time: number, out: EmitterSample) => {
    out.pos.set(0, 1.2, 0.5);
    out.vel.set(0, 1.5, 0.4);
    out.rate = time > FACEPLANT_T + 0.18 && time < FACEPLANT_T + 0.32 ? 1 : 0;
  };
  const cp = V(), tgt = V();
  const L = (x: number, y: number, z: number, out = V()) => out.set(K.x + x, K.y + y, K.z + z);
  return {
    id: "kebab",
    group,
    tod: 3.5,
    grade: grade({ tint: [1.08, 0.98, 0.95], sat: 1.3 }),
    particles: [splat],
    update(t) {
      resetPose(hero);
      hero.armL.rotation.set(-0.9, 0, -0.2);
      hero.armR.rotation.set(-0.9, 0, 0.2);
      if (t < FACEPLANT_T) {
        // nodding off... and back... and off
        const nod = Math.max(0, Math.sin(t * 4.2)) * 0.55;
        hero.head.rotation.x = nod;
        hero.body.rotation.z = Math.sin(t * 2.5) * 0.06;
        hero.torso.rotation.x = 0.15 + nod * 0.2;
      } else {
        const k = smooth((t - FACEPLANT_T) / 0.22);
        hero.torso.rotation.x = lerp(0.2, 1.22, k);
        hero.head.rotation.x = lerp(0.3, 0.25, k);
        hero.armL.rotation.set(lerp(-0.9, -0.3, k), 0, lerp(-0.2, -0.9, k));
        hero.armR.rotation.set(lerp(-0.9, -0.3, k), 0, lerp(0.2, 0.9, k));
      }
      splat.update(t, emitSplat);
    },
    views: {
      side(t, cam) {
        L(2.1 - t * 0.12, 1.45, 0.15, cp);
        L(0, 1.25, 0.75, tgt);
        lookFrom(world, cam, cp, tgt, 44, 0.04);
      },
    },
    light(rig) {
      rig.set(rig.key, L(0, 2.3, 0.2), "#ffe0a8", 25, 8);
      rig.set(rig.fill, L(2.5, 2, 3), "#8fb0ff", 12, 8);
    },
  };
}

// ---------------------------------------------------------------- the morning after

function morningScene(world: World): IntroScene {
  const group = new THREE.Group();
  const M = V(DECK[0] - 25, 0, DECK[1] + 15);
  M.y = world.heightAt(M.x, M.z);
  const gy = (x: number, z: number) => world.heightAt(M.x + x, M.z + z) - M.y;
  const set = new THREE.Group();
  set.position.copy(M);
  group.add(set);
  const pylon = buildPylon(9);
  pylon.position.y = gy(0, 0) - 0.3;
  set.add(pylon);
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  // lying on his side, head at the pylon, arms wrapped around it
  hero.group.position.set(2.15, gy(1.2, 0.1) + 0.25, 0.1);
  hero.group.rotation.set(0, 0, Math.PI / 2);
  set.add(hero.group);
  const skis = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.75, 0.03), new THREE.MeshLambertMaterial({ color: "#e8202a" }));
  skis.position.set(-1.6, gy(-1.6, -1.2) + 0.6, -1.2);
  skis.rotation.set(0.3, 0, 0.5); // one ski, somewhere. The other: unknown.
  set.add(skis);
  const deer = buildReindeer();
  deer.group.position.set(-0.45, gy(-0.45, 1.3), 1.3);
  deer.group.rotation.set(0.18, 2.4, 0, "YXZ");
  set.add(deer.group);
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.2), new THREE.MeshLambertMaterial({ color: "#ff6f8a" }));
  tongue.position.set(0, -0.1, 0.44);
  deer.head.add(tongue);
  const cp = V(), tgt = V();
  const L = (x: number, y: number, z: number, out = V()) => out.set(M.x + x, M.y + y, M.z + z);
  return {
    id: "morning",
    group,
    tod: 12,
    grade: grade({ exposure: 1.15, sat: 0.95, contrast: 1.05, tint: [1.08, 1.04, 0.96], vignette: 0.5 }),
    particles: [],
    update(t) {
      resetPose(hero);
      hero.armL.rotation.set(-0.4, 0, 2.9);
      hero.armR.rotation.set(0.4, 0, -2.9);
      hero.legL.rotation.x = -0.4;
      hero.legR.rotation.x = 0.2;
      const wake = smooth((t - 1.2) / 0.3);
      hero.head.rotation.set(0, 0, -0.3 * wake);
      if (t > 1.5) hero.armR.rotation.set(-1.2, 0, -1.2 + Math.sin(t * 9) * 0.5); // swatting
      deer.head.rotation.set(0.9, 0, Math.sin(t * 3) * 0.1);
      tongue.scale.z = 0.4 + Math.max(0, Math.sin(t * 13)) * 1.2;
      deer.legs.forEach((l) => (l.rotation.x = 0));
    },
    views: {
      close(t, cam) {
        L(3.4 - t * 0.12, 1.25, 3.2 - t * 0.1, cp);
        L(0.5, 0.7, 0.4, tgt);
        lookFrom(world, cam, cp, tgt, 48, 0.1, 0.3);
      },
      wide(t, cam) {
        L(5.5, 2.4, 7.5 - t * 0.3, cp);
        L(0.5, 1.2, 0, tgt);
        lookFrom(world, cam, cp, tgt, 45, -0.04);
      },
    },
    light(rig) {
      rig.set(rig.key, L(1.5, 3, 3), "#fff4dc", 25, 12);
    },
  };
}

export function mayhemScenes(world: World): IntroScene[] {
  return [shotsScene(world), brawlScene(world), bouncerScene(world), snowmobileScene(world), kebabScene(world), morningScene(world)];
}
