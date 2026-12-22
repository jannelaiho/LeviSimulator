import * as THREE from "three";

type V3 = readonly [number, number, number];
export const BEASTS = ["reindeer"] as const;
export type BeastKind = (typeof BEASTS)[number];

export const BONE = {
  hips: 0,
  chest: 1,
  neck: 2,
  nape: 3,
  head: 4,
  jaw: 5,
  ear: [6, 7],
  tail: 8,
  tailTip: 9,
  upper: [10, 13, 16, 19],
  lower: [11, 14, 17, 20],
  foot: [12, 15, 18, 21],
} as const;
export const BONES = 22;

interface BeastJoints {
  hips: V3;
  chest: V3;
  neck: V3;
  nape: V3;
  head: V3;
  jaw: V3;
  ear: V3;
  tail: V3;
  tailTip: V3;
  fore: V3;
  shin: V3;
  toe: V3;
  thigh: V3;
  hock: V3;
  heel: V3;
}
interface Header {
  scale: number;
  bones: number;
  joints: BeastJoints;
  levels: { verts: number; index: number }[];
}
export interface BeastData {
  /** Where each bone turns, in the sculpted pose. */
  pivots: THREE.Vector3[];
  levels: THREE.BufferGeometry[];
}

const VERTEX = 24;
const loaded = new Map<BeastKind, BeastData>();

export function beastData(kind: BeastKind): BeastData {
  const d = loaded.get(kind);
  if (!d) throw new Error(`animal body not loaded: ${kind}`);
  return d;
}

function pivotsOf(j: BeastJoints): THREE.Vector3[] {
  const p: THREE.Vector3[] = [];
  const at = (bone: number, [x, y, z]: V3, side = 1) => {
    p[bone] = new THREE.Vector3(x * side, y, z);
  };
  at(BONE.hips, j.hips);
  at(BONE.chest, j.chest);
  at(BONE.neck, j.neck);
  at(BONE.nape, j.nape);
  at(BONE.head, j.head);
  at(BONE.jaw, j.jaw);
  at(BONE.tail, j.tail);
  at(BONE.tailTip, j.tailTip);
  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    at(BONE.ear[i], j.ear, side);
    at(BONE.upper[i], j.fore, side);
    at(BONE.lower[i], j.shin, side);
    at(BONE.foot[i], j.toe, side);
    at(BONE.upper[i + 2], j.thigh, side);
    at(BONE.lower[i + 2], j.hock, side);
    at(BONE.foot[i + 2], j.heel, side);
  }
  return p;
}

function parseBeast(file: ArrayBuffer): BeastData {
  const bytes = new DataView(file);
  const headLength = bytes.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headLength))) as Header;
  if (head.bones !== BONES) throw new Error("animal body: wrong bone count");
  let at = 4 + headLength;
  const levels = head.levels.map(({ verts, index }) => {
    const position = new Float32Array(verts * 3);
    const normal = new Int8Array(verts * 4);
    const part = new Uint8Array(verts);
    const paint = new Uint8Array(verts * 4);
    const bone = new Uint8Array(verts * 4);
    const weight = new Uint8Array(verts * 4);
    for (let v = 0; v < verts; v++, at += VERTEX) {
      for (let k = 0; k < 3; k++) {
        position[v * 3 + k] = bytes.getInt16(at + k * 2, true) / head.scale;
        normal[v * 4 + k] = bytes.getInt8(at + 8 + k);
      }
      part[v] = bytes.getUint8(at + 6);
      for (let k = 0; k < 4; k++) {
        paint[v * 4 + k] = bytes.getUint8(at + 12 + k);
        bone[v * 4 + k] = bytes.getUint8(at + 16 + k);
        weight[v * 4 + k] = bytes.getUint8(at + 20 + k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(normal, 4, true));
    g.setAttribute("aPart", new THREE.BufferAttribute(part, 1));
    g.setAttribute("aPaint", new THREE.BufferAttribute(paint, 4));
    g.setAttribute("aBone", new THREE.BufferAttribute(bone, 4));
    g.setAttribute("aWeight", new THREE.BufferAttribute(weight, 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file.slice(at, at + index * 2)), 1));
    at += Math.ceil(index / 2) * 4;
    return g;
  });
  return { pivots: pivotsOf(head.joints), levels };
}

export function installBeast(kind: BeastKind, file: ArrayBuffer): BeastData {
  const data = parseBeast(file);
  loaded.set(kind, data);
  return data;
}

const files = (): Record<BeastKind, string> => ({
  reindeer: new URL("./reindeer.bin", import.meta.url).href,
});

async function loadBeast(kind: BeastKind): Promise<void> {
  if (loaded.has(kind)) return;
  const r = await fetch(files()[kind]);
  if (!r.ok) throw new Error(`animal body ${kind}: ${r.status}`);
  installBeast(kind, await r.arrayBuffer());
}

export async function loadBeasts(): Promise<void> {
  await Promise.all(BEASTS.map(loadBeast));
}
