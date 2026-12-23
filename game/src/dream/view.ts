import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { SimState } from "../sim";
import { CAUGHT_R, dreaming, watched, type Dream } from "../sim/dream";
import { subtitles } from "../ui/subtitles";
import { frozenBeast } from "../npc/beast/batch";
import { newBeastPose } from "../npc/beast/pose";
import { sceneOnly } from "../cutscene/film";

const FOG = new THREE.Color(0x2b2f38);
const FOG_NEAR = 2;
const FOG_FAR = 38;
const SIZE = 2.3;
const LIGHT_Y = 2.4;
const LIGHT_SIZE = 9;
const LINE_S = 8;

const OPEN = "Walk to the warm light. Something is following you.";
const LINES = [
  "Every door in Sirkka is locked but one.",
  "The lift queue goes on forever. Everyone in it is you.",
  "Your ski boots are full of glögi. Warm glögi.",
  "Somewhere a karaoke machine is calling your name.",
  "The snow is counting your steps. It has lost count.",
  "Your phone has 1% battery and 400 messages from a reindeer.",
];
const CLOSE = "It is right behind you.";
const AWAY = ["sky", "events", "kunta-queue"];
const WATCHED = "It stands still while you look at it.";

const CSS = `${sceneOnly("html.dreaming", ".tc,.snd-panel")}html.dreaming #app .ui .hud-prompt{visibility:visible!important}`;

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
  private away: THREE.Object3D[] = [];
  private wasShown: boolean[] = [];
  private on = false;
  private hudHidden = false;
  private prevBg: THREE.Scene["background"] = null;
  private prevRemotes = true;

  constructor(
    private o: Deps,
    private remotes: () => Hideable | null,
  ) {
    const pose = newBeastPose();
    pose.neck = -0.18;
    const body = frozenBeast("reindeer", pose, 0b0011);
    body.scale(SIZE, SIZE, SIZE);
    this.thing = new THREE.Mesh(body, new THREE.MeshLambertMaterial({ color: 0x050505 }));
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
    this.light = new THREE.Sprite(
      artMaterial("guidingLight", new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false })),
    );
    this.light.scale.setScalar(LIGHT_SIZE);
    this.light.name = "dream-light";
    this.light.renderOrder = 10;
    this.light.visible = false;
    o.scene.add(this.thing, this.light);
  }

  get active(): boolean {
    return this.on;
  }

  frame(s: SimState, playing: boolean, menuOpen: boolean): void {
    const d = playing && dreaming(s) ? s.blackout!.dream! : null;
    if (!d) {
      if (this.on) this.stop();
      return;
    }
    if (!this.on) this.start();
    this.hideHud(!menuOpen);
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
    this.quiet(true);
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
    this.quiet(false);
    this.thing.visible = this.light.visible = false;
    this.o.scene.background = this.prevBg;
    for (let i = 0; i < this.away.length; i++) this.away[i].visible = this.wasShown[i];
    const r = this.remotes();
    if (r) r.visible = this.prevRemotes;
  }

  private quiet(on: boolean): void {
    if (on && !document.getElementById("dream-css")) {
      const st = document.createElement("style");
      st.id = "dream-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.hideHud(on);
    subtitles.solo(on);
  }

  private hideHud(on: boolean): void {
    if (on === this.hudHidden) return;
    this.hudHidden = on;
    document.documentElement.classList.toggle("dreaming", on);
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
