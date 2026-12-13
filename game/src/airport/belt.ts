/**
 * Whether belt 1 is turning. The hall (airport.feature.ts) stops it once your bag has failed to come out, and the
 * carousel prop (props.ts, in the lazily loaded room builder) reads it each frame; this tiny module joins the two so
 * the feature does not pull the builder into the first download.
 */
export const BELT_RUN = { on: true };
