/** The corner of the picture's near edge is this far from the camera. */
export const NEAR_EDGE_M = 0.4;

export class Grid {
  readonly cells: (number[] | undefined)[];
  readonly dim: number;
  constructor(
    private half: number,
    private cell: number,
  ) {
    this.dim = Math.ceil((half * 2) / cell);
    this.cells = new Array(this.dim * this.dim);
  }
  private ci(v: number): number {
    const c = Math.floor((v + this.half) / this.cell);
    return c < 0 ? 0 : c >= this.dim ? this.dim - 1 : c;
  }
  insertBox(id: number, x0: number, z0: number, x1: number, z1: number): void {
    const cx0 = this.ci(x0),
      cx1 = this.ci(x1),
      cz0 = this.ci(z0),
      cz1 = this.ci(z1);
    for (let cz = cz0; cz <= cz1; cz++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = cz * this.dim + cx;
        const list = this.cells[k];
        if (!list) this.cells[k] = [id];
        else if (list[list.length - 1] !== id) list.push(id);
      }
  }
  at(x: number, z: number): number[] | undefined {
    return this.cells[this.ci(z) * this.dim + this.ci(x)];
  }
}
