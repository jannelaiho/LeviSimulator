import { localTest } from "./limits";

export interface NetLimits {
  readonly ipMinGapMs: number;
  readonly ipPerHour: number;
  readonly ipPerDay: number;
  readonly ipCommentsPerHour: number;
  readonly ipCommentsPerDay: number;
  readonly ipCommentsPerPost: number;
  readonly ipReportsPerDay: number;
  readonly ipLikesPerPost: number;
  readonly ipActs: number;
  readonly countNet: boolean;
}

const LIVE: NetLimits = {
  ipMinGapMs: 10_000,
  ipPerHour: 40,
  ipPerDay: 60,
  ipCommentsPerHour: 120,
  ipCommentsPerDay: 300,
  ipCommentsPerPost: 40,
  ipReportsPerDay: 20,
  ipLikesPerPost: 10,
  ipActs: 30,
  countNet: true,
};
const NONE = Number.POSITIVE_INFINITY;
const LOCAL_TEST: NetLimits = {
  ipMinGapMs: 0,
  ipPerHour: NONE,
  ipPerDay: NONE,
  ipCommentsPerHour: NONE,
  ipCommentsPerDay: NONE,
  ipCommentsPerPost: NONE,
  ipReportsPerDay: NONE,
  ipLikesPerPost: NONE,
  ipActs: NONE,
  countNet: false,
};

export const feedDebug = (env: { FEED_DEBUG?: unknown }): boolean => localTest(env);

export const netLimits = (env: { FEED_DEBUG?: unknown }): NetLimits => (feedDebug(env) ? LOCAL_TEST : LIVE);

export const LOCAL_TEST_RESUME_GRACE_MS = 6000;
/** A local test Worker holds a dropped player's place only briefly, unless a play-test asked for the real time. */
export const shortHold = (env: unknown): boolean => localTest(env) && (env as { REAL_RESUME_HOLD?: unknown }).REAL_RESUME_HOLD !== "1";
