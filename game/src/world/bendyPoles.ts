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

interface InstancePart {
  mesh: THREE.InstancedMesh;
  index: number;
}

type PartOf = (index: number) => InstancePart | null;

interface Pole {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  y: number;
  z: number;
  plate?: PartOf;
}

interface Slot {
  pole: Pole | null;
  plate: InstancePart | null;
  rest: THREE.Matrix4;
  plateRest: THREE.Matrix4;
  range: { start: number; count: number };
  plateRange: { start: number; count: number };
  dx: number;
  dz: number;
  lean: number;
  speed: number;
  want: number;
  pushed: boolean;
  /** Upright again; the slot is free once that has been drawn. */
  done: boolean;
}

const newSlot = (): Slot => ({
  pole: null,
  plate: null,
  rest: new THREE.Matrix4(),
  plateRest: new THREE.Matrix4(),
  range: { start: 0, count: 16 },
  plateRange: { start: 0, count: 16 },
  dx: 0,
  dz: 1,
  lean: 0,
  speed: 0,
  want: 0,
  pushed: false,
  done: false,
});

const key = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);
const cellOf = (v: number): number => Math.floor(v / CELL_M);

const axis = new THREE.Vector3();
const turn = new THREE.Matrix4();
const bent = new THREE.Matrix4();

/** Thin plastic poles in the snow: whoever goes through one lays it down, and it springs up again behind them. */
export class BendyPoles {
  private cells = new Map<number, Pole[]>();
  private slots = Array.from({ length: SLOTS }, newSlot);

  /** `plate` finds what hangs on a pole, once it is there. */
  add(mesh: THREE.InstancedMesh, plate?: PartOf): void {
    const at = mesh.instanceMatrix.array;
    for (let index = 0; index < mesh.count; index++) {
      const pole: Pole = { mesh, index, x: at[index * 16 + 12], y: at[index * 16 + 13], z: at[index * 16 + 14], plate };
      const k = key(cellOf(pole.x), cellOf(pole.z));
      const cell = this.cells.get(k);
      if (cell) cell.push(pole);
      else this.cells.set(k, [pole]);
    }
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
      if (s.done) {
        if (!waits(s.pole.mesh, s.range) && !(s.plate && waits(s.plate.mesh, s.plateRange))) s.pole = null;
        continue;
      }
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
      s.done = s.lean === 0;
    }
  }

  private push(pole: Pole, dx: number, dz: number, want: number): void {
    const s = this.slotOf(pole);
    if (!s) return;
    s.dx = dx;
    s.dz = dz;
    s.want = want;
    s.pushed = true;
    s.done = false;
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
    free.done = false;
    pole.mesh.getMatrixAt(pole.index, free.rest);
    free.plate = pole.plate?.(pole.index) ?? null;
    free.plate?.mesh.getMatrixAt(free.plate.index, free.plateRest);
    return free;
  }

  private draw(s: Slot): void {
    const pole = s.pole!;
    turn.makeRotationAxis(axis.set(s.dz, 0, -s.dx), s.lean);
    write(pole.mesh, pole.index, s.rest, s.range);
    if (s.plate) write(s.plate.mesh, s.plate.index, s.plateRest, s.plateRange);
  }
}

const waits = (mesh: THREE.InstancedMesh, range: Slot["range"]): boolean => mesh.instanceMatrix.updateRanges.includes(range);

function write(mesh: THREE.InstancedMesh, index: number, rest: THREE.Matrix4, range: { start: number; count: number }): void {
  bent.multiplyMatrices(turn, rest);
  const from = rest.elements,
    to = bent.elements;
  to[12] = from[12];
  to[13] = from[13];
  to[14] = from[14];
  mesh.setMatrixAt(index, bent);
  const attr = mesh.instanceMatrix;
  range.start = index * 16;
  range.count = 16;
  if (!attr.updateRanges.includes(range)) attr.updateRanges.push(range);
  attr.needsUpdate = true;
}

export const bendyPoles = new BendyPoles();
