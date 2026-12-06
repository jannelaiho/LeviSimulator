/**
 * Draws the interaction marks: one instanced quad batch with one material, each mark a small pale diamond in a
 * thin ring, the kind glyph swapped in when close. Billboarded in the vertex shader, depth-tested so walls hide
 * them, kept a near-constant size on screen. It does not choose what to mark (select.ts does).
 */
import * as THREE from "three";
import type { InteractionKind } from "./points";

/** atlas cells: 0 is the plain mark, then one per kind */
const CELL_OF: Record<InteractionKind, number> = { buy: 1, cash: 2, ticket: 3, lift: 4, game: 5, info: 6, door: 7, fire: 8 };
const CELLS = 9;
const PX = 64;
/** the quad's height on screen in CSS pixels: this share of the viewport height, within the bounds (the ring is 2/3 of it) */
const SCREEN_SHARE = 0.034;
const PX_MIN = 20;
const PX_MAX = 30;

export const cellOf = (k: InteractionKind): number => CELL_OF[k];

function drawAtlas(): HTMLCanvasElement {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string, fb: string) => css.getPropertyValue(n).trim() || fb;
  const ring = v("--sign", "#ffc400");
  const paper = v("--paper", "#f4f1e8");
  const c = document.createElement("canvas");
  c.width = PX * CELLS;
  c.height = PX;
  const g = c.getContext("2d")!;
  for (let k = 0; k < CELLS; k++) {
    g.save();
    g.translate(k * PX + PX / 2, PX / 2);
    // a faint dark rim under the ring keeps it readable against bright snow; no fill, so it never reads as a badge
    g.lineWidth = 6;
    g.strokeStyle = "rgba(14,18,24,0.28)";
    g.beginPath();
    g.arc(0, 0, 21, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 2.6;
    g.strokeStyle = ring;
    g.globalAlpha = 0.85;
    g.beginPath();
    g.arc(0, 0, 21, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = paper;
    g.strokeStyle = paper;
    g.lineWidth = 2.6;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.shadowColor = "rgba(14,18,24,0.45)";
    g.shadowBlur = 3;
    glyph(g, k);
    g.restore();
  }
  return c;
}

/** the centre of a cell: a diamond, or the kind's glyph (about 22 px across) */
function glyph(g: CanvasRenderingContext2D, k: number): void {
  const path = (pts: number[], close = true) => {
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    if (close) g.closePath();
  };
  switch (k) {
    case 0:
      path([0, -8, 8, 0, 0, 8, -8, 0]);
      g.fill();
      break;
    case 1: // buy: a carrier bag
      path([-8, -3, 8, -3, 7, 10, -7, 10]);
      g.fill();
      g.beginPath();
      g.arc(0, -3, 4.5, Math.PI, 0);
      g.stroke();
      break;
    case 2: // cash
    case 3: // ticket: a stub with a notch
      if (k === 2) {
        // a euro sign drawn as strokes: a font's € turns to a smudge at this size
        g.beginPath();
        g.arc(2, 0, 9, Math.PI * 0.28, Math.PI * 1.72);
        g.stroke();
        path([-10, -2.5, 3, -2.5], false);
        g.stroke();
        path([-10, 2.5, 2, 2.5], false);
        g.stroke();
      } else {
        path([-11, -6, 11, -6, 11, -2, 9, 0, 11, 2, 11, 6, -11, 6, -11, 2, -9, 0, -11, -2]);
        g.fill();
      }
      break;
    case 4: // lift: a chair on the cable
      path([-11, -9, 11, -9], false);
      g.stroke();
      path([0, -9, 0, 3, -7, 3, -7, -3], false);
      g.stroke();
      path([-7, 3, 6, 3], false);
      g.stroke();
      break;
    case 5: // game: a target
      g.beginPath();
      g.arc(0, 0, 9, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, 3.5, 0, Math.PI * 2);
      g.fill();
      break;
    case 6: // info
      g.font = "700 24px Georgia, serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("i", 0, 1);
      break;
    case 7: // door
      g.beginPath();
      g.moveTo(-6, 10);
      g.lineTo(-6, -4);
      g.arc(0, -4, 6, Math.PI, 0);
      g.lineTo(6, 10);
      g.stroke();
      break;
    case 8: // fire: a flame
      g.beginPath();
      g.moveTo(0, -11);
      g.bezierCurveTo(7, -3, 8, 3, 0, 10);
      g.bezierCurveTo(-8, 3, -7, -3, 0, -11);
      g.fill();
      break;
  }
}

export class MarkView {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private data: Float32Array;
  private posAttr: THREE.InstancedBufferAttribute;
  private dataAttr: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial;
  private tex: THREE.CanvasTexture;
  private n = 0;
  /** quad size in metres per metre of camera distance (setScreen) */
  private metresPerM = 0.04;

  constructor(private slots: number) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute("position", quad.getAttribute("position"));
    this.pos = new Float32Array(slots * 3);
    this.data = new Float32Array(slots * 4);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.dataAttr = new THREE.InstancedBufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("iPos", this.posAttr);
    this.geo.setAttribute("iData", this.dataAttr);
    this.geo.instanceCount = 0;
    this.tex = new THREE.CanvasTexture(drawAtlas());
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 1;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.tex } },
      vertexShader: `
        attribute vec3 iPos;
        attribute vec4 iData; // size, alpha, cell, glyph mix
        varying vec2 vUv0;
        varying vec2 vUv1;
        varying float vA;
        varying float vMix;
        void main() {
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          mv.xy += position.xy * iData.x;
          gl_Position = projectionMatrix * mv;
          vec2 uv = position.xy + 0.5;
          vUv0 = vec2(uv.x / ${CELLS}.0, uv.y);
          vUv1 = vec2((uv.x + iData.z) / ${CELLS}.0, uv.y);
          vA = iData.y;
          vMix = iData.w;
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv0;
        varying vec2 vUv1;
        varying float vA;
        varying float vMix;
        void main() {
          vec4 c = mix(texture2D(map, vUv0), texture2D(map, vUv1), vMix);
          if (c.a * vA < 0.004) discard;
          gl_FragColor = vec4(c.rgb, c.a * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = "interaction-marks";
    this.mesh.frustumCulled = false;
    // after the scene's other transparent things, before the quest marks (49)
    this.mesh.renderOrder = 48;
    this.mesh.visible = false;
  }

  begin(): void {
    this.n = 0;
  }

  /**
   * World metres per CSS pixel at one metre from a camera with this vertical field of view (degrees) on a viewport
   * this tall: the marks keep about the same size on screen at any distance and on any screen.
   */
  setScreen(fovDeg: number, heightPx: number): void {
    const px = Math.min(PX_MAX, Math.max(PX_MIN, heightPx * SCREEN_SHARE));
    this.metresPerM = (2 * Math.tan((fovDeg * Math.PI) / 360) * px) / Math.max(1, heightPx);
  }

  /** one mark at (x, y, z), `camDist` metres from the camera */
  add(x: number, y: number, z: number, camDist: number, alpha: number, cell: number, glyph: number): void {
    if (this.n >= this.slots || alpha < 0.01) return;
    const i = this.n++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.data[i * 4] = camDist * this.metresPerM;
    this.data[i * 4 + 1] = alpha;
    this.data[i * 4 + 2] = cell;
    this.data[i * 4 + 3] = glyph;
  }

  end(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) {
      this.posAttr.needsUpdate = true;
      this.dataAttr.needsUpdate = true;
    }
  }

  get count(): number {
    return this.n;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
