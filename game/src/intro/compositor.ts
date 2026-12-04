// Comic-panel compositor: each panel is rendered into its own render target, then drawn as a (slanted)
// polygon on a black page, with a punchy colour grade and an optional halftone "freeze-frame" look.
import * as THREE from "three";

export type V2 = [number, number];

export interface Grade {
  sat: number; // saturation multiplier
  contrast: number;
  exposure: number;
  tint: [number, number, number]; // multiplier
  shadow: [number, number, number]; // added to shadows (split-tone)
  high: [number, number, number]; // added to highlights
  vignette: number;
}

export const GRADE_DEFAULT: Grade = {
  sat: 1.35,
  contrast: 1.18,
  exposure: 1,
  tint: [1, 1, 1],
  shadow: [-0.2, 0.3, 0.9],
  high: [1, 0.55, 0.1],
  vignette: 0.9,
};

export interface PanelDraw {
  poly: V2[]; // normalised page coords, x right, y DOWN, convex, any winding
  offset: V2; // slide offset in normalised units (slam-in)
  scale: number; // scale about the polygon centre
  grade: Grade;
  halftone: number; // 0..1
  bright: number; // flash multiplier (1 = normal)
  frame?: boolean; // draw a thick black frame around it (for panels overlapping others)
  drunk?: number; // 0..1 double vision, wobble, colour drift
  bloom?: number; // 0..1 hangover glare
}

const MAX_PANELS = 4;
const MAX_VERTS = 8;

const vert = /* glsl */ `
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
`;
const frag = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  uniform float uExposure, uSat, uContrast, uVignette, uHalftone, uTime, uCell, uBright, uToneMap, uDrunk, uBloom;
  uniform vec3 uTint, uShadow, uHigh;
  varying vec2 vUv;

  vec3 iRRT(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
  vec3 iACES(vec3 c){
    const mat3 I = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
    const mat3 O = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602));
    c *= uExposure / 0.6;
    return clamp(O * iRRT(I * c), 0.0, 1.0);
  }
  vec3 iSRGB(vec3 c){
    c = clamp(c, 0.0, 1.0);
    return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c));
  }
  vec3 display(vec2 uv){
    vec3 c = texture2D(tMap, uv).rgb;
    c = uToneMap > 0.5 ? iACES(c) : clamp(c * uExposure, 0.0, 1.0);
    return iSRGB(c);
  }
  float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }

  void main(){
    vec2 uv = vUv;
    if (uDrunk > 0.001) {
      uv.x += sin(uv.y * 9.0 + uTime * 2.1) * 0.006 * uDrunk;
      uv.y += cos(uv.x * 7.0 + uTime * 1.7) * 0.005 * uDrunk;
    }
    vec3 c = display(uv);
    if (uDrunk > 0.001) {
      vec2 o = vec2(sin(uTime * 1.3), cos(uTime * 0.9)) * 0.022 * uDrunk;
      c = mix(c, display(uv + o), 0.45 * clamp(uDrunk * 1.6, 0.0, 1.0));
      c = mix(c, c.gbr, 0.18 * uDrunk * (0.5 + 0.5 * sin(uTime * 0.8)));
    }
    if (uBloom > 0.001) {
      vec3 b = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785;
        b += max(display(uv + vec2(cos(a), sin(a)) * uTexel * 14.0) - 0.5, 0.0);
        b += max(display(uv + vec2(cos(a + 0.4), sin(a + 0.4)) * uTexel * 30.0) - 0.5, 0.0);
      }
      c += b * 0.12 * uBloom;
      c = mix(c, vec3(1.0, 0.97, 0.9), 0.1 * uBloom);
    }
    c *= uBright;
    // grade
    c = (c - 0.5) * uContrast + 0.5;
    float l = clamp(luma(c), 0.0, 1.0);
    c = mix(vec3(l), c, uSat);
    c += uShadow * (1.0 - l) * (1.0 - l) * 0.10 + uHigh * l * l * 0.07;
    c *= uTint;
    vec2 q = vUv - 0.5;
    c *= 1.0 - uVignette * dot(q, q) * 1.2;

    if (uHalftone > 0.001) {
      vec3 post = floor(clamp(c,0.0,1.0) * 4.0 + 0.5) / 4.0;
      float pl = luma(post);
      post = mix(vec3(pl), post, 1.6);
      vec2 p = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / uCell;
      vec2 f = fract(p) - 0.5;
      float r = sqrt(clamp(1.0 - luma(c), 0.0, 1.0)) * 0.72;
      float dotMask = smoothstep(r + 0.07, r - 0.07, length(f));
      vec3 paper = mix(clamp(post,0.0,1.0) * 1.15, vec3(1.0, 0.96, 0.85), 0.18);
      vec3 ink = clamp(post, 0.0, 1.0) * 0.28;
      vec3 ht = mix(paper, ink, dotMask);
      // ink outlines from a luminance Sobel
      vec2 t = uTexel * 1.5;
      float a = luma(display(vUv + vec2(-t.x, 0.0))), b = luma(display(vUv + vec2(t.x, 0.0)));
      float d = luma(display(vUv + vec2(0.0, -t.y))), e = luma(display(vUv + vec2(0.0, t.y)));
      float edge = length(vec2(b - a, e - d));
      ht = mix(ht, vec3(0.02), smoothstep(0.08, 0.22, edge));
      c = mix(c, ht, uHalftone);
    }
    c += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.04;
    gl_FragColor = vec4(c, 1.0);
  }
`;

interface Slot {
  rt: THREE.WebGLRenderTarget;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  back: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  rect: { x: number; y: number; w: number; h: number }; // drawing-buffer px, y UP
}

export class Compositor {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private slots: Slot[] = [];
  W = 1;
  H = 1;
  gutter = 8;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color("#000000");
    for (let i = 0; i < MAX_PANELS; i++) {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_VERTS * 3), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(MAX_VERTS * 2), 2));
      const idx: number[] = [];
      for (let k = 1; k < MAX_VERTS - 1; k++) idx.push(0, k, k + 1);
      geo.setIndex(idx);
      const mat = new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: {
          tMap: { value: rt.texture },
          uTexel: { value: new THREE.Vector2() },
          uExposure: { value: 1 },
          uToneMap: { value: 1 },
          uSat: { value: 1 },
          uContrast: { value: 1 },
          uVignette: { value: 0 },
          uHalftone: { value: 0 },
          uTime: { value: 0 },
          uCell: { value: 7 },
          uBright: { value: 1 },
          uDrunk: { value: 0 },
          uBloom: { value: 0 },
          uTint: { value: new THREE.Vector3(1, 1, 1) },
          uShadow: { value: new THREE.Vector3() },
          uHigh: { value: new THREE.Vector3() },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      const back = new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({ color: "#000", depthTest: false, depthWrite: false }));
      back.frustumCulled = false;
      back.visible = false;
      this.scene.add(back, mesh);
      this.slots.push({ rt, mesh, back, rect: { x: 0, y: 0, w: 4, h: 4 } });
    }
  }

  /** Call once per frame with the drawing-buffer size. */
  begin(): void {
    const v = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.W = Math.max(1, v.x);
    this.H = Math.max(1, v.y);
    this.cam.left = 0;
    this.cam.right = this.W;
    this.cam.top = this.H;
    this.cam.bottom = 0;
    this.cam.updateProjectionMatrix();
    this.gutter = Math.max(4, Math.round(this.H * 0.009));
    for (const s of this.slots) s.mesh.visible = s.back.visible = false;
  }

  /** Inset a normalised polygon by the gutter, in px (y up). */
  private toPixels(poly: V2[], g = this.gutter): V2[] {
    const px: V2[] = poly.map(([x, y]) => [x * this.W, (1 - y) * this.H]);
    // make counter-clockwise
    let area = 0;
    for (let i = 0; i < px.length; i++) {
      const a = px[i], b = px[(i + 1) % px.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (area < 0) px.reverse();
    const n = px.length;
    const lines = px.map((a, i) => {
      const b = px[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L, ny = dx / L; // inward normal for CCW
      return { p: [a[0] + nx * g, a[1] + ny * g] as V2, d: [dx, dy] as V2 };
    });
    const out: V2[] = [];
    for (let i = 0; i < n; i++) {
      const l0 = lines[(i - 1 + n) % n], l1 = lines[i];
      const den = l0.d[0] * l1.d[1] - l0.d[1] * l1.d[0];
      if (Math.abs(den) < 1e-6) {
        out.push(l1.p);
        continue;
      }
      const t = ((l1.p[0] - l0.p[0]) * l1.d[1] - (l1.p[1] - l0.p[1]) * l1.d[0]) / den;
      out.push([l0.p[0] + l0.d[0] * t, l0.p[1] + l0.d[1] * t]);
    }
    return out;
  }

  /** Size the panel's render target to its polygon's bounding box; returns aspect ratio. */
  layoutPanel(i: number, poly: V2[]): number {
    const s = this.slots[i];
    const px = this.toPixels(poly);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of px) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(this.W, Math.ceil(x1));
    y1 = Math.min(this.H, Math.ceil(y1));
    const w = Math.max(4, x1 - x0), h = Math.max(4, y1 - y0);
    s.rect = { x: x0, y: y0, w, h };
    if (s.rt.width !== w || s.rt.height !== h) s.rt.setSize(w, h);
    return w / h;
  }

  renderPanel(i: number, scene: THREE.Scene, cam: THREE.Camera): void {
    const r = this.renderer;
    r.setRenderTarget(this.slots[i].rt);
    r.clear();
    r.render(scene, cam);
  }

  panelHeight(i: number): number {
    return this.slots[i].rect.h;
  }

  /** Draw all panels to the screen. */
  composite(panels: PanelDraw[], time: number): void {
    const r = this.renderer;
    panels.forEach((p, i) => {
      const s = this.slots[i];
      const px = this.toPixels(p.poly);
      let cx = 0, cy = 0;
      for (const v of px) {
        cx += v[0];
        cy += v[1];
      }
      cx /= px.length;
      cy /= px.length;
      const pos = s.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const uv = s.mesh.geometry.attributes.uv as THREE.BufferAttribute;
      const ox = p.offset[0] * this.W, oy = -p.offset[1] * this.H;
      for (let k = 0; k < MAX_VERTS; k++) {
        const v = px[Math.min(k, px.length - 1)];
        pos.setXYZ(k, cx + (v[0] - cx) * p.scale + ox, cy + (v[1] - cy) * p.scale + oy, 0);
        uv.setXY(k, (v[0] - s.rect.x) / s.rect.w, (v[1] - s.rect.y) / s.rect.h);
      }
      pos.needsUpdate = true;
      uv.needsUpdate = true;
      if (p.frame) {
        const outer = this.toPixels(p.poly, -this.gutter * 1.4);
        const bp = s.back.geometry.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < MAX_VERTS; k++) {
          const v = outer[Math.min(k, outer.length - 1)];
          bp.setXYZ(k, cx + (v[0] - cx) * p.scale + ox, cy + (v[1] - cy) * p.scale + oy, 0);
        }
        bp.needsUpdate = true;
        s.back.visible = true;
        s.back.renderOrder = i * 2;
      }
      const u = s.mesh.material.uniforms;
      const g = p.grade;
      u.uTexel.value.set(1 / s.rect.w, 1 / s.rect.h);
      u.uExposure.value = r.toneMappingExposure * g.exposure;
      u.uToneMap.value = r.toneMapping === THREE.NoToneMapping ? 0 : 1;
      u.uSat.value = g.sat;
      u.uContrast.value = g.contrast;
      u.uVignette.value = g.vignette;
      u.uHalftone.value = p.halftone;
      u.uTime.value = time;
      u.uCell.value = Math.max(5, this.H / 150);
      u.uBright.value = p.bright;
      u.uDrunk.value = p.drunk ?? 0;
      u.uBloom.value = p.bloom ?? 0;
      u.uTint.value.set(...g.tint);
      u.uShadow.value.set(...g.shadow);
      u.uHigh.value.set(...g.high);
      s.mesh.visible = true;
      s.mesh.renderOrder = i * 2 + 1;
    });
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }

  dispose(): void {
    for (const s of this.slots) {
      s.rt.dispose();
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
      s.back.geometry.dispose();
      s.back.material.dispose();
    }
  }
}

// ---------------------------------------------------------------- layouts (normalised, y down)

const LB = 0.075; // letterbox bar height

export const Layouts = {
  full: (): V2[][] => [
    [
      [0, LB],
      [1, LB],
      [1, 1 - LB],
      [0, 1 - LB],
    ],
  ],
  fullBleed: (): V2[][] => [
    [
      [-0.01, -0.01],
      [1.01, -0.01],
      [1.01, 1.01],
      [-0.01, 1.01],
    ],
  ],
  /** Two panels split by a slanted vertical line. */
  split2: (slant = 0.06, at = 0.5): V2[][] => [
    [
      [0, 0],
      [at + slant, 0],
      [at - slant, 1],
      [0, 1],
    ],
    [
      [at + slant, 0],
      [1, 0],
      [1, 1],
      [at - slant, 1],
    ],
  ],
  /** Wide top panel + two bottom panels. */
  split3: (): V2[][] => [
    [
      [0, 0],
      [1, 0],
      [1, 0.5],
      [0, 0.58],
    ],
    [
      [0, 0.58],
      [0.47, 0.54],
      [0.53, 1],
      [0, 1],
    ],
    [
      [0.47, 0.54],
      [1, 0.5],
      [1, 1],
      [0.53, 1],
    ],
  ],
  /** Four panels around a tilted cross. */
  grid4: (): V2[][] => {
    const c: V2 = [0.52, 0.48];
    const top: V2 = [0.56, 0], bot: V2 = [0.48, 1], left: V2 = [0, 0.52], right: V2 = [1, 0.44];
    return [
      [[0, 0], top, c, left],
      [top, [1, 0], right, c],
      [left, c, bot, [0, 1]],
      [c, right, [1, 1], bot],
    ];
  },
  /** Main panel with a tilted inset in the corner. */
  inset: (): V2[][] => [
    [
      [0, LB],
      [1, LB],
      [1, 1 - LB],
      [0, 1 - LB],
    ],
    [
      [0.62, 0.52],
      [0.96, 0.47],
      [0.97, 0.88],
      [0.64, 0.9],
    ],
  ],
};
