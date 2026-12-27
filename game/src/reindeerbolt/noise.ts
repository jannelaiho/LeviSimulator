import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import type { Stage } from "./reindeerbolt.late.feature";
import type { Bolter, Mood } from "./sim";

const STRIDE = 1.1;
const STRIDE_PER_V = 0.12;

export class BoltNoise {
  private readonly snort = new Repeat(6, 13);
  private walked = 0;
  private mood: Mood = "loose";

  constructor(private readonly ground: (x: number, z: number) => number) {}

  update(dt: number, stage: Stage, deer: Readonly<Bolter>, x: number, z: number): void {
    if (dt <= 0 || stage === "off") return;
    this.walked += deer.v * dt;
    if (this.walked > STRIDE + STRIDE_PER_V * deer.v) {
      this.walked = 0;
      this.at("hoof", x, z, 5, Math.min(0.7, 0.35 + deer.v * 0.05));
    }
    const scared = deer.mood === "panic" && this.mood !== "panic";
    this.mood = deer.mood;
    if (this.snort.tick(dt) || scared) this.at("snort", x, z, 5, scared ? 1.1 : 0.7);
  }

  shout(dt: number, x: number, y: number, z: number): void {
    if (dt <= 0) return;
    audio.playOutdoors("hail", x, y, z, { ref: 9, gain: 0.9, pitch: 0.9 });
  }

  private at(name: string, x: number, z: number, ref: number, gain: number): void {
    audio.playOutdoors(name, x, this.ground(x, z) + 0.6, z, { ref, gain });
  }
}
