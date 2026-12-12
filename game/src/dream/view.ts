/**
 * How the blackout dream (src/sim/dream.ts) looks: the village swallowed by dark fog with nobody in it, one warm light
 * glowing through fog and walls at a door, and a huge dark reindeer standing in the fog behind the player. It moves only while
 * the player has their back to it. The colour grade and the fade are in player/effects.ts; the muffled sound and the
 * heartbeat come from the audio's blackout handling. Lines go on the prompt line; nothing new on the HUD.
 *
 * Cost, only while dreaming: one merged reindeer mesh (one draw call, about 1.5k triangles) and one glow sprite
 * (one draw call, a 64 px texture). No light is added, so no material recompiles.
 */
import * as THREE from "three";
import type { SimState } from "../sim";
import { CAUGHT_R, dreaming, watched, type Dream } from "../sim/dream";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { reindeerGeometries } from "../npc/reindeer";

/** night fog lit from below by street lamps: grey enough for the black thing to stand out against */
const FOG = new THREE.Color(0x2b2f38);
const FOG_NEAR = 2;
const FOG_FAR = 38;
/** the thing is this many times a reindeer's size */
const SIZE = 2.3;
/** metres: the light's height above the ground at the door, and its sprite's size */
const LIGHT_Y = 2.4;
const LIGHT_SIZE = 9;
/** seconds each line stays on the prompt line */
const LINE_S = 8;

const OPEN = "Find the warm light. It moves only when your back is turned.";
const LINES = [
  "Every window in Sirkka is dark but one.",
  "The lift queue goes on forever. Everyone in it is you.",
  "Your ski boots are full of glögi. Warm glögi.",
  "Somewhere a karaoke machine is calling your name.",
  "The snow is counting your steps. It has lost count.",
  "Your phone has 1 % battery and 400 messages from a reindeer.",
];
const CLOSE = "It is right behind you.";
/** scene groups put away during the dream, by name */
const AWAY = ["sky", "events"];
const WATCHED = "It stands still while you look at it.";

interface Deps {
  scene: THREE.Scene;
  heightAt(x: number, z: number): number;
}

export interface Hideable {
  visible: boolean;
}

export class DreamView {
  private thing: THREE.Mesh;
  private light: THREE.Sprite;
  /** drawn past the fog (the sky dome, stars, the happenings' aurora, fireworks and crowds), so put away while dreaming */
  private away: THREE.Object3D[] = [];
  private wasShown: boolean[] = [];
  private on = false;
  private prevBg: THREE.Scene["background"] = null;
  private prevRemotes = true;

  constructor(
    private o: Deps,
    private remotes: () => Hideable | null,
  ) {
    const g = reindeerGeometries();
    const parts: THREE.BufferGeometry[] = [g.body, g.head.clone().rotateX(-0.25).translate(0, 1.12, -0.55)];
    for (let k = 0; k < 4; k++) parts.push(g.leg.clone().translate((k % 2 ? 1 : -1) * 0.17, 0.82, k < 2 ? -0.45 : 0.5));
    const merged = mergeGeometries(parts, false)!;
    merged.deleteAttribute("color");
    for (const p of parts) p.dispose();
    g.leg.dispose();
    merged.scale(SIZE, SIZE, SIZE);
    this.thing = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: 0x050505 }));
    this.thing.name = "dream-thing";
    this.thing.visible = false;

    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d")!;
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,220,160,1)");
    grad.addColorStop(0.35, "rgba(255,170,90,0.6)");
    grad.addColorStop(1, "rgba(255,140,60,0)");
    x.fillStyle = grad;
    x.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.light = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
    this.light.scale.setScalar(LIGHT_SIZE);
    this.light.name = "dream-light";
    this.light.renderOrder = 10;
    this.light.visible = false;
    o.scene.add(this.thing, this.light);
  }

  get active(): boolean {
    return this.on;
  }

  /** After the sky has set this frame's fog: start, keep up or end the dream's look. */
  frame(s: SimState): void {
    const d = dreaming(s) ? s.blackout!.dream! : null;
    if (!d) {
      if (this.on) this.stop();
      return;
    }
    if (!this.on) this.start();
    const fog = this.o.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(FOG);
      fog.near = FOG_NEAR;
      fog.far = FOG_FAR;
    }
    const p = s.player;
    this.light.position.set(d.lx, this.o.heightAt(d.lx, d.lz) + LIGHT_Y, d.lz);
    // seen through walls and fog, and never shrinking to a dot, so it can always be walked towards
    this.light.scale.setScalar(LIGHT_SIZE + 0.12 * Math.hypot(p.x - d.lx, p.z - d.lz));
    this.thing.position.set(d.rx, this.o.heightAt(d.rx, d.rz), d.rz);
    this.thing.rotation.y = Math.atan2(-(p.x - d.rx), -(p.z - d.rz));
  }

  /** Nobody else in the dream: NPCs are drawn again by their own update next frame. */
  hideCrowd(root: Hideable): void {
    if (this.on) root.visible = false;
  }

  prompt(s: SimState): string | null {
    if (!dreaming(s)) return null;
    const d: Dream = s.blackout!.dream!;
    const p = s.player;
    const gap = Math.hypot(p.x - d.rx, p.z - d.rz);
    if (gap < CAUGHT_R * 4) return CLOSE;
    if (d.t < LINE_S) return OPEN;
    if (watched(s, d) && gap < FOG_FAR) return WATCHED;
    return LINES[Math.floor(d.t / LINE_S - 1) % LINES.length];
  }

  private start(): void {
    this.on = true;
    this.thing.visible = this.light.visible = true;
    this.prevBg = this.o.scene.background;
    this.o.scene.background = FOG;
    // looked up here, not at mount: the happenings' group is built after this feature mounts
    this.away.length = 0;
    for (const n of AWAY) {
      const o = this.o.scene.getObjectByName(n);
      if (o) this.away.push(o);
    }
    for (let i = 0; i < this.away.length; i++) {
      this.wasShown[i] = this.away[i].visible;
      this.away[i].visible = false;
    }
    const r = this.remotes();
    if (r) {
      this.prevRemotes = r.visible;
      r.visible = false;
    }
  }

  private stop(): void {
    this.on = false;
    this.thing.visible = this.light.visible = false;
    this.o.scene.background = this.prevBg;
    for (let i = 0; i < this.away.length; i++) this.away[i].visible = this.wasShown[i];
    const r = this.remotes();
    if (r) r.visible = this.prevRemotes;
  }

  dispose = (): void => {
    if (this.on) this.stop();
    this.o.scene.remove(this.thing, this.light);
    this.thing.geometry.dispose();
    (this.thing.material as THREE.Material).dispose();
    this.light.material.map?.dispose();
    this.light.material.dispose();
  };
}
