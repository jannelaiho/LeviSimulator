import * as THREE from "three";
import { segDist } from "../sim/dist";

const CELL_M = 6;
const SLOTS = 24;
const FAST_MPS = 3;
/** Beyond this between two frames somebody was moved, not skiing. */
const JUMP_M = 8;
const FLAT_RAD = 1.4;
const HIP_M = 0.55;
const POLE_TOP_M = 1.4;
const PUSH_RATE = 45;
const SPRING = 90;
const DAMPING = 7;
const AT_REST = 0.004;

interface UploadRange {
  start: number;
  count: number;
}

/** One instance and its own part of the upload, which may wait long for a mesh that is not in the picture. */
export interface InstancePart {
  mesh: THREE.InstancedMesh;
  index: number;
  /** null when the whole mesh is uploaded every frame anyway */
  range: UploadRange | null;
}

export const instancePart = (mesh: THREE.InstancedMesh, index: number): InstancePart => ({ mesh, index, range: { start: index * 16, count: 16 } });

type PartOf = (index: number) => InstancePart | null;

interface Pole extends InstancePart {
  x: number;
  y: number;
  z: number;
  plate?: PartOf;
}

const placeOf = (at: ArrayLike<number>, index: number) => ({ x: at[index * 16 + 12], y: at[index * 16 + 13], z: at[index * 16 + 14] });

interface Slot {
  pole: Pole | null;
  plate: InstancePart | null;
  rest: THREE.Matrix4;
  plateRest: THREE.Matrix4;
  dx: number;
  dz: number;
  lean: number;
  speed: number;
  want: number;
  pushed: boolean;
}

const newSlot = (): Slot => ({
  pole: null,
  plate: null,
  rest: new THREE.Matrix4(),
  plateRest: new THREE.Matrix4(),
  dx: 0,
  dz: 1,
  lean: 0,
  speed: 0,
  want: 0,
  pushed: false,
});

const key = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);
const cellOf = (v: number): number => Math.floor(v / CELL_M);

const axis = new THREE.Vector3();
const turn = new THREE.Matrix4();
const bent = new THREE.Matrix4();

/** Thin plastic poles in the snow: whoever goes through one lays it down, and it springs up again behind them. */
export class BendyPoles {
  private cells = new Map<number, Pole[]>();
  private followed = new Map<THREE.InstancedMesh, Pole[]>();
  private slots = Array.from({ length: SLOTS }, newSlot);

  /** `plate` finds what hangs on a pole, once it is there. */
  add(mesh: THREE.InstancedMesh, plate?: PartOf): void {
    const at = mesh.instanceMatrix.array;
    for (let index = 0; index < mesh.count; index++) {
      this.put({ ...instancePart(mesh, index), ...placeOf(at, index), plate });
    }
  }

  /** The poles of a mesh that is written anew every frame: call it after each writing. */
  follow(mesh: THREE.InstancedMesh, plate?: PartOf): void {
    const at = mesh.instanceMatrix.array;
    let poles = this.followed.get(mesh);
    if (!poles) this.followed.set(mesh, (poles = []));
    let same = poles.length === mesh.count;
    for (let i = 0; i < poles.length && same; i++) same = poles[i].x === at[i * 16 + 12] && poles[i].y === at[i * 16 + 13] && poles[i].z === at[i * 16 + 14];
    if (!same) {
      for (const pole of poles) this.take(pole);
      poles.length = 0;
      for (let index = 0; index < mesh.count; index++) poles.push(this.put({ mesh, index, range: null, ...placeOf(at, index), plate }));
    }
    for (let i = 0; i < SLOTS; i++) if (this.slots[i].pole?.mesh === mesh) this.draw(this.slots[i]);
  }

  private put(pole: Pole): Pole {
    const k = key(cellOf(pole.x), cellOf(pole.z));
    const cell = this.cells.get(k);
    if (cell) cell.push(pole);
    else this.cells.set(k, [pole]);
    return pole;
  }

  private take(pole: Pole): void {
    const cell = this.cells.get(key(cellOf(pole.x), cellOf(pole.z)))!;
    cell.splice(cell.indexOf(pole), 1);
    for (const s of this.slots) if (s.pole === pole) s.pole = null;
  }

  /** Somebody `r` metres wide went from a to b, with their feet at `y`. */
  pass(ax: number, az: number, bx: number, bz: number, y: number, r: number, dt: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    if (len > JUMP_M || !(dt > 0)) return;
    const fast = len / dt > FAST_MPS;
    const x1 = cellOf(Math.max(ax, bx) + r),
      z1 = cellOf(Math.max(az, bz) + r);
    for (let cx = cellOf(Math.min(ax, bx) - r); cx <= x1; cx++)
      for (let cz = cellOf(Math.min(az, bz) - r); cz <= z1; cz++) {
        const cell = this.cells.get(key(cx, cz));
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const pole = cell[i];
          const d = segDist(pole.x, pole.z, ax, az, bx, bz);
          if (d >= r || y > pole.y + POLE_TOP_M || y < pole.y - POLE_TOP_M) continue;
          if (fast) this.push(pole, (bx - ax) / len, (bz - az) / len, FLAT_RAD);
          else {
            const away = Math.hypot(pole.x - bx, pole.z - bz);
            if (away > 1e-3) this.push(pole, (pole.x - bx) / away, (pole.z - bz) / away, Math.atan2(r - d, HIP_M));
          }
        }
      }
  }

  step(dt: number): void {
    const t = Math.min(dt, 1 / 30);
    for (let i = 0; i < SLOTS; i++) {
      const s = this.slots[i];
      if (!s.pole) continue;
      if (s.pushed) {
        s.lean += (s.want - s.lean) * (1 - Math.exp(-PUSH_RATE * dt));
        s.speed = 0;
        s.pushed = false;
      } else {
        s.speed += (-SPRING * s.lean - DAMPING * s.speed) * t;
        s.lean += s.speed * t;
        if (Math.abs(s.lean) < AT_REST && Math.abs(s.speed) < AT_REST * 10) s.lean = 0;
      }
      this.draw(s);
      if (s.lean === 0) s.pole = null;
    }
  }

  private push(pole: Pole, dx: number, dz: number, want: number): void {
    const s = this.slotOf(pole);
    if (!s) return;
    s.dx = dx;
    s.dz = dz;
    s.want = want;
    s.pushed = true;
  }

  private slotOf(pole: Pole): Slot | null {
    let free: Slot | null = null;
    for (let i = 0; i < SLOTS; i++) {
      const s = this.slots[i];
      if (s.pole === pole) return s;
      if (!s.pole) free = s;
    }
    if (!free) return null;
    free.pole = pole;
    free.lean = free.speed = 0;
    pole.mesh.getMatrixAt(pole.index, free.rest);
    free.plate = pole.plate?.(pole.index) ?? null;
    if (!free.plate) return free;
    const other = this.sharing(free);
    if (other) free.plateRest.copy(other.plateRest);
    else free.plate.mesh.getMatrixAt(free.plate.index, free.plateRest);
    return free;
  }

  /** The bent pole that holds the same plate as `s`. */
  private sharing(s: Slot): Slot | null {
    for (let i = 0; i < SLOTS; i++) {
      const o = this.slots[i];
      if (o !== s && o.pole && o.plate && o.plate.mesh === s.plate!.mesh && o.plate.index === s.plate!.index) return o;
    }
    return null;
  }

  private draw(s: Slot): void {
    turn.makeRotationAxis(axis.set(s.dz, 0, -s.dx), s.lean);
    write(s.pole!, s.rest);
    if (!s.plate) return;
    const other = this.sharing(s);
    if (!other || Math.abs(s.lean) >= Math.abs(other.lean)) write(s.plate, s.plateRest);
  }
}

function write({ mesh, index, range }: InstancePart, rest: THREE.Matrix4): void {
  bent.multiplyMatrices(turn, rest);
  const from = rest.elements,
    to = bent.elements;
  to[12] = from[12];
  to[13] = from[13];
  to[14] = from[14];
  mesh.setMatrixAt(index, bent);
  const attr = mesh.instanceMatrix;
  if (range) {
    range.start = index * 16;
    range.count = 16;
    if (!attr.updateRanges.includes(range)) attr.updateRanges.push(range);
  }
  attr.needsUpdate = true;
}

export const bendyPoles = new BendyPoles();
