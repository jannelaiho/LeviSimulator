import { deed } from "../sim/deeds";
import { Claim } from "../events/done";
import * as THREE from "three";
import { audio, type PlayOpts } from "../audio";
import { Repeat } from "../audio/repeat";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { seedT } from "../events/schedule";
import { StandIn } from "../events/standIn";
import { costume, costumeMaterial, dressSanta } from "./model";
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

declare module "../sim/deeds" {
  interface Deeds {
    santa: true;
  }
}

declare module "../features/context" {
  interface Handles {
    impostor: Impostor;
  }
}

const v3 = new THREE.Vector3();
/** collide() with a radius over 3 looks at buildings and fixed props only, not at the snow forts and snowmen that only some players have, so every client lays the same spots */
const STATIC_R = 3.5;
const CLAIMED_KEY = "levi.impostor.claimed";

export interface SantaState {
  x: number;
  z: number;
  fake: boolean;
  wrong: boolean;
  talked: boolean;
  gone?: boolean;
}

const BULKS = [1.15, 1.0, 1.3, 1.08];

export class Impostor {
  readonly group = new THREE.Group();
  private readonly cast: StandIn[] = [];
  private readonly suits: THREE.Mesh[] = [];
  santas: SantaState[] = [];
  id = "";
  mistakes = 0;
  private flee = 0;
  private fleeFrom = -1;
  private forced = false;
  private readonly claim = new Claim(CLAIMED_KEY);
  private readonly stride = new Repeat(0.2);

  constructor(
    private o: {
      heightAt: (x: number, z: number) => number;
      square: () => readonly [number, number];
      npcs: ConstructorParameters<typeof StandIn>[0];
      free: (x: number, z: number) => boolean;
      pay: (eur: number, text: string) => void;
      say: (text: string, kind: "good" | "bad" | "info") => void;
    },
  ) {
    const suitMat = costumeMaterial();
    for (let i = 0; i < SANTA_COUNT; i++) {
      const p = new StandIn(o.npcs, { key: `santa:${i}`, outfit: "local", onTop: true });
      const suit = new THREE.Mesh(new THREE.BufferGeometry(), suitMat);
      this.suits.push(suit);
      p.at.add(suit);
      this.cast.push(p);
      this.group.add(p.at);
    }
  }

  sync(h: { id: string; x: number; z: number; start: number; wofs?: number } | null): void {
    if (this.forced || this.flee > 0) return;
    if (!h || this.claim.has(h.id)) {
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
      const p = this.cast[i];
      p.recast(`santa:${seed}:${i}`, (l) => dressSanta(l, i === fake, BULKS[i]));
      p.at.visible = false;
      this.suits[i].geometry.dispose();
      this.suits[i].geometry = costume(i === fake, BULKS[i]);
    }
  }

  private reset(): void {
    this.santas = [];
    this.id = "";
    for (const p of this.cast) p.at.visible = false;
  }

  private sound(name: string, s: SantaState, h: number, opts: PlayOpts): void {
    const g = this.o.heightAt(s.x, s.z);
    audio.playOutdoors(name, s.x, (Number.isFinite(g) ? g : 0) + h, s.z, opts);
  }

  private nearestIn(px: number, pz: number, range: number): number {
    let best = -1;
    let bd = range;
    for (let i = 0; i < this.santas.length; i++) {
      const s = this.santas[i];
      const d = Math.hypot(px - s.x, pz - s.z);
      if (!s.gone && d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  update(dt: number, px: number, pz: number): void {
    const near = this.flee > 0 ? -1 : this.nearestIn(px, pz, TALK_M);
    for (let i = 0; i < this.santas.length; i++) {
      const s = this.santas[i];
      const m = this.cast[i].at;
      if (s.gone) continue;
      if (this.flee > 0 && i === this.fleeFrom) {
        this.flee -= dt;
        const d = Math.hypot(s.x - px, s.z - pz) || 1;
        s.x += ((s.x - px) / d) * FLEE_SPEED * dt;
        s.z += ((s.z - pz) / d) * FLEE_SPEED * dt;
        if (this.stride.tick(dt)) this.sound("step", s, 0, { variant: 0, speed: FLEE_SPEED });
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
      this.suits[i].position.y = this.cast[i].raised;
      const toP = Math.atan2(-(px - s.x), -(pz - s.z));
      m.rotation.y = i === near ? toP : s.x * 0.37;
      if (i === near && !s.talked) {
        s.talked = true;
        this.sound("hoho", s, 1.7, { gain: 0.9, pitch: 1.12 - i * 0.07, variant: s.fake ? 1 : 0 });
        this.o.say(lineFor(s.fake, i), "info");
      }
    }
  }

  private remember(): void {
    this.claim.set(this.id);
  }

  private afterCaught(): void {
    this.remember();
    this.forced = false;
    this.reset();
  }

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
      this.sound("grunt", s, 1.7, { pitch: 1.5 });
      this.remember();
      this.o.pay(eur, caughtLine(eur));
      return;
    }
    s.wrong = true;
    this.sound("groan", s, 1.7, { gain: 0.6, pitch: 0.9 });
    this.mistakes++;
    this.o.say(wrongLine(this.mistakes - 1), "bad");
    if (this.mistakes >= MAX_WRONG) {
      this.o.say(GIVE_UP_LINE, "bad");
      const fake = this.santas.find((o) => o.fake);
      if (fake) this.sound("laugh", fake, 1.7, { delay: 0.8, ref: 8 });
      this.afterCaught();
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.suits) m.geometry.dispose();
    for (const p of this.cast) p.dispose();
  }

  force(x: number, z: number): void {
    this.claim.forget();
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
      free: (x, z) => {
        v3.set(x, 0, z);
        return !w.collide(v3, STATIC_R) && !w.isOnRoad(x, z) && !w.pisteAt(x, z);
      },
      pay: (eur, text) => {
        deed(ctx.state(), "santa");
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } });
      },
      npcs: ctx.npcs,
      say: (text, kind) => ctx.toast(text, kind),
    });
    ctx.scene.add(im.group);
    ctx.onFrame("afterNpcs", (f) => {
      im.sync(events.rules.active(f.state.time, "impostor"));
      const p = f.state.player;
      im.update(f.paused ? 0 : f.dt, p.x, p.z);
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
    ctx.onDispose(() => im.dispose());
    return im;
  },
});
