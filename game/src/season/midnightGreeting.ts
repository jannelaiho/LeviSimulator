import { audio } from "../audio";
import type { SimState } from "../sim/types";
import type { World } from "../types";
import { GREET_REAL_MIN } from "./newYear";
import { newYearGreeted } from "./newYearNow";

const GREET_MIN = 3;
const INDOOR_CHEER_S = 9;

export class MidnightGreeting {
  private readonly told = new Set<string>();

  constructor(
    private readonly square: readonly [number, number],
    private readonly world: Pick<World, "heightAt">,
    private readonly cheerIndoors?: (seconds: number) => boolean,
  ) {}

  /** `toMid` is game minutes to the midnight that begins `day`, `real` the real minutes to the real New Year, null when it is not near. */
  update(s: SimState, day: number, toMid: number, real: number | null, indoors: boolean): void {
    const midnight = toMid <= 0 && (real === null ? toMid > -GREET_MIN : real > -GREET_REAL_MIN);
    if (!midnight) return;
    const key = real === null ? `ny:${day}` : "ny:real";
    if (this.told.has(key)) return;
    this.told.add(key);
    if (real !== null) newYearGreeted();
    s.stats.fun += 15;
    if (indoors) this.throughTheWall(s);
    else this.underTheSky(s);
  }

  private throughTheWall(s: SimState): void {
    const company = !!this.cheerIndoors?.(INDOOR_CHEER_S);
    s.events.push({
      text: company
        ? "🍾 Everybody counts down: KYMMENEN… YHDEKSÄN… … HYVÄÄ UUTTA VUOTTA! Strangers hug you."
        : "🎆 HYVÄÄ UUTTA VUOTTA! The bangs come through the wall.",
      kind: "good",
    });
    if (company) audio.play("cheer", null, { gain: 2.5 });
  }

  private underTheSky(s: SimState): void {
    const [x, z] = this.square;
    const d = Math.hypot(s.player.x - x, s.player.z - z);
    s.events.push({
      text: d < 300 ? "🎆 HYVÄÄ UUTTA VUOTTA! Somebody's mitten is on fire again." : "🎆 Midnight! The bangs arrive a few seconds later.",
      kind: "good",
    });
    if (d < 400) audio.play("cheer", { x, y: this.world.heightAt(x, z) + 2, z }, { gain: 2.2, ref: 40, delay: d / 343 });
  }
}
