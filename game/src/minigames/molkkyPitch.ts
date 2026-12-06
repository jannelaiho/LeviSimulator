/**
 * The ground a mölkky game needs: where the pitch may go (a rectangle round the lane that nothing stands in), and
 * how far a knocked pin or a sliding mölkky gets before something solid or the pitch's edge stops it. Plain
 * functions of the world as the caller hands it over, so a unit test can run them; nothing here draws.
 */

/** From the throwing line to the front row of pins (m). */
export const LINE_DIST = 3.5;
/**
 * The pitch, in its own frame (along the throw from the line, and across it): room behind the line for the thrower,
 * the two locals and the fire basket; past the line the pins and the ground they scatter over in a long game.
 */
export const PITCH_BACK = 2.5;
export const PITCH_FRONT = 9;
export const PITCH_HALF = 3.2;
/** Where a pin may stand: past this much of the lane (pins do not come back to the line) and this far in from the edges (m). */
export const FIELD_NEAR = 1;
export const FIELD_INSET = 0.4;
/** The scoreboard sign stands this far outside the pitch's side (m). */
const SIGN_OUT_M = 0.6;
/** Spacing of the probes that check the pitch is clear, and their radius: the radius covers the gaps between them (m). */
const PROBE_STEP = 0.5;
const PROBE_R = 0.4;
/** Most the ground may rise or fall over the pitch (m). */
const PITCH_SLOPE_M = 0.45;
/** Step of a slide when looking for what stops it (m). */
const SLIDE_STEP = 0.04;

/** The throwing line's centre and the unit direction of the throw. */
export interface PitchFrame {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** The world as the pitch sees it. */
export interface PitchGround {
  /** Cheap tests: can a pitch be here at all (off roads, pistes, lakes, buildings, doors, event spots)? */
  open(x: number, z: number, r: number): boolean;
  /** Is the circle free of everything solid or covering (props, poles, signs, trees, snow banks)? */
  free(x: number, z: number, r: number): boolean;
  height(x: number, z: number): number;
}

/** Distance along the throw from the line. */
export const alongOf = (f: PitchFrame, x: number, z: number): number => (x - f.x) * f.dx + (z - f.z) * f.dz;
/** Distance across the lane (positive towards (−dz, dx)). */
export const acrossOf = (f: PitchFrame, x: number, z: number): number => -(x - f.x) * f.dz + (z - f.z) * f.dx;

/** Is (x, z) on the pitch, at least `inset` m in from its edges? */
export function onPitch(f: PitchFrame, x: number, z: number, inset = 0): boolean {
  const a = alongOf(f, x, z);
  return a >= -PITCH_BACK + inset && a <= PITCH_FRONT - inset && Math.abs(acrossOf(f, x, z)) <= PITCH_HALF - inset;
}

/** Is (x, z) where a pin may stand: past FIELD_NEAR and FIELD_INSET in from the pitch's far end and sides? */
export function inField(f: PitchFrame, x: number, z: number): boolean {
  const a = alongOf(f, x, z);
  return a >= FIELD_NEAR && a <= PITCH_FRONT - FIELD_INSET && Math.abs(acrossOf(f, x, z)) <= PITCH_HALF - FIELD_INSET;
}

/**
 * How much of `want` metres something sliding from (x, z) along the unit direction (ux, uz) gets: it stops where the
 * next step would leave the allowed ground (`inside`) or touch something (`blocked`), the way a pin skidding into a
 * wall stops against it. Never more than `want`, never negative; 0 when the first step is already blocked.
 */
export function slideDistance(
  x: number,
  z: number,
  ux: number,
  uz: number,
  want: number,
  inside: (x: number, z: number) => boolean,
  blocked: (x: number, z: number) => boolean,
): number {
  let d = 0;
  while (d < want) {
    const n = Math.min(want, d + SLIDE_STEP);
    const px = x + ux * n,
      pz = z + uz * n;
    if (!inside(px, pz) || blocked(px, pz)) break;
    d = n;
  }
  return d;
}

/** Rings searched round a spot that is taken, and spots per ring (restSpot). */
const REST_RINGS = 30;
const REST_RING_M = 0.1;
const REST_SPOTS = 12;

/**
 * Where a pin wanted at (x, z) stands: there if it may (`ok`), else the nearest spot on rings round it that may, in a
 * fixed order so the answer depends only on the inputs. Writes out.x / out.z; false (out unchanged) if none within 3 m.
 */
export function restSpot(x: number, z: number, ok: (x: number, z: number) => boolean, out: { x: number; z: number }): boolean {
  if (ok(x, z)) {
    out.x = x;
    out.z = z;
    return true;
  }
  for (let k = 1; k <= REST_RINGS; k++) {
    const r = k * REST_RING_M;
    for (let i = 0; i < REST_SPOTS; i++) {
      const a = ((i + (k % 2) * 0.5) / REST_SPOTS) * Math.PI * 2;
      const px = x + Math.cos(a) * r,
        pz = z + Math.sin(a) * r;
      if (ok(px, pz)) {
        out.x = px;
        out.z = pz;
        return true;
      }
    }
  }
  return false;
}

/** Is the whole pitch clear for a throwing line at (x, z) facing (dx, dz)? Cheap tests over all of it first. */
export function pitchClear(g: PitchGround, f: PitchFrame): boolean {
  const rx = -f.dz,
    rz = f.dx;
  let lo = Number.POSITIVE_INFINITY,
    hi = Number.NEGATIVE_INFINITY;
  for (let pass = 0; pass < 2; pass++)
    for (let a = -PITCH_BACK; a <= PITCH_FRONT + 1e-6; a += PROBE_STEP)
      for (let l = -PITCH_HALF; l <= PITCH_HALF + 1e-6; l += PROBE_STEP) {
        const x = f.x + f.dx * a + rx * l,
          z = f.z + f.dz * a + rz * l;
        if (pass === 0) {
          if (!g.open(x, z, PROBE_R)) return false;
          const y = g.height(x, z);
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
          if (hi - lo >= PITCH_SLOPE_M) return false;
        } else if (!g.free(x, z, PROBE_R)) return false;
      }
  return true;
}

/** Candidate rings round the village square: first radius, last, step (m); spots per ring; headings tried per spot. */
const RING_FIRST = 24;
const RING_LAST = 80;
const RING_STEP = 4;
const RING_SPOTS = 24;
const HEADINGS = 4;

/**
 * The pitch nearest the square, 24-80 m out: rings outwards, a fixed order of spots on each and four headings per
 * spot, the first whose whole pitch is clear. The same world gives the same pitch on every client.
 */
export function findPitch(g: PitchGround, cx: number, cz: number): PitchFrame | null {
  const f: PitchFrame = { x: 0, z: 0, dx: 0, dz: 0 };
  for (let r = RING_FIRST; r <= RING_LAST; r += RING_STEP)
    for (let k = 0; k < RING_SPOTS; k++) {
      const a = k * ((Math.PI * 2) / RING_SPOTS) + r * 0.13;
      f.x = cx + Math.cos(a) * r;
      f.z = cz + Math.sin(a) * r;
      for (let q = 0; q < HEADINGS; q++) {
        const da = a + (q * Math.PI) / 2;
        f.dx = Math.cos(da);
        f.dz = Math.sin(da);
        if (pitchClear(g, f)) return f;
      }
    }
  return null;
}

/** How far round the pitch the reservation reaches (m). */
const RESERVE_EDGE_M = 0.2;

/** Along the lane from the line, the spots tried for the sign, nearest the thrower first (m); its clearance (m). */
const SIGN_ALONG = [0.5, -1, 2, -2];
const SIGN_R = 0.3;

/**
 * Where the scoreboard sign stands: beside the pitch near the line, on the first free spot of a fixed few (outside
 * the pitch, so it is never in the way of a pin); the first spot if none is free. Writes out.x / out.z.
 */
export function signSpot(g: PitchGround, f: PitchFrame, out: { x: number; z: number }): void {
  const rx = -f.dz,
    rz = f.dx;
  for (let i = 0; i <= SIGN_ALONG.length * 2; i++) {
    // the last round is the first spot again, taken whatever is there
    const k = i % (SIGN_ALONG.length * 2);
    const along = SIGN_ALONG[k >> 1],
      l = (k & 1 ? -1 : 1) * (PITCH_HALF + SIGN_OUT_M);
    const x = f.x + f.dx * along + rx * l,
      z = f.z + f.dz * along + rz * l;
    if (i === SIGN_ALONG.length * 2 || (g.open(x, z, SIGN_R) && g.free(x, z, SIGN_R))) {
      out.x = x;
      out.z = z;
      return;
    }
  }
}

/**
 * Keep the pitch clear of what is placed after it (world/keepClear.ts: the season's spruces, stalls and deckchairs
 * ask it): two capsules side by side cover the rectangle and a little round it, overhanging its ends by half its
 * half-width.
 */
export function reservePitch(keep: { capsule(ax: number, az: number, bx: number, bz: number, r: number): void }, f: PitchFrame): void {
  const h = PITCH_HALF / 2;
  for (let side = -1; side <= 1; side += 2) {
    const ox = -f.dz * h * side,
      oz = f.dx * h * side;
    const ax = f.x - f.dx * PITCH_BACK + ox,
      az = f.z - f.dz * PITCH_BACK + oz;
    keep.capsule(ax, az, f.x + f.dx * PITCH_FRONT + ox, f.z + f.dz * PITCH_FRONT + oz, h + RESERVE_EDGE_M);
  }
}
