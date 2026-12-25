import { SkiCourse } from "../npc/skiCourse";
import type { Pt } from "../types";
import type { Path } from "./path";
import type { Places } from "./places";

const HALF_M = 8;
const RUN_OUT_M = 40;
/** The middle of the way past: skiers swing up to about four metres to each side of it. */
const PAST_M = 13;
const LEAD_IN_M = 30;
/** The slalom's crowd stands up to 30 m from the finish, so the way past swings wider there. */
const PAST_CROWD_M = 34;
/** The Big Air crowd stands on the right and reaches 12 m over to the left. */
const PAST_FANS_M = 17;
const STEP_M = 4;
const ROUNDINGS = 20;
const IN_RUN_M = 60;
const LANDING_M = 30;
const JUMPER_HALT_M = 12;

/** `lat` metres to the right of the line, `s` metres along it; it goes straight on beyond both ends. */
function beside(line: Path, s: number, lat: number): Pt {
  const on = Math.max(0, Math.min(line.total, s));
  const [x, z, dx, dz] = line.at(on);
  return [x + dx * (s - on) - dz * lat, z + dz * (s - on) + dx * lat];
}

type Knot = readonly [s: number, lat: number];

function along(line: Path, knots: readonly Knot[]): Pt[] {
  const pts: Pt[] = [];
  for (let i = 1; i < knots.length; i++) {
    const [s0, l0] = knots[i - 1],
      [s1, l1] = knots[i];
    const n = Math.ceil((s1 - s0) / STEP_M);
    for (let k = i > 1 ? 1 : 0; k <= n; k++) pts.push(beside(line, s0 + ((s1 - s0) * k) / n, l0 + ((l1 - l0) * k) / n));
  }
  return pts;
}

/** Skiers swing across the line they follow, so a sharp corner in it would throw them sideways. */
function rounded(pts: Pt[]): Pt[] {
  let from = pts;
  for (let n = 0; n < ROUNDINGS; n++)
    from = from.map((p, i): Pt => {
      const a = from[i - 1],
        b = from[i + 1];
      return a && b ? [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] : p;
    });
  return from;
}

export function slalomCourse({ path }: Pick<Places["slalom"], "path">): SkiCourse {
  const end = path.total;
  const past = (side: number): Pt[] =>
    rounded(
      along(path, [
        [-LEAD_IN_M, side * PAST_M],
        [end - 80, side * PAST_M],
        [end - 32, side * PAST_CROWD_M],
        [end + 4, side * PAST_CROWD_M],
      ]),
    );
  return new SkiCourse([...path.pts, beside(path, end + RUN_OUT_M, 0)], HALF_M, { pts: past(-1), rejoins: false }, { pts: past(1), rejoins: false });
}

/** Players fly and land straight ahead, the computer's jumpers brake over to the piste as it bends away: both ways are closed. */
export function airCourse({ path, s, lip, dir }: Pick<Places["kicker"], "path" | "s" | "lip" | "dir">): SkiCourse {
  const ahead = (d: number): Pt => [lip[0] + dir[0] * d, lip[1] + dir[1] * d];
  const from = s - IN_RUN_M,
    to = s + LANDING_M + RUN_OUT_M;
  const onPiste = along(path, [
    [s + LANDING_M, 0],
    [to + JUMPER_HALT_M, 0],
  ]);
  const way = along(path, [
    [from - LEAD_IN_M, -PAST_M],
    [s, -PAST_M],
    [s + 10, -PAST_FANS_M],
    [to, -PAST_FANS_M],
    [to + 25, -PAST_M],
    [to + 60, 0],
  ]);
  return new SkiCourse([ahead(-IN_RUN_M), lip, ahead(LANDING_M + RUN_OUT_M), ahead(LANDING_M), ...onPiste], HALF_M, { pts: rounded(way), rejoins: true }, null);
}
