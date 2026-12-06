/**
 * The feed's per-network (IP) limits, and the local test worker that relaxes them. Every player of a local test run
 * comes from one address, so the per-network gap, hourly cap and banner / tag counts made tests running side by side
 * refuse or silence each other's posts. With FEED_DEBUG=1 (`wrangler dev --var FEED_DEBUG:1`, never set in production)
 * the network does not count; the per-key and per-nick limits stay the same everywhere.
 */

/** per IP: a bit looser than per key (shared NATs), stops key cycling */
const IP_MIN_GAP_MS = 10_000;
const IP_PER_HOUR = 40;

export interface NetLimits {
  /** a network's posts at least this far apart (ms) */
  readonly ipMinGapMs: number;
  /** a network's posts in the last hour */
  readonly ipPerHour: number;
  /** the network's recent banners and tags count towards a post's quiet and a tag's telling (feedProto postQuiet, tagTells) */
  readonly countNet: boolean;
}

const LIVE: NetLimits = { ipMinGapMs: IP_MIN_GAP_MS, ipPerHour: IP_PER_HOUR, countNet: true };
const LOCAL_TEST: NetLimits = { ipMinGapMs: 0, ipPerHour: Number.POSITIVE_INFINITY, countNet: false };

/** The worker's FEED_DEBUG var is "1": a local test worker (the debug fill, relaxed network limits). */
export const feedDebug = (env: { FEED_DEBUG?: unknown }): boolean => env.FEED_DEBUG === "1";

/** The per-network limits this worker applies. */
export const netLimits = (env: { FEED_DEBUG?: unknown }): NetLimits => (feedDebug(env) ? LOCAL_TEST : LIVE);
