/**
 * Where the sun is at Levi on a given date: pure astronomy, no DOM, so a unit test and the Worker can use it.
 * The standard solar-declination approximation is within a few minutes of almanac times, which is plenty for a sky.
 */
export const LAT_DEG = 67.805;
export const LON_DEG = 24.8;
/** The zone's standard meridian: EET is UTC+2, so 30 degrees east. */
const ZONE_MERIDIAN_DEG = 30;
const RAD = Math.PI / 180;

export interface Sun {
  /** local clock hour of solar noon (summer time included) */
  noon: number;
  /** half the time the sun is above the horizon, in hours: 0 = polar night, 12 = midnight sun */
  half: number;
  /** the sun's height at noon, in radians (negative in polar night) */
  maxElev: number;
}

const DAYS_BEFORE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export function dayOfYear(year: number, month: number, day: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return DAYS_BEFORE[month - 1] + day + (leap && month > 2 ? 1 : 0);
}

/** Sun for a date in the place's local calendar at its latitude (Levi's when omitted); `dst` is the hour added by summer time (0 or 1). */
export function sunOn(year: number, month: number, day: number, dst: number, latDeg: number = LAT_DEG): Sun {
  const n = dayOfYear(year, month, day);
  const decl = 23.44 * RAD * Math.sin((2 * Math.PI * (n - 81)) / 365);
  const B = (2 * Math.PI * (n - 81)) / 364;
  const eotMin = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const noon = 12 + dst + ((ZONE_MERIDIAN_DEG - LON_DEG) * 4 - eotMin) / 60;
  const lat = latDeg * RAD;
  // The sun's upper edge touches the horizon at -0.833 degrees (refraction and its radius).
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
  const half = Math.acos(Math.min(1, Math.max(-1, cosH))) / RAD / 15;
  return { noon, half, maxElev: Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl)) };
}

/** Summer time in the EU: last Sunday of March to last Sunday of October (day granularity, close enough for a sky). */
export function summerTime(year: number, month: number, day: number): number {
  if (month < 3 || month > 10) return 0;
  if (month > 3 && month < 10) return 1;
  const lastSun = (m: number) => {
    const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
    return last - new Date(Date.UTC(year, m - 1, last)).getUTCDay();
  };
  return month === 3 ? (day >= lastSun(3) ? 1 : 0) : day < lastSun(10) ? 1 : 0;
}

/**
 * How strong the low sun is on a 0..1 scale (the season's old `daylight` figure): 0 in the dark months, 1 once the day
 * is 16 hours long. Midwinter look is tuned for 0, so the ramp starts at a two-hour day.
 */
export function dayStrength(sun: Sun): number {
  return Math.min(1, Math.max(0, (sun.half * 2 - 2) / 14));
}

export interface SunPos {
  /** height above the horizon in radians (negative below it) */
  alt: number;
  /** compass bearing measured from due south, positive towards the west, in radians */
  az: number;
}

/**
 * The sun's height and bearing for a latitude, the height of its noon and the hours since solar noon.
 * The noon height fixes the day's declination (noon height = 90 degrees - latitude + declination), so a sky that already
 * knows the season's sun needs no date. Writes into `out` so the per-frame sky allocates nothing.
 */
export function sunAltAz(latDeg: number, noonElev: number, hoursFromNoon: number, out: SunPos): SunPos {
  const lat = latDeg * RAD;
  const decl = Math.max(-0.42, Math.min(0.42, lat + noonElev - Math.PI / 2));
  const H = hoursFromNoon * 15 * RAD;
  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
  out.alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  out.az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  return out;
}
