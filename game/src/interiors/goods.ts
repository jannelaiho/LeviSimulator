import type { GeoBag } from "./geo";
import type { Rand } from "./layout";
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
const SHELF_DEEP = 0.22;
const ROUND = LOW_END ? 6 : 8;

/** `x` is the front of the shelf's goods and `out` the way they face. */
function pack(b: GeoBag, [kind, body, label, w, h]: Product, x: number, out: number, y: number, z: number, diamond: boolean): void {
  const mid = x - (out * SHELF_DEEP) / 2;
  const along = w - 0.012;
  if (kind === "carton") {
    b.box(mid, y, z, SHELF_DEEP, h, along, body);
    if (diamond) b.box(x, y + h * 0.32, z, 0.008, along * 0.5, along * 0.5, label, "solid", Math.PI / 4);
    else b.box(x, y + h * 0.4, z, 0.008, h * 0.38, along - 0.02, label);
  } else if (kind === "bag") {
    b.box(mid, y, z, SHELF_DEEP * 0.8, h * 0.86, along, body, "solid", 0, 0, out * 0.09);
    if (!LOW_END) b.box(mid - out * 0.012, y + h * 0.84, z, 0.03, h * 0.16, along - 0.006, body);
    if (diamond) b.box(x - out * 0.022, y + h * 0.28, z, 0.012, along * 0.5, along * 0.5, label, "solid", Math.PI / 4);
    else b.box(x - out * 0.02, y + h * 0.3, z, 0.012, h * 0.3, along - 0.04, label, "solid", 0, 0, out * 0.09);
  } else if (kind === "loaf") {
    const up = y + h / 2;
    b.rod([x - out * SHELF_DEEP, up, z], [x, up, z], along / 2, body, 10);
    b.rod([x - out * 0.02, up, z], [x + out * 0.004, up, z], along * 0.12, label, 6);
  } else {
    const front = x - (out * w) / 2;
    const lid = kind === "jar" ? 0.13 : 0.05;
    b.cyl(front, y, z, along / 2, h * (1 - lid), body, ROUND);
    if (!LOW_END || kind === "jar") b.cyl(front, y + h * (1 - lid), z, along / 2 - 0.004, h * lid, kind === "jar" ? label : "#c9ccce", ROUND);
    b.cyl(front, y + h * 0.25, z, along / 2 + 0.003, h * 0.4, kind === "jar" ? "#efe9d8" : label, ROUND);
  }
}

/** One shelf board of goods from z0 to z1: each product stands in a row of its own, with its price on the edge below. */
export function stockShelf(b: GeoBag, r: Rand, department: string, x: number, edge: number, out: number, y: number, z0: number, z1: number): void {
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
      if (!LOW_END) b.box(edge, y - 0.034, z + (n * w) / 2, 0.006, 0.034, 0.075, sale ? "#f0c52e" : "#f4f2ea");
      for (let i = 0; i < n; i++) if (n < 4 || !r.chance(0.08)) pack(b, product, x, out, y, z + (i + 0.5) * w, department === "SALMIAKKI");
      z += n * w + 0.03;
    }
  });
}
