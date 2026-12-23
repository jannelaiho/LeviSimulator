import * as THREE from "three";
import { bevelBox } from "../world/mesh";
import type { BuiltMesh } from "./models";
import { cutPart, geometryOf } from "./doorCut";
import { colorize, type Doorway, mergeParts, type Role, VMAT, type VPart, type VShape } from "./vehicleLook";

export interface Skin {
  mesh: THREE.Mesh;
  built: BuiltMesh;
}

const WIDE_OPEN = 1.1;
const SLIDES_OUT = 0.09;
const LINING = 0.07;
const SILL_UP = 0.06;

type DoorMat = "paint" | "matte" | "shiny" | "glass";
type Piece = { geo: THREE.BufferGeometry; mat: DoorMat };
interface Opened {
  skins: Map<BuiltMesh, THREE.BufferGeometry>;
  doors: { door: Doorway; index: number; pieces: Piece[] }[];
  inside: THREE.BufferGeometry;
}

const shared = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  g.userData.shared = true;
  return g;
};

const painted = (role: Role, geo: THREE.BufferGeometry): VPart => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  return { geo: colorize(g, role), role };
};
const block = (role: Role, w: number, h: number, d: number, x: number, y: number, z: number): VPart =>
  painted(role, bevelBox(w, h, d, Math.min(w, h, d) * 0.3).translate(x, y, z));

/** The walls of the doorway, seen from its open side. */
function hollow(d: Doorway): THREE.BufferGeometry {
  const out = d.side * (d.outside - 0.03),
    mid = -d.side * 0.05;
  const high = Math.max(...d.edge.map(([, y]) => y));
  const topFront = Math.min(...d.edge.filter(([, y]) => y === high).map(([z]) => z));
  const ceiling = d.solid ? high : d.belt + 0.012;
  const ring: [number, number][] = [
    [d.front, d.floorY],
    [d.front, d.belt],
    ...(d.solid ? ([[topFront, high]] as [number, number][]) : []),
    [d.back, ceiling],
    [d.back, d.floorY],
  ];
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], e: number[]) => {
    const flip = d.side < 0;
    for (const p of flip ? [a, c, b, a, e, c] : [a, b, c, a, c, e]) pos.push(...p);
  };
  for (let i = 0; i < ring.length; i++) {
    const [z, y] = ring[i],
      [z2, y2] = ring[(i + 1) % ring.length];
    if (!d.solid && i === 1) continue;
    quad([out, y, z], [out, y2, z2], [mid, y2, z2], [mid, y, z]);
  }
  for (let i = 1; i + 1 < ring.length; i++) {
    const [a, b, c] = [ring[0], ring[i], ring[i + 1]].map(([z, y]) => [mid, y, z]);
    pos.push(...(d.side < 0 ? [...a, ...c, ...b] : [...a, ...b, ...c]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function insideOf(d: Doorway): VPart[] {
  const x = d.side * 0.42;
  const seatTop = d.solid ? d.belt + 0.55 : d.belt;
  const out = [painted("trim", hollow(d))];
  out.push(block("black", 0.1, SILL_UP * 2, d.back - d.front, d.side * (d.outside - 0.09), d.edge[0][1], (d.front + d.back) / 2));
  out.push(block("seat", 0.46, seatTop - d.floorY, 0.12, x, (seatTop + d.floorY) / 2, Math.min(d.seat + 0.08, d.back - 0.07)));
  return out;
}

function liningOf(d: Doorway): VPart[] {
  const low = d.edge[0][1];
  const x = d.side * (d.outside - 0.015 - LINING / 2);
  const mid = (d.front + d.back) / 2,
    long = d.back - d.front - 0.03;
  return [
    block("trim", LINING, d.belt - low - 0.02, long, x, (low + d.belt) / 2, mid),
    block("black", 0.06, 0.06, long * 0.45, x - d.side * 0.055, d.belt - 0.2, mid + 0.05),
  ];
}

const cache = new WeakMap<VShape, Map<number, Opened>>();
function openedShape(shape: VShape, which: number, skins: readonly Skin[]): Opened {
  let ways = cache.get(shape);
  if (!ways) cache.set(shape, (ways = new Map()));
  const hit = ways.get(which);
  if (hit) return hit;
  const index = shape.doors!.map((_, i) => i).filter((i) => which & (1 << i));
  const doors = index.map((i) => shape.doors![i]);
  const pieces = doors.map((d) => ({ paint: [] as VPart[], glass: [] as VPart[], shiny: [] as VPart[], matte: liningOf(d) }));
  const cutSkins: Opened["skins"] = new Map();
  for (const { built } of skins) {
    const left: VPart[] = [];
    let cut = false;
    for (const part of built.parts) {
      const got = cutPart(part, doors);
      if (part.atDoor === "floor") cut = true;
      got.pieces.forEach((faces, i) => {
        const geo = geometryOf(faces);
        if (!geo) return;
        cut = true;
        const mat = built.mat === "paint" || built.mat === "glass" || built.mat === "shiny" ? built.mat : "matte";
        pieces[i][mat].push({ geo, role: part.role });
      });
      const geo = geometryOf(got.stays);
      if (geo) left.push({ geo, role: part.role });
    }
    if (!cut) continue;
    const geo = mergeParts(left) ?? new THREE.BufferGeometry();
    geo.translate(-built.pos.x, -built.pos.y, -built.pos.z);
    cutSkins.set(built, shared(geo));
  }
  const out: Opened = {
    skins: cutSkins,
    doors: doors.map((door, i) => ({
      door,
      index: index[i],
      pieces: (Object.keys(pieces[i]) as DoorMat[]).flatMap((mat) => {
        const geo = mergeParts(pieces[i][mat]);
        return geo ? [{ mat, geo: shared(geo.translate(-hingeX(door), 0, -door.front)) }] : [];
      }),
    })),
    inside: shared(mergeParts(doors.flatMap(insideOf))!),
  };
  ways.set(which, out);
  return out;
}
const shellLength = ({ built }: Skin): number => {
  if (built.mat !== "paint") return 0;
  if (!built.geo.boundingBox) built.geo.computeBoundingBox();
  const { min, max } = built.geo.boundingBox!;
  return max.z - min.z;
};
const hingeX = (d: Doorway): number => d.side * (d.outside - 0.05);

/** The doors of one vehicle. Shut, they are part of its body and cost nothing. */
export class DoorSet {
  private readonly asked: number[];
  private which = 0;
  private group: THREE.Group | null = null;
  private readonly shell: Skin;
  private readonly leaves: { index: number; door: Doorway; hinge: THREE.Group }[] = [];

  constructor(
    private readonly shape: VShape,
    private readonly skins: readonly Skin[],
  ) {
    this.asked = shape.doors!.map(() => 0);
    this.shell = skins.reduce((a, b) => (shellLength(b) > shellLength(a) ? b : a));
  }

  /** Asks for a door to stand open this frame, from 0 to 1. A door that nobody asks for is shut. */
  swing(index: number, open: number): void {
    this.asked[index] = Math.max(this.asked[index], open);
  }

  get moving(): boolean {
    return this.which !== 0 || this.asked.some((open) => open > 0);
  }

  /** `far`: the body is drawn as one plain piece. */
  update(body: THREE.Object3D, paint: THREE.Material, far = false): void {
    let which = 0;
    for (let i = 0; i < this.asked.length; i++) if (!far && this.asked[i] > 0.01) which |= 1 << i;
    if (which !== this.which) this.fit(which, body, paint);
    if (this.group) {
      // a dent squeezes the body along its length, and the doorway with it
      const { mesh, built } = this.shell;
      this.group.scale.copy(mesh.scale);
      this.group.position.copy(built.pos).multiply(mesh.scale).negate().add(mesh.position);
    }
    for (const { index: i, door, hinge } of this.leaves) {
      const open = this.asked[i];
      if (door.slides) {
        hinge.position.x = hingeX(door) + door.side * SLIDES_OUT * Math.min(1, open * 5);
        hinge.position.z = door.front + (door.back - door.front) * 0.92 * open;
      } else hinge.rotation.y = door.side * WIDE_OPEN * open;
    }
    for (let i = 0; i < this.asked.length; i++) this.asked[i] = 0;
  }

  get shut(): boolean {
    for (const a of this.asked) if (a > 0.01) return false;
    return this.which === 0;
  }

  private fit(which: number, body: THREE.Object3D, paint: THREE.Material): void {
    this.which = which;
    this.group?.removeFromParent();
    this.group = null;
    this.leaves.length = 0;
    const opened = which ? openedShape(this.shape, which, this.skins) : null;
    for (const { mesh, built } of this.skins) mesh.geometry = opened?.skins.get(built) ?? built.geo;
    if (!opened) return;
    const shade = this.skins.some((s) => s.mesh.castShadow);
    const group = new THREE.Group();
    const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = shade;
      to.add(mesh);
    };
    add(group, opened.inside, VMAT.matte);
    for (const { door, index, pieces } of opened.doors) {
      const hinge = new THREE.Group();
      hinge.position.set(hingeX(door), 0, door.front);
      for (const p of pieces) add(hinge, p.geo, p.mat === "paint" ? paint : VMAT[p.mat]);
      group.add(hinge);
      this.leaves.push({ index, door, hinge });
    }
    body.add(group);
    this.group = group;
  }
}
