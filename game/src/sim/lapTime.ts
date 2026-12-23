export function lapTime(sec: number, digits = 1): string {
  const k = 10 ** digits;
  const t = Math.round(Math.max(0, sec) * k) / k;
  const m = Math.floor(t / 60);
  const s = (t - m * 60).toFixed(digits);
  return `${m}:${s.padStart(digits ? digits + 3 : 2, "0")}`;
}
