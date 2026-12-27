import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { TrackGround } from "../fx/tracks";
import { lowGradeUniforms } from "../render/lowGrade";
import { HEIGHT_GLSL, SNOW_MICRO_GLSL } from "../world/terrain";
import { angelPixels, FEET_M, MARK_L, MARK_W, SD_RANGE, TEXELS } from "./shape";

export const MAX_MARKS = 12;
export const MARK_LIFE_S = 600;
const RANGE_M = 150;
const CELLS = 5;
const SAME_WAY = 0.9;

const VERT = `
uniform sampler2D uHeight, uDetail, uSurf, uYard, uLake;
uniform vec2 uOff;
uniform float uN, uCell, uHalf, uDetailR, uTime, uRange;
attribute vec4 iA; // middle x, z, towards the head x, z
attribute vec4 iB; // made at, lasts, how much is pressed, depth (m)
attribute vec3 iC; // width, length, lift above the land
varying vec2 vUv;
varying vec4 vF; // towards the head x, z, fade, how much is pressed
varying vec3 vS; // width, length, depth
${HEIGHT_GLSL}${SNOW_MICRO_GLSL}
void main() {
  float age = uTime - iB.x;
  float fade = ( 1.0 - smoothstep( iB.y * 0.55, iB.y, age ) ) * step( age, iB.y ) * step( 0.001, iB.z );
  vec2 hd = iA.zw, rt = vec2( -hd.y, hd.x );
  vec2 xz = iA.xy + rt * ( position.x * iC.x ) + hd * ( position.z * iC.y );
  fade *= 1.0 - smoothstep( uRange * 0.75, uRange, length( xz - cameraPosition.xz ) );
  if ( fade <= 0.003 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float eD = max( abs( xz.x - uOff.x ), abs( xz.y - uOff.y ) );
  vec4 sRd = texture( uSurf, ( xz + uHalf ) / ( 2.0 * uHalf ) );
  float y;
  if ( uDetailR > 0.0 && eD < uDetailR ) {
    float morph = smoothstep( uDetailR - 24.0, uDetailR - 3.0, eD );
    y = mix( hBil( xz ) + snowMicro( xz, sRd ), hCoarse( xz ), morph );
  } else {
    y = max( hBil( xz ), hCoarse( xz ) );
  }
  y += iC.z + 0.03;
  vec4 mv = modelViewMatrix * vec4( xz.x, y, xz.y, 1.0 );
  float dv = length( mv.xyz );
  mv.xyz *= max( 0.0, 1.0 - ( 0.05 + dv * 0.0007 ) / max( dv, 0.1 ) );
  gl_Position = projectionMatrix * mv;
  vUv = position.xz + 0.5;
  vF = vec4( hd, fade, iB.z );
  vS = vec3( iC.xy, iB.w );
}
`;

const FRAG = `
uniform sampler2D uAngel;
uniform vec3 uLight;
uniform float uLightK;
uniform vec4 gradeHi;
varying vec2 vUv;
varying vec4 vF;
varying vec3 vS;
const float E = ${(1.5 / TEXELS).toFixed(6)};
float pressed( vec4 c ) { return smoothstep( c.b - 0.1, c.b, vF.w ) * vF.z; }
void main() {
  vec4 c0 = texture( uAngel, vUv );
  float show = pressed( c0 );
  float a = ( c0.r + c0.g ) * show;
  if ( a < 0.004 ) discard;
  vec4 cu = texture( uAngel, vUv + vec2( E, 0.0 ) );
  vec4 cv = texture( uAngel, vUv + vec2( 0.0, E ) );
  float h0 = ( c0.g * 0.3 - c0.r ) * show, hu = ( cu.g * 0.3 - cu.r ) * pressed( cu ), hv = ( cv.g * 0.3 - cv.r ) * pressed( cv );
  float gu = ( hu - h0 ) * vS.z / ( vS.x * E );
  float gv = ( hv - h0 ) * vS.z / ( vS.y * E );
  vec2 hd = vF.xy, rt = vec2( -hd.y, hd.x );
  vec2 g = rt * gu + hd * gv;
  vec3 n = normalize( vec3( -g.x, 1.0, -g.y ) );
  float flat0 = max( uLight.y, 0.0 );
  float shade = clamp( 1.0 + ( max( dot( n, uLight ), 0.0 ) - flat0 ) * uLightK, 0.45, 1.35 );
  float d = c0.r * show, lip = c0.g * show;
  vec3 col = vec3( 1.0 - d * 0.3 );
  col *= mix( vec3( 1.0 ), vec3( 0.8, 0.88, 1.0 ), clamp( d * 1.2, 0.0, 1.0 ) );
  col *= 1.0 + lip * 0.14;
  col *= mix( 1.0, shade, clamp( a * 3.0, 0.0, 1.0 ) );
  col = clamp( col, vec3( 0.6 ), vec3( 1.12 ) );
  if ( gradeHi.w > 0.0 ) col = pow( col, vec3( 0.6 ) );
  gl_FragColor = vec4( col * 0.5, 1.0 );
}
`;

/** Snow angels pressed into the snow: one draw for all of them, laid on the land as the foot marks are. */
export class AngelMarks {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * 4), 4);
  private readonly b = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * 4), 4);
  private readonly c = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * 3), 3);
  private readonly uni: Record<string, THREE.IUniform>;
  private readonly lightDir = new THREE.Vector3();
  private light: THREE.DirectionalLight | null = null;
  private head = 0;
  private time = 0;
  private dirty = false;
  private frame = 0;

  constructor(
    scene: THREE.Scene,
    ground: TrackGround,
    private readonly liftAt: (x: number, z: number) => number,
  ) {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) pos.push(i / CELLS - 0.5, 0, j / CELLS - 0.5);
    for (let j = 0; j < CELLS; j++)
      for (let i = 0; i < CELLS; i++) {
        const p = j * (CELLS + 1) + i;
        idx.push(p, p + CELLS + 1, p + 1, p + 1, p + CELLS + 1, p + CELLS + 2);
      }
    this.geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setIndex(idx);
    for (const [name, attr] of [
      ["iA", this.a],
      ["iB", this.b],
      ["iC", this.c],
    ] as const) {
      attr.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, attr);
    }
    this.geo.instanceCount = 0;
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    const picture = new THREE.DataTexture(angelPixels(), TEXELS, TEXELS, THREE.RGBAFormat, THREE.UnsignedByteType);
    picture.magFilter = picture.minFilter = THREE.LinearFilter;
    picture.needsUpdate = true;
    const u = ground.uniforms;
    this.uni = {
      gradeHi: lowGradeUniforms().gradeHi,
      uHeight: { value: ground.heightTex },
      uDetail: { value: ground.detailTex },
      uSurf: u.uSurf,
      uYard: u.uYard,
      uLake: u.uLake,
      uOff: u.uOff,
      uDetailR: u.uDetailR,
      uN: { value: ground.hf.n },
      uCell: { value: ground.hf.cell },
      uHalf: { value: ground.hf.half },
      uTime: { value: 0 },
      uRange: { value: RANGE_M },
      uAngel: { value: picture },
      uSdRange: { value: SD_RANGE },
      uLight: { value: new THREE.Vector3(0, 0.3, 1).normalize() },
      uLightK: { value: 2.0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      toneMapped: false,
      fog: false,
    });
    artMaterial("snowAngels", mat);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.name = "snow-angels";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);
    scene.traverse((o) => {
      if (!this.light && (o as THREE.DirectionalLight).isDirectionalLight) this.light = o as THREE.DirectionalLight;
    });
  }

  /** A new mark for somebody whose feet are at x, z and who fell back from facing `yaw`; returns its number. */
  add(x: number, z: number, yaw: number, size: number): number {
    const i = this.head;
    this.head = (this.head + 1) % MAX_MARKS;
    const hx = Math.sin(yaw);
    const hz = Math.cos(yaw);
    const mid = (MARK_L / 2 - FEET_M) * size;
    const A = this.a.array;
    const B = this.b.array;
    const C = this.c.array;
    A[i * 4] = x + hx * mid;
    A[i * 4 + 1] = z + hz * mid;
    A[i * 4 + 2] = hx;
    A[i * 4 + 3] = hz;
    B[i * 4] = this.time;
    B[i * 4 + 1] = MARK_LIFE_S;
    B[i * 4 + 2] = 0;
    B[i * 4 + 3] = 0;
    C[i * 3] = MARK_W * size;
    C[i * 3 + 1] = MARK_L * size;
    C[i * 3 + 2] = this.liftAt(A[i * 4], A[i * 4 + 1]);
    this.dirty = true;
    this.geo.instanceCount = MAX_MARKS;
    return i;
  }

  /** How much of mark `i` shows (see `pressedAt`) and how deep it is, in metres. Neither ever goes back. */
  press(i: number, pressed: number, depth: number): void {
    const B = this.b.array;
    if (pressed <= B[i * 4 + 2] && depth <= B[i * 4 + 3]) return;
    B[i * 4 + 2] = Math.max(B[i * 4 + 2], pressed);
    B[i * 4 + 3] = Math.max(B[i * 4 + 3], depth);
    this.dirty = true;
  }

  pressedOf(i: number): number {
    return this.b.array[i * 4 + 2];
  }

  /** The number of the newest mark of somebody who lay back from within `m` of x, z, facing about `yaw`, or -1. */
  near(x: number, z: number, yaw: number, m: number): number {
    const hx = Math.sin(yaw);
    const hz = Math.cos(yaw);
    for (let k = 1; k <= MAX_MARKS; k++) {
      const i = (this.head - k + MAX_MARKS) % MAX_MARKS;
      if (!this.lives(i) || this.a.array[i * 4 + 2] * hx + this.a.array[i * 4 + 3] * hz < SAME_WAY) continue;
      if (this.feetAt(i, x, z, m)) return i;
    }
    return -1;
  }

  feetAt(i: number, x: number, z: number, m: number): boolean {
    if (!this.lives(i)) return false;
    const mid = this.c.array[i * 3 + 1] / 2 - (FEET_M * this.c.array[i * 3 + 1]) / MARK_L;
    const fx = this.a.array[i * 4] - this.a.array[i * 4 + 2] * mid;
    const fz = this.a.array[i * 4 + 1] - this.a.array[i * 4 + 3] * mid;
    return Math.hypot(fx - x, fz - z) <= m;
  }

  lives(i: number): boolean {
    const B = this.b.array;
    return B[i * 4 + 1] > 0 && this.time - B[i * 4] < B[i * 4 + 1];
  }

  get count(): number {
    let n = 0;
    for (let i = 0; i < MAX_MARKS; i++) if (this.lives(i)) n++;
    return n;
  }

  clear(): void {
    this.b.array.fill(0);
    this.dirty = true;
    this.geo.instanceCount = 0;
  }

  /** Whether any mark is handed to the graphics card; the mesh itself always stands in the scene, so that its shader is built with the others. */
  get drawn(): boolean {
    return this.geo.instanceCount > 0;
  }

  update(dt: number): void {
    if (!this.drawn) return;
    this.time += dt;
    this.uni.uTime.value = this.time;
    if (this.light) {
      this.lightDir.copy(this.light.position).sub(this.light.target.position);
      if (this.lightDir.lengthSq() > 0) (this.uni.uLight.value as THREE.Vector3).copy(this.lightDir.normalize());
    }
    if ((++this.frame & 255) === 0 && this.count === 0) this.geo.instanceCount = 0;
    if (this.dirty) {
      this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
      this.dirty = false;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
    (this.uni.uAngel.value as THREE.Texture).dispose();
  }
}
