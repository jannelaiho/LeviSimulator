import { ROPE_SNAP } from "./rope";

export type RopeSound = "hook" | "snap";

/** Friends are drawn a little late, so a rope this long that is gone the next moment has snapped, not been let go. */
const TAUT_M = ROPE_SNAP - 2;

/** Notices when somebody takes hold of a tow rope and when a stretched one snaps. */
export class RopeEar {
  private readonly driver = new Map<number, number>();
  private readonly length = new Map<number, number>();

  hear(rider: number, driver: number, length: number): RopeSound | null {
    const was = this.driver.get(rider);
    const stretched = Math.max(this.length.get(rider) ?? 0, length) > TAUT_M;
    this.driver.set(rider, driver);
    this.length.set(rider, length);
    if (was === undefined || was === driver) return null;
    if (driver >= 0) return "hook";
    return stretched ? "snap" : null;
  }

  forget(rider: number): void {
    this.driver.delete(rider);
    this.length.delete(rider);
  }
}
