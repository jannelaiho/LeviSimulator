// (flagfix) The one place where things that move in the wind (flag cloth: render/flagCloth.ts and
// render/flagSim.ts) read the wind. Everything comes from the shared weather (render/weather.ts), which
// already carries the (wx) overlays (blizzard gusts, a still cold snap, a calm bluebird day) in
// weather.windX / windZ, so flags, snowfall drift and the weather report agree on direction and strength.
//
// Gusts are a deterministic function of time and place (no per-client randomness), shared by the CPU cloth
// and the shader model (same hash / noise as FLAG_GLSL's flagNoise) so a flag that switches between the two
// keeps its wind.
import { weather } from "./weather";

export interface Wind {
  /** downwind unit direction (world x, z); (1, 0) when still */
  dx: number;
  dz: number;
  /** mean wind speed at flag height (m/s), eased */
  speed: number;
  /** gustiness 0..1: how much the speed swings (calm air 0.25, blizzard 0.8) */
  gusty: number;
}

/** Flags fly 5-10 m up where the wind is stronger than the reported (ground) wind: log profile, roughly. */
const HEIGHT_GAIN = 1.4;

const cur: Wind = { dx: 1, dz: 0, speed: 0, gusty: 0.35 };
let wx = 0,
  wz = 0,
  gu = 0.35,
  lastMs = -1;

/**
 * Mean wind for this frame (eased so a forced change or a weather blend never snaps every flag at once).
 * Cheap and idempotent within a frame. When the (wx) weather agent's report has a richer wind (gust
 * strength, a "cold" stillness), fold it in here and nowhere else.
 */
export function sampleWind(): Wind {
  const now = performance.now();
  if (now === lastMs) return cur;
  const dt = lastMs < 0 ? 10 : Math.min((now - lastMs) / 1000, 1);
  lastMs = now;
  const k = 1 - Math.exp(-dt / 1.5);
  wx += (weather.windX * HEIGHT_GAIN - wx) * k;
  wz += (weather.windZ * HEIGHT_GAIN - wz) * k;
  // (wx) a blizzard is gusty, a cold snap is dead still apart from the odd breath
  const kind = (weather as { wxKind?: string | null }).wxKind;
  const kk = (weather as { wxK?: number }).wxK ?? 0;
  const g = 0.35 + (kind === "blizzard" ? 0.45 * kk : 0) - (kind === "cold" ? 0.2 * kk : 0);
  gu += (g - gu) * k;
  const s = Math.hypot(wx, wz);
  if (s > 1e-4) {
    cur.dx = wx / s;
    cur.dz = wz / s;
  }
  cur.speed = s;
  cur.gusty = gu;
  return cur;
}

// ---- deterministic gust noise (identical to FLAG_GLSL flagHash / flagNoise)
function hash(n: number): number {
  const x = Math.sin(n) * 43758.5453;
  return x - Math.floor(x);
}
export function noise1(x: number): number {
  const i = Math.floor(x),
    f = x - i;
  return hash(i) + (hash(i + 1) - hash(i)) * f * f * (3 - 2 * f);
}
/** Gust factor (multiplies the mean speed) at time t (s) for a flag with phase ph (0..1). Mean ~1. */
export function gustAt(t: number, ph: number, gusty: number): number {
  const g = noise1(t * 0.23 + ph * 17) * 0.65 + noise1(t * 0.71 + ph * 5) * 0.35; // 0..1, mean 0.5
  return Math.max(0, 1 + (g - 0.5) * 2 * gusty);
}
