/**
 * Fake Santa (a seeded "impostor" happening, events/schedule.ts): a few Santas stand about the village square and one
 * of them is a fraud. His beard has slipped, his boots are wrong, his "ho ho" cracks. The player accuses with E; a right
 * guess pays, a wrong one is an embarrassment, and two wrong ones let him walk. What a player does is local, like the
 * lost wallet, and is remembered per happening so it is not paid twice. Every client sees the same Santas.
 * Debug: window.__levi.impostor (force(x, z) lays the Santas there, state, accuse(i)).
 */
import { doneEncounters } from "../events/done";
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { seedT } from "../events/schedule";
import {
  FLEE_S,
  FLEE_SPEED,
  GIVE_UP_LINE,
  MAX_WRONG,
  REACH_M,
  SANTA_COUNT,
  TALK_M,
  caughtLine,
  caughtPay,
  impostorOf,
  layout,
  lineFor,
  wrongLine,
} from "./rules";

declare module "../features/context" {
  interface Handles {
    impostor: Impostor;
  }
}

const v3 = new THREE.Vector3();
/** collide() with a radius over 3 looks at buildings and fixed props only, not at the snow forts and snowmen that only some players have, so every client lays the same spots */
const STATIC_R = 3.5;
const CLAIMED_KEY = "levi.impostor.claimed";

const mats = {
  coat: new THREE.MeshLambertMaterial({ color: "#c8141c" }),
  fur: new THREE.MeshLambertMaterial({ color: "#f4f4f4" }),
  skin: new THREE.MeshLambertMaterial({ color: "#d9a384" }),
  belt: new THREE.MeshLambertMaterial({ color: "#1b1b1b" }),
  boot: new THREE.MeshLambertMaterial({ color: "#16130f" }),
  trainer: new THREE.MeshLambertMaterial({ color: "#e9edf0" }),
  stripe: new THREE.MeshLambertMaterial({ color: "#2f6fc0" }),
};
const geo = {
  legs: new THREE.CylinderGeometry(0.22, 0.26, 0.8, 8),
  body: new THREE.CylinderGeometry(0.34, 0.46, 0.85, 10),
  arm: new THREE.CylinderGeometry(0.09, 0.1, 0.65, 6),
  head: new THREE.SphereGeometry(0.19, 10, 8),
  beard: new THREE.ConeGeometry(0.22, 0.5, 8),
  hat: new THREE.ConeGeometry(0.2, 0.42, 8),
  brim: new THREE.CylinderGeometry(0.22, 0.22, 0.07, 10),
  pom: new THREE.SphereGeometry(0.06, 6, 5),
  boot: new THREE.BoxGeometry(0.2, 0.17, 0.34),
  belt: new THREE.BoxGeometry(0.9, 0.08, 0.5),
};

export interface SantaState {
  x: number;
  z: number;
  fake: boolean;
  /** this Santa was accused wrongly and wants nothing more to do with the player */
  wrong: boolean;
  talked: boolean;
  /** the caught impostor, out of sight */
  gone?: boolean;
}

interface SantaMesh {
  group: THREE.Group;
  beard: THREE.Mesh;
  boots: THREE.Mesh[];
}

/** a Santa about 1.8 m tall; the fake's beard has slid down to a pile under his chin and he wears trainers */
function buildSanta(fake: boolean, bulk: number): SantaMesh {
  const group = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    group.add(o);
    return o;
  };
  const boots: THREE.Mesh[] = [];
  for (const s of [-1, 1]) boots.push(add(geo.boot, fake ? mats.trainer : mats.boot, s * 0.14, 0.085, -0.04));
  add(geo.legs, mats.coat, 0, 0.55, 0).scale.set(bulk, 1, bulk);
  add(geo.body, mats.coat, 0, 1.15, 0).scale.set(bulk, 1, bulk);
  add(geo.belt, mats.belt, 0, 1.0, 0).scale.set(0.8 * bulk, 1, 0.9 * bulk);
  for (const s of [-1, 1]) {
    const a = add(geo.arm, mats.coat, s * 0.42 * bulk, 1.18, 0);
    a.rotation.z = s * 0.25;
  }
  add(geo.head, mats.skin, 0, 1.78, 0);
  const beard = add(geo.beard, mats.fur, 0, fake ? 1.58 : 1.66, -0.1);
  beard.rotation.x = Math.PI + (fake ? 0.5 : 0.25);
  add(geo.brim, mats.fur, 0, 1.92, 0);
  add(geo.hat, mats.coat, 0, 2.12, 0).rotation.z = 0.15;
  add(geo.pom, mats.fur, 0.07, 2.34, 0);
  if (fake) add(geo.pom, mats.stripe, 0.12, 0.09, -0.2).scale.set(1.6, 0.4, 1.8);
  group.visible = false;
  return { group, beard, boots };
}

const BULKS = [1.15, 1.0, 1.3, 1.08];

export class Impostor {
  readonly group = new THREE.Group();
  private readonly mesh: SantaMesh[] = [];
  /** the Santas of the live happening; empty when there is none */
  santas: SantaState[] = [];
  id = "";
  /** the happening's wrong accusations so far */
  mistakes = 0;
  /** time left of the caught impostor's run, and which Santa he is */
  private flee = 0;
  private fleeFrom = -1;
  private forced = false;
  private claimed = ((): string => {
    try {
      return localStorage.getItem(CLAIMED_KEY) ?? "";
    } catch {
      return "";
    }
  })();

  constructor(
    private o: {
      heightAt: (x: number, z: number) => number;
      square: () => readonly [number, number];
      free: (x: number, z: number) => boolean;
      pay: (eur: number, text: string) => void;
      say: (text: string, kind: "good" | "bad" | "info") => void;
    },
  ) {
    for (let i = 0; i < SANTA_COUNT; i++) {
      // placeholders; lay() rebuilds them once the happening says which slot is the fake
      this.mesh.push(buildSanta(false, BULKS[i]));
    }
    this.mesh.forEach((m) => this.group.add(m.group));
  }

  /** the happening's Santas appear while it runs; one being chased away stays until he is gone */
  sync(h: { id: string; x: number; z: number; start: number; wofs?: number } | null): void {
    if (this.forced || this.flee > 0) return;
    if (!h || h.id === this.claimed) {
      this.reset();
      return;
    }
    if (this.id === h.id) return;
    this.id = h.id;
    this.mistakes = 0;
    this.lay(seedT(h as never), [h.x, h.z]);
  }

  private lay(seed: number, sq: readonly [number, number]): void {
    const spots = layout(seed, sq, this.o.free);
    const fake = impostorOf(seed);
    this.santas = spots.map((p, i) => ({ x: p.x, z: p.z, fake: i === fake, wrong: false, talked: false }));
    for (let i = 0; i < SANTA_COUNT; i++) {
      this.group.remove(this.mesh[i].group);
      this.mesh[i] = buildSanta(i === fake, BULKS[i]);
      this.group.add(this.mesh[i].group);
    }
  }

  private reset(): void {
    this.santas = [];
    this.id = "";
    this.mesh.forEach((m) => (m.group.visible = false));
  }

  update(dt: number, clock: number, px: number, pz: number): void {
    for (let i = 0; i < this.santas.length; i++) {
      const s = this.santas[i];
      const m = this.mesh[i].group;
      if (s.gone) continue;
      if (this.flee > 0 && i === this.fleeFrom) {
        this.flee -= dt;
        const d = Math.hypot(s.x - px, s.z - pz) || 1;
        s.x += ((s.x - px) / d) * FLEE_SPEED * dt;
        s.z += ((s.z - pz) / d) * FLEE_SPEED * dt;
        if (this.flee <= 0) {
          s.gone = true;
          m.visible = false;
          this.fleeFrom = -1;
          this.afterCaught();
          return;
        }
      }
      const g = this.o.heightAt(s.x, s.z);
      m.visible = true;
      m.position.set(s.x, Number.isFinite(g) ? g : 0, s.z);
      // face the player once close, otherwise sway a little
      const toP = Math.atan2(-(px - s.x), -(pz - s.z));
      m.rotation.y = Math.hypot(px - s.x, pz - s.z) < TALK_M ? toP : s.x * 0.37;
      m.rotation.z = Math.sin(clock * 1.7 + i) * 0.025;
      if (!s.talked && Math.hypot(px - s.x, pz - s.z) < TALK_M) {
        s.talked = true;
        this.o.say(lineFor(s.fake, i), "info");
      }
    }
  }

  /** paid or given up: not offered again on this client, even after a reload */
  private remember(): void {
    this.claimed = this.id;
    doneEncounters.add(this.id);
    try {
      localStorage.setItem(CLAIMED_KEY, this.id);
    } catch {}
  }

  private afterCaught(): void {
    this.remember();
    this.forced = false;
    this.reset();
  }

  /** The Santa within reach and still open to accusation, or -1. */
  nearest(px: number, pz: number): number {
    if (this.flee > 0) return -1;
    let best = -1;
    let bd = REACH_M;
    for (let i = 0; i < this.santas.length; i++) {
      const s = this.santas[i];
      const d = Math.hypot(px - s.x, pz - s.z);
      if (!s.wrong && !s.gone && d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  accuse(i: number): void {
    const s = this.santas[i];
    if (!s || this.flee > 0) return;
    if (s.fake) {
      this.fleeFrom = i;
      this.flee = FLEE_S;
      const eur = caughtPay();
      this.remember();
      this.o.pay(eur, caughtLine(eur));
      return;
    }
    s.wrong = true;
    this.mistakes++;
    this.o.say(wrongLine(this.mistakes - 1), "bad");
    if (this.mistakes >= MAX_WRONG) {
      this.o.say(GIVE_UP_LINE, "bad");
      this.afterCaught();
    }
  }

  /** debug */
  force(x: number, z: number): void {
    this.claimed = "";
    this.flee = 0;
    this.forced = false;
    this.id = `debug:${x}:${z}`;
    this.mistakes = 0;
    this.lay(Math.floor(x + z), [x, z]);
    this.forced = true;
  }
}

export default defineFeature("impostor", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const w = ctx.world;
    const im = new Impostor({
      heightAt: (x, z) => w.heightAt(x, z),
      square: () => events.rules.P.square,
      // village ground only: not on a road, not on a piste, not inside a building
      free: (x, z) => {
        v3.set(x, 0, z);
        return !w.collide(v3, STATIC_R) && !w.isOnRoad(x, z) && !w.pisteAt(x, z);
      },
      pay: (eur, text) => ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } }),
      say: (text, kind) => ctx.toast(text, kind),
    });
    ctx.scene.add(im.group);
    ctx.onFrame("afterNpcs", (f) => {
      im.sync(events.rules.active(f.state.time, "impostor"));
      const p = f.state.player;
      im.update(f.paused ? 0 : f.dt, f.clock, p.x, p.z);
    });
    const pick = (s: { player: { x: number; z: number }; interior?: unknown }): number => (s.interior ? -1 : im.nearest(s.player.x, s.player.z));
    registerAction({
      id: "impostor.accuse",
      key: "E",
      priority: PRIORITY.seat + 14,
      label: (s) => (s.player.mode !== "drive" && pick(s) >= 0 ? "Accuse this Santa" : null),
      run: (s) => {
        const i = pick(s);
        if (i < 0 || s.player.mode === "drive") return false;
        im.accuse(i);
      },
      at: (s) => {
        const i = pick(s);
        const g = i >= 0 ? im.group.children[i] : null;
        return g ? { x: g.position.x, z: g.position.z, y: g.position.y + 1 } : null;
      },
    });
    ctx.debug("impostor", im);
    ctx.onDispose(() => ctx.scene.remove(im.group));
    return im;
  },
});
