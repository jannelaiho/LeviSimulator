import * as THREE from "three";
import { PAGE } from "./page";

const rgb = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
export interface Stock {
  until: number;
  paper: THREE.Vector3;
  /** The one flat middle tone: shade by day, unlit snow at night. */
  tone: THREE.Vector3;
  ink: THREE.Vector3;
}
const NIGHT_STOCK: Stock = { until: 24, paper: rgb(0xe8dfc8), tone: rgb(0x56657a), ink: rgb(0x131a27) };
const STOCKS: Stock[] = [
  { until: 10.2, paper: rgb(0xe6e3da), tone: rgb(0xa9aeb0), ink: rgb(0x28232a) },
  { until: 13.5, paper: rgb(0xe3e8e0), tone: rgb(0x9fb0ae), ink: rgb(0x1b2a2c) },
  { until: 24, paper: rgb(0xeddccf), tone: rgb(0xb59a9f), ink: rgb(0x292038) },
];
const INDOOR: Stock = { until: 24, paper: rgb(0xe6dfd0), tone: rgb(0xa8998a), ink: rgb(0x2b201d) };

/** Which paper and ink the page is printed with. */
export function stockAt(night: number, outdoor: boolean): Stock {
  if (!outdoor) return INDOOR;
  if (night > 0.5) return NIGHT_STOCK;
  for (const s of STOCKS) if (PAGE.hour < s.until) return s;
  return NIGHT_STOCK;
}
