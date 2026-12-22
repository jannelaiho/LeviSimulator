import * as THREE from "three";
import { PAGE } from "./mode";

const rgb = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
export interface Stock {
  until: number;
  paper: THREE.Vector3;
  ink: THREE.Vector3;
}
const NIGHT_STOCK: Stock = { until: 24, paper: rgb(0xe9b93a), ink: rgb(0x10161f) };
const STOCKS: Stock[] = [
  { until: 10.2, paper: rgb(0xd3cfc2), ink: rgb(0x2b1a16) },
  { until: 13.5, paper: rgb(0xb9c7a4), ink: rgb(0x13241f) },
  { until: 24, paper: rgb(0xd98a72), ink: rgb(0x1c1430) },
];
const INDOOR: Stock = { until: 24, paper: rgb(0xd3cfc2), ink: rgb(0x2b1a16) };

/** Which paper and ink the page is printed with. */
export function stockAt(night: number, outdoor: boolean): Stock {
  if (!outdoor) return INDOOR;
  if (night > 0.5) return NIGHT_STOCK;
  for (const s of STOCKS) if (PAGE.hour < s.until) return s;
  return NIGHT_STOCK;
}
