import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { rnd } from "../audio/engine";
import type { Act } from "../events/actors";

const MOVING = 0.5;

export interface TeamHeard {
  on: boolean;
  x: number;
  z: number;
  speed: number;
}
export interface MusherHeard {
  on: boolean;
  x: number;
  z: number;
  act: Act;
}

export class HuskyNoise {
  private readonly run = new Repeat(1);
  private readonly bark = new Repeat(0.8, 2.4);
  private readonly pant = new Repeat(1.2, 1.9);
  private called: Act = "idle";

  constructor(private readonly ground: (x: number, z: number) => number) {}

  update(dt: number, team: TeamHeard, musher: MusherHeard): void {
    if (dt <= 0) return;
    if (team.on) {
      const { x, z, speed } = team;
      if (speed > MOVING) {
        if (this.run.tick(dt)) this.at("dogTeam", x, z, 5, 0.45, 1, speed);
        if (this.bark.tick(dt)) this.at("dogBark", x, z, 9, 1.6, rnd(0.85, 1.2));
      } else if (this.pant.tick(dt)) this.at("pant", x, z, 3, 0.8, rnd(0.9, 1.15));
    }
    const act = musher.on ? musher.act : "idle";
    if (act === this.called) return;
    const comes = act === "walk" && this.called === "idle";
    this.called = act;
    if (comes || act === "ride") this.at("hail", musher.x, musher.z, 8, 0.9, comes ? 1.35 : 1.5);
  }

  private at(name: string, x: number, z: number, ref: number, gain: number, pitch: number, speed?: number): void {
    audio.playOutdoors(name, x, this.ground(x, z) + 0.6, z, { ref, gain, pitch, speed });
  }
}
