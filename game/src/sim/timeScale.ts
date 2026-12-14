/**
 * Game minutes per real second. 0.5 makes a game day 48 real minutes (it was 24 at 1). Kept in its own file so the
 * Worker can import it without pulling in the client's sim state.
 */
export const TIME_SCALE = 0.5;
