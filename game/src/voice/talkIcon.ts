/**
 * The speaking mark over another player's name tag: a speaker glyph on a sign-yellow disc, shown while that
 * player's voice is reaching us, its sound arcs stepping with the voice. It is a child of the tag sprite, so it
 * moves, fades and hides with the tag; its own size has a floor on screen so it still reads when the tag is small.
 * It does not read audio: the voice system hands it one level per player per frame (0 for anyone not heard).
 */
import * as THREE from "three";
import type { RemotePlayer } from "../net/remotes";
import { newSpeakState, SPEAK_LEVEL, type SpeakState, speakStep } from "./speaking";

const ICON_PX = 96;
/** the disc fills the icon: its diameter as a share of the icon (2 px margin each side) */
const DISC_OF_ICON = 92 / ICON_PX;
/** the tag's canvas is 64 px tall; its plate spans 10..54 of it (net/remotes.ts and interiors/index.ts makeTag) */
const TAG_PLATE_OF_TAG = 44 / 64;
const TAG_TOP_OF_TAG = 54 / 64;
/** the disc is this many times the height of the tag's plate ... */
const DISC_OF_PLATE = 2;
/** ... but never smaller or larger than this share of the screen height */
const DISC_MIN_OF_SCREEN = 0.05;
const DISC_MAX_OF_SCREEN = 0.085;
/** gap between the tag's plate and the disc, in disc heights */
const GAP_OF_DISC = 0.12;
/** fade rates (per second): in quickly, out a little slower */
const FADE_IN = 14;
const FADE_OUT = 7;
/** how often players who left the room are cleared out (ms) */
const SWEEP_MS = 1000;
/** the game's sign yellow and ink (src/ui/style.css --sign, --ink) */
const SIGN = "#ffc400";
const INK = "#11161c";

interface Mark {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  speak: SpeakState;
  fade: number;
}

export interface TalkIconOptions {
  remotes: ReadonlyMap<number, RemotePlayer>;
  camera: THREE.PerspectiveCamera;
  /** level heard from this player this frame (RMS 0..1), 0 when not heard */
  level: (id: number) => number;
  /** this player's name tag in the interior we are in, if they are drawn there */
  interiorTag: (id: number) => THREE.Sprite | null;
}

/** the icon with 1, 2 or 3 sound arcs lit (the others drawn faint, so the shape does not jump) */
function drawIcon(arcs: number): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = ICON_PX;
  cv.height = ICON_PX;
  const g = cv.getContext("2d");
  if (g) {
    const c = ICON_PX / 2;
    // a dark rim keeps the disc apart from bright snow; the yellow keeps it apart from dusk and dark walls
    g.fillStyle = INK;
    g.beginPath();
    g.arc(c, c, 46, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = SIGN;
    g.beginPath();
    g.arc(c, c, 42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK;
    g.beginPath();
    g.moveTo(21, 40);
    g.lineTo(30, 40);
    g.lineTo(42, 29);
    g.lineTo(42, 67);
    g.lineTo(30, 56);
    g.lineTo(21, 56);
    g.closePath();
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      g.globalAlpha = i < arcs ? 1 : 0.22;
      g.beginPath();
      g.arc(44, c, 9 + i * 8, -0.78, 0.78);
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _tag = new THREE.Vector3();
const _cam = new THREE.Vector3();

export class TalkIcons {
  /** index = arcs lit - 1 */
  private readonly tex: THREE.CanvasTexture[];
  private readonly marks = new Map<number, Mark>();
  private now = 0;
  private dt = 0;
  private lastT = -1;
  private sweptT = 0;
  /** world height of the whole screen at 1 m from the camera, this frame */
  private screenPerM = 1;

  constructor(private readonly o: TalkIconOptions) {
    this.tex = [drawIcon(1), drawIcon(2), drawIcon(3)];
  }

  /** once per frame (now = performance.now()) */
  update(now: number): void {
    this.dt = this.lastT < 0 ? 0 : Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    this.now = now;
    const cam = this.o.camera;
    this.screenPerM = (2 * Math.tan((cam.fov * Math.PI) / 360)) / cam.zoom;
    _cam.setFromMatrixPosition(cam.matrixWorld);
    this.o.remotes.forEach(this.each);
    if (now - this.sweptT > SWEEP_MS) {
      this.sweptT = now;
      this.marks.forEach(this.sweep);
    }
  }

  /** the mark's state for one player (tests) */
  state(id: number): { speaking: boolean; shown: boolean; opacity: number; onTag: boolean; arcs: number; px: number } {
    const m = this.marks.get(id);
    const tag = m?.sprite.parent;
    // the disc's height on screen in CSS pixels, from its world height and distance
    let px = 0;
    if (m && tag) {
      _tag.setFromMatrixPosition(tag.matrixWorld);
      const d = Math.max(0.1, _tag.distanceTo(_cam));
      px = ((tag.scale.y * m.sprite.scale.y * DISC_OF_ICON) / (d * this.screenPerM)) * innerHeight;
    }
    return {
      speaking: !!m?.speak.on,
      shown: !!m && m.sprite.visible && !!tag?.visible,
      opacity: m?.mat.opacity ?? 0,
      onTag: !!tag && (tag === this.o.remotes.get(id)?.tagSprite || tag === this.o.interiorTag(id)),
      arcs: m?.speak.arcs ?? 0,
      px,
    };
  }

  /** the icon sprite for one player, if it was ever made (look scripts) */
  sprite(id: number): THREE.Sprite | null {
    return this.marks.get(id)?.sprite ?? null;
  }

  private readonly each = (r: RemotePlayer, id: number): void => {
    const level = this.o.level(id);
    let m = this.marks.get(id);
    if (!m) {
      // nothing is built for a player until they are first heard
      if (level <= SPEAK_LEVEL) return;
      m = this.make();
      this.marks.set(id, m);
    }
    const on = speakStep(m.speak, level, this.now);
    const rate = on ? FADE_IN : FADE_OUT;
    m.fade += ((on ? 1 : 0) - m.fade) * Math.min(1, this.dt * rate);
    if (!on && m.fade < 0.02) m.fade = 0;
    const tag = r.visible ? r.tagSprite : this.o.interiorTag(id);
    if (!tag || m.fade === 0) {
      m.sprite.visible = false;
      return;
    }
    if (m.sprite.parent !== tag) tag.add(m.sprite);
    const map = this.tex[m.speak.arcs - 1];
    if (m.mat.map !== map) m.mat.map = map;
    // size in world metres: twice the tag's plate, held between a floor and a ceiling on screen
    _tag.setFromMatrixPosition(tag.matrixWorld);
    const screenH = Math.max(0.1, _tag.distanceTo(_cam)) * this.screenPerM;
    const tagH = tag.scale.y;
    const disc = Math.min(DISC_MAX_OF_SCREEN * screenH, Math.max(DISC_MIN_OF_SCREEN * screenH, DISC_OF_PLATE * TAG_PLATE_OF_TAG * tagH));
    const icon = disc / DISC_OF_ICON;
    // the parent's scale (the tag's, 4 h by h) multiplies in: divide it out
    m.sprite.scale.set(icon / tag.scale.x, icon / tagH, 1);
    // a negative anchor lifts the icon in screen space above the tag's plate, however the camera is tilted
    m.sprite.center.set(0.5, -(TAG_TOP_OF_TAG * tagH + GAP_OF_DISC * disc - (icon - disc) / 2) / icon);
    m.sprite.visible = true;
    m.mat.opacity = m.fade * (tag.material as THREE.SpriteMaterial).opacity;
  };

  private readonly sweep = (m: Mark, id: number): void => {
    if (this.o.remotes.has(id)) return;
    m.sprite.removeFromParent();
    m.mat.dispose();
    this.marks.delete(id);
  };

  private make(): Mark {
    const mat = new THREE.SpriteMaterial({ map: this.tex[0], transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
    const sprite = new THREE.Sprite(mat);
    sprite.name = "talk-icon";
    sprite.renderOrder = 1000;
    sprite.visible = false;
    return { sprite, mat, speak: newSpeakState(), fade: 0 };
  }

  dispose(): void {
    this.marks.forEach((m) => {
      m.sprite.removeFromParent();
      m.mat.dispose();
    });
    this.marks.clear();
    for (const t of this.tex) t.dispose();
  }
}
