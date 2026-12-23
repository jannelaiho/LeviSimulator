import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { MARK, fadeBand, markerCtx, markerMode } from "../ui/markers";

const POOL = 8;
const BEAM_FROM = 12;
const BEAM_FULL = 70;
const COLORS = { event: new THREE.Color("#ffc23a"), ping: new THREE.Color("#3fd8ff"), hotspot: new THREE.Color("#ff5ad8"), quest: new THREE.Color("#7dff6a") };
export type BeaconKind = keyof typeof COLORS;

const iconCache = new Map<string, THREE.Texture>();
function iconTex(icon: string): THREE.Texture {
  let t = iconCache.get(icon);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(35,42,51,0.55)";
  g.beginPath();
  g.arc(64, 64, 50, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.7)";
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

interface Req {
  x: number;
  y: number;
  z: number;
  icon: string;
  kind: BeaconKind;
  strong: boolean;
  d: number;
  d3: number;
  beamK: number;
  iconK: number;
  tracked: boolean;
}

const MOST_REQS = 32;
const byNeed = (a: Req, b: Req): number => (a.tracked !== b.tracked ? (a.tracked ? -1 : 1) : a.d3 - b.d3);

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
  private readonly reqs: Req[] = [];
  private asked = 0;
  private readonly keep: Req[] = [];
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
      artMaterial("beacons", mat);
      const beam = new THREE.Mesh(geo, mat);
      beam.frustumCulled = false;
      beam.renderOrder = 26;
      const imat = new THREE.SpriteMaterial({ map: iconTex("⭐"), depthWrite: false, transparent: true, fog: false });
      artMaterial("beaconIcons", imat);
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
  add(x: number, y: number, z: number, icon: string, kind: BeaconKind, cam: THREE.Vector3, strong: boolean): void {
    if (this.asked >= MOST_REQS) return;
    const r = (this.reqs[this.asked++] ??= { x, y, z, icon, kind, strong, d: 0, d3: 0, beamK: 0, iconK: 0, tracked: false });
    r.x = x;
    r.y = y;
    r.z = z;
    r.icon = icon;
    r.kind = kind;
    r.strong = strong;
    r.d = Math.hypot(x - cam.x, z - cam.z);
    r.d3 = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
  }
  private place(x: number, y: number, z: number, icon: string, kind: BeaconKind, strong: boolean, d: number): void {
    if (this.n >= POOL) return;
    const s = this.slots[this.n++];
    s.imat.depthFunc = THREE.AlwaysDepth;
    const near = THREE.MathUtils.smoothstep(d, BEAM_FROM, BEAM_FULL);
    const H = 220;
    s.beam.visible = near > 0.01;
    s.beam.position.set(x, y, z);
    s.beam.scale.set(1.2 + d * 0.004, H, 1.2 + d * 0.004);
    s.mat.uniforms.uCol.value.copy(COLORS[kind]);
    s.mat.uniforms.uA.value = near * (strong ? 0.9 : 0.45);
    s.mat.uniforms.uT.value = this.time;
    s.icon.visible = d < 2500;
    const sc = Math.max(1.4, d * 0.018) * (strong ? 1 : 0.8);
    s.icon.scale.set(sc, sc, 1);
    s.icon.position.set(x, y + Math.min(H * 0.6, 6 + d * 0.05), z);
    const tex = iconTex(icon);
    if (s.imat.map !== tex) {
      s.imat.map = tex;
      s.imat.needsUpdate = true;
    }
    s.imat.opacity = strong ? 1 : 0.75;
  }
  end(track: { x: number; z: number; key: string } | null = null): void {
    const { reqs, keep } = this;
    const asked = markerCtx.hide ? 0 : this.asked;
    this.asked = 0;
    const mode = markerMode();
    if (mode === "all")
      for (let i = 0; i < asked; i++) {
        const r = reqs[i];
        this.place(r.x, r.y, r.z, r.icon, r.kind, r.strong, r.d);
      }
    else {
      let kept = 0;
      for (let i = 0; i < asked; i++) {
        const r = reqs[i];
        const tracked = !!track && Math.abs(r.x - track.x) < 2 && Math.abs(r.z - track.z) < 2;
        if (mode === "off" && !(tracked && track!.key === "race")) continue;
        const beam = tracked
          ? fadeBand(r.d3, MARK.trackNear, MARK.trackFar)
          : r.strong
            ? fadeBand(r.d3, MARK.beamNear, MARK.beamFar)
            : fadeBand(r.d3, MARK.soonNear, MARK.soonFar);
        const icon = fadeBand(r.d3, MARK.iconNear, MARK.iconFar);
        if (beam <= 0.01 && icon <= 0.01) continue;
        r.beamK = beam;
        r.iconK = icon;
        r.tracked = tracked;
        keep[kept++] = r;
      }
      keep.length = kept;
      keep.sort(byNeed);
      for (let i = 0; i < Math.min(kept, MARK.maxBeams); i++) {
        const r = keep[i];
        const s = this.slots[this.n++];
        const near = THREE.MathUtils.smoothstep(r.d, BEAM_FROM, BEAM_FULL);
        const H = 220;
        s.beam.visible = near * r.beamK > 0.01;
        s.beam.position.set(r.x, r.y, r.z);
        s.beam.scale.set(1.2 + r.d * 0.004, H, 1.2 + r.d * 0.004);
        s.mat.uniforms.uCol.value.copy(COLORS[r.kind]);
        s.mat.uniforms.uA.value = near * r.beamK * (r.strong ? 0.75 : 0.35);
        s.mat.uniforms.uT.value = this.time;
        s.icon.visible = r.iconK > 0.01;
        const sc = Math.max(1.3, r.d * 0.028) * (r.strong ? 1 : 0.8);
        s.icon.scale.set(sc, sc, 1);
        s.icon.position.set(r.x, r.y + 6 + r.d * 0.04, r.z);
        const tex = iconTex(r.icon);
        if (s.imat.map !== tex) {
          s.imat.map = tex;
          s.imat.needsUpdate = true;
        }
        s.imat.depthFunc = THREE.LessEqualDepth; // never through terrain / buildings
        s.imat.opacity = r.iconK * (r.strong ? 0.9 : 0.65);
      }
    }
    for (let i = this.n; i < POOL; i++) {
      this.slots[i].beam.visible = false;
      this.slots[i].icon.visible = false;
    }
  }
}
