/** how far a front or back camera turns with a body that steers itself: skis, a seat, a lift */
export function turnWithBody(mode: string, indoors: boolean, was: number, now: number): number {
  if (indoors || mode === "walk") return 0;
  return Math.atan2(Math.sin(now - was), Math.cos(now - was));
}
