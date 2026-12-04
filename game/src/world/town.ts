// Sirkka village: extruded buildings, street lamps and glowing venue signs.
import * as THREE from "three";
import type { BuildingData, BuildingKind, Pt, VenueData, VenueKind, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import { GlowMap, type LightSource, haloPoints } from "./lights";
import { rng, signedArea, walkPolyline } from "./util";

const CELL_M = 3;      // one window cell = 3 x 3 m of wall
const ATLAS = 8;       // atlas has 8 x 8 cells
const PLAIN_UV = 0.5 / ATLAS; // centre of cell (0,0), which is always a plain wall

const PALETTE: Record<BuildingKind, string[]> = {
  cabin: ["#5b3a24", "#4a2f1d", "#6e4529", "#7a2c20", "#3f2a1c"],
  house: ["#8a3324", "#c9a24a", "#d9d3c4", "#5b3a24", "#4f5d6e", "#7d8a6a"],
  apartments: ["#b8ab95", "#6b4a33", "#8c5a3c", "#c9c0ae"],
  hotel: ["#c7b796", "#5e412c", "#9b4a32"],
  commercial: ["#9b8f80", "#7c5a42", "#a8a39a"],
  industrial: ["#6d6f73", "#7a6f63"],
  other: ["#7c6a58", "#8a8a8a"],
};
const SNOW = new THREE.Color("#eef3fa");
const UNDERSIDE = new THREE.Color("#2a1e16");

/** Accumulates non-indexed triangles with colour and uv. */
class Builder {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  tri(a: number[], b: number[], c: number[], color: THREE.Color, uva = [PLAIN_UV, PLAIN_UV], uvb = uva, uvc = uva): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
    this.uv.push(...uva, ...uvb, ...uvc);
  }
  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, uvs?: number[][]): void {
    // a-b-c-d counter-clockwise seen from the front
    if (uvs) {
      this.tri(a, b, c, color, uvs[0], uvs[1], uvs[2]);
      this.tri(a, c, d, color, uvs[0], uvs[2], uvs[3]);
    } else {
      this.tri(a, b, c, color);
      this.tri(a, c, d, color);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** Window atlas: colour map (walls are tinted by vertex colour) and emissive map (lit windows). */
function windowTextures(): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const px = 64;
  const size = px * ATLAS;
  const r = rng(99);
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return c;
  };
  const cm = mk(), ce = mk();
  const m = cm.getContext("2d")!, e = ce.getContext("2d")!;
  m.fillStyle = "#d8d8d8";
  m.fillRect(0, 0, size, size);
  e.fillStyle = "#000";
  e.fillRect(0, 0, size, size);
  // faint plank lines for a wooden look
  m.strokeStyle = "rgba(0,0,0,0.10)";
  m.lineWidth = 2;
  for (let y = 4; y < size; y += 10) {
    m.beginPath();
    m.moveTo(0, y);
    m.lineTo(size, y);
    m.stroke();
  }
  for (let cy = 0; cy < ATLAS; cy++)
    for (let cx = 0; cx < ATLAS; cx++) {
      if ((cx === 0 && cy === 0) || r() < 0.18) continue;
      // canvas y grows down, texture v grows up: cell row cy is drawn from the bottom
      const x0 = cx * px, y0 = size - (cy + 1) * px;
      const wx = x0 + 18, wy = y0 + 14, ww = 28, wh = 30;
      m.fillStyle = "#f4f1ea"; // white frame
      m.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      m.fillStyle = "#1b2433";
      m.fillRect(wx, wy, ww, wh);
      m.fillStyle = "#f4f1ea";
      m.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      e.fillStyle = "#070b14"; // dark glass still catches a little sky light
      e.fillRect(wx, wy, ww, wh);
      const lit = r();
      if (lit < 0.62) {
        const warm = ["#ffb85a", "#ffcf7a", "#ff9e48", "#ffe0a0"][Math.floor(r() * 4)];
        e.fillStyle = warm;
        e.globalAlpha = 0.6 + r() * 0.4;
        e.fillRect(wx, wy, ww, wh);
        e.globalAlpha = 1;
        e.fillStyle = "#000";
        e.fillRect(wx + ww / 2 - 1, wy, 2, wh);
        // curtains, because cosy
        if (r() < 0.4) {
          e.fillStyle = "rgba(0,0,0,0.5)";
          e.fillRect(wx, wy, 6, wh);
          e.fillRect(wx + ww - 6, wy, 6, wh);
        }
      }
    }
  const map = new THREE.CanvasTexture(cm);
  const emissive = new THREE.CanvasTexture(ce);
  for (const t of [map, emissive]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  return { map, emissive };
}

function addWalls(b: Builder, pts: Pt[], y0: number, y1: number, ground: number, color: THREE.Color): void {
  let along = 0;
  const vs = 1 / (CELL_M * ATLAS);
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    // snap texture so each wall starts on a cell boundary (windows don't get cut at corners)
    const u0 = Math.round(along / CELL_M) * CELL_M * vs;
    const u1 = u0 + len * vs;
    along += len + CELL_M;
    const v0 = (y0 - ground) * vs, v1 = (y1 - ground) * vs;
    b.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], color, [
      [u0, v0], [u1, v0], [u1, v1], [u0, v1],
    ]);
  }
}

function addFlatRoof(roof: Builder, pts: Pt[], y: number): void {
  const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const [i, j, k] of tris) {
    const a = [pts[i][0], y, pts[i][1]], bb = [pts[j][0], y, pts[j][1]], c = [pts[k][0], y, pts[k][1]];
    // make it face up: (b-a) x (c-a) must have +y
    const cy = (bb[2] - a[2]) * (c[0] - a[0]) - (bb[0] - a[0]) * (c[2] - a[2]);
    if (cy > 0) roof.tri(a, bb, c, SNOW);
    else roof.tri(a, c, bb, SNOW);
  }
}

/** Gable roof over the footprint's oriented bounding box; gable ends go into the wall builder. */
function addPitchedRoof(roof: Builder, walls: Builder, pts: Pt[], y: number, color: THREE.Color): void {
  // axis from the longest edge
  let best = 0, ux = 1, uz = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l > best) { best = l; ux = (bx - ax) / l; uz = (bz - az) / l; }
  }
  let vx = -uz, vz = ux;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of pts) {
    const u = x * ux + z * uz, v = x * vx + z * vz;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  if (v1 - v0 > u1 - u0) {
    // ridge must follow the long side: swap axes
    [ux, uz, vx, vz] = [vx, vz, -ux, -uz];
    [u0, u1, v0, v1] = [v0, v1, -u1, -u0];
  }
  const P = (u: number, v: number, h: number) => [u * ux + v * vx, h, u * uz + v * vz];
  const halfW = (v1 - v0) / 2;
  const vm = (v0 + v1) / 2;
  const rise = Math.min(halfW * 0.75, 5);
  const o = 0.6; // overhang
  const top = y + rise;
  const eave = y - o * (rise / halfW);
  const ua = u0 - o, ub = u1 + o;
  // two slopes (top side snow, underside dark wood)
  const s1 = [P(ua, v0 - o, eave), P(ub, v0 - o, eave), P(ub, vm, top), P(ua, vm, top)];
  const s2 = [P(ub, v1 + o, eave), P(ua, v1 + o, eave), P(ua, vm, top), P(ub, vm, top)];
  for (const s of [s1, s2]) {
    // orient so the normal points up
    const n = new THREE.Vector3()
      .subVectors(new THREE.Vector3(...s[1]), new THREE.Vector3(...s[0]))
      .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...s[2]), new THREE.Vector3(...s[0])));
    const q = n.y > 0 ? s : [s[3], s[2], s[1], s[0]];
    roof.quad(q[0], q[1], q[2], q[3], SNOW);
    roof.quad(q[3], q[2], q[1], q[0], UNDERSIDE);
  }
  // gable triangles at both ends (double sided via two windings)
  for (const u of [u0, u1]) {
    const a = P(u, v0, y), b = P(u, v1, y), c = P(u, vm, top);
    walls.tri(a, b, c, color);
    walls.tri(a, c, b, color);
  }
}

const SIGN_COLORS: Record<VenueKind, string> = {
  bar: "#ff4fa3",
  club: "#b46bff",
  restaurant: "#ffcf5a",
  cafe: "#ffa24a",
  hotel: "#e8f1ff",
  shop: "#5ad1ff",
  rental: "#5aff8c",
  sauna: "#ff7a3a",
};

function signMesh(v: VenueData): THREE.Mesh {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = "bold 64px 'Trebuchet MS', 'Segoe UI', sans-serif";
  ctx.font = font;
  const tw = Math.ceil(ctx.measureText(v.name).width);
  c.width = tw + 80;
  c.height = 112;
  const color = SIGN_COLORS[v.kind] ?? "#ffffff";
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(v.name, c.width / 2, c.height / 2 + 3);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fillText(v.name, c.width / 2, c.height / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const h = 1.1;
  const w = (h * c.width) / c.height;
  // Two front-facing planes back to back, so the text reads correctly from both sides.
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false, fog: true });
  const geo = new THREE.PlaneGeometry(w, h);
  const front = new THREE.Mesh(geo, mat);
  const back = new THREE.Mesh(geo, mat);
  back.rotation.y = Math.PI;
  front.add(back);
  return front;
}

export class Town {
  readonly group = new THREE.Group();
  readonly wallMat: THREE.MeshLambertMaterial;
  readonly lampHeadMat: THREE.MeshBasicMaterial;
  lampCount = 0;

  constructor(hf: Heightfield, f: WorldFeatures, q: WorldQueries, glow: GlowMap, lights: LightSource[]) {
    this.group.name = "town";
    const walls = new Builder();
    const roofs = new Builder();
    const r = rng(42);
    const col = new THREE.Color();

    for (const bd of f.buildings) this.addBuilding(bd, hf, walls, roofs, col, r);

    const { map, emissive } = windowTextures();
    this.wallMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map,
      emissiveMap: emissive,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 1.5,
    });
    const wallMesh = new THREE.Mesh(walls.geometry(), this.wallMat);
    const roofMesh = new THREE.Mesh(roofs.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    wallMesh.name = "buildings";
    roofMesh.name = "roofs";
    this.group.add(wallMesh, roofMesh);

    // ---- street lamps along main roads and streets
    const lampPos: number[] = [];
    const lampDir: number[] = [];
    for (const road of f.roads) {
      if (road.kind !== "main" && road.kind !== "street") continue;
      walkPolyline(road.points, 32, 8 + r() * 10, (x, z, dx, dz) => {
        const side = road.width / 2 + 1.2;
        const lx = x - dz * side, lz = z + dx * side;
        if (q.nearBuilding(lx, lz, 1.5)) return;
        lampPos.push(lx, hf.heightAt(lx, lz), lz);
        lampDir.push(dz, -dx);
      });
    }
    const n = lampPos.length / 3;
    this.lampCount = n;
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 6, 6, 1, true).translate(0, 3, 0);
    const headGeo = new THREE.BoxGeometry(0.55, 0.18, 0.3).translate(0, 5.9, 0.35);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: "#2b2f36" }), n);
    this.lampHeadMat = new THREE.MeshBasicMaterial({ color: "#ffd9a0", toneMapped: false });
    const heads = new THREE.InstancedMesh(headGeo, this.lampHeadMat, n);
    const m = new THREE.Matrix4();
    const halo: number[] = [];
    const warm = new THREE.Color("#ffc27a");
    for (let i = 0; i < n; i++) {
      const x = lampPos[i * 3], y = lampPos[i * 3 + 1], z = lampPos[i * 3 + 2];
      // head points towards the road
      const yaw = Math.atan2(lampDir[i * 2], lampDir[i * 2 + 1]);
      m.makeRotationY(yaw).setPosition(x, y, z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      const hx = x + lampDir[i * 2] * 0.35, hz = z + lampDir[i * 2 + 1] * 0.35;
      halo.push(hx, y + 5.8, hz);
      glow.add(hx, hz, 13, 0.75);
      lights.push({ x: hx, y: y + 5.5, z: hz, color: warm, intensity: 70, distance: 22 });
    }
    poles.computeBoundingSphere();
    heads.computeBoundingSphere();
    this.group.add(poles, heads, haloPoints(halo, "#ffcf8a", 3.2));

    // ---- venue signs
    const signHalo: number[] = [];
    for (const v of f.venues) {
      let dx = v.door[0] - v.x, dz = v.door[1] - v.z;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
      const gx = v.door[0] + dx * 0.4, gz = v.door[1] + dz * 0.4;
      const gy = hf.heightAt(v.door[0], v.door[1]);
      const sign = signMesh(v);
      sign.position.set(gx, gy + 3.4, gz);
      sign.rotation.y = Math.atan2(dx, dz);
      sign.name = "sign:" + v.id;
      this.group.add(sign);
      const c = new THREE.Color(SIGN_COLORS[v.kind] ?? "#ffffff").lerp(warm, 0.5);
      lights.push({ x: gx + dx * 1.5, y: gy + 3, z: gz + dz * 1.5, color: c, intensity: 90, distance: 18 });
      glow.add(gx + dx * 2, gz + dz * 2, 9, 0.8);
      signHalo.push(gx + dx * 0.6, gy + 2.6, gz + dz * 0.6);
    }
    this.group.add(haloPoints(signHalo, "#ffb070", 5));
  }

  private addBuilding(bd: BuildingData, hf: Heightfield, walls: Builder, roofs: Builder, col: THREE.Color, r: () => number): void {
    let pts = bd.points;
    if (pts.length < 3) return;
    // outward normal of edge (dx,dz) is (-dz,dx) when the signed area is negative
    if (signedArea(pts) > 0) pts = pts.slice().reverse();
    let ground = Infinity;
    for (const [x, z] of pts) ground = Math.min(ground, hf.heightAt(x, z));
    const area = Math.abs(signedArea(pts));
    const height = Math.max(2.6, bd.height || bd.levels * 3 || 3);
    const pal = PALETTE[bd.kind] ?? PALETTE.other;
    col.set(pal[Math.floor(r() * pal.length)]);
    col.multiplyScalar(0.9 + r() * 0.2);
    const color = col.clone();
    const top = ground + height;
    addWalls(walls, pts, ground - 3, top, ground, color);
    const pitched = bd.kind === "cabin" || bd.kind === "house" || (area < 160 && bd.kind !== "industrial");
    if (pitched) addPitchedRoof(roofs, walls, pts, top, color);
    else addFlatRoof(roofs, pts, top);
  }

  setNight(n: number): void {
    this.wallMat.emissiveIntensity = 0.9 + 0.9 * n;
    // Not physical: brighten the (dark) wall albedo at night so streets stay readable.
    this.wallMat.color.setScalar(1.3 + 2.2 * n);
  }
}
