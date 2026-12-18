export const LAT_DEG = 67.805;
export const LON_DEG = 24.8;
export const ZONE_MERIDIAN_DEG = 30;
const RAD = Math.PI / 180;

export interface Sun {
  noon: number;
  half: number;
  maxElev: number;
}

const DAYS_BEFORE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export function dayOfYear(year: number, month: number, day: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return DAYS_BEFORE[month - 1] + day + (leap && month > 2 ? 1 : 0);
}

export function sunOn(
  year: number,
  month: number,
  day: number,
  dst: number,
  latDeg: number = LAT_DEG,
  lonDeg: number = LON_DEG,
  zoneMeridianDeg: number = ZONE_MERIDIAN_DEG,
): Sun {
  const n = dayOfYear(year, month, day);
  const decl = 23.44 * RAD * Math.sin((2 * Math.PI * (n - 81)) / 365);
  const B = (2 * Math.PI * (n - 81)) / 364;
  const eotMin = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const noon = 12 + dst + ((zoneMeridianDeg - lonDeg) * 4 - eotMin) / 60;
  const lat = latDeg * RAD;
  // The sun's upper edge touches the horizon at -0.833 degrees (refraction and its radius).
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
  const half = Math.acos(Math.min(1, Math.max(-1, cosH))) / RAD / 15;
  return { noon, half, maxElev: Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl)) };
}

export function summerTime(year: number, month: number, day: number): number {
  if (month < 3 || month > 10) return 0;
  if (month > 3 && month < 10) return 1;
  const lastSun = (m: number) => {
    const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
    return last - new Date(Date.UTC(year, m - 1, last)).getUTCDay();
  };
  return month === 3 ? (day >= lastSun(3) ? 1 : 0) : day < lastSun(10) ? 1 : 0;
}

export function dayStrength(sun: Sun): number {
  return Math.min(1, Math.max(0, (sun.half * 2 - 2) / 14));
}

export interface SunPos {
  alt: number;
  az: number;
}

export function sunAltAz(latDeg: number, noonElev: number, hoursFromNoon: number, out: SunPos): SunPos {
  const lat = latDeg * RAD;
  const decl = Math.max(-0.42, Math.min(0.42, lat + noonElev - Math.PI / 2));
  const H = hoursFromNoon * 15 * RAD;
  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
  out.alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  out.az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  return out;
}
