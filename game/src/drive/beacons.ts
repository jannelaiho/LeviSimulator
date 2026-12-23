import { calmMotion } from "../comfort/motion";
import type { VehicleKind } from "../sim/driveTypes";

interface Lamp {
  color: { setHex(hex: number): unknown };
}

export function flashBeacons(lamps: readonly Lamp[], kind: VehicleKind, running: boolean, time: number): void {
  const police = kind === "police";
  const on = Math.sin(time * (police ? (calmMotion() ? 3 : 14) : 9)) > 0;
  for (let i = 0; i < lamps.length; i++) {
    const color = police ? (running && on === (i === 0) ? 0x2a4cff : 0x0a0f30) : running && on ? 0xff9a1a : 0x3a2a10;
    lamps[i]!.color.setHex(color);
  }
}
