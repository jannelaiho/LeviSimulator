import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { freeAfterUpload } from "../render/freeAfterUpload";
import { OUTSIDE } from "../world/outside";
import { canvas } from "./geo";

const W = 512;
const H = 256;
/** The far fell is drawn at half strength in red, the snow in front of it at full; green is spruce, blue is everything that shines. */
const FELL = "#800000";
const PISTE = "#b80000";
const SNOW = "#ff0000";
const SPRUCE = "#00ff00";
const TURN = (Math.PI * 2) / W;

const fellTop = (x: number): number => 152 - 34 * Math.exp(-(((x - 150) / 74) ** 2)) - 15 * Math.exp(-(((x - 372) / 60) ** 2)) + 3 * Math.sin(x * TURN * 3);
const villageTop = (x: number): number => 196 + 7 * Math.sin(x * TURN * 2 + 1) + 4 * Math.sin(x * TURN * 5);
const drift = (x: number): number => 243 + 6 * Math.sin(x * TURN * 3 + 2);

function land(g: CanvasRenderingContext2D, color: string, top: (x: number) => number): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) g.lineTo(x, top(x));
  g.lineTo(W, H);
  g.fill();
}

/** Every room shares this one picture, which joins on to itself sideways; each window looks at its own part of it. */
function paintMask(): THREE.CanvasTexture {
  const [c, g] = canvas(W, H);
  let s = 4711;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const dot = (x: number, y: number, size: number, strength: number) => {
    g.fillStyle = `rgb(0,0,${Math.round(strength * 255)})`;
    g.fillRect(x, y, size, size);
  };
  g.fillStyle = "#000000";
  g.fillRect(0, 0, W, H);
  land(g, FELL, fellTop);
  g.strokeStyle = PISTE;
  for (const [x, lean, width] of [
    [128, -26, 5],
    [150, 4, 6],
    [172, 30, 4],
  ]) {
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, fellTop(x) + 3);
    g.quadraticCurveTo(x + lean * 0.2, 158, x + lean, 200);
    g.stroke();
  }
  land(g, SNOW, villageTop);
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 130; i++) dot(rnd() * W, rnd() * 112, 1.4, 0.35 + rnd() * 0.65);
  for (let i = 0; i < 12; i++) dot(144 + i * 1.6, fellTop(144) + 8 + i * 5, 1.6, 0.9);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * W;
    dot(x, villageTop(x) + 3 + rnd() * 22, 2.4, 0.7 + rnd() * 0.3);
  }
  g.globalCompositeOperation = "source-over";
  g.fillStyle = SPRUCE;
  for (let i = 0; i < 30; i++) {
    const x = rnd() * W;
    const h = 26 + rnd() * 48;
    const foot = 238 + rnd() * 10;
    for (const at of [x - W, x, x + W])
      for (let k = 0; k < 4; k++) {
        const y = foot - h * (1 - k * 0.22);
        const reach = h * (0.09 + k * 0.045);
        g.beginPath();
        g.moveTo(at, y);
        g.lineTo(at - reach, y + h * 0.36);
        g.lineTo(at + reach, y + h * 0.36);
        g.fill();
      }
  }
  land(g, SNOW, drift);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  freeAfterUpload(t);
  return t;
}

const LOOK_OUT = `
vec4 seen = texture2D( map, vMapUv );
float ridge = smoothstep( 0.0, 0.5, seen.r ), near = smoothstep( 0.5, 1.0, seen.r );
vec3 view = mix( uHorizon, uZenith, smoothstep( 0.3, 1.0, vMapUv.y ) );
view += vec3( seen.b * uAir.x * ( 1.0 - ridge ) );
float wave = vMapUv.y - 0.74 - 0.05 * sin( vMapUv.x * 12.566 + 1.0 ) - 0.025 * sin( vMapUv.x * 31.416 );
view += vec3( 0.08, 0.62, 0.3 ) * uAir.y * smoothstep( -0.03, 0.02, wave ) * smoothstep( 0.2, 0.0, wave );
vec3 ground = mix( uFell, uSnow, near );
view = mix( view, mix( ground, uHorizon, uAir.w * ( 1.0 - 0.75 * near ) ), ridge );
view = mix( view, mix( uSpruce, uHorizon, uAir.w * 0.4 ), seen.g );
view += vec3( 1.0, 0.68, 0.3 ) * seen.b * ridge * uAir.z;
diffuseColor.rgb = view;`;

let material: THREE.MeshBasicMaterial | null = null;
/** One for all rooms, never disposed of: its colours follow `OUTSIDE` without any code running in the rooms. */
export function viewMaterial(): THREE.MeshBasicMaterial {
  if (material) return material;
  const m = new THREE.MeshBasicMaterial({ map: paintMask(), fog: false });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uZenith: { value: OUTSIDE.zenith },
      uHorizon: { value: OUTSIDE.horizon },
      uSnow: { value: OUTSIDE.snow },
      uFell: { value: OUTSIDE.fell },
      uSpruce: { value: OUTSIDE.spruce },
      uAir: { value: OUTSIDE.air },
    });
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uZenith, uHorizon, uSnow, uFell, uSpruce;\nuniform vec4 uAir;")
      .replace("#include <map_fragment>", LOOK_OUT);
  };
  m.customProgramCacheKey = () => "window-view";
  artMaterial("windowView", m);
  material = m;
  return m;
}

/** All the panes of a room, drawn as one mesh. */
export class Panes {
  private readonly at: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  /** `y` is the middle of the pane, `from` (0 to 1) the part of the view it looks at. */
  add(x: number, y: number, z: number, yaw: number, w: number, h: number, from: number): void {
    const n = this.at.length / 3;
    const across = (w / h) * (H / W);
    const cx = (Math.cos(yaw) * w) / 2;
    const sz = (Math.sin(yaw) * w) / 2;
    for (const [side, up] of [
      [1, -1],
      [-1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      this.at.push(x + cx * side, y + (h / 2) * up, z - sz * side);
      this.uv.push(from + (across * (1 - side)) / 2, (up + 1) / 2);
    }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  build(): THREE.Mesh | null {
    if (!this.index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    const mesh = new THREE.Mesh(g, viewMaterial());
    mesh.name = "interior-view";
    return mesh;
  }
}
