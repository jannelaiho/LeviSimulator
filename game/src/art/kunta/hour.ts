import * as THREE from "three";
import { NorthernLights } from "../northernLights";
import { INKS, vec } from "./inks";

interface Cloth {
  sky: THREE.Vector3;
  hill: THREE.Vector3;
}
const cloth = (sky: string, hill: string): Cloth => ({ sky: vec(sky), hill: vec(hill) });

const FORENOON = cloth("#a9c9b4", "#d9e0d2");
const NOON = cloth("#a7c7d6", "#dfe6e6");
/** Thursday pea soup. */
const AFTERNOON = cloth("#b9bd83", "#e2e3c6");
/** The last light: the sky turns before the snow does. */
const DUSK = cloth("#c9a184", "#e0cbb5");
const DAWN = cloth("#86a5b4", "#c3d0d2");
const OVERCAST = cloth("#b7c4c6", "#dde3e1");
const SNOWING = cloth("#a9b8bc", "#a9b8bc");
const STORM = cloth("#8799a1", "#8799a1");
const WHITEOUT = cloth("#e6e8e4", "#e6e8e4");
export const NIGHT = cloth("#27435c", "#3d6079");
const NIGHT_OVERCAST = cloth("#32495a", "#446073");
const NIGHT_SNOWING = cloth("#3d5566", "#3d5566");
const NIGHT_STORM = cloth("#485f6e", "#485f6e");
const NIGHT_WHITEOUT = cloth("#6d818c", "#6d818c");
export const INDOOR = cloth(INKS.corridor, INKS.corridor);

const FORENOON_ENDS_H = 10.4;
const NOON_ENDS_H = 13.4;
/** How long the colourist takes to swap one flat colour for the next, in real seconds. */
const SWAP_S = 1.6;

/** What the sky says, written by `onSky`. */
export const AIR = {
  hours: 12,
  cloud: 0,
  snow: 0,
  storm: 0,
  whiteout: 0,
  aurora: 0,
  auroraEvent: 0,
  wind: 0,
  fogFar: 5000,
  sun: new THREE.Vector4(),
  moon: new THREE.Vector4(),
  moonSun: new THREE.Vector3(),
  turn: new THREE.Matrix3(),
};

/** How far one can see, in metres. */
const SIGHT = { cloud: 1500, snow: 150, storm: 58, whiteout: 40 };

const smooth = THREE.MathUtils.smoothstep;

/** Stays on until the value falls well below where it came on, so weather near the edge does not flicker. */
const held = (was: boolean, value: number, on: number): boolean => value > (was ? on * 0.75 : on);

/** The painted cloth behind the village. It is one flat colour, and swaps to the next one slowly enough not to flash. */
export class Backdrop {
  readonly sky = new THREE.Vector3();
  readonly hill = new THREE.Vector3();
  night = 0;
  /** 1 when nothing but cloud is overhead: no sun, moon or stars. */
  lid = 0;
  /** How full the row of clouds is. */
  clouds = 0;
  /** 1 when falling snow hides the fells and the clouds. */
  veil = 0;
  readonly lights = new NorthernLights();
  /** One divided by how many metres can be seen; 0 in clear air. */
  reach = 0;
  slide = 0;
  private dark = false;
  private low = false;
  private grey = false;
  private snowing = false;
  private storming = false;
  private white = false;
  private seen: boolean | null = null;

  update(dt: number, night: number, outdoor: boolean): void {
    this.dark = held(this.dark, night, 0.55);
    this.low = held(this.low, night, 0.12);
    this.storming = held(this.storming, AIR.storm, 0.45);
    this.white = held(this.white, AIR.whiteout, 0.45);
    this.snowing = held(this.snowing, AIR.snow, 0.12) || this.storming;
    this.grey = held(this.grey, AIR.cloud, 0.42) || this.snowing;
    const cut = this.seen !== outdoor;
    this.seen = outdoor;
    const k = cut ? 1 : 1 - Math.exp(-dt / SWAP_S);
    const to = outdoor ? this.pick() : INDOOR;
    this.sky.lerp(to.sky, k);
    this.hill.lerp(to.hill, k);
    const veil = outdoor ? Math.max(smooth(AIR.snow, 0.08, 0.5), smooth(AIR.storm, 0, 0.6)) : 0;
    this.night += ((outdoor && this.dark ? 1 : 0) - this.night) * k;
    this.lid += ((this.grey ? 1 : 0) - this.lid) * k;
    this.clouds += (smooth(AIR.cloud, 0.05, 0.6) - this.clouds) * k;
    this.veil += (veil - this.veil) * k;
    const haze = outdoor
      ? Math.max(
          veil / AIR.fogFar,
          smooth(AIR.cloud, 0.3, 0.6) / SIGHT.cloud,
          (veil * AIR.snow) / SIGHT.snow,
          smooth(AIR.storm, 0.1, 0.8) / SIGHT.storm,
          smooth(AIR.whiteout, 0.1, 0.8) / SIGHT.whiteout,
        )
      : 0;
    this.reach += (haze - this.reach) * k;
    this.lights.update(dt, AIR.aurora * (1 - this.lid), AIR.auroraEvent * (1 - this.lid), outdoor);
    this.slide = (this.slide + dt * (0.0012 + 0.0004 * AIR.wind)) % (Math.PI * 2);
  }

  private pick(): Cloth {
    if (this.white) return this.dark ? NIGHT_WHITEOUT : WHITEOUT;
    if (this.storming) return this.dark ? NIGHT_STORM : STORM;
    if (this.snowing) return this.dark ? NIGHT_SNOWING : SNOWING;
    if (this.grey) return this.dark ? NIGHT_OVERCAST : OVERCAST;
    if (this.dark) return NIGHT;
    if (this.low) return AIR.hours < NOON_ENDS_H ? DAWN : DUSK;
    return AIR.hours < FORENOON_ENDS_H ? FORENOON : AIR.hours < NOON_ENDS_H ? NOON : AFTERNOON;
  }
}
