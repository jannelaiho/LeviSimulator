/**
 * NPC system: village pedestrians, door crowds, skiers & snowboarders, lift riders and queues,
 * traffic and reindeer. Purely visual as far as the sim is concerned; the only feedback into the
 * game is a gentle push on the player (pushPlayer) and talking (talk / nearestTalkable).
 *
 * Usage (main.ts):
 *   const npcs = new NpcSystem(scene, world, overlayParent);
 *   each render frame:  npcs.update(dt, { x, y, z, yaw, mode, hour }, camera);
 */
import * as THREE from "three";
import type { World } from "../types";
import type { Body, Ctx } from "./common";
import { Pedestrians } from "./pedestrians";
import { Reindeer } from "./reindeer";
import { LiftRiders } from "./riders";
import { CharacterBatch } from "./rig";
import { Rng } from "./rng";
import { Skiers } from "./skiers";
import { ambientLine, Bubbles, lineFor, ROLE_LABEL, type Role } from "./talk";
import { Vehicles } from "./vehicles";

export type { Role } from "./talk";

export interface NpcPlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode: string;
  /** game hour 0-24 */
  hour: number;
}

export interface NpcStats {
  pedestrians: number;
  doorCrowds: number;
  skiers: number;
  liftQueue: number;
  liftRiders: number;
  vehicles: number;
  reindeer: number;
  charactersDrawn: number;
  updateMs: number;
}

const CAPACITY = 420;

export class NpcSystem {
  readonly root = new THREE.Group();
  readonly bubbles: Bubbles;
  private batch = new CharacterBatch(CAPACITY, "npc-people");
  private peds: Pedestrians;
  private skiers: Skiers;
  private riders: LiftRiders;
  private vehicles: Vehicles;
  private deer: Reindeer;
  private rng = new Rng(4242);
  private ctx: Ctx;
  private frustum = new THREE.Frustum();
  private pm = new THREE.Matrix4();
  private time = 0;
  private lastMs = 0;
  enabled = true;

  constructor(scene: THREE.Scene, private world: World, overlayParent: HTMLElement, seed = 1) {
    this.root.name = "npcs";
    this.peds = new Pedestrians(world, seed * 101);
    this.skiers = new Skiers(world, seed * 202);
    this.riders = new LiftRiders(scene, world, seed * 303);
    this.vehicles = new Vehicles(world, seed * 404);
    this.deer = new Reindeer(world, seed * 505);
    this.root.add(this.batch.group, this.vehicles.group, this.deer.group);
    scene.add(this.root);
    this.bubbles = new Bubbles(overlayParent);
    this.ctx = {
      world, rng: this.rng, batch: this.batch, time: 0, dt: 0, hour: 12, px: 0, py: 0, pz: 0, pyaw: 0, pmode: "walk",
      cam: new THREE.Vector3(), frustum: this.frustum, bodies: [], obstacles: [],
    };
    const v = new THREE.Vector3();
    this.peds.onAmbient = (x, y, z, role) => {
      if (role === "reindeer") return;
      this.bubbles.say(ambientLine(this.rng), v.set(x, y + 0.2, z), { small: true, seconds: 2.2 });
    };
    this.vehicles.onHonk = (x, y, z, text) => this.bubbles.say(text, v.set(x, y, z), { small: true, seconds: 2.5 });
  }

  /** Call once per render frame, after the camera has been placed. */
  update(dt: number, player: NpcPlayer, camera: THREE.Camera): void {
    this.root.visible = this.enabled;
    if (!this.enabled) {
      this.bubbles.clear();
      return;
    }
    const t0 = performance.now();
    this.time += dt;
    const c = this.ctx;
    c.time = this.time;
    c.dt = Math.min(dt, 0.1);
    c.hour = player.hour;
    c.px = player.x;
    c.py = player.y;
    c.pz = player.z;
    c.pyaw = player.yaw;
    c.pmode = player.mode;
    camera.updateMatrixWorld();
    c.cam.setFromMatrixPosition(camera.matrixWorld);
    this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pm);
    c.bodies.length = 0;
    c.obstacles.length = 0;
    // night glow so the crowd stays readable in the polar night
    const h = ((player.hour % 24) + 24) % 24;
    const dark = Math.min(1, Math.max(0, Math.abs(h - 12) / 2.5 - 0.3));
    this.batch.glow.value = 0.05 + 0.22 * dark;

    this.batch.begin();
    this.peds.update(c);
    this.skiers.update(c);
    this.peds.render(c); // pushes pedestrian obstacles for traffic
    this.skiers.render(c);
    this.riders.render(c);
    this.deer.update(c);
    this.deer.render(c);
    this.vehicles.update(c);
    this.vehicles.render(c);
    this.batch.end();
    this.bubbles.update(dt, camera, innerWidth, innerHeight);
    this.lastMs = performance.now() - t0;
  }

  /** Nearest NPC the player could talk to (in front of / very close to the player). */
  nearestTalkable(x: number, z: number, yaw: number, maxDist = 2.6): { body: Body; role: Role; label: string } | null {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best: Body | null = null, bd = Infinity;
    for (const b of this.ctx.bodies) {
      if (!b.role || b.role === "driver") continue;
      const dx = b.x - x, dz = b.z - z;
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

  /** Talk to the nearest NPC: shows a speech bubble and returns the line (null if nobody is near). */
  talk(x: number, z: number, yaw: number): string | null {
    const n = this.nearestTalkable(x, z, yaw);
    if (!n) return null;
    const line = lineFor(n.role, this.rng);
    n.body.onTalk?.(x, z);
    const b = n.body;
    const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
    this.bubbles.say(line, pos, {
      who: n.label,
      follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z),
    });
    return line;
  }

  /** Make a line appear above a point (for future sim/HUD use). */
  say(text: string, x: number, y: number, z: number): void {
    this.bubbles.say(text, new THREE.Vector3(x, y, z));
  }

  /**
   * Gently push the player out of NPCs (walking/skiing only). Mutates p.x/p.z.
   * collide() keeps the result out of buildings. Returns true if pushed.
   */
  pushPlayer(p: { x: number; z: number; mode: string }, dt: number, collide?: (x: number, z: number) => { x: number; z: number }): boolean {
    if (!this.enabled || (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "crashed")) return false;
    const R = 0.4;
    let pushed = false;
    for (const b of this.ctx.bodies) {
      const dx = p.x - b.x, dz = p.z - b.z;
      const min = R + b.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-8) continue;
      const d = Math.sqrt(d2);
      const overlap = min - d;
      const k = Math.min(overlap, Math.max(0.02, overlap * 10 * dt));
      p.x += (dx / d) * k;
      p.z += (dz / d) * k;
      pushed = true;
    }
    if (pushed && collide) {
      const r = collide(p.x, p.z);
      p.x = r.x;
      p.z = r.z;
    }
    return pushed;
  }

  stats(): NpcStats {
    return {
      pedestrians: this.peds.activeCount,
      doorCrowds: this.peds.standerCount,
      skiers: this.skiers.activeCount,
      liftQueue: this.skiers.queueCount,
      liftRiders: this.riders.drawn,
      vehicles: this.vehicles.activeCount,
      reindeer: this.deer.activeCount,
      charactersDrawn: this.batch.drawn,
      updateMs: Math.round(this.lastMs * 100) / 100,
    };
  }
}
