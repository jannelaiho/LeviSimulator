/**
 * NPC system: village pedestrians, door crowds and club queues, bouncers, bar staff, workers,
 * skiers & snowboarders, ski patrol, lift riders and queues, selfie-takers, traffic (incl. snowplough,
 * groomers, police), reindeer and their herder. Purely visual as far as the sim is concerned; the
 * feedback into the game goes through small hooks: pushPlayer, talk, attack (brawls) and the
 * onPlayerHit / onArrest callbacks.
 */
import * as THREE from "three";
import type { World } from "../types";
import { LOD, type Body, type Ctx } from "./common";
import { SnowPuffs } from "../fx/snowPuff";
import { Brawl, type AttackKind, type AttackResult, type PlayerHit } from "./fight";
import { playFx } from "./fightfx";
import { audio } from "../audio";
import { Pedestrians } from "./pedestrians";
import { Reindeer, type DeerHit, type DeerHitResult } from "./reindeer";
import { Bears } from "./bear"; // (bear)
import { MooseHerd, type Moose } from "./moose"; // (moose)
import { ForestLife, FOREST_LIFE, type AnimalKind, type SceneKind } from "./forestLife"; // (forest)
import { LiftRiders } from "./riders";
import { CharacterBatch } from "./rig";
import { Rng } from "./rng";
import { Skiers } from "./skiers";
import { ambientLine, Bubbles, lineFor, ROLE_LABEL, roleName, type Role } from "./talk";
import { Vehicles } from "./vehicles";
import { PoliceForce } from "./police";
import type { AttackMod } from "../combat/weapons";
import { BUDGET } from "../render/budget"; // (mobile)
import { aimAt, SWITCH_S } from "../player/actions"; // (interact) sticky talk target

export type { Role } from "./talk";
export type { AttackKind, AttackResult, PlayerHit } from "./fight";
export type { Body } from "./common";
export type { DeerHit, DeerHitResult } from "./reindeer";
export type { CarProxy } from "./deerTumble";

export interface NpcPlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode: string;
  /** game hour 0-24 */
  hour: number;
  /** player is lying in the snow (NPCs stop hitting) */
  down?: boolean;
}

export interface NpcStats {
  pedestrians: number;
  doorCrowds: number;
  conga: number;
  /** (npcsit) pedestrians walking to / sitting on / getting up from an outdoor seat (counted in pedestrians too) */
  sitters: number;
  skiers: number;
  liftQueue: number;
  liftRiders: number;
  vehicles: number;
  groomers: number;
  reindeer: number;
  charactersDrawn: number;
  fighting: number;
  budget: number;
  updateMs: number;
}

const CAPACITY = 900;
/** (bear) what bystanders shout when a bear turns up */
const BEAR_PANIC = ["KARHU!", "Bear! BEAR!", "Is that… a bear?"];
/** (moose) what bystanders shout when a moose gets cross */
const MOOSE_PANIC = ["HIRVI!", "Moose! Back off!", "Don't poke the moose!"];

/** pushPlayer with the NPCs' bodies left out */
const NO_BODIES: readonly Body[] = [];
interface XcPlayerCollision {
  readonly remote: Float64Array;
  readonly remoteSpeed: Float32Array;
  remoteN: number;
}

export class NpcSystem {
  readonly root = new THREE.Group();
  readonly bubbles: Bubbles;
  readonly brawl = new Brawl();
  /** powder kicked up where bodies hit the snow (replaces the old comic impact text) */
  readonly puffs: SnowPuffs;
  private batch = new CharacterBatch(CAPACITY, "npc-people");
  private peds: Pedestrians;
  /** (npcsit2) the seated pedestrians (src/npc/sitters.ts): the shared seat schedule is wired in src/player/npcSitSync.ts */
  get sitters(): Pedestrians["sit"] {
    return this.peds.sit;
  }
  get collisionBodies() {
    return this.ctx.bodies;
  }
  private skiers: Skiers;
  private xcPlayers: XcPlayerCollision | null = null;
  private riders: LiftRiders;
  private vehicles: Vehicles;
  /** the poliisi on the ground: vans + officers chasing on foot (src/npc/police.ts) */
  readonly police: PoliceForce;
  private deer: Reindeer;
  /** (bear) rare brown-bear encounters in the forest (src/npc/bear.ts; game glue src/player/bearGlue.ts) */
  readonly bears: Bears;
  /** (moose) moose (hirvi): cows + calves / lone animals near roads and forest edges (src/npc/moose.ts; glue src/player/mooseGlue.ts) */
  readonly moose: MooseHerd;
  /** (forest) small animals, animal scenes and people in the woods (src/npc/forestLife.ts; glue src/player/forestGlue.ts) */
  readonly forest: ForestLife;
  private rng = new Rng(4242);
  private ctx: Ctx;
  private frustum = new THREE.Frustum();
  private pm = new THREE.Matrix4();
  private time = 0;
  private lastMs = 0;
  private lastNow = 0;
  private slowT = 0;
  private fastT = 0;
  private budget = BUDGET.on ? BUDGET.npc : 1; // (mobile) phones: smaller crowds
  /** (popin) camera-cut bookkeeping (see update) */
  private camInit = false;
  private fillT = 0;
  /** NPC hits on the player (main.ts turns these into sim commands) */
  onPlayerHit: ((h: PlayerHit) => void) | null = null;
  /** the police van reached the player */
  onArrest: ((x?: number, z?: number) => void) | null = null;
  enabled = true;
  /** Scripted extra characters (src/events): called each frame inside the batch, after vehicles. */
  readonly extras: ((c: Ctx) => void)[] = [];
  /** How far a character standing at a point sinks into the snow, in metres (null: not at all). */
  setSinkAt(fn: ((x: number, y: number, z: number) => number) | null): void {
    this.batch.sinkAt = fn;
  }

  constructor(scene: THREE.Scene, world: World, overlayParent: HTMLElement, seed = 1) {
    this.root.name = "npcs";
    this.puffs = new SnowPuffs(scene, (x, z) => world.heightAt(x, z));
    this.peds = new Pedestrians(world, seed * 101);
    this.skiers = new Skiers(world, seed * 202);
    this.riders = new LiftRiders(scene, world, seed * 303);
    this.vehicles = new Vehicles(world, seed * 404);
    this.deer = new Reindeer(world, seed * 505);
    this.deer.vehicles = this.vehicles;
    // (deer crash) powder, thuds and snorts from reindeer vehicle strikes
    this.deer.onPuff = (x, z, a, dx, dz) => this.puffs.spawn(x, z, a, dx, dz);
    this.deer.onSound = (name, x, y, z, gain, pitch) => audio.play(name, { x, y, z }, { gain, pitch });
    this.deer.onSay = (text, x, y, z) => this.bubbles.say(text, new THREE.Vector3(x, y, z), { small: true, seconds: 2 });
    this.vehicles.setRuns(this.skiers.runLines);
    this.peds.setLamps(findLamps(scene));
    this.peds.brawl = this.brawl;
    this.peds.sit.busNear = (x, z, r) => this.vehicles.busNear(x, z, r); // (npcsit) bus-shelter waits end when a bus comes
    this.skiers.brawl = this.brawl;
    this.bears = new Bears(world, seed * 707); // (bear)
    this.moose = new MooseHerd(world, seed * 808); // (moose)
    this.moose.vehicles = this.vehicles; // (moose)
    this.forest = new ForestLife(world, seed * 909); // (forest)
    this.forest.vehicles = this.vehicles; // (forest) the herder's snowmobile
    this.forest.moose = this.moose; // (hunt) the moose drive of a joined hunting party
    this.root.add(this.forest.group); // (forest)
    this.root.add(this.batch.group, this.vehicles.group, this.deer.group, this.bears.group, this.moose.group); // (moose)
    scene.add(this.root);
    this.bubbles = new Bubbles(overlayParent);
    const v = new THREE.Vector3();
    this.ctx = {
      world,
      rng: this.rng,
      batch: this.batch,
      time: 0,
      dt: 0,
      hour: 12,
      px: 0,
      py: 0,
      pz: 0,
      pyaw: 0,
      pmode: "walk",
      cam: new THREE.Vector3(),
      frustum: this.frustum,
      bodies: [],
      obstacles: [],
      budget: 1,
      say: (text, x, y, z, small, who, speaker) =>
        this.bubbles.say(text, v.set(x, y, z), {
          small,
          seconds: 2.4,
          who,
          prio: small ? 1 : 2,
          speaker,
          follow: speaker ? () => v.set(speaker.x, speaker.y + speaker.h + 0.3, speaker.z) : undefined,
        }),
    };
    this.peds.onAmbient = (x, y, z, role) => {
      if (role === "reindeer") return;
      this.bubbles.say(ambientLine(this.rng), v.set(x, y + 0.2, z), { small: true, seconds: 2.2, ambient: true, who: roleName(role) }); // (subtitles) ambient: rate-limited
    };
    this.vehicles.onHonk = (x, y, z, text) => this.bubbles.say(text, v.set(x, y, z), { small: true, seconds: 2.5 });
    this.vehicles.onArrest = () => this.onArrest?.();
    this.police = new PoliceForce(world, this.vehicles, this.brawl, seed * 606);
    this.police.onCaught = (x, z) => this.onArrest?.(x, z); // (police) x, z: beside the van
    this.brawl.onPlayerHit = (h) => {
      playFx(h.strength > 1 ? "big" : "hit", 0.5);
      if (h.by === "deer") playFx("boing", 0.6);
      this.onPlayerHit?.(h);
      if (h.strength > 1) this.snowPuff(this.ctx.px, this.ctx.pz, 0.6);
    };
    this.brawl.onBurst = (text, x, y, z, big) => this.burst(text, x, y, z, big);
    // (bear) its swipe goes through the same player-hit path as brawls; bystanders run from it
    this.bears.hitPlayer = (h) => this.brawl.onPlayerHit?.(h);
    this.bears.panic = (x, z, r, except) => void this.panic(x, z, r, BEAR_PANIC, except);
    this.moose.hitPlayer = (h) => this.brawl.onPlayerHit?.(h); // (moose)
    this.moose.panic = (x, z, r, except) => void this.panic(x, z, r, MOOSE_PANIC, except); // (moose)
    this.brawl.onLand = (b, final) => {
      audio.play(final ? "tumble" : "thump", b, { gain: final ? 0.8 : 0.6, pitch: b.kind === "kid" ? 1.3 : 1 });
      if (final && b.kind !== "deer" && this.rng.chance(0.5)) audio.play("groan", b, { gain: 0.6 });
      this.snowPuff(b.x, b.z, 1.1, b.fight?.vx ?? 0, b.fight?.vz ?? 0);
    };
    this.brawl.onPuff = (x, z, amount) => this.snowPuff(x, z, amount);
  }

  /**
   * Impact feedback at a world point. Formerly a comic "POW!" text burst; now the hit itself (sound,
   * knockback, the fall animation) carries it, plus a little powder for the big ones. `text` is ignored.
   */
  private burst(_text: string, x: number, _y: number, z: number, big: boolean): void {
    if (big) this.snowPuff(x, z, 0.5);
  }

  /** Powder kicked up from the snow under (x, z) (outdoors only). */
  snowPuff(x: number, z: number, amount = 1, dirX = 0, dirZ = 0): void {
    if (!this.enabled || this.ctx.pmode === "inside") return;
    this.puffs.spawn(x, z, amount, dirX, dirZ);
  }

  /** Call once per render frame, after the camera has been placed. dt = 0 while paused. */
  update(dt: number, player: NpcPlayer, camera: THREE.Camera): void {
    this.root.visible = this.enabled;
    if (!this.enabled) {
      this.bubbles.clear();
      return;
    }
    this.scaleQuality();
    const t0 = performance.now();
    this.time += dt;
    this.puffs.update(dt);
    const c = this.ctx;
    c.time = this.time;
    c.dt = Math.min(dt, 0.1);
    c.hour = player.hour;
    c.px = player.x;
    c.py = player.y;
    c.pz = player.z;
    c.pyaw = player.yaw;
    c.pmode = player.mode;
    this.bubbles.listener = player; // (subtitles) hearing range is measured from the player
    c.budget = this.budget;
    this.brawl.playerDown = !!player.down;
    camera.updateMatrixWorld();
    // (popin) camera velocity (spawnHidden look-ahead) and cuts: a jump of > 60 m in one frame (teleport, respawn,
    // interiors) or the first frame lets the crowd fill at once (c.fill, ~0.6 s); otherwise NPCs only spawn unseen
    const cx0 = c.cam.x,
      cz0 = c.cam.z;
    c.cam.setFromMatrixPosition(camera.matrixWorld);
    const jump = Math.hypot(c.cam.x - cx0, c.cam.z - cz0);
    if (!this.camInit || jump > 60) {
      this.camInit = true;
      this.fillT = 0.6;
      c.camVX = c.camVZ = 0;
    } else if (dt > 0) {
      const k = 1 - Math.exp(-dt / 0.4);
      c.camVX = (c.camVX ?? 0) + ((c.cam.x - cx0) / dt - (c.camVX ?? 0)) * k;
      c.camVZ = (c.camVZ ?? 0) + ((c.cam.z - cz0) / dt - (c.camVZ ?? 0)) * k;
    }
    c.fill = this.fillT > 0;
    this.fillT -= dt;
    this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pm);
    c.bodies.length = 0;
    c.obstacles.length = 0;
    const h = ((player.hour % 24) + 24) % 24;
    const dark = Math.min(1, Math.max(0, Math.abs(h - 12) / 2.5 - 0.3));
    this.batch.glow.value = 0.05 + 0.22 * dark;

    this.batch.begin();
    this.peds.update(c);
    this.skiers.update(c);
    this.peds.render(c);
    this.skiers.render(c);
    this.riders.render(c);
    this.deer.update(c);
    this.deer.render(c);
    this.bears.update(c); // (bear)
    this.bears.render(c);
    this.moose.update(c); // (moose)
    this.moose.render(c);
    if (FOREST_LIFE) {
      this.forest.update(c); // (forest)
      this.forest.render(c);
    }
    this.police.update(c);
    this.police.render(c);
    this.vehicles.update(c);
    this.vehicles.render(c);
    for (const f of this.extras) f(c);
    if (c.dt > 0) this.brawl.update(c);
    this.batch.end();
    this.bubbles.update(dt, camera, innerWidth, innerHeight);
    this.lastMs = performance.now() - t0;
  }

  /** Automatic quality: shrink the NPC budget when frames are slow, grow it back with headroom. */
  private scaleQuality(): void {
    if (typeof document !== "undefined" && document.hidden) {
      this.lastNow = 0;
      return;
    } // (bgtick) hidden-tab 10 Hz ticks are not slow frames
    const now = performance.now();
    const ft = this.lastNow ? now - this.lastNow : 16;
    this.lastNow = now;
    if (ft > 250) return; // tab switch / pause hitch
    if (ft > 38) {
      // ~30 fps is acceptable: only thin the crowds below ~26 fps
      this.slowT += ft / 1000;
      this.fastT = 0;
    } else if (ft < 30) {
      this.fastT += ft / 1000;
      this.slowT = Math.max(0, this.slowT - ft / 2000);
    } else this.slowT = Math.max(0, this.slowT - ft / 4000);
    if (this.slowT > 2.5) {
      this.budget = Math.max(0.35, this.budget * 0.8);
      this.slowT = 0;
    } else if (this.fastT > 5 && this.budget < (BUDGET.on ? BUDGET.npc : 1)) {
      this.budget = Math.min(BUDGET.on ? BUDGET.npc : 1, this.budget * 1.12); // (mobile) cap
      this.fastT = 0;
    }
    LOD.budget = this.budget;
    LOD.near = 55 * (0.55 + 0.45 * this.budget);
    LOD.mid = 180 * (0.55 + 0.45 * this.budget);
  }

  /** Nearest NPC the player could talk to (in front of / very close to the player). */
  nearestTalkable(x: number, z: number, yaw: number, maxDist = 2.6): { body: Body; role: Role; label: string } | null {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let best: Body | null = null,
      bd = Infinity;
    for (const b of this.ctx.bodies) {
      if (!b.role || b.role === "driver" || b.fight) continue;
      const dx = b.x - x,
        dz = b.z - z;
      const d = Math.hypot(dx, dz);
      if (d > maxDist + b.r) continue;
      const facing = d < 1.2 ? 1 : (dx * fx + dz * fz) / (d || 1);
      if (facing < 0.2) continue;
      const score = d - facing;
      if (score < bd) {
        bd = score;
        best = b;
      }
    }
    if (!best || !best.role) return null;
    return { body: best, role: best.role, label: ROLE_LABEL[best.role] };
  }

  // (interact) sticky talk target: the "Talk to the …" prompt kept hopping between NPCs walking past. Score =
  // distance + how far off-centre (player facing or camera, src/player/actions.ts aimAt); the shown NPC stays while
  // still in reach unless another one is clearly closer / more centred (score < 65 %) for SWITCH_S in a row.
  private talkFocus: { b: Body; chal: Body | null; since: number } | null = null;
  private talkScore(b: Body, x: number, z: number, yaw: number): number {
    return Math.hypot(b.x - x, b.z - z) + 1.5 * (1 - aimAt(x, z, yaw, b.x, b.z));
  }
  /** The NPC the E "Talk to" prompt shows (and talk() uses): nearestTalkable with hysteresis. */
  talkTarget(x: number, z: number, yaw: number, now = performance.now() / 1000): { body: Body; role: Role; label: string } | null {
    const raw = this.nearestTalkable(x, z, yaw);
    const f = this.talkFocus;
    const out = (b: Body) => ({ body: b, role: b.role!, label: ROLE_LABEL[b.role!] });
    if (f && f.b.role && f.b.role !== "driver" && !f.b.fight && this.ctx.bodies.includes(f.b)) {
      const d = Math.hypot(f.b.x - x, f.b.z - z);
      const ok = d <= 2.6 + f.b.r + 0.4 && (d < 1.4 || aimAt(x, z, yaw, f.b.x, f.b.z) >= 0.05); // a little slack
      if (ok) {
        if (!raw || raw.body === f.b) {
          f.chal = null;
          return out(f.b);
        }
        const better = this.talkScore(raw.body, x, z, yaw) < 0.65 * this.talkScore(f.b, x, z, yaw);
        if (!better) f.chal = null;
        else if (f.chal !== raw.body) {
          f.chal = raw.body;
          f.since = now;
        }
        if (!better || now - f.since < SWITCH_S) return out(f.b);
      }
    }
    this.talkFocus = raw ? { b: raw.body, chal: null, since: now } : null;
    return raw;
  }

  /** Talk to the nearest NPC: shows a speech bubble and returns the line (null if nobody is near). */
  talk(x: number, z: number, yaw: number): string | null {
    const n = this.talkTarget(x, z, yaw); // (interact) the NPC the prompt shows (was nearestTalkable)
    if (!n) return null;
    const line = lineFor(n.role, this.rng, this.ctx.hour); // (content) hour: night lines
    n.body.onTalk?.(x, z);
    const b = n.body;
    const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
    this.bubbles.say(line, pos, {
      who: n.label,
      speaker: b,
      follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z),
    });
    return line;
  }

  /** Player throws a punch / haymaker / shove. miss = the sim rolled a miss (drunk, haymaker). */
  attack(kind: AttackKind, x: number, z: number, yaw: number, miss: boolean, mod?: AttackMod | null, opt?: Parameters<Brawl["attack"]>[7]): AttackResult {
    const r = this.brawl.attack(this.ctx, kind, x, z, yaw, miss, mod, opt); // (fight2) opt: the move + its limb sweep
    if (r.hit && opt?.move && !mod) {
      // (fight2) impact sounds by where it landed (src/combat/sfx.ts): the burst / puff as before
      this.burst(r.burst, r.x, r.y, r.z, r.knockedDown || kind === "haymaker");
      return r;
    }
    if (r.hit) {
      playFx(r.knockedDown || kind === "haymaker" ? "big" : "hit", 0.55);
      if (r.victim?.kind === "deer") playFx("boing", 0.4);
      this.burst(r.burst, r.x, r.y, r.z, r.knockedDown || kind === "haymaker");
    } else {
      playFx("whoosh", 0.35);
      if (miss) this.burst(r.burst, r.x, this.ctx.py + 1.4, r.z, false);
    }
    return r;
  }

  /** A thrown snowball / bottle hits body b (src/player/weaponView.ts projectiles). */
  hitBody(b: Body, fx: number, fz: number, mod: AttackMod): AttackResult {
    const r = this.brawl.hitBody(this.ctx, b, fx, fz, mod);
    if (r.hit) this.burst(r.burst, r.x, r.y, r.z, r.knockedDown);
    return r;
  }

  /** Caught pickpocketing etc.: b shouts `text` and fights back or runs. */
  provoke(b: Body, text: string, fightBack = 0.6): void {
    this.brawl.provoke(this.ctx, b, text, fightBack);
  }

  /** Everyone near the player this frame (people, kids, reindeer, officers; rebuilt every frame). */
  /** Was a character actually drawn within r of (x, z) this / last frame? */
  drawnNear(x: number, z: number, r: number): boolean {
    return this.batch.drawnNear(x, z, r);
  }

  get bodies(): readonly Body[] {
    return this.ctx.bodies;
  }

  /** Are any NPCs currently angry at the player? */
  get angryCount(): number {
    return this.brawl.angry;
  }

  /** Police van: comes for the player while heat is high. */
  callPolice(): void {
    // driven by the wanted level now (src/sim/wanted.ts -> PoliceForce orders)
  }
  dismissPolice(): void {
    // ditto: the officers walk back to their van when the pursuit ends
  }
  get policeComing(): boolean {
    return this.police.active;
  }

  // ---------------------------------------------------------------- crashes (src/drive/impacts.ts)

  /** (skicol) NPC downhill skiers: hits on the local player (takeHits) and remote players to avoid (remote / remoteN), for src/drive/impacts.ts */
  get skierCol(): Skiers {
    return this.skiers;
  }
  setXcPlayerCollision(collision: XcPlayerCollision): void {
    this.xcPlayers = collision;
  }
  get xcPlayerCollision(): XcPlayerCollision | null {
    return this.xcPlayers;
  }

  /** Everything a car / skier can hit: people, kids, reindeer (incl. moving skiers). Not vehicles. */
  hittables(out: Body[] = []): Body[] {
    out.length = 0;
    if (!this.enabled) return out;
    for (const b of this.ctx.bodies) if (b.r <= 1.2 && b.role !== "driver") out.push(b);
    this.skiers.moving(out);
    return out;
  }

  /** Launch a body (see Brawl.launch). */
  launch(b: Body, vx: number, vy: number, vz: number, downFor = 5): boolean {
    if (b.kind === "deer" && this.deer.owns(b)) {
      // (deer crash) reindeer use their own rigid-body crash physics (src/npc/deerTumble.ts)
      const hs = Math.hypot(vx, vz);
      if (hs < 0.05) return false;
      return !!this.deer.hit(b, { ux: vx / hs, uz: vz / hs, rel: hs, carMass: 300, hb: 0.7 }, b.x - vx / hs, b.z - vz / hs, this.time);
    }
    const ok = this.brawl.launch(this.ctx, b, vx, vy, vz, downFor);
    if (ok) this.onLaunched?.(b, Math.hypot(vx, vy, vz));
    return ok;
  }
  /** (deer crash) A vehicle strikes reindeer b (src/npc/reindeer.ts hit()); null if b isn't a standing reindeer. */
  deerHit(b: Body, h: DeerHit, fromX: number, fromZ: number): DeerHitResult | null {
    return this.deer.owns(b) ? this.deer.hit(b, h, fromX, fromZ, this.time) : null;
  }
  /** (hunt) a reindeer shot dead (src/player/hunting.ts): down for good; false if b isn't a live reindeer */
  deerKill(b: Body, fx: number, fz: number): boolean {
    return this.deer.owns(b) && this.deer.kill(b, fx, fz, this.time);
  }
  /** (ride) the reindeer herds, for mounting one (src/player/reindeerRide.ts) */
  get rideDeer(): Reindeer {
    return this.deer;
  }
  /** (deer crash) last reindeer crash trace / counters (tests) */
  get deerCrash(): Reindeer["crashStats"] {
    return this.deer.crashStats;
  }
  /** a body was sent flying (car / skier hit): src/fx/blood.ts splats */
  onLaunched: ((b: Body, speed: number) => void) | null = null;

  /** Low-speed shove (stagger). */
  bump(b: Body, vx: number, vz: number): void {
    this.brawl.bump(this.ctx, b, vx, vz);
  }

  /** Bystanders within `radius` of (x, z) flee; a couple of them shout one of `lines`. Returns how many reacted. */
  panic(x: number, z: number, radius: number, lines: readonly string[], except?: Body | null): number {
    let n = 0,
      said = 0;
    for (const b of this.ctx.bodies) {
      if (b === except || b.fight || b.r > 1.2 || b.role === "driver" || !b.role) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d > radius) continue;
      n++;
      if (b.kind === "bouncer" || b.kind === "patrol") {
        if (said < 3) {
          said++;
          this.ctx.say(
            b.kind === "patrol" ? (b.role === "police" ? "Poliisi! Nobody move!" : "Ski patrol! Nobody move!") : "Hey! HEY!",
            b.x,
            b.y + b.h + 0.3,
            b.z,
            true,
            b.role === "police" ? "Poliisi" : roleName(b.role),
          ); // (subtitles) who
        }
        continue;
      }
      if (this.rng.chance(d < radius * 0.5 ? 0.75 : 0.4)) this.brawl.scare(b, this.rng.range(3, 7));
      if (said < 2 && this.rng.chance(0.5)) {
        said++;
        this.ctx.say(this.rng.pick(lines), b.x, b.y + b.h + 0.3, b.z, true, b.role === "police" ? "Poliisi" : roleName(b.role)); // (subtitles) who
      }
    }
    return n;
  }

  /** (forest) Debug: a small animal / a scene in front of the player (src/npc/forestLife.ts). */
  forestSpawn(kind: AnimalKind, dist = 0): boolean {
    return !!this.forest.spawnAnimal(this.ctx, kind, true, dist);
  }
  forestScene(kind: SceneKind): boolean {
    return !!this.forest.startScene(this.ctx, kind, true);
  }

  /** (bear) Debug / scripted: a bear `dist` m in front of the player (src/npc/bear.ts). */
  spawnBear(dist = 30): import("./bear").Bear | null {
    return this.bears.spawnNear(this.ctx, dist);
  }

  /** (moose) Debug / scripted: a moose `dist` m in front of the player / about to cross a road near you (src/npc/moose.ts). */
  spawnMoose(dist = 30, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    return this.moose.spawnNear(this.ctx, dist, kind);
  }
  mooseCross(dist = 60, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    return this.moose.crossNear(this.ctx, dist, kind);
  }

  /** Make a line appear above a point (for sim/HUD use). */
  say(text: string, x: number, y: number, z: number): void {
    this.bubbles.say(text, new THREE.Vector3(x, y, z));
  }
  /** Impact feedback at a world point (no comic text any more: a powder puff for big hits; see burst()). */
  pow(text: string, x: number, y: number, z: number, big = true): void {
    this.burst(text, x, y, z, big);
  }

  /**
   * Gently push the player out of NPCs (walking/skiing only) and out of the police vans' and traffic snowmobiles'
   * boxes. Mutates p.x/p.z. collide() keeps the result out of buildings. Returns true if pushed. bodies = false
   * leaves the NPCs' bodies out (a seated player is not shoved off the seat by a passer-by; a vehicle still moves them).
   */
  pushPlayer(
    p: { x: number; z: number; mode: string; vx?: number; vz?: number },
    dt: number,
    collide?: (x: number, z: number) => { x: number; z: number },
    bodies = true,
  ): boolean {
    if (!this.enabled || (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "crashed")) return false;
    const R = 0.4;
    let pushed = false;
    if (!Number.isFinite(p.x + p.z)) return false;
    const x0 = p.x,
      z0 = p.z;
    for (const b of bodies ? this.ctx.bodies : NO_BODIES) {
      if (b.fight?.mode === "down") continue;
      if (!Number.isFinite(b.x + b.z + b.r)) continue; // a broken body must never poison the player
      let dx = p.x - b.x,
        dz = p.z - b.z;
      const min = R + b.r;
      let d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      if (d2 < 1e-8) {
        // dead centre (spawned / teleported onto someone): pick a stable direction instead of sticking
        dx = Math.sin(b.yaw) || 1e-3;
        dz = Math.cos(b.yaw);
        d2 = 1e-8;
      }
      const d = Math.sqrt(d2);
      const ix = dx / Math.max(d, 1e-4),
        iz = dz / Math.max(d, 1e-4);
      const il = Math.hypot(ix, iz) || 1;
      const nx = ix / il,
        nz = iz / il;
      const overlap = min - Math.min(d, min);
      // soft but firm: resolve most of the overlap within a few frames (bodies squeeze a little, never
      // swallow you), exponential so it doesn't depend on frame rate
      const k = Math.min(overlap, Math.max(0.01, overlap * (1 - Math.exp(-18 * dt))));
      p.x += nx * k;
      p.z += nz * k;
      // stop pushing into them: drop the velocity heading into the body (no walk-in / pop-out jitter);
      // skiers keep a little so a slow bump still shoves through a queue (sim/impacts handles real hits)
      if (p.vx !== undefined && p.vz !== undefined && Number.isFinite(p.vx + p.vz)) {
        const vn = p.vx * nx + p.vz * nz;
        if (vn < 0) {
          const f = p.mode === "ski" ? 0.7 : 1;
          p.vx -= nx * vn * f;
          p.vz -= nz * vn * f;
        }
      }
      pushed = true;
    }
    if (this.police.pushOut(p)) pushed = true; // (police) the poliisi vans are solid
    if (this.vehicles.pushOut(p)) pushed = true; // (sled) traffic snowmobiles are solid too (body box, not just the round body)
    if (pushed && collide) {
      const r = collide(p.x, p.z);
      p.x = r.x;
      p.z = r.z;
    }
    if (!Number.isFinite(p.x + p.z) || Math.abs(p.x - x0) + Math.abs(p.z - z0) > 5) {
      p.x = x0;
      p.z = z0;
      return false;
    }
    return pushed;
  }

  /** (busfix) the traffic module, for scripted vehicles (Vehicles.props: the events tour bus, src/events/bus.ts) */
  get traffic(): Vehicles {
    return this.vehicles;
  }

  /** (conga) the pedestrians (player conga lines: src/player/conga.ts) */
  get pedestrians(): Pedestrians {
    return this.peds;
  }

  stats(): NpcStats {
    return {
      pedestrians: this.peds.activeCount,
      doorCrowds: this.peds.standerCount,
      conga: this.peds.congaCount,
      sitters: this.peds.sit.count, // (npcsit)
      skiers: this.skiers.activeCount,
      liftQueue: this.skiers.queueCount,
      liftRiders: this.riders.drawn,
      vehicles: this.vehicles.activeCount,
      groomers: this.vehicles.groomerCount,
      reindeer: this.deer.activeCount,
      charactersDrawn: this.batch.drawn,
      fighting: this.brawl.active,
      budget: Math.round(this.budget * 100) / 100,
      updateMs: Math.round(this.lastMs * 100) / 100,
    };
  }
}

/** Street-lamp positions from the town's instanced lamp poles (tall, thin instanced mesh). */
function findLamps(scene: THREE.Scene): number[] {
  const out: number[] = [];
  const town = scene.getObjectByName("town");
  town?.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (!im.isInstancedMesh || im.count < 20) return;
    im.geometry.computeBoundingBox();
    const bb = im.geometry.boundingBox!;
    if (bb.max.y - bb.min.y < 5.5 || bb.max.x - bb.min.x > 1.5 || bb.min.y < -0.5) return;
    const a = im.instanceMatrix.array as Float32Array;
    for (let i = 0; i < im.count; i++) out.push(a[i * 16 + 12], a[i * 16 + 14]);
  });
  return out;
}
