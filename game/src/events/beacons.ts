/**
 * In-world beacons: a soft additive light pillar + floating emoji icon above an event / ping /
 * hotspot, visible from far away (icon scales with distance). Fixed pool, no lights.
 */
import * as THREE from "three";
import { MARK, fadeBand, markerCtx, markerMode } from "../ui/markers"; // (markers)

const POOL = 8;
const COLORS = { event: new THREE.Color("#ffc23a"), ping: new THREE.Color("#3fd8ff"), hotspot: new THREE.Color("#ff5ad8"), quest: new THREE.Color("#7dff6a") };
export type BeaconKind = keyof typeof COLORS;

const iconCache = new Map<string, THREE.Texture>();
function iconTex(icon: string): THREE.Texture {
  let t = iconCache.get(icon);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  // understated (minimal HUD): thin ring in the plate colours, smaller glyph
  g.fillStyle = "rgba(17,22,28,0.55)";
  g.beginPath();
  g.arc(64, 64, 50, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(244,241,232,0.7)";
  g.lineWidth = 3;
  g.stroke();
  g.font = "60px system-ui, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(icon, 64, 70);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  iconCache.set(icon, t);
  return t;
}

/** (markers) a beacon asked for this frame */
interface Req {
  x: number;
  y: number;
  z: number;
  icon: string;
  kind: BeaconKind;
  strong: boolean;
  d: number;
  d3: number;
}

interface Slot {
  beam: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  icon: THREE.Sprite;
  imat: THREE.SpriteMaterial;
}

export class Beacons {
  readonly group = new THREE.Group();
  private slots: Slot[] = [];
  private n = 0;
  private reqs: Req[] = []; // (markers)
  private time = 0;
  constructor() {
    this.group.name = "event-beacons";
    const geo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0);
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 1 }, uT: { value: 0 } },
        vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
          void main() { vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 uCol; uniform float uA, uT; varying float vY; varying vec3 vN; varying vec3 vV;
          void main() {
            float rim = pow(1.0 - abs(dot(vN, vV)), 1.5);
            float core = 1.0 - rim;
            float fade = (1.0 - vY) * smoothstep(0.0, 0.03, vY);
            float wave = 0.75 + 0.25 * sin(vY * 40.0 - uT * 3.0);
            gl_FragColor = vec4(uCol * core * fade * wave * uA, 1.0);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      });
      const beam = new THREE.Mesh(geo, mat);
      beam.frustumCulled = false;
      beam.renderOrder = 26;
      const imat = new THREE.SpriteMaterial({ map: iconTex("⭐"), depthTest: false, depthWrite: false, transparent: true, fog: false });
      const icon = new THREE.Sprite(imat);
      icon.renderOrder = 50;
      this.group.add(beam, icon);
      this.slots.push({ beam, mat, icon, imat });
    }
    this.end();
  }
  begin(dt: number): void {
    this.n = 0;
    this.time += dt;
  }
  /** Beacon at ground point (x, y, z). (markers) Buffered: end() keeps only the relevant ones (src/ui/markers.ts). */
  add(x: number, y: number, z: number, icon: string, kind: BeaconKind, cam: THREE.Vector3, strong: boolean): void {
    if (this.reqs.length >= 32) return;
    this.reqs.push({ x, y, z, icon, kind, strong, d: Math.hypot(x - cam.x, z - cam.z), d3: Math.hypot(x - cam.x, y - cam.y, z - cam.z) });
  }
  /** (markers) the old, always-on drawing; "all" mode only */
  private place(x: number, y: number, z: number, icon: string, kind: BeaconKind, strong: boolean, d: number): void {
    if (this.n >= POOL) return;
    const s = this.slots[this.n++];
    s.imat.depthTest = false;
    const near = THREE.MathUtils.smoothstep(d, 25, 90); // fade out when you are there
    const H = 220;
    s.beam.visible = near > 0.01;
    s.beam.position.set(x, y, z);
    s.beam.scale.set(1.2 + d * 0.004, H, 1.2 + d * 0.004);
    s.mat.uniforms.uCol.value.copy(COLORS[kind]);
    s.mat.uniforms.uA.value = near * (strong ? 0.9 : 0.45);
    s.mat.uniforms.uT.value = this.time;
    s.icon.visible = d < 2500;
    const sc = Math.max(1.4, d * 0.018) * (strong ? 1 : 0.8); // small: about half the old on-screen size
    s.icon.scale.set(sc, sc, 1);
    s.icon.position.set(x, y + Math.min(H * 0.6, 6 + d * 0.05), z);
    const tex = iconTex(icon);
    if (s.imat.map !== tex) {
      s.imat.map = tex;
      s.imat.needsUpdate = true;
    }
    s.imat.opacity = strong ? 1 : 0.75;
  }
  /**
   * (markers) Draw the buffered beacons. track = the one tracked target (the edge arrow's), key "race" = slalom /
   * derby / big air gameplay pillars, which show even with markers off. Nearby mode: pillars only within ~600 m
   * (tracked ~800 m), at most MARK.maxBeams; floating icons only within ~115 m and depth-tested (not through hills).
   */
  end(track: { x: number; z: number; key: string } | null = null): void {
    const reqs = this.reqs;
    this.reqs = [];
    const mode = markerMode();
    if (markerCtx.hide) reqs.length = 0;
    if (mode === "all") for (const r of reqs) this.place(r.x, r.y, r.z, r.icon, r.kind, r.strong, r.d);
    else {
      const keep: { r: Req; beam: number; icon: number; tracked: boolean }[] = [];
      for (const r of reqs) {
        const tracked = !!track && Math.abs(r.x - track.x) < 2 && Math.abs(r.z - track.z) < 2;
        if (mode === "off" && !(tracked && track!.key === "race")) continue;
        const beam = tracked
          ? fadeBand(r.d3, MARK.trackNear, MARK.trackFar)
          : r.strong
            ? fadeBand(r.d3, MARK.beamNear, MARK.beamFar)
            : fadeBand(r.d3, MARK.soonNear, MARK.soonFar);
        const icon = fadeBand(r.d3, MARK.iconNear, MARK.iconFar);
        if (beam > 0.01 || icon > 0.01) keep.push({ r, beam, icon, tracked });
      }
      keep.sort((a, b) => (a.tracked !== b.tracked ? (a.tracked ? -1 : 1) : a.r.d3 - b.r.d3));
      for (const k of keep.slice(0, MARK.maxBeams)) {
        const r = k.r;
        const s = this.slots[this.n++];
        const near = THREE.MathUtils.smoothstep(r.d, 25, 90); // fade out when you are there
        const H = 220;
        s.beam.visible = near * k.beam > 0.01;
        s.beam.position.set(r.x, r.y, r.z);
        s.beam.scale.set(1.2 + r.d * 0.004, H, 1.2 + r.d * 0.004);
        s.mat.uniforms.uCol.value.copy(COLORS[r.kind]);
        s.mat.uniforms.uA.value = near * k.beam * (r.strong ? 0.75 : 0.35);
        s.mat.uniforms.uT.value = this.time;
        s.icon.visible = k.icon > 0.01;
        const sc = Math.max(1.2, r.d * 0.016) * (r.strong ? 1 : 0.8);
        s.icon.scale.set(sc, sc, 1);
        s.icon.position.set(r.x, r.y + 6 + r.d * 0.04, r.z);
        const tex = iconTex(r.icon);
        if (s.imat.map !== tex) {
          s.imat.map = tex;
          s.imat.needsUpdate = true;
        }
        s.imat.depthTest = true; // never through terrain / buildings
        s.imat.opacity = k.icon * (r.strong ? 0.9 : 0.65);
      }
    }
    for (let i = this.n; i < POOL; i++) {
      this.slots[i].beam.visible = false;
      this.slots[i].icon.visible = false;
    }
  }
}
