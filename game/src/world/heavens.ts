import * as THREE from "three";

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const EVENING_UTC_H = 18;
const MOON_SETS_DEG = -1.5;
const OBLIQUITY = 23.439 * RAD;

const sin = (deg: number): number => Math.sin(deg * RAD);

/** Towards a point of the celestial sphere: x at right ascension 0, z at the northern pole. */
export function equatorial(raHours: number, decDeg: number, out: THREE.Vector3): THREE.Vector3 {
  const ra = raHours * 15 * RAD,
    dec = decDeg * RAD;
  return out.set(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
}

function fromEcliptic(lonDeg: number, latDeg: number, out: THREE.Vector3): THREE.Vector3 {
  const lon = lonDeg * RAD,
    lat = latDeg * RAD;
  const x = Math.cos(lat) * Math.cos(lon),
    y = Math.cos(lat) * Math.sin(lon),
    z = Math.sin(lat);
  return out.set(x, y * Math.cos(OBLIQUITY) - z * Math.sin(OBLIQUITY), y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY));
}

/** Where the moon and the sun stand among the stars on one date, to about half a degree. They keep their places all through the game's day, so nothing jumps when its midnight passes and the date stays. */
export class Heavens {
  private readonly moon = new THREE.Vector3();
  private readonly sun = new THREE.Vector3();
  /** Where they stand over the village now. */
  readonly toMoon = new THREE.Vector3(0, 0, 1);
  readonly toSun = new THREE.Vector3(0, 0, 1);
  /** 0 while the moon is under the horizon. */
  moonUp = 1;
  /** Turns the celestial sphere into the world: x east, y up, z south. */
  readonly turn = new THREE.Matrix4();
  private sunRa = 0;

  setDate(year: number, month: number, day: number): void {
    const d = (Date.UTC(year, month - 1, day, EVENING_UTC_H) - J2000_MS) / DAY_MS;
    const sunLon = 280.459 + 0.98564736 * d + 1.915 * sin(357.529 + 0.98560028 * d);
    fromEcliptic(sunLon, 0, this.sun);
    const anomaly = 134.963 + 13.064993 * d,
      elongation = 297.85 + 12.190749 * d;
    const lon = 218.316 + 13.176396 * d + 6.289 * sin(anomaly) + 1.274 * sin(2 * elongation - anomaly) + 0.658 * sin(2 * elongation);
    fromEcliptic(lon, 5.128 * sin(93.272 + 13.22935 * d), this.moon);
    this.sunRa = Math.atan2(this.sun.y, this.sun.x);
  }

  turnTo(hoursFromNoon: number, latitudeDeg: number): void {
    const a = hoursFromNoon * 15 * RAD + this.sunRa,
      lat = latitudeDeg * RAD;
    const c = Math.cos(a),
      s = Math.sin(a),
      cl = Math.cos(lat),
      sl = Math.sin(lat);
    this.turn.set(-s, c, 0, 0, cl * c, cl * s, sl, 0, sl * c, sl * s, -cl, 0, 0, 0, 0, 1);
    this.toMoon.copy(this.moon).transformDirection(this.turn);
    this.toSun.copy(this.sun).transformDirection(this.turn);
    this.moonUp = THREE.MathUtils.smoothstep(Math.asin(this.toMoon.y) / RAD, MOON_SETS_DEG, MOON_SETS_DEG + 1);
  }
}

/** Right ascension in hours, declination in degrees, magnitude: what a Finn would point out on a winter night. */
export const BRIGHT_STARS: readonly (readonly [ra: number, dec: number, mag: number])[] = [
  // the Plough
  [11.062, 61.75, 1.8],
  [11.031, 56.38, 2.4],
  [11.897, 53.69, 2.4],
  [12.257, 57.03, 3.3],
  [12.9, 55.96, 1.8],
  [13.399, 54.93, 2.2],
  [13.792, 49.31, 1.9],
  // the Little Bear
  [2.53, 89.26, 2],
  [14.845, 74.16, 2.1],
  [15.346, 71.83, 3],
  // Cassiopeia
  [0.153, 59.15, 2.3],
  [0.675, 56.54, 2.2],
  [0.945, 60.72, 2.2],
  [1.43, 60.24, 2.7],
  [1.907, 63.67, 3.4],
  // Orion
  [5.919, 7.41, 0.5],
  [5.242, -8.2, 0.1],
  [5.419, 6.35, 1.6],
  [5.796, -9.67, 2.1],
  [5.679, -1.94, 1.8],
  [5.604, -1.2, 1.7],
  [5.533, -0.3, 2.2],
  // the Bull and the Seven Sisters
  [4.599, 16.51, 0.9],
  [5.438, 28.61, 1.7],
  [3.791, 24.11, 2.9],
  [3.763, 24.37, 3.7],
  [3.819, 24.05, 3.6],
  // the Charioteer, the Twins, the Dogs
  [5.278, 46, 0.1],
  [5.992, 44.95, 1.9],
  [7.577, 31.89, 1.6],
  [7.755, 28.03, 1.1],
  [7.655, 5.22, 0.4],
  [6.752, -16.72, -1.5],
  // Perseus, Andromeda, Pegasus, the Ram
  [3.405, 49.86, 1.8],
  [3.136, 40.96, 2.1],
  [2.065, 42.33, 2.2],
  [1.162, 35.62, 2.1],
  [0.14, 29.09, 2.1],
  [23.063, 28.08, 2.4],
  [23.079, 15.21, 2.5],
  [0.22, 15.18, 2.8],
  [2.12, 23.46, 2],
  // the Swan, the Lyre, the Eagle
  [20.69, 45.28, 1.3],
  [20.37, 40.26, 2.2],
  [20.77, 33.97, 2.5],
  [19.75, 45.13, 2.9],
  [19.512, 27.96, 3.1],
  [18.616, 38.78, 0],
  [19.846, 8.87, 0.8],
  // the Herdsman and the Lion
  [14.261, 19.18, 0],
  [10.139, 11.97, 1.4],
  [10.333, 19.84, 2.1],
  [11.818, 14.57, 2.1],
];
