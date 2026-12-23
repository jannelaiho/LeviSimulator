export const THROWN = [
  "The reindeer bucks and you leave it, upwards.",
  "Launched. The reindeer watches you land and looks smug.",
  "You and the reindeer part ways, mid-air.",
];

export const slidOff = (metres: number): string => `You slide off after ${metres} m. Your thighs will remember this ride.`;
const SLID_OFF = new RegExp(slidOff(0).replaceAll(".", "\\.").replace("0", "(\\d+)"));

export function metresRidden(text: string): number | null {
  const m = SLID_OFF.exec(text);
  return m && Number(m[1]);
}
