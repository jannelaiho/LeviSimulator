/**
 * The feed's per-network (IP) limits, and the local test worker that relaxes them. Every player of a local test run
 * comes from one address, so the per-network gap, hourly cap and banner / tag counts made tests running side by side
 * refuse or silence each other's posts. With FEED_DEBUG=1 (`wrangler dev --var FEED_DEBUG:1`, never set in production)
 * the network does not count; the per-key and per-nick limits stay the same everywhere.
 */

const IP_MIN_GAP_MS = 10_000;
const IP_PER_HOUR = 40;
const IP_COMMENTS_PER_HOUR = 120;

export interface NetLimits {
  /** a network's posts at least this far apart (ms) */
  readonly ipMinGapMs: number;
  readonly ipPerHour: number;
  readonly ipCommentsPerHour: number;
  readonly countNet: boolean;
}

const LIVE: NetLimits = { ipMinGapMs: IP_MIN_GAP_MS, ipPerHour: IP_PER_HOUR, ipCommentsPerHour: IP_COMMENTS_PER_HOUR, countNet: true };
const LOCAL_TEST: NetLimits = { ipMinGapMs: 0, ipPerHour: Number.POSITIVE_INFINITY, ipCommentsPerHour: Number.POSITIVE_INFINITY, countNet: false };

export const feedDebug = (env: { FEED_DEBUG?: unknown }): boolean => env.FEED_DEBUG === "1";

export const netLimits = (env: { FEED_DEBUG?: unknown }): NetLimits => (feedDebug(env) ? LOCAL_TEST : LIVE);
