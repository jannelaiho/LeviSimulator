// Flag cloth, far model: a vertex-shader flutter for every flag in the world (yard flagpoles, the ski-station
// flag row, event gate panels, flags carried by tour guides). No CPU vertex work: each flag is rebuilt in the
// vertex shader from its rest shape (distance from the hoist along the fly, height up the pole, offset across
// the cloth) and the shared wind uniforms, so hundreds of flags cost a few ALU ops each. The few flags close to
// the camera are simulated as real cloth instead (render/flagSim.ts) and hidden here (uFlagHide).
//
// (flagfix) Behaviour: the cloth swings round the pole to point downwind, hangs limp along the pole in still
// air (only a slow, tiny wander), rolls lazily in a breeze and only flutters fast in a strong wind, with
// travelling waves whose amplitude grows towards the free edge. The wave phase is integrated on the CPU per
// flag size (flagPhase) from the eased wind, so a gust or a wind change bends the wave speed smoothly: the old
// `sin(k*u - omega(S)*t)` with a gust-varying omega jumped by omega'*t radians a frame and made every flag
// jiggle faster and faster the longer the page was open. Wind comes from render/wind.ts (sampleWind).
// Normals come from finite differences of the same function, so the folds shade. Shadow casters get a
// matching customDepthMaterial (flagDepthMaterial) so the shadow flutters with the flag.
import * as THREE from "three";
import { sampleWind } from "./wind";

/** Max flags simulated on the CPU at once (their shader copies are hidden through uFlagHide). */
export const FLAG_HIDE_MAX = 8;

/** Shared uniforms. */
export const flagUniforms = {
  /** seconds, wrapped (precision): only used by slow noise */
  uFlagTime: { value: 0 },
  /** x, y: unit downwind direction (world x, z); z: mean wind speed at flag height (m/s) */
  uFlagWind: { value: new THREE.Vector3(1, 0, 0) },
  /** gustiness 0..1 */
  uFlagGusty: { value: 0.35 },
  /** hoist anchors (aExtra.xyz) of flags drawn by the CPU cloth instead; w = 1 when the slot is used */
  uFlagHide: { value: Array.from({ length: FLAG_HIDE_MAX }, () => new THREE.Vector4(0, -1e6, 0, 0)) },
};

/** Wave angular frequency (rad/s) of the fundamental for a fly length L at wind speed S. */
export function flagOmega(L: number, S: number): number {
  return (0.7 + 2.2 * S) / Math.sqrt(Math.max(L, 0.2) * 0.6);
}

interface PhaseClass {
  om: (S: number) => number;
  u: { value: THREE.Vector2 };
}
const classes = new Map<string, PhaseClass>();
/**
 * Integrated wave phase for one flag size: x = fundamental, y = the 1.7x harmonic, both wrapped to 2 pi.
 * `om(S)` = angular frequency at mean wind S. Same key, same uniform object.
 */
export function flagPhase(key: string, om: (S: number) => number): { value: THREE.Vector2 } {
  let c = classes.get(key);
  if (!c) classes.set(key, (c = { om, u: { value: new THREE.Vector2(Math.random() * 6, Math.random() * 6) } }));
  return c.u;
}
const TAU = Math.PI * 2;
const TIME_WRAP = 8192;

let lastMs = -1;
/** Refresh the flag uniforms from the weather (cheap; safe to call many times a frame). */
export function updateFlagUniforms(): void {
  const now = performance.now();
  if (now === lastMs) return;
  const dt = lastMs < 0 ? 0 : Math.min((now - lastMs) / 1000, 0.25);
  lastMs = now;
  const w = sampleWind();
  flagUniforms.uFlagWind.value.set(w.dx, w.dz, w.speed);
  flagUniforms.uFlagGusty.value = w.gusty;
  flagUniforms.uFlagTime.value = (now / 1000) % TIME_WRAP;
  for (const c of classes.values()) {
    const d = c.om(w.speed) * dt;
    const v = c.u.value;
    v.x = (v.x + d) % TAU;
    v.y = (v.y + 1.7 * d) % TAU;
  }
}

/** GLSL shared by every flag shader (declare after #include <common>). */
export const FLAG_GLSL = /* glsl */ `
uniform float uFlagTime;
uniform vec3 uFlagWind;
uniform float uFlagGusty;
float flagHash(float n) { return fract(sin(n) * 43758.5453); }
float flagNoise(float x) { float i = floor(x), f = fract(x); return mix(flagHash(i), flagHash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
/** gusty wind speed seen by the flag with phase ph (0..1): slow gusts only (render/wind.ts gustAt) */
float flagSpeed(float S, float ph) {
  float g = flagNoise(uFlagTime * 0.23 + ph * 17.0) * 0.65 + flagNoise(uFlagTime * 0.71 + ph * 5.0) * 0.35;
  return S * max(0.0, 1.0 + (g - 0.5) * 2.0 * uFlagGusty);
}
/** how far the flag flies out (0 limp .. 1 flat out): wind pressure against the cloth's weight */
float flagFly(float S) { float s2 = S * S; return s2 / (s2 + 5.0); }
/**
 * Cloth point in the pole frame (y along the pole, hoist on the y axis): u = distance from the hoist along
 * the fly, v = height on the hoist, w = offset across the cloth (thickness / front vs back), dir = downwind
 * direction in the pole's xz plane (unit), S = gusty wind speed, L = fly length (m), ph = phase 0..1,
 * Ph = integrated wave phases (flagPhase).
 */
vec3 flagCloth(float u, float v, float w, vec2 dir, float S, float L, float ph, vec2 Ph) {
  float t = uFlagTime;
  float fly = flagFly(S);
  float s = clamp(u / L, 0.0, 1.2);
  // a slow wander round the pole (under 0.1 Hz); a strong wind holds the flag on the downwind line
  float sw = mix(0.35, 0.06, fly) * (2.0 * flagNoise(t * 0.09 + ph * 13.0) - 1.0);
  float cs = cos(sw), sn = sin(sw);
  dir = vec2(dir.x * cs - dir.y * sn, dir.x * sn + dir.y * cs);
  // angle below the horizontal: hanging along the pole in still air .. flying, sagging more at the free edge
  float droop = min(mix(1.42, 0.05, fly) + mix(0.1, 0.07, fly) * s, 1.5);
  // travelling waves: nearly none in still air, a lazy roll in a breeze, a fast flutter only in a gale
  float k = 6.9115 / L;
  float a = L * s * (0.012 + 0.075 * smoothstep(0.05, 0.6, fly));
  float p0 = ph * 6.2832 + 2.0 * flagNoise(t * 0.15 + ph * 7.0);
  float wave = a * (sin(k * u - Ph.x + p0 + v * 1.7) + 0.35 * sin(2.3 * k * u - Ph.y + p0 * 1.9 - v * 2.3));
  float along = u * cos(droop) * (1.0 - 0.06 * s * fly);
  float down = u * sin(droop);
  vec3 p = vec3(dir.x * along, v - down, dir.y * along);
  p += vec3(-dir.y, 0.0, dir.x) * (wave + w);
  p.y += 0.22 * wave * fly;
  return p;
}
/** Position + finite-difference normal (front side = +w). */
void flagClothPN(float u, float v, float w, vec2 dir, float S, float L, float ph, vec2 Ph, out vec3 P, out vec3 N) {
  P = flagCloth(u, v, w, dir, S, L, ph, Ph);
  float e = 0.04 * L;
  vec3 pu = flagCloth(u + e, v, w, dir, S, L, ph, Ph) - P;
  vec3 pv = flagCloth(u, v + 0.04, w, dir, S, L, ph, Ph) - P;
  N = normalize(cross(pu, pv));
}
/** Gate panel (both vertical edges on poles, x in [-hw, hw], y from y0 (top) down h): billow along +z. */
float gateBillow(vec2 q, float wz, float S, float hw, float y0, float h, float ph, vec2 Ph) {
  float fly = flagFly(S);
  float pin = max(1.0 - (q.x / hw) * (q.x / hw), 0.0);
  float vy = clamp((y0 - q.y) / h, 0.0, 1.0);
  float b = wz * (0.01 + 0.13 * fly);
  float fl = (0.004 + 0.03 * fly) * (sin(7.0 * q.x + 4.0 * q.y - Ph.x + ph * 6.2832) + 0.5 * sin(13.0 * q.x - Ph.y + ph * 11.0));
  return pin * (0.55 + 0.45 * vy) * (b + fl);
}
`;

/**
 * How the flag's rest shape is stored:
 * - "world": merged world-space chunk geometry; aExtra = (pole x, hoist y, pole z, yaw). In the prop frame
 *   (yaw about y, as place()) the cloth runs along +x from the pole and its front faces +z. `L` = fly length.
 * - "gate": instanced panel between two poles, local x in [-hw, hw], front +z (events/props.ts gateFlag).
 */
export type FlagKind = "world" | "gate";

export interface FlagOpts {
  /** fly length (m) for "world" */
  L?: number;
  /** gate panel half width, top y and height (local) */
  hw?: number;
  y0?: number;
  h?: number;
}

const f = (x: number) => x.toFixed(4);

/** Phase uniform for a world flag of fly length L (shared with render/flagSim.ts for the LOD hand-over). */
export function worldPhase(L: number): { value: THREE.Vector2 } {
  return flagPhase("world-" + L.toFixed(3), (S) => flagOmega(L, S));
}
const gatePhase = () => flagPhase("gate", (S) => 1.2 + 3.2 * S);

function code(kind: FlagKind, o: FlagOpts, withNormal: boolean): string {
  if (kind === "world") {
    return `
  vec3 fb = aExtra.xyz;
  float fc = cos(aExtra.w), fs = sin(aExtra.w);
  vec3 fd = position - fb;
  float fu = fc * fd.x - fs * fd.z;
  float fw = fs * fd.x + fc * fd.z;
  float fph = fract(fb.x * 0.1731 + fb.z * 0.2913);
  float fS = flagSpeed(uFlagWind.z, fph);
  vec3 fP, fN;
  ${
    withNormal
      ? `flagClothPN(fu, fd.y, fw, uFlagWind.xy, fS, ${f(o.L ?? 1.8)}, fph, uFlagPh, fP, fN);
  // keep the back faces facing back (front = +z in the prop frame)
  if (dot(normal, vec3(fs, 0.0, fc)) < 0.0) fN = -fN;
  flagN = fN;`
      : `fP = flagCloth(fu, fd.y, fw, uFlagWind.xy, fS, ${f(o.L ?? 1.8)}, fph, uFlagPh);`
  }
  flagP = fb + fP;
  // drawn as real cloth near the camera (render/flagSim.ts): collapse this copy
  for (int i = 0; i < ${FLAG_HIDE_MAX}; i++) {
    vec4 hd = uFlagHide[i];
    if (hd.w > 0.5 && abs(hd.x - fb.x) + abs(hd.y - fb.y) + abs(hd.z - fb.z) < 0.03) flagP = fb;
  }`;
  }
  // gate
  const hw = f(o.hw ?? 0.45),
    y0 = f(o.y0 ?? 1.7),
    h = f(o.h ?? 0.6);
  return `
  mat4 fm = modelMatrix;
  #ifdef USE_INSTANCING
  fm = fm * instanceMatrix;
  #endif
  vec3 fwl = transpose(mat3(fm)) * vec3(uFlagWind.x, 0.0, uFlagWind.y);
  float fwz = fwl.z / max(length(fwl), 1e-4);
  float fph = fract(fm[3].x * 0.1731 + fm[3].z * 0.2913);
  float fS = flagSpeed(uFlagWind.z, fph);
  float fz = gateBillow(position.xy, fwz, fS, ${hw}, ${y0}, ${h}, fph, uFlagPh);
  flagP = position + vec3(0.0, 0.0, fz);
  ${
    withNormal
      ? `if (abs(normal.z) > 0.5) {
    float fe = 0.03;
    float dx = gateBillow(position.xy + vec2(fe, 0.0), fwz, fS, ${hw}, ${y0}, ${h}, fph, uFlagPh) - fz;
    float dy = gateBillow(position.xy + vec2(0.0, fe), fwz, fS, ${hw}, ${y0}, ${h}, fph, uFlagPh) - fz;
    flagN = normalize(vec3(-dx / fe, -dy / fe, 1.0)) * sign(normal.z);
  } else flagN = normal;`
      : ""
  }`;
}

/** Patch a (Lambert / Standard / depth) material so its vertices flutter as flag cloth. Chains any existing onBeforeCompile. */
export function applyFlagCloth(mat: THREE.Material, kind: FlagKind, o: FlagOpts = {}): void {
  const prev = mat.onBeforeCompile;
  const depth = (mat as THREE.MeshDepthMaterial).isMeshDepthMaterial || (mat as THREE.MeshDistanceMaterial).isMeshDistanceMaterial;
  const key = `flag2-${kind}-${o.L ?? ""}-${o.hw ?? ""}-${o.y0 ?? ""}-${o.h ?? ""}-${depth ? "d" : "c"}`;
  const ph = kind === "world" ? worldPhase(o.L ?? 1.8) : gatePhase();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uFlagTime = flagUniforms.uFlagTime;
    sh.uniforms.uFlagWind = flagUniforms.uFlagWind;
    sh.uniforms.uFlagGusty = flagUniforms.uFlagGusty;
    sh.uniforms.uFlagPh = ph;
    if (kind === "world") sh.uniforms.uFlagHide = flagUniforms.uFlagHide;
    const decl = `uniform vec2 uFlagPh;\n${kind === "world" ? `attribute vec4 aExtra;\nuniform vec4 uFlagHide[${FLAG_HIDE_MAX}];` : ""}`;
    let vs = sh.vertexShader.replace("#include <common>", `#include <common>\n${decl}\n${FLAG_GLSL}`);
    if (depth) {
      vs = vs.replace("#include <begin_vertex>", `vec3 flagP;\n{${code(kind, o, false)}\n}\nvec3 transformed = flagP;`);
    } else {
      vs = vs
        .replace("#include <beginnormal_vertex>", `vec3 flagP, flagN;\n{${code(kind, o, true)}\n}\nvec3 objectNormal = flagN;`)
        .replace("#include <begin_vertex>", "vec3 transformed = flagP;");
    }
    sh.vertexShader = vs;
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + "|" + key;
}

/** Matching shadow-depth material (set as mesh.customDepthMaterial). */
export function flagDepthMaterial(kind: FlagKind, o: FlagOpts = {}): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  applyFlagCloth(m, kind, o);
  return m;
}

/** Hook a flag mesh: keeps the uniforms fresh whenever it is drawn and gives it a fluttering shadow. */
export function hookFlagMesh(mesh: THREE.Mesh, depth: THREE.MeshDepthMaterial): void {
  mesh.customDepthMaterial = depth;
  mesh.onBeforeRender = updateFlagUniforms;
  // the cloth swings a few metres away from its rest pose: don't let frustum culling clip it
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 4;
}

/** Subdivided textured quad (atlas UVs kept) in the xy plane facing +z; `ry` = PI makes the mirrored back. */
export function clothQuad(w: number, h: number, rect: number[], segX = 10, segY = 3, x = 0, y = 0, z = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, segX, segY);
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, rect[0] + uv.getX(i) * (rect[2] - rect[0]), rect[1] + uv.getY(i) * (rect[3] - rect[1]));
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
}

// ---- CPU copy of the "world" model (render/flagSim.ts starts a simulated flag from the pose drawn so far)
const hashF = (n: number) => {
  const x = Math.sin(n) * 43758.5453;
  return x - Math.floor(x);
};
const noiseF = (x: number) => {
  const i = Math.floor(x),
    fr = x - i;
  return hashF(i) + (hashF(i + 1) - hashF(i)) * fr * fr * (3 - 2 * fr);
};
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Phase of a world flag at pole (x, z) (same as the shader). */
export function worldFlagPh(x: number, z: number): number {
  const v = x * 0.1731 + z * 0.2913;
  return v - Math.floor(v);
}
/** flagCloth() of FLAG_GLSL on the CPU: offset from the hoist anchor (world axes) into `out`. */
export function flagClothCPU(u: number, v: number, L: number, ph: number, Ph: THREE.Vector2, out: THREE.Vector3): THREE.Vector3 {
  const U = flagUniforms,
    t = U.uFlagTime.value,
    W = U.uFlagWind.value;
  const g = noiseF(t * 0.23 + ph * 17) * 0.65 + noiseF(t * 0.71 + ph * 5) * 0.35;
  const S = W.z * Math.max(0, 1 + (g - 0.5) * 2 * U.uFlagGusty.value);
  const s2 = S * S,
    fly = s2 / (s2 + 5);
  const s = Math.min(Math.max(u / L, 0), 1.2);
  const sw = (0.35 + (0.06 - 0.35) * fly) * (2 * noiseF(t * 0.09 + ph * 13) - 1);
  const dx = W.x * Math.cos(sw) - W.y * Math.sin(sw),
    dz = W.x * Math.sin(sw) + W.y * Math.cos(sw);
  const droop = Math.min(1.42 + (0.05 - 1.42) * fly + (0.1 + (0.07 - 0.1) * fly) * s, 1.5);
  const k = 6.9115 / L;
  const a = L * s * (0.012 + 0.075 * sstep(0.05, 0.6, fly));
  const p0 = ph * 6.2832 + 2 * noiseF(t * 0.15 + ph * 7);
  const wave = a * (Math.sin(k * u - Ph.x + p0 + v * 1.7) + 0.35 * Math.sin(2.3 * k * u - Ph.y + p0 * 1.9 - v * 2.3));
  const along = u * Math.cos(droop) * (1 - 0.06 * s * fly);
  const down = u * Math.sin(droop);
  return out.set(dx * along - dz * wave, v - down + 0.22 * wave * fly, dz * along + dx * wave);
}
