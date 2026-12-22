import { Rng } from "../npc/rng";

/** Stops the page's clock and restarts its random numbers, so two builds draw the same picture. */
export function holdStill(seconds: number): void {
  const rng = new Rng(7);
  Math.random = () => rng.next();
  performance.now = () => seconds * 1000;
}
