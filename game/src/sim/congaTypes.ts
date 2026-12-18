export type CongaCommand = { type: "conga"; a: "kick"; combo: number; great?: boolean } | { type: "conga"; a: "end"; led: boolean; len: number; secs: number };
