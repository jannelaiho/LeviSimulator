/**
 * Ice fishing (pilkkiminen), render + input side of sim/minigames.ts.
 *
 * Pilkki-Pekka's hut stands on thick ice next to the ice-fishing camp of the lake nearest the village
 * (sim/iceField.ts camps): E there rents a pilkki rod + hand auger, or buys your catch. With the gear, E on
 * safe ice (thick, away from the shore) "Drill a hole": the auger spins down, shavings fly, a hole stays for
 * a while. Then you sit on a bucket and jig:
 *   - tap W / Space (or click) on the beat of the metronome: good jigs make the fish curious
 *   - a nibble = small twitch (don't strike!), a bite = the rod tip dips + a "tick": strike right away
 *   - reel: hold W / Space to wind in, let go when the line strains (tension), but don't leave it slack
 * Sit as long as you like; Esc stands up. Q near people shows off the catch;
 * restaurant kitchens buy it (E indoors). A few NPC ice fishers sit on buckets around the camp for company.
 */
import * as THREE from "three";
import { audio } from "../audio";
import { iceField, lakeAt, shoreDist, thicknessAt, type LakeInfo } from "../sim/iceField";
import { FISH, GEAR_PRICE, coolerValue, minigamesOf, type FishSpecies } from "../sim/minigames";
import type { SimState } from "../sim";
import { currentViewYaw, PRIORITY, registerAction } from "../player/actions";
import { type CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { idlePose, seatedPose } from "../npc/anim";
import { makeLook } from "../npc/look";
import { Rng } from "../npc/rng";
import { clamp, mgPanel, pickR, rnd, TAU, type MgCtx, type Minigame } from "./common";
import { biteMul } from "../sim/progress";
import { COUNTER_LEAN_M, COUNTER_REACH_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import { setThinSolids } from "../world/thinSolids";

const HOLE_LIFE = 900;
const MAX_HOLES = 14;
const MIN_ICE = 18; // cm
const BEAT = 0.9;
const BEAT_WIN = 0.14;
const SIT_DIST = 0.78;

type Phase = "idle" | "drill" | "jig" | "bite" | "reel" | "show";

interface Hole {
  x: number;
  z: number;
  y: number;
  age: number;
  g: THREE.Group | null;
}

interface Fisher {
  x: number;
  z: number;
  y: number;
  yaw: number;
  look: Look;
  seed: number;
  rod: THREE.Group;
}

interface Hooked {
  sp: FishSpecies;
  kg: number;
  junk: string | null;
  /** the frenzy's giant pike */
  giant?: boolean;
}

/** extra NPC fishers the pike frenzy puts on the ice */
const CROWD = 7;
const JUNK = ["an old rubber boot", "a frozen mitten (left)", "a Koof can from 1994", "someone's car keys", "a very surprised crayfish"];

const BIG_LINES = ["Ohhoh! Iso kala!", "Now THAT is a fish!", "Perkele, what a monster!", "Photo! Somebody take a photo!", "I've sat here 30 years for that."];
const SMALL_LINES = ["Pikkunen. Throw it back… or don't.", "Bait-sized. Nice.", "Cute fish.", "Ahven is ahven.", "Soup fish!"];
const AMBIENT = [
  "Nothing for three hours. Perfect day.",
  "Shh. You'll scare them.",
  "Coffee? It's mostly kossu.",
  "Pilkki needs patience. And kossu.",
  "The ahven are deep today.",
];

function holeGroup(y: number): THREE.Group {
  const g = new THREE.Group();
  const water = new THREE.Mesh(HOLE_GEO, WATER_MAT);
  water.position.y = 0.045;
  const ring = new THREE.Mesh(RING_GEO, SLUSH_MAT);
  ring.position.y = 0.04;
  const shav = new THREE.Mesh(SHAV_GEO, SHAV_MAT);
  shav.position.y = 0.035;
  g.add(water, ring, shav);
  g.position.y = y;
  return g;
}

const HOLE_GEO = new THREE.CircleGeometry(0.1, 16).rotateX(-Math.PI / 2);
const RING_GEO = new THREE.RingGeometry(0.1, 0.24, 18).rotateX(-Math.PI / 2);
const SHAV_GEO = new THREE.RingGeometry(0.2, 0.55, 22).rotateX(-Math.PI / 2);
const WATER_MAT = new THREE.MeshLambertMaterial({ color: 0x0a1822, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
const SLUSH_MAT = new THREE.MeshLambertMaterial({ color: 0xaebfcc, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
const SHAV_MAT = new THREE.MeshLambertMaterial({
  color: 0xf4f8ff,
  transparent: true,
  opacity: 0.8,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -4,
});
const BUCKET_MAT = new THREE.MeshLambertMaterial({ color: 0xc23a2a });

function rodModel(): THREE.Group {
  const g = new THREE.Group();
  g.rotation.order = "YXZ";
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.13, 8).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xb08a5a }));
  handle.position.z = 0.04;
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 10).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x303840 }));
  reel.position.set(0, -0.025, 0.03);
  const blank = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.36, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xe8e8e0 }));
  blank.position.z = -0.17;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
  tip.position.z = -0.35;
  tip.name = "tip";
  g.add(handle, reel, blank, tip);
  return g;
}

function bucketMesh(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.42, 12), BUCKET_MAT);
  m.position.y = 0.21;
  return m;
}

const FISH_COL: Record<FishSpecies, number> = {
  ahven: 0x6f8a3a,
  hauki: 0x5a7040,
  siika: 0xc8ccd0,
  made: 0x5a4a32,
  harjus: 0x8a8ea8,
  nieria: 0xc0603a,
  kultaahven: 0xffc830,
};

function fishMesh(sp: FishSpecies, kg: number): THREE.Group {
  const g = new THREE.Group();
  const len = clamp(0.14 + Math.cbrt(kg) * (sp === "hauki" ? 0.42 : 0.3), 0.12, 1.2);
  const mat = new THREE.MeshLambertMaterial({ color: FISH_COL[sp], emissive: sp === "kultaahven" ? 0x553300 : 0x000000 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 6), mat);
  body.scale.set(len * 0.75, len * (sp === "hauki" ? 0.14 : 0.24), len * 0.12 + 0.01);
  body.rotation.z = Math.PI / 2;
  body.scale.set(len * (sp === "hauki" ? 0.14 : 0.24), len * 0.75, len * 0.12 + 0.01);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(len * 0.14, len * 0.22, 4), mat);
  tail.rotation.z = Math.PI / 2;
  tail.position.x = -len * 0.42;
  g.add(body, tail);
  g.rotation.x = Math.PI / 2;
  return g;
}

export class IceFishing implements Minigame {
  phase: Phase = "idle";
  /** tells other players where we sit and what we land; share.feature.ts sets it while online */
  share: { sat(x: number, z: number): void; caught(x: number, z: number, sp: FishSpecies, kg: number): void } | null = null;
  /** the chance that a strike is the giant pike; the pike frenzy sets it while it runs */
  giantOdds = 0;
  giantKg: () => number = () => 15;
  /** called with the weight when the giant pike is landed */
  onGiant: ((kg: number) => void) | null = null;
  /** the camp's centre on the ice, where the frenzy's alert and map ping point */
  get camp(): { x: number; z: number } | null {
    return this.lake?.camp ?? null;
  }
  /** more NPC fishers on the ice, for the frenzy */
  setCrowd(on: boolean): void {
    if (this.crowdGroup.visible === on) return;
    this.crowdGroup.visible = on;
    this.fishers = on ? this.everyone : this.base;
  }
  private everyone: Fisher[] = [];
  private base: Fisher[] = [];
  private crowd: Fisher[] = [];
  private crowdGroup = new THREE.Group();
  private sharedHole: Hole | null = null;
  private lake: LakeInfo | null = null;
  readonly hut: { x: number; z: number; y: number; yaw: number } | null = null;
  private campHoles: [number, number][] = [];
  private holes: Hole[] = [];
  private fishers: Fisher[] = [];
  private pekka: { look: Look; x: number; z: number; yaw: number } | null = null;
  private group = new THREE.Group();
  private ui;
  private hole: Hole | null = null;
  private t = 0;
  private beat0 = 0;
  private lastBeat = -1;
  private attraction = 20;
  private lastJig = -9;
  private eventT = 3;
  private nibbleT = 0;
  private biteT = 0;
  private hopT = 9;
  private jigOk = 0;
  private flash = "";
  private flashT = 0;
  private hooked: Hooked | null = null;
  private line = 0;
  private depth = 6;
  private tension = 0;
  private slack = 0;
  private surgeT = 0;
  private surgeCd = 2;
  private reeling = false;
  private showT = 0;
  private drillT = 0;
  private lastFish: Hooked | null = null;
  private pb = false;
  private rod = rodModel();
  private lineGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(6), 3));
  private lineObj: THREE.Line;
  private auger: THREE.Group;
  private bucket = bucketMesh();
  private shavings: { m: THREE.Mesh; vx: number; vy: number; vz: number; t: number }[] = [];
  private flopping: { g: THREE.Group; t: number; y: number }[] = [];
  private tipW = new THREE.Vector3();
  private chatT = 6;
  forceBiteNext = false;

  constructor(private c: MgCtx) {
    this.group.name = "iceFishing";
    c.scene.add(this.group);
    this.ui = mgPanel(c.hudRoot, "🎣 Pilkkiminen", 340, 190);
    this.lineObj = new THREE.Line(this.lineGeo, new THREE.LineBasicMaterial({ color: 0x202428 }));
    this.lineObj.frustumCulled = false;
    this.auger = this.augerModel();
    this.rod.visible = this.lineObj.visible = this.auger.visible = this.bucket.visible = false;
    this.group.add(this.rod, this.lineObj, this.auger, this.bucket);
    const sg = new THREE.BoxGeometry(0.03, 0.02, 0.03);
    const sm = new THREE.MeshLambertMaterial({ color: 0xf6faff });
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(sg, sm);
      m.visible = false;
      this.group.add(m);
      this.shavings.push({ m, vx: 0, vy: 0, vz: 0, t: 9 });
    }
    this.hut = this.site();
    if (this.hut) {
      const fx = Math.sin(this.hut.yaw),
        fz = Math.cos(this.hut.yaw);
      this.hutSpots.push(
        interactionSpots.add(
          makeSpot({
            kind: "shack",
            ref: "pilkki",
            name: "Pilkki-Pekka",
            room: "",
            x: this.hut.x + fx,
            z: this.hut.z + fz,
            y: this.hut.y,
            nx: fx,
            nz: fz,
            half: 1.2,
            depth: COUNTER_REACH_M,
            back: COUNTER_LEAN_M,
            aim: ANY_FACING,
          }),
        ),
      );
      // the 2.4 x 2 m body blocks walkers, skiers and snowmobiles (on-foot only if there is no placement API)
      const pl = (this.c.world as { placement?: { addBox(x: number, z: number, hw: number, hd: number, yaw: number, h?: number): void } }).placement;
      if (pl) pl.addBox(this.hut.x, this.hut.z, 1.2, 1.0, this.hut.yaw, 2.2);
      else setThinSolids("iceFishingHut", [this.hut.x, this.hut.z, 1.2, 1.0, this.hut.yaw], [this.hut.y, 2.2]);
    }
    this.registerActions();
  }

  get active(): boolean {
    return this.phase !== "idle";
  }

  get spot(): { x: number; z: number } | null {
    return this.hut;
  }

  private site(): { x: number; z: number; y: number; yaw: number } | null {
    const f = this.c.world.features;
    const v = f.spawns.find((q) => q.id === "village") ?? { x: 0, z: 0 };
    let best: LakeInfo | null = null;
    let bd = Infinity;
    for (const L of iceField(f).lakes) {
      if (!L.camp) continue;
      const d = Math.hypot(L.camp.x - v.x, L.camp.z - v.z);
      if (d < bd) {
        bd = d;
        best = L;
      }
    }
    if (!best || !best.camp) return null;
    this.lake = best;
    const camp = best.camp;
    const y = best.lake.level;
    this.campHoles = camp.holes.slice();
    const r = new Rng(0x9f1c);
    const free = (x: number, z: number, minT: number, taken: [number, number, number][]) => {
      if (lakeAt(f, x, z) !== best) return false;
      if (thicknessAt(best, x, z).t < minT || shoreDist(x, z, best.lake.outline).d < 6) return false;
      if (camp.holes.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 2.5)) return false;
      return !taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < tr);
    };
    const taken: [number, number, number][] = [[camp.x, camp.z, 3]];
    let hut: { x: number; z: number; y: number; yaw: number } | null = null;
    for (let k = 0; k < 60 && !hut; k++) {
      const a = k * 0.83,
        d = 9 + (k % 5) * 2;
      const x = camp.x + Math.cos(a) * d,
        z = camp.z + Math.sin(a) * d;
      if (!free(x, z, 25, taken)) continue;
      hut = { x, z, y, yaw: Math.atan2(camp.x - x, camp.z - z) };
    }
    if (!hut) return null;
    taken.push([hut.x, hut.z, 5]);
    this.group.add(this.hutModel(hut.x, y, hut.z, hut.yaw));
    this.pekka = {
      look: makeLook(new Rng(77), "local"),
      x: hut.x + Math.sin(hut.yaw) * 1.6 + Math.cos(hut.yaw) * 1.1,
      z: hut.z + Math.cos(hut.yaw) * 1.6 - Math.sin(hut.yaw) * 1.1,
      yaw: hut.yaw,
    };
    // NPC ice fishers on buckets (static: they are there from the start, never pop in)
    this.crowdGroup.visible = false;
    this.group.add(this.crowdGroup);
    for (let k = 0; k < 160 && this.base.length + this.crowd.length < 4 + CROWD; k++) {
      const extra = this.base.length >= 4;
      const a = r.next() * TAU,
        d = 7 + r.next() * 16;
      const x = camp.x + Math.cos(a) * d,
        z = camp.z + Math.sin(a) * d;
      if (!free(x, z, 22, taken)) continue;
      taken.push([x, z, 5]);
      const yaw = r.next() * TAU;
      const hx = x - Math.sin(yaw) * SIT_DIST,
        hz = z - Math.cos(yaw) * SIT_DIST;
      const hg = holeGroup(y);
      hg.position.x = hx;
      hg.position.z = hz;
      const b = bucketMesh();
      b.position.x = x;
      b.position.z = z;
      b.position.y += y;
      const rod = rodModel();
      (extra ? this.crowdGroup : this.group).add(hg, b, rod);
      if (!extra) this.campHoles.push([hx, hz]);
      (extra ? this.crowd : this.base).push({ x, z, y, yaw, look: makeLook(new Rng(500 + k), r.chance(0.5) ? "local" : "street"), seed: r.next() * 9, rod });
    }
    this.fishers = this.base;
    this.everyone = this.base.concat(this.crowd);
    return hut;
  }

  private hutModel(x: number, y: number, z: number, yaw: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a4a2a });
    const dark = new THREE.MeshLambertMaterial({ color: 0x3a2418 });
    const snow = new THREE.MeshLambertMaterial({ color: 0xf2f6fa });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2, 2), wood);
    body.position.y = 1;
    const roofL = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.08, 1.35), snow);
    roofL.position.set(0, 2.3, 0.55);
    roofL.rotation.x = 0.55;
    const roofR = roofL.clone();
    roofR.position.z = -0.55;
    roofR.rotation.x = -0.55;
    const gable = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.15, 0.6, 3, 1).rotateY(Math.PI / 2).scale(1, 1, 1), wood);
    gable.position.y = 2.25;
    gable.scale.set(2.4 / 1.0, 1, 1);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.55), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
    win.position.set(0, 1.25, 1.01);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.35), dark);
    shelf.position.set(0, 0.95, 1.15);
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 64;
    const gg = cv.getContext("2d")!;
    gg.fillStyle = "#1d3a5a";
    gg.fillRect(0, 0, 256, 64);
    gg.fillStyle = "#ffe9b0";
    gg.font = "bold 26px sans-serif";
    gg.textAlign = "center";
    gg.fillText("PILKKI-PEKKA", 128, 28);
    gg.font = "16px sans-serif";
    gg.fillText(`rods · augers €${GEAR_PRICE} · fish bought`, 128, 52);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.48), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(0, 1.78, 1.02);
    const fishA = fishMesh("hauki", 4);
    fishA.position.set(1.0, 1.4, 1.08);
    fishA.rotation.set(0, 0, Math.PI / 2);
    const bk = bucketMesh();
    bk.position.set(-1.45, 0.21, 0.6);
    const bk2 = bucketMesh();
    bk2.position.set(-1.45, 0.55, 0.6);
    const light = new THREE.PointLight(0xffb060, 6, 9, 1.6);
    light.position.set(0, 1.6, 1.8);
    g.add(body, roofL, roofR, win, shelf, sign, fishA, bk, bk2, light);
    void gable;
    return g;
  }

  private augerModel(): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshLambertMaterial({ color: 0x9aa4ae });
    const red = new THREE.MeshLambertMaterial({ color: 0xc8281e });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.05, 6), steel);
    shaft.position.y = 0.55;
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.32), red);
    crank.position.set(0, 1.05, 0.14);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 6), red);
    knob.position.set(0, 1.1, 0.29);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6).rotateX(Math.PI / 2), red);
    top.position.set(0, 1.08, 0);
    const spiral = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.008, 0.035), steel);
      b.position.y = 0.02 + i * 0.024;
      b.rotation.y = i * 0.7;
      spiral.add(b);
    }
    g.add(shaft, crank, knob, top, spiral);
    return g;
  }

  private hutSpots: InteractionSpot[] = [];
  private hutReach = new SpotReach(() => this.hutSpots);
  private atHut(s: SimState): boolean {
    const p = s.player;
    return !!this.hutReach.pick(p.x, p.z, p.yaw, currentViewYaw());
  }

  private registerActions(): void {
    const s0 = () => this.c.getState();
    registerAction({
      id: "outgames:hut",
      priority: PRIORITY.talk - 5,
      focus: "static", // walking NPCs don't steal this prompt (src/player/actions.ts)
      label: (s) => {
        if (!this.hut || this.active || s.player.mode !== "walk") return null;
        if (!this.atHut(s)) return null;
        const m = minigamesOf(s);
        if (!m.pilkki || !m.auger) return `Rent a pilkki rod + ice auger (€${GEAR_PRICE})`;
        if (m.cooler.length) return `Sell your catch to Pilkki-Pekka (€${coolerValue(m, "hut")})`;
        return "Ask Pilkki-Pekka for a tip";
      },
      run: (s, cmds) => {
        const m = minigamesOf(s);
        if (!m.pilkki || !m.auger) cmds.push({ type: "minigame", cmd: { a: "buyGear" } });
        else if (m.cooler.length) cmds.push({ type: "minigame", cmd: { a: "sell", where: "hut" } });
        else
          this.pekkaSay(
            pickR([
              "Tap on the beat. Fish like a steady rhythm. Like Finnish tango.",
              "Small twitch is a nibble. Big dip — STRIKE!",
              "When the line screams, let go. When it's slack, reel.",
              "Ice is thinner near the shore and the river mouth. Don't be a statistic.",
              "Golden perch? Legend. My grandfather saw one. He was very drunk.",
            ]),
          );
      },
    });
    registerAction({
      id: "outgames:sitHole",
      priority: 160,
      label: (s) => {
        if (this.active || !this.canFishHere(s)) return null;
        const h = this.nearHole(s);
        if (!h) return null;
        return minigamesOf(s).pilkki ? "Sit down and jig" : null;
      },
      run: (s) => {
        const h = this.nearHole(s);
        if (h) this.sitAt(s, h);
      },
    });
    registerAction({
      id: "outgames:drill",
      priority: 150,
      label: (s) => {
        if (this.active || !this.canFishHere(s)) return null;
        const m = minigamesOf(s);
        if (!m.auger) return null;
        const w = this.drillSpot(s);
        if (!w) return null;
        return w.ok ? "Drill a hole" : w.why;
      },
      run: (s) => {
        const w = this.drillSpot(s);
        if (!w || !w.ok) {
          this.c.toast(w?.why ?? "Not here.", "bad");
          return;
        }
        this.startDrill(s, w.x, w.z, w.y);
      },
    });
    registerAction({
      id: "outgames:kitchen",
      priority: 400,
      where: "indoors",
      label: (s) => {
        const id = s.interior?.id;
        const m = s.minigames;
        if (!id || !m?.cooler.length) return null;
        const v = this.c.world.features.venues.find((q) => q.id === id);
        return v && v.kind === "restaurant" ? `Sell your catch to the kitchen (€${coolerValue(m, "kitchen")})` : null;
      },
      run: (_s, cmds) => void cmds.push({ type: "minigame", cmd: { a: "sell", where: "kitchen" } }),
    });
    registerAction({
      id: "outgames:showOff",
      // showing people your catch is about them, so E
      key: "E",
      // on E it ranks below lifts, doors and people, which have a target in front of you
      priority: PRIORITY.lift - 50,
      label: (s) => {
        const m = s.minigames;
        if (!m?.cooler.length || s.player.mode !== "walk" || this.active) return null;
        return this.audience(s).length ? "Show off your catch" : null;
      },
      run: (s, cmds) => {
        const m = minigamesOf(s);
        const best = m.cooler.reduce((a, f) => (f.kg * FISH[f.sp].price > a.kg * FISH[a.sp].price ? f : a));
        const aud = this.audience(s);
        const d = FISH[best.sp];
        const big = best.kg > (d.min + d.max) * 0.35 || best.sp === "kultaahven";
        for (const [i, a] of aud.slice(0, 3).entries()) {
          setTimeout(() => this.c.npcs.say(pickR(big ? BIG_LINES : SMALL_LINES), a.x, a.y + 1.85, a.z), i * 700);
        }
        this.c.toast(`You hold up your ${d.fi.toLowerCase()} (${best.kg.toFixed(2)} kg).`, "good");
        cmds.push({ type: "minigame", cmd: { a: "showOff", audience: aud.length } });
      },
    });
    void s0;
  }

  private audience(s: SimState): { x: number; y: number; z: number }[] {
    const p = s.player;
    const out: { x: number; y: number; z: number }[] = [];
    for (const b of this.c.npcs.bodies) if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 < 25) out.push(b);
    for (const f of this.fishers) if ((f.x - p.x) ** 2 + (f.z - p.z) ** 2 < 25) out.push({ x: f.x, y: f.y - 0.5, z: f.z });
    if (this.pekka && (this.pekka.x - p.x) ** 2 + (this.pekka.z - p.z) ** 2 < 25) out.push({ x: this.pekka.x, y: this.hut!.y, z: this.pekka.z });
    return out;
  }

  private pekkaSay(text: string): void {
    if (this.pekka && this.hut) this.c.npcs.say(text, this.pekka.x, this.hut.y + 1.9, this.pekka.z);
  }

  private canFishHere(s: SimState): boolean {
    const p = s.player;
    return p.mode === "walk" && p.grounded && !s.interior && !s.blackout && !s.ice?.swim && !p.pee && !!lakeAt(this.c.world.features, p.x, p.z);
  }

  private nearHole(s: SimState): { x: number; z: number; y: number; own: Hole | null } | null {
    const p = s.player;
    let best: { x: number; z: number; y: number; own: Hole | null } | null = null;
    let bd = 1.4;
    for (const h of this.holes) {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (d < bd) {
        bd = d;
        best = { x: h.x, z: h.z, y: h.y, own: h };
      }
    }
    const L = lakeAt(this.c.world.features, p.x, p.z);
    if (L === this.lake && L)
      for (const [hx, hz] of this.campHoles) {
        if (this.fishers.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < 1.2)) break;
        const d = Math.hypot(hx - p.x, hz - p.z);
        if (d < bd) {
          bd = d;
          best = { x: hx, z: hz, y: L.lake.level, own: null };
        }
      }
    return best;
  }

  private drillSpot(s: SimState): { ok: boolean; why: string; x: number; z: number; y: number } | null {
    const p = s.player;
    const f = this.c.world.features;
    const x = p.x - Math.sin(p.yaw) * SIT_DIST,
      z = p.z - Math.cos(p.yaw) * SIT_DIST;
    const L = lakeAt(f, x, z);
    if (!L) return null;
    const out = { ok: false, why: "", x, z, y: L.lake.level };
    const t = thicknessAt(L, x, z).t;
    if (t < MIN_ICE) return { ...out, why: `Ice only ~${Math.round(t)} cm here: too thin to drill` };
    if (shoreDist(x, z, L.lake.outline).d < 3) return { ...out, why: "Too close to the shore to drill" };
    if (this.hut && Math.hypot(this.hut.x - x, this.hut.z - z) < 3) return null;
    if (this.holes.some((h) => Math.hypot(h.x - x, h.z - z) < 1)) return null;
    if (s.ice?.holes?.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 2)) return { ...out, why: "Not next to a hole in the ice!" };
    return { ...out, ok: true };
  }

  private startDrill(s: SimState, x: number, z: number, y: number): void {
    const h: Hole = { x, z, y, age: 0, g: null };
    this.hole = h;
    this.phase = "drill";
    this.drillT = 0;
    this.auger.position.set(x, y + 0.05, z);
    this.auger.visible = true;
    this.begin(s);
    this.say("Drilling… (the auger bites into 40 cm of ice)");
  }

  private sitAt(s: SimState, h: { x: number; z: number; y: number; own: Hole | null }): void {
    const p = s.player;
    let dx = h.x - p.x,
      dz = h.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const yaw = Math.atan2(-dx, -dz);
    this.c.commands.push({ type: "teleport", x: h.x - dx * SIT_DIST, z: h.z - dz * SIT_DIST, yaw });
    this.c.rig.yaw = yaw;
    this.hole = h.own ?? { x: h.x, z: h.z, y: h.y, age: 0, g: null };
    if (h.own) h.own.age = 0;
    this.begin(s);
    this.startJig();
  }

  private begin(_s: SimState): void {
    this.ui.el.classList.add("show");
    this.ui.help.innerHTML =
      "Tap <b>W</b>/<b>Space</b> on the beat to jig · strike on a <b>big dip</b> · hold to reel, release when it strains · <b>Esc</b> stand up";
    this.c.rig.dist = 3.4;
  }

  private startJig(): void {
    if (this.hole && this.hole !== this.sharedHole) {
      this.sharedHole = this.hole;
      this.share?.sat(this.hole.x, this.hole.z);
    }
    this.phase = "jig";
    this.t = 0;
    this.beat0 = performance.now() / 1000;
    this.lastBeat = -1;
    this.attraction = Math.max(15, this.attraction * 0.6);
    this.eventT = rnd(2.5, 5);
    this.nibbleT = 0;
    this.hooked = null;
    this.reeling = false;
    this.rod.visible = this.lineObj.visible = this.bucket.visible = true;
    this.depth = rnd(3.5, 9);
  }

  quit(): void {
    if (this.phase === "idle") return;
    if (this.phase === "reel" && this.hooked) this.say("You let go. The fish thanks you and leaves.");
    this.phase = "idle";
    this.hooked = null;
    this.sharedHole = null;
    this.reeling = false;
    this.ui.el.classList.remove("show");
    this.rod.visible = this.lineObj.visible = this.auger.visible = this.bucket.visible = false;
    this.c.rig.dist = 6;
  }

  private say(text: string, t = 2.2): void {
    this.flash = text;
    this.flashT = t;
  }

  key(code: string, down: boolean): void {
    if (code === "Escape") {
      if (down) this.quit();
      return;
    }
    const act = code === "KeyW" || code === "Space" || code === "ArrowUp" || code === "Mouse0";
    if (!act) return;
    if (this.phase === "reel") {
      this.reeling = down;
      return;
    }
    if (!down) return;
    if (this.phase === "bite") return this.strike();
    if (this.phase === "jig") {
      if (this.nibbleT > 0) {
        this.attraction = Math.max(0, this.attraction - 25);
        this.nibbleT = 0;
        this.say("Too early — that was only a nibble. The fish is spooked.");
        audio.play("splash", null, { bus: "ui", gain: 0.1 });
        return;
      }
      this.jig();
    }
  }

  mouse(button: number, down: boolean): void {
    if (button === 0) this.key("Mouse0", down);
  }

  private jig(): void {
    const now = performance.now() / 1000;
    const ph = (((now - this.beat0) % BEAT) + BEAT) % BEAT;
    const err = Math.min(ph, BEAT - ph);
    this.hopT = 0;
    this.lastJig = now;
    if (err < BEAT_WIN) {
      this.attraction = Math.min(100, this.attraction + (err < 0.06 ? 11 : 7));
      this.jigOk = 1;
      audio.play("click", null, { bus: "ui", gain: 0.5, pitch: 1.4 } as never);
    } else {
      this.attraction = Math.max(0, this.attraction - 6);
      this.jigOk = -1;
      this.say("Too jerky. Keep it on the beat.", 1);
    }
  }

  private strike(): void {
    const s = this.c.getState();
    const sp = this.pickSpecies();
    const d = FISH[sp];
    const kg = d.min + (d.max - d.min) * Math.pow(Math.random(), 2.6);
    const junk = Math.random() < 0.04 ? pickR(JUNK) : null;
    this.hooked = { sp, kg: Math.round(kg * 100) / 100, junk };
    if (this.giantOdds > 0 && Math.random() < this.giantOdds) {
      this.hooked = { sp: "hauki", kg: this.giantKg(), junk: null, giant: true };
    }
    this.phase = "reel";
    this.line = this.depth;
    this.tension = 25;
    this.slack = 0;
    this.surgeCd = rnd(0.8, 2);
    this.surgeT = 0;
    this.reeling = false;
    this.say(this.hooked.giant ? "HOOKED! Something HUGE is on the line!" : "HOOKED! Hold to reel, let go when the line strains!", 1.6);
    audio.play("thump", null, { bus: "ui", gain: 0.5 });
    void s;
  }

  private pickSpecies(): FishSpecies {
    const keys = Object.keys(FISH) as FishSpecies[];
    let sum = 0;
    for (const k of keys) sum += FISH[k].w;
    let r = Math.random() * sum;
    for (const k of keys) if ((r -= FISH[k].w) <= 0) return k;
    return "ahven";
  }

  private landed(): void {
    const h = this.hooked!;
    this.hooked = null;
    const s = this.c.getState();
    if (h.junk) {
      this.say(`You land… ${h.junk}. The other fishers pretend not to see.`, 3);
      audio.play("groan", null, { bus: "ui", gain: 0.3 });
      this.startJig();
      return;
    }
    const prev = s.minigames?.best[h.sp] ?? 0;
    this.pb = h.kg > prev;
    this.lastFish = h;
    this.c.commands.push({ type: "minigame", cmd: { a: "catch", sp: h.sp, kg: h.kg } });
    if (this.hole) this.share?.caught(this.hole.x, this.hole.z, h.sp, h.kg);
    this.phase = "show";
    this.showT = 2.6;
    const d = FISH[h.sp];
    this.say(`${d.fi} (${d.en}) — ${h.kg.toFixed(2)} kg${this.pb ? " · personal best!" : ""}`, 2.6);
    audio.play(h.kg > (d.min + d.max) * 0.4 || h.sp === "kultaahven" ? "cheer" : "splash", null, { bus: "ui", gain: 0.35 });
    if (this.hole) this.flop(h.sp, h.kg, this.hole, s.player.yaw);
    if (h.giant) this.onGiant?.(h.kg);
    const big = h.kg > (d.min + d.max) * 0.35 || h.sp === "kultaahven";
    const p = s.player;
    const near = this.fishers.filter((f) => Math.hypot(f.x - p.x, f.z - p.z) < 45);
    if (near.length) {
      const f = pickR(near);
      setTimeout(() => this.c.npcs.say(pickR(big ? BIG_LINES : SMALL_LINES), f.x, f.y + 1.45, f.z), 600);
    }
  }

  /** past MAX_HOLES the oldest holes freeze over, never the one we sit at */
  private trimHoles(): void {
    while (this.holes.length > MAX_HOLES) {
      const old = this.holes.find((h) => h !== this.hole);
      if (!old) return;
      this.dropHole(old);
    }
  }

  /** where another player last fished: the ice group stays drawn round there, far from the hut too */
  private remoteAt: { x: number; z: number } | null = null;

  /** a landed fish flops on the ice beside the hole */
  private flop(sp: FishSpecies, kg: number, at: { x: number; y: number; z: number }, yaw: number): void {
    const g = fishMesh(sp, kg);
    g.position.set(at.x + Math.cos(yaw) * 0.45, at.y + 0.05, at.z - Math.sin(yaw) * 0.45);
    g.rotation.z = Math.random() * TAU;
    this.group.add(g);
    this.flopping.push({ g, t: 0, y: at.y });
  }

  /** another player sat down at a hole here: drill it on our ice too, unless there is one already */
  remoteHole(x: number, z: number): Hole | null {
    const near = this.holes.find((h) => Math.hypot(h.x - x, h.z - z) < 1);
    if (near) {
      near.age = 0;
      return near;
    }
    const L = lakeAt(this.c.world.features, x, z);
    if (!L) return null;
    const camp = this.campHoles.find(([hx, hz]) => Math.hypot(hx - x, hz - z) < 1);
    if (camp) return { x: camp[0], z: camp[1], y: L.lake.level, age: 0, g: null };
    const h: Hole = { x, z, y: L.lake.level, age: 0, g: holeGroup(L.lake.level) };
    h.g!.position.x = x;
    h.g!.position.z = z;
    this.group.add(h.g!);
    this.holes.push(h);
    this.trimHoles();
    this.remoteAt = { x, z };
    return h;
  }

  /** another player landed a fish at their hole: it flops on the ice and they call out what it is */
  remoteCatch(x: number, z: number, sp: FishSpecies, kg: number, yaw: number): void {
    const h = this.remoteHole(x, z);
    if (!h) return;
    this.flop(sp, kg, h, yaw);
    const d = FISH[sp];
    this.c.npcs.say(`${d.fi}! ${kg.toFixed(2)} kg!`, x, h.y + 1.6, z);
  }

  private lost(text: string): void {
    this.hooked = null;
    this.say(text, 2.6);
    audio.play("groan", null, { bus: "ui", gain: 0.25 });
    this.startJig();
  }

  forceBite(): void {
    if (this.phase === "jig") this.eventT = 0;
    this.forceBiteNext = true;
  }

  update(dt: number, s: SimState, camPos: THREE.Vector3): void {
    this.updateWorld(dt, camPos);
    if (!this.active) return;
    const p = s.player;
    if (s.blackout || p.mode !== "walk" || s.interior || s.ice?.swim || p.fall) {
      this.quit();
      return;
    }
    if (dt <= 0) return;
    this.t += dt;
    this.flashT -= dt;
    const now = performance.now() / 1000;
    switch (this.phase) {
      case "drill": {
        this.drillT += dt;
        const k = this.drillT / 2.6;
        const h = this.hole!;
        this.auger.rotation.y += dt * 14;
        this.auger.position.y = h.y + 0.05 - Math.min(1, k) * 0.38;
        if (Math.random() < dt * 30) this.shaving(h.x, h.y, h.z);
        if (Math.floor(this.drillT / 0.32) !== Math.floor((this.drillT - dt) / 0.32)) audio.play("scrape", { x: h.x, y: h.y, z: h.z }, { gain: 0.5 });
        if (k >= 1) {
          this.auger.visible = false;
          audio.play("splash", { x: h.x, y: h.y, z: h.z }, { gain: 0.25 });
          h.g = holeGroup(h.y);
          h.g.position.x = h.x;
          h.g.position.z = h.z;
          this.group.add(h.g);
          this.holes.push(h);
          this.trimHoles();
          this.say("Through! Water wells up. Sit down on the bucket…", 1.6);
          this.startJig();
        }
        break;
      }
      case "jig": {
        const beat = Math.floor((now - this.beat0) / BEAT);
        if (beat !== this.lastBeat) {
          this.lastBeat = beat;
          audio.play("click", null, { bus: "ui", gain: 0.18 });
        }
        if (now - this.lastJig > BEAT * 2.5) this.attraction = Math.max(0, this.attraction - dt * 2.5);
        this.nibbleT = Math.max(0, this.nibbleT - dt);
        this.eventT -= dt * (0.25 + (this.attraction / 100) * 1.7);
        if (this.eventT <= 0) {
          if (!this.forceBiteNext && Math.random() < 0.38) {
            this.nibbleT = 0.35;
            this.eventT = rnd(1, 2.6);
            audio.play("click", null, { bus: "ui", gain: 0.25 });
          } else {
            this.forceBiteNext = false;
            this.phase = "bite";
            this.biteT = 0.62 * biteMul(this.c.getState());
            audio.play("toast", null, { bus: "ui", gain: 0.6, variant: 1 } as never);
          }
        }
        break;
      }
      case "bite":
        this.biteT -= dt;
        if (this.biteT <= 0) {
          this.phase = "jig";
          this.attraction = Math.max(0, this.attraction - 15);
          this.eventT = rnd(2, 4);
          this.say("Missed it! Strike as soon as the tip dips.");
        }
        break;
      case "reel": {
        const h = this.hooked!;
        this.surgeCd -= dt;
        if (this.surgeCd <= 0 && this.surgeT <= 0) {
          this.surgeT = rnd(0.5, 1.1);
          this.surgeCd = rnd(1.2, 3);
        }
        const surging = this.surgeT > 0;
        this.surgeT -= dt;
        const pull = clamp(10 + h.kg * 9, 12, 92) * (surging ? 1.9 : 1);
        if (this.reeling) {
          this.tension += (pull * 0.9 + 8) * dt;
          this.line -= 1.15 * dt * (surging ? 0.3 : 1);
          this.slack = Math.max(0, this.slack - dt * 2);
        } else {
          this.tension = Math.max(0, this.tension - 55 * dt);
          this.line += pull * 0.012 * dt;
          if (this.tension < 6) this.slack += dt;
        }
        if (this.tension >= 100) return this.lost(`SNAP! The line breaks. Something ${h.kg > 3 ? "huge" : "angry"} swims off with your jig.`);
        if (this.slack > 2.3) return this.lost("Slack line — the fish spits the hook out.");
        if (this.line > this.depth + 6) return this.lost("It ran with all your line and got away.");
        if (this.line <= 0) this.landed();
        break;
      }
      case "show":
        this.showT -= dt;
        if (this.showT <= 0) this.startJig();
        break;
    }
    this.place3D(s, now);
    this.draw(now);
  }

  private shaving(x: number, y: number, z: number): void {
    const sh = this.shavings.find((q) => q.t > 1.2);
    if (!sh) return;
    const a = Math.random() * TAU,
      sp = rnd(0.4, 1.3);
    sh.m.position.set(x, y + 0.06, z);
    sh.vx = Math.cos(a) * sp;
    sh.vz = Math.sin(a) * sp;
    sh.vy = rnd(0.6, 1.6);
    sh.t = 0;
    sh.m.visible = true;
  }

  private dropHole(h: Hole): void {
    const i = this.holes.indexOf(h);
    if (i >= 0) this.holes.splice(i, 1);
    if (h.g) this.group.remove(h.g);
  }

  private updateWorld(dt: number, camPos: THREE.Vector3): void {
    for (const h of [...this.holes]) {
      h.age += dt;
      if (h.age > HOLE_LIFE && h !== this.hole) this.dropHole(h);
      else if (h.g && h.age > HOLE_LIFE - 60) h.g.scale.setScalar(Math.max(0.2, (HOLE_LIFE - h.age) / 60));
    }
    for (const sh of this.shavings) {
      if (sh.t > 1.2) continue;
      sh.t += dt;
      sh.vy -= 9.8 * dt;
      sh.m.position.x += sh.vx * dt;
      sh.m.position.y += sh.vy * dt;
      sh.m.position.z += sh.vz * dt;
      if (this.hole && sh.m.position.y < this.hole.y + 0.04) {
        sh.m.position.y = this.hole.y + 0.04;
        sh.vx = sh.vz = sh.vy = 0;
      }
      if (sh.t > 1.2) sh.m.visible = false;
    }
    for (const f of [...this.flopping]) {
      f.t += dt;
      f.g.position.y = f.y + 0.05 + Math.abs(Math.sin(f.t * 11)) * 0.06 * Math.max(0, 1 - f.t / 4);
      f.g.rotation.y = Math.sin(f.t * 9) * 0.3 * Math.max(0, 1 - f.t / 4);
      if (f.t > 7) {
        this.group.remove(f.g);
        this.flopping.splice(this.flopping.indexOf(f), 1);
      }
    }
    const time = performance.now() / 1000;
    const near = this.hut && Math.hypot(this.hut.x - camPos.x, this.hut.z - camPos.z) < 250;
    const ra = this.remoteAt;
    this.group.visible = !!near || this.active || (!!ra && Math.hypot(ra.x - camPos.x, ra.z - camPos.z) < 150);
    if (!near) return;
    for (const f of this.fishers) {
      const fx = -Math.sin(f.yaw),
        fz = -Math.cos(f.yaw);
      f.rod.position.set(f.x + fx * 0.36 + Math.cos(f.yaw) * 0.08, f.y + 0.6, f.z + fz * 0.36 - Math.sin(f.yaw) * 0.08);
      f.rod.rotation.y = f.yaw;
      const jig = Math.max(0, Math.sin(time * 6.5 + f.seed)) ** 6;
      f.rod.rotation.x = -0.75 + jig * 0.25;
    }
    this.chatT -= dt;
    if (this.chatT <= 0) {
      this.chatT = rnd(14, 30);
      const f = this.fishers.length ? pickR(this.fishers) : null;
      if (f && Math.hypot(f.x - camPos.x, f.z - camPos.z) < 25) this.c.npcs.say(pickR(AMBIENT), f.x, f.y + 1.45, f.z);
    }
  }

  private place3D(s: SimState, now: number): void {
    const p = s.player;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const rx = Math.cos(p.yaw),
      rz = -Math.sin(p.yaw);
    const y = this.hole?.y ?? p.y;
    this.bucket.position.set(p.x, y + 0.21, p.z);
    this.bucket.visible = this.phase !== "drill";
    this.rod.visible = this.lineObj.visible = this.phase !== "drill";
    if (this.phase === "drill") return;
    this.rod.position.set(p.x + fx * 0.38 + rx * 0.1, y + 0.66, p.z + fz * 0.38 + rz * 0.1);
    this.rod.rotation.y = p.yaw;
    this.hopT += 1 / 60;
    let pitch = -0.55;
    pitch += Math.max(0, 1 - this.hopT / 0.25) * 0.28;
    if (this.nibbleT > 0) pitch -= Math.sin(now * 60) * 0.04;
    if (this.phase === "bite") pitch -= 0.3 + Math.sin(now * 40) * 0.05;
    if (this.phase === "reel") pitch = -0.2 + (this.tension / 100) * -0.45 + Math.sin(now * 30) * 0.02 * (this.tension / 50);
    this.rod.rotation.x = pitch;
    this.rod.rotation.z = this.phase === "reel" ? Math.sin(now * 7) * 0.08 : 0;
    this.rod.updateMatrixWorld(true);
    this.rod.getObjectByName("tip")!.getWorldPosition(this.tipW);
    const a = this.lineGeo.getAttribute("position") as THREE.BufferAttribute;
    const h = this.hole;
    a.setXYZ(0, this.tipW.x, this.tipW.y, this.tipW.z);
    a.setXYZ(1, h ? h.x : this.tipW.x, (h ? h.y : this.tipW.y) + 0.03, h ? h.z : this.tipW.z);
    a.needsUpdate = true;
  }

  pose(t: Pose, time: number): number | null {
    if (!this.active) return null;
    if (this.phase === "drill") {
      idlePose(t, time, 5, 0);
      t.torsoPitch = 0.45;
      t.shL = t.shR = 1.0 + Math.sin(time * 14) * 0.25;
      t.elbowL = t.elbowR = 0.6;
      t.armOutL = 0.1 + Math.cos(time * 14) * 0.12;
      t.armOutR = 0.1 - Math.cos(time * 14) * 0.12;
      t.kneeL = t.kneeR = 0.35;
      t.crouch = 0.1;
      return 18;
    }
    seatedPose(t, time, 0.2, false);
    t.crouch = 0.4;
    t.torsoPitch = 0.28;
    t.headPitch = 0.45;
    t.headYaw = 0;
    t.shR = 0.75 + Math.max(0, 1 - this.hopT / 0.25) * 0.3;
    t.elbowR = 0.55;
    t.armOutR = 0.05;
    t.shL = this.phase === "reel" ? 0.8 + Math.sin(time * 18) * (this.reeling ? 0.25 : 0) : 0.4;
    t.elbowL = this.phase === "reel" ? 0.9 : 1.1;
    t.armOutL = 0.15;
    if (this.phase === "show") {
      t.shR = t.shL = 2.4;
      t.elbowL = t.elbowR = 0.3;
      t.expr = 2;
    }
    return 12;
  }

  figures(b: CharacterBatch, time: number, camPos: THREE.Vector3): void {
    if (!this.hut || Math.hypot(this.hut.x - camPos.x, this.hut.z - camPos.z) > 220) return;
    const pose = FIG_POSE;
    for (const f of this.fishers) {
      seatedPose(pose, time, f.seed, false);
      pose.crouch = 0.4;
      pose.torsoPitch = 0.3;
      pose.headPitch = 0.4;
      pose.headYaw = Math.sin(time * 0.15 + f.seed) * 0.4;
      pose.shR = 0.8 + Math.max(0, Math.sin(time * 6.5 + f.seed)) ** 6 * 0.3;
      pose.elbowR = 0.55;
      pose.shL = 0.4;
      pose.elbowL = 1.1;
      b.add(f.x, f.y, f.z, f.yaw, pose, f.look, Math.hypot(f.x - camPos.x, f.z - camPos.z) > 60 ? 1 : 0);
    }
    if (this.pekka) {
      idlePose(pose, time, 2, 1.7);
      b.add(this.pekka.x, this.hut.y, this.pekka.z, this.pekka.yaw, pose, this.pekka.look, 0);
    }
  }

  private draw(now: number): void {
    const g = this.ui.g;
    const W = 340,
      H = 190;
    g.clearRect(0, 0, W, H);
    const sx = 0,
      sw = 160;
    const wg = g.createLinearGradient(0, 22, 0, H);
    wg.addColorStop(0, "#1d4a6e");
    wg.addColorStop(1, "#051424");
    g.fillStyle = wg;
    g.fillRect(sx, 22, sw, H - 22);
    g.fillStyle = "#dfeaf3";
    g.fillRect(sx, 0, sw, 22);
    g.fillStyle = "#c2d4e2";
    g.fillRect(sx, 16, sw, 6);
    const hx = sx + sw / 2;
    g.fillStyle = "#0a1822";
    g.fillRect(hx - 6, 0, 12, 22);
    const maxD = 10;
    const lureDepth = this.phase === "reel" ? clamp(this.line, 0, maxD) : this.phase === "drill" ? 0 : this.depth;
    const hop = Math.max(0, 1 - this.hopT / 0.25) * 10;
    const ly = 24 + (lureDepth / maxD) * (H - 40) - hop + (this.phase === "bite" ? 6 : 0);
    if (this.phase !== "drill") {
      g.strokeStyle = "rgba(230,230,230,0.7)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(hx, 0);
      g.lineTo(hx, ly);
      g.stroke();
      g.fillStyle = "#e8c040";
      g.beginPath();
      g.ellipse(hx, ly + 4, 2.5, 5, 0, 0, TAU);
      g.fill();
    }
    const n = this.phase === "drill" ? 0 : 1 + Math.floor(this.attraction / 22);
    for (let i = 0; i < n; i++) {
      const ph = now * (0.4 + i * 0.13) + i * 2.1;
      const r = 50 - this.attraction * 0.3 + i * 6;
      const fx = hx + Math.cos(ph) * r;
      const fy = clamp(ly + Math.sin(ph * 1.7) * 18 + i * 4, 30, H - 8);
      this.fishGlyph(g, fx, fy, -Math.sin(ph) > 0 ? 1 : -1, 9, "rgba(120,160,120,0.75)");
    }
    if (this.phase === "bite" || this.phase === "reel" || this.nibbleT > 0) {
      const sz = this.phase === "reel" && this.hooked ? clamp(8 + this.hooked.kg * 4, 9, 40) : 11;
      this.fishGlyph(g, hx + (this.phase === "reel" ? Math.sin(now * 9) * 8 : 10), ly + 8, -1, sz, this.phase === "reel" ? "#a8d080" : "rgba(160,200,140,0.9)");
    }
    if (this.phase === "show" && this.lastFish) {
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.fillRect(sx + 8, 40, sw - 16, 90);
      this.fishGlyph(g, hx, 70, 1, 30, "#" + FISH_COL[this.lastFish.sp].toString(16).padStart(6, "0"));
      g.fillStyle = "#fff";
      g.font = "bold 13px sans-serif";
      g.textAlign = "center";
      g.fillText(`${FISH[this.lastFish.sp].fi} ${this.lastFish.kg.toFixed(2)} kg`, hx, 105);
      if (this.pb) {
        g.fillStyle = "#ffe680";
        g.font = "bold 11px sans-serif";
        g.fillText("PERSONAL BEST", hx, 121);
      }
    }
    // --- right side: beat track, meters
    const rx = 176,
      rw = 156;
    g.textAlign = "left";
    g.font = "11px sans-serif";
    g.fillStyle = "#cfe0f0";
    g.fillText("JIG ON THE BEAT", rx, 12);
    const ph = ((((now - this.beat0) % BEAT) + BEAT) % BEAT) / BEAT;
    g.fillStyle = "#1a2638";
    g.fillRect(rx, 18, rw, 14);
    const zw = (BEAT_WIN / BEAT) * rw;
    g.fillStyle = "rgba(125,255,106,0.45)";
    g.fillRect(rx + rw - zw, 18, zw, 14);
    g.fillRect(rx, 18, zw, 14);
    if (this.phase === "jig" || this.phase === "bite") {
      g.fillStyle = "#fff";
      g.fillRect(rx + ph * rw - 2, 16, 4, 18);
    }
    if (now - this.lastJig < 0.35) {
      g.fillStyle = this.jigOk > 0 ? "#7dff6a" : "#ff6a5a";
      g.fillText(this.jigOk > 0 ? "nice jig!" : "off-beat", rx + rw - 52, 46);
    }
    const bar = (y: number, label: string, v: number, col: string) => {
      g.fillStyle = "#cfe0f0";
      g.fillText(label, rx, y);
      g.fillStyle = "#1a2638";
      g.fillRect(rx, y + 4, rw, 9);
      g.fillStyle = col;
      g.fillRect(rx, y + 4, (rw * clamp(v, 0, 100)) / 100, 9);
    };
    bar(60, "Fish interest", this.attraction, "#4fd8ff");
    if (this.phase === "reel") {
      const tc = this.tension > 80 ? "#ff3b2a" : this.tension > 55 ? "#ffb02a" : "#7dff6a";
      bar(88, `Line tension${this.slack > 1 ? " — SLACK!" : ""}`, this.tension, tc);
      bar(114, `Line out ${this.line.toFixed(1)} m`, (this.line / (this.depth + 6)) * 100, "#c9b3e0");
    }
    if (this.phase === "bite") {
      g.fillStyle = "#ff4f4f";
      g.font = "bold 22px sans-serif";
      g.fillText("STRIKE!", rx + 30, 170);
    } else if (this.nibbleT > 0) {
      g.fillStyle = "#ffe680";
      g.font = "bold 13px sans-serif";
      g.fillText("nibble…", rx + 50, 170);
    }
    const m = this.c.getState().minigames;
    this.ui.msg.textContent =
      this.flashT > 0
        ? this.flash
        : this.phase === "reel"
          ? this.reeling
            ? "Reeling…"
            : "Let it run…"
          : this.phase === "drill"
            ? "Drilling…"
            : `Cooler: ${m?.cooler.length ?? 0} fish${m?.cooler.length ? ` (€${coolerValue(m, "kitchen")} at a restaurant)` : ""}`;
  }

  private fishGlyph(g: CanvasRenderingContext2D, x: number, y: number, dir: number, s: number, col: string): void {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(x, y, s, s * 0.38, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(x - dir * s * 0.9, y);
    g.lineTo(x - dir * s * 1.5, y - s * 0.4);
    g.lineTo(x - dir * s * 1.5, y + s * 0.4);
    g.closePath();
    g.fill();
  }
}

const FIG_POSE = newPose();
