import type { GeoBag, Seen } from "./geo";
import { shade } from "./buildKit";
import { Rand } from "./layout";
import type { Finish } from "./surfaces";
import { LOW_END } from "../ui/device";

const PLAIN: Finish = { surface: "none" };
type Pack = "carton" | "bag" | "tin" | "jar" | "loaf";
/** How it is packed, its colour, the colour of its label or lid, width and height in metres. */
type Product = readonly [Pack, string, string, number, number];

export const DEPARTMENTS: Record<string, readonly Product[]> = {
  SALMIAKKI: [
    ["carton", "#17181a", "#f1efe8", 0.09, 0.15],
    ["bag", "#1d1e21", "#c8a030", 0.14, 0.23],
    ["tin", "#141517", "#f1efe8", 0.09, 0.11],
    ["carton", "#eeebe2", "#17181a", 0.11, 0.2],
    ["bag", "#26272b", "#b5342b", 0.15, 0.25],
  ],
  SNACKS: [
    ["bag", "#b9382c", "#f2dfa0", 0.17, 0.27],
    ["bag", "#2c5e93", "#f1efe8", 0.17, 0.25],
    ["tin", "#c98a2b", "#7a2a22", 0.08, 0.24],
    ["bag", "#4c7a4a", "#f1efe8", 0.16, 0.26],
    ["carton", "#e6d9b8", "#b9382c", 0.13, 0.19],
    ["jar", "#8f3a2a", "#e9e4d6", 0.09, 0.14],
  ],
  SAUSAGE: [
    ["tin", "#b2452f", "#efe9d8", 0.1, 0.12],
    ["jar", "#dba52f", "#b2322a", 0.08, 0.16],
    ["carton", "#a65a44", "#f1efe8", 0.15, 0.2],
    ["tin", "#35608a", "#efe9d8", 0.1, 0.12],
    ["jar", "#7d9150", "#e9e4d6", 0.1, 0.18],
  ],
  "RYE BREAD": [
    ["loaf", "#5d3a24", "#2b1a11", 0.23, 0.23],
    ["bag", "#7b5233", "#efe6d0", 0.17, 0.2],
    ["loaf", "#6e472c", "#2b1a11", 0.21, 0.21],
    ["carton", "#d2ae6c", "#a8362b", 0.14, 0.22],
    ["bag", "#8a6139", "#3f6b4b", 0.16, 0.21],
  ],
};
const SPINE_TOP = 1.9;
const BOARD_APART = 0.42;
const SHELF_DEEP = 0.22;
/** How far in from the ends of a shelf the backs of its goods can be seen, looking in past its spine: round ones stand at the front, with room behind. */
const END_VIEW: Record<Pack, number> = { carton: 0.3, bag: 0.3, loaf: 0.3, tin: 1.4, jar: 1.4 };
export const GAP_SHADE = 0.55;
const ROUND = LOW_END ? 6 : 8;

type Beside = readonly [before: boolean, after: boolean];

/** `x` is the front of the shelf's goods and `out` the way they face; `open` goods can be seen from behind too, and those near an `end` of the shelf from that side. */
function pack(
  b: GeoBag,
  [kind, body, label, w, h]: Product,
  x: number,
  out: number,
  y: number,
  z: number,
  diamond: boolean,
  open: boolean,
  end: -1 | 0 | 1,
  beside: Beside,
): void {
  const mid = x - (out * SHELF_DEEP) / 2;
  const along = w - 0.012;
  const back: Seen = (nx, _, nz) => open || (end !== 0 && nz * end > -0.1) || nx * out > (LOW_END && beside[nz < 0 ? 0 : 1] ? -0.1 : -0.6);
  const front: Seen = (nx) => nx * out > 0.6;
  const standing: Seen = (nx, ny, nz) => ny > -0.95 && back(nx, ny, nz);
  const wall: Seen = (nx, ny, nz) => Math.abs(ny) < 0.6 && back(nx, ny, nz);
  const packed: Seen = (nx, ny, nz) => standing(nx, ny, nz) && !(Math.abs(nz) > 0.6 && beside[nz < 0 ? 0 : 1]);
  if (kind === "carton") {
    b.showing(packed, () => b.box(mid, y, z, SHELF_DEEP, h, along, body));
    b.showing(front, () => {
      if (diamond) b.box(x, y + h * 0.32, z, 0.008, along * 0.5, along * 0.5, label, "solid", Math.PI / 4);
      else b.box(x, y + h * 0.4, z, 0.008, h * 0.38, along - 0.02, label);
    });
  } else if (kind === "bag") {
    b.showing(packed, () => {
      b.box(mid, y, z, SHELF_DEEP * 0.8, h * 0.86, along, body, "solid", 0, 0, out * 0.09);
      if (!LOW_END) b.box(mid - out * 0.012, y + h * 0.84, z, 0.03, h * 0.16, along - 0.006, body);
    });
    b.showing(front, () => {
      if (diamond) b.box(x - out * 0.022, y + h * 0.28, z, 0.012, along * 0.5, along * 0.5, label, "solid", Math.PI / 4);
      else b.box(x - out * 0.02, y + h * 0.3, z, 0.012, h * 0.3, along - 0.04, label, "solid", 0, 0, out * 0.09);
    });
  } else if (kind === "loaf") {
    const up = y + h / 2;
    b.showing(standing, () => b.rod([x - out * SHELF_DEEP, up, z], [x, up, z], along / 2, body, LOW_END ? 8 : 10));
    b.showing(front, () => b.rod([x - out * 0.02, up, z], [x + out * 0.004, up, z], along * 0.12, label, 6));
  } else {
    const r = along / 2;
    const middle = x - (out * w) / 2;
    const lid = kind === "jar" ? 0.13 : 0.05;
    const lidded = !LOW_END || kind === "jar";
    b.showing(lidded ? wall : standing, () => b.cyl(middle, y, z, r, h * (1 - lid), body, ROUND));
    if (lidded) b.showing(standing, () => b.cyl(middle, y + h * (1 - lid), z, r, h * lid, kind === "jar" ? label : "#c9ccce", ROUND, "solid", 1 - 0.004 / r));
    b.showing(wall, () => b.cyl(middle, y + h * 0.25, z, r + 0.003, h * 0.4, kind === "jar" ? "#efe9d8" : label, ROUND));
  }
}

/** The dark between square packs that stand side by side, seen through the gaps: their own sides are left out. */
function gapShade(b: GeoBag, [kind, body, , w, h]: Product, x: number, out: number, y: number, z0: number, stands: readonly boolean[], open: boolean): void {
  if (kind !== "carton" && kind !== "bag") return;
  const dark = shade(body, GAP_SHADE);
  const deep = kind === "carton" ? 0.17 : 0.14;
  const high = h * (kind === "carton" ? 0.96 : 0.8);
  const seen: Seen = (nx, ny) => ny > 0.6 || (open ? Math.abs(nx) : nx * out) > 0.6;
  b.showing(seen, () => {
    for (let from = 0; from < stands.length; from++) {
      let to = from;
      while (stands[to]) to++;
      if (to - from > 1) b.box(x - out * (0.04 + deep / 2), y, z0 + ((from + to) / 2) * w, deep, high, (to - from - 1) * w, dark);
      from = to;
    }
  });
}

/** One shelf board of goods from z0 to z1: each product stands in a row of its own, with its price on the edge below. */
function stockShelf(b: GeoBag, r: Rand, department: string, x: number, edge: number, out: number, y: number, z0: number, z1: number, open: boolean): void {
  const products = DEPARTMENTS[department] ?? DEPARTMENTS.SNACKS;
  let last = -1;
  b.as(PLAIN, () => {
    for (let z = z0; z < z1; ) {
      let which = r.int(products.length);
      if (which === last) which = (which + 1) % products.length;
      last = which;
      const product = products[which];
      const w = product[3];
      const n = Math.min(3 + r.int(4), Math.floor((z1 - z) / w));
      if (n < 1) break;
      const sale = r.chance(0.2);
      if (!LOW_END)
        b.showing(
          (nx) => nx * out > 0.6,
          () => b.box(edge, y - 0.034, z + (n * w) / 2, 0.006, 0.034, 0.075, sale ? "#f0c52e" : "#f4f2ea"),
        );
      const stands = Array.from({ length: n }, () => n < 4 || !r.chance(0.08));
      gapShade(b, product, x, out, y, z, stands, open);
      stands.forEach((here, i) => {
        if (!here) return;
        const at = z + (i + 0.5) * w;
        const near = Math.min(at - z0, z1 - at) < END_VIEW[product[0]];
        const end = near ? (at - z0 < z1 - at ? -1 : 1) : 0;
        pack(b, product, x, out, y, at, department === "SALMIAKKI", open, end, [!!stands[i - 1], !!stands[i + 1]]);
      });
      z += n * w + 0.03;
    }
  });
}

/** A free-standing shelf along z with goods on both sides of its middle wall; goods on the top boards stand above it. */
export function goodsShelf(b: GeoBag, x: number, z: number, long: number, department: string, seed: number): void {
  const r = new Rand(seed);
  b.box(x, 0, z, 0.62, SPINE_TOP, long, "#d8dcdf");
  for (const s of [-1, 1])
    for (let y = 0.15; y < SPINE_TOP; y += BOARD_APART) {
      b.box(x + s * 0.435, y, z, 0.25, 0.03, long, "#c0c4c8");
      stockShelf(b, r, department, x + s * 0.54, x + s * 0.563, s, y + 0.03, z - long / 2 + 0.05, z + long / 2 - 0.05, y + BOARD_APART > SPINE_TOP);
    }
}
