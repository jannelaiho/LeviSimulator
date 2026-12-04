// Flag cloth: a vertex-shader flutter for every flag in the world (yard flagpoles, the ski-station flag row,
// event gate panels, flags carried by tour guides). No CPU vertex work: each flag is rebuilt in the vertex
// shader from its rest shape (distance from the hoist along the fly, height up the pole, offset across the
// cloth) and the shared wind uniforms (src/render/weather.ts), so hundreds of flags cost a few ALU ops each.
//
// Behaviour: the cloth swings round the pole to point downwind, hangs limp along the pole in calm air and
// flies out horizontally in a strong wind, with travelling waves whose amplitude grows towards the free
// edge and whose frequency follows the wind speed, a little gravity sag and per-flag gusts. Normals come
// from finite differences of the same function, so the folds shade. Shadow casters get a matching
// customDepthMaterial (flagDepthMaterial) so the shadow flutters with the flag.
import * as THREE from "three";
import { weather } from "./weather";

/** Shared uniforms: time (s) and wind (x, z = downwind unit direction, y... z = speed m/s). */
export const flagUniforms = {
  uFlagTime: { value: 0 },
  /** x, y: unit downwind direction (world x, z); z: wind speed (m/s) */
  uFlagWind: { value: new THREE.Vector3(1, 0, 0.5) },
};

let lastMs = -1;
let wx = 0.6, wz = 0.3;
/** Refresh the flag uniforms from the weather (cheap; safe to call many times a frame). */
export function updateFlagUniforms(): void {
  const now = performance.now();
  if (now === lastMs) return;
  const dt = lastMs < 0 ? 1 : Math.min((now - lastMs) / 1000, 1);
  lastMs = now;
  // ease the wind vector so a forced change (or a weather blend) doesn't snap every flag at once
  const k = 1 - Math.exp(-dt / 1.2);
  wx += (weather.windX - wx) * k;
  wz += (weather.windZ - wz) * k;
  const s = Math.hypot(wx, wz);
  const u = flagUniforms.uFlagWind.value;
  if (s > 1e-4) u.set(wx / s, wz / s, s);
  else u.z = 0;
  flagUniforms.uFlagTime.value = now / 1000;
}

/** GLSL shared by every flag shader (declare after #include <common>). */
export const FLAG_GLSL = /* glsl */ `
uniform float uFlagTime;
uniform vec3 uFlagWind;
float flagHash(float n) { return fract(sin(n) * 43758.5453); }
float flagNoise(float x) { float i = floor(x), f = fract(x); return mix(flagHash(i), flagHash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
/** gusty wind speed seen by the flag with phase ph (0..1) */
float flagSpeed(float S, float ph) {
  float g = flagNoise(uFlagTime * 0.45 + ph * 17.0) * 0.65 + flagNoise(uFlagTime * 1.7 + ph * 5.0) * 0.35;
  return S * (0.5 + g);
}
/**
 * Cloth point in the pole frame (y along the pole, hoist on the y axis): u = distance from the hoist along
 * the fly, v = height on the hoist, w = offset across the cloth (thickness / front vs back), dir = downwind
 * direction in the pole's xz plane (unit), S = gusty wind speed, L = fly length (m), ph = phase 0..1.
 */
vec3 flagCloth(float u, float v, float w, vec2 dir, float S, float L, float ph) {
  float t = uFlagTime;
  float fly = smoothstep(0.35, 3.2, S);
  float s = clamp(u / L, 0.0, 1.2);
  // the calm flag wanders round the pole; a strong wind holds it on the downwind line
  float sw = mix(0.55, 0.1, fly) * sin(t * 0.33 + ph * 6.2832) + 0.35 * (1.0 - 0.6 * fly) * (flagNoise(t * 0.8 + ph * 13.0) - 0.5);
  float cs = cos(sw), sn = sin(sw);
  dir = vec2(dir.x * cs - dir.y * sn, dir.x * sn + dir.y * cs);
  // angle below the horizontal: limp (nearly along the pole) .. flying, sagging more towards the free edge
  float droop = mix(1.28, 0.05, fly) + mix(0.22, 0.07, fly) * s;
  // travelling waves: amplitude grows from the hoist, frequency follows the wind (smaller flags flap faster)
  float om = (0.9 + 2.6 * S) * inversesqrt(max(L, 0.2) * 0.6);
  float k = 6.9115 / L;
  float a = L * mix(0.11, 0.085, fly) * s;
  float p0 = ph * 6.2832;
  float wave = a * (sin(k * u - om * t + p0 + v * 1.7) + 0.35 * sin(2.3 * k * u - 1.7 * om * t + p0 * 1.9 - v * 2.3));
  float along = u * cos(droop) * (1.0 - 0.06 * s * fly);
  float down = u * sin(droop);
  vec3 p = vec3(dir.x * along, v - down, dir.y * along);
  p += vec3(-dir.y, 0.0, dir.x) * (wave + w);
  p.y += 0.22 * wave * fly;
  return p;
}
/** Position + finite-difference normal (front side = +w). */
void flagClothPN(float u, float v, float w, vec2 dir, float S, float L, float ph, out vec3 P, out vec3 N) {
  P = flagCloth(u, v, w, dir, S, L, ph);
  float e = 0.04 * L;
  vec3 pu = flagCloth(u + e, v, w, dir, S, L, ph) - P;
  vec3 pv = flagCloth(u, v + 0.04, w, dir, S, L, ph) - P;
  N = normalize(cross(pu, pv));
}
/** Gate panel (both vertical edges on poles, x in [-hw, hw], y from y0 (top) down h): billow along +z. */
float gateBillow(vec2 q, float wz, float S, float hw, float y0, float h, float ph) {
  float fly = smoothstep(0.35, 3.2, S);
  float t = uFlagTime;
  float pin = max(1.0 - (q.x / hw) * (q.x / hw), 0.0);
  float vy = clamp((y0 - q.y) / h, 0.0, 1.0);
  float om = 2.0 + 3.5 * S;
  float b = wz * (0.03 + 0.12 * fly);
  float fl = (0.012 + 0.03 * fly) * (sin(7.0 * q.x + 4.0 * q.y - om * t + ph * 6.2832) + 0.5 * sin(13.0 * q.x - 1.6 * om * t + ph * 11.0));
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
  ${withNormal ? `flagClothPN(fu, fd.y, fw, uFlagWind.xy, fS, ${f(o.L ?? 1.8)}, fph, fP, fN);
  // keep the back faces facing back (front = +z in the prop frame)
  if (dot(normal, vec3(fs, 0.0, fc)) < 0.0) fN = -fN;
  flagN = fN;` : `fP = flagCloth(fu, fd.y, fw, uFlagWind.xy, fS, ${f(o.L ?? 1.8)}, fph);`}
  flagP = fb + fP;`;
  }
  // gate
  const hw = f(o.hw ?? 0.45), y0 = f(o.y0 ?? 1.7), h = f(o.h ?? 0.6);
  return `
  mat4 fm = modelMatrix;
  #ifdef USE_INSTANCING
  fm = fm * instanceMatrix;
  #endif
  vec3 fwl = transpose(mat3(fm)) * vec3(uFlagWind.x, 0.0, uFlagWind.y);
  float fwz = fwl.z / max(length(fwl), 1e-4);
  float fph = fract(fm[3].x * 0.1731 + fm[3].z * 0.2913);
  float fS = flagSpeed(uFlagWind.z, fph);
  float fz = gateBillow(position.xy, fwz, fS, ${hw}, ${y0}, ${h}, fph);
  flagP = position + vec3(0.0, 0.0, fz);
  ${withNormal ? `if (abs(normal.z) > 0.5) {
    float fe = 0.03;
    float dx = gateBillow(position.xy + vec2(fe, 0.0), fwz, fS, ${hw}, ${y0}, ${h}, fph) - fz;
    float dy = gateBillow(position.xy + vec2(0.0, fe), fwz, fS, ${hw}, ${y0}, ${h}, fph) - fz;
    flagN = normalize(vec3(-dx / fe, -dy / fe, 1.0)) * sign(normal.z);
  } else flagN = normal;` : ""}`;
}

/** Patch a (Lambert / Standard / depth) material so its vertices flutter as flag cloth. Chains any existing onBeforeCompile. */
export function applyFlagCloth(mat: THREE.Material, kind: FlagKind, o: FlagOpts = {}): void {
  const prev = mat.onBeforeCompile;
  const depth = (mat as THREE.MeshDepthMaterial).isMeshDepthMaterial || (mat as THREE.MeshDistanceMaterial).isMeshDistanceMaterial;
  const key = `flag-${kind}-${o.L ?? ""}-${o.hw ?? ""}-${o.y0 ?? ""}-${o.h ?? ""}-${depth ? "d" : "c"}`;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uFlagTime = flagUniforms.uFlagTime;
    sh.uniforms.uFlagWind = flagUniforms.uFlagWind;
    let vs = sh.vertexShader.replace("#include <common>", `#include <common>\n${kind === "world" ? "attribute vec4 aExtra;" : ""}\n${FLAG_GLSL}`);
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
