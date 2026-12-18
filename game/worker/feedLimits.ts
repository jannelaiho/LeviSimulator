const IP_MIN_GAP_MS = 10_000;
const IP_PER_HOUR = 40;
const IP_COMMENTS_PER_HOUR = 120;

export interface NetLimits {
  readonly ipMinGapMs: number;
  readonly ipPerHour: number;
  readonly ipCommentsPerHour: number;
  readonly countNet: boolean;
}

const LIVE: NetLimits = { ipMinGapMs: IP_MIN_GAP_MS, ipPerHour: IP_PER_HOUR, ipCommentsPerHour: IP_COMMENTS_PER_HOUR, countNet: true };
const LOCAL_TEST: NetLimits = { ipMinGapMs: 0, ipPerHour: Number.POSITIVE_INFINITY, ipCommentsPerHour: Number.POSITIVE_INFINITY, countNet: false };

export const feedDebug = (env: { FEED_DEBUG?: unknown }): boolean => env.FEED_DEBUG === "1";

export const netLimits = (env: { FEED_DEBUG?: unknown }): NetLimits => (feedDebug(env) ? LOCAL_TEST : LIVE);

export const LOCAL_TEST_RESUME_GRACE_MS = 6000;
