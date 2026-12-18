export type SkiStashCommand =
  | { type: "skiHire"; a: "stash"; x: number; z: number; yaw: number; rack: boolean }
  | { type: "skiHire"; a: "fetchStash" }
  | { type: "skiHire"; a: "shopStash" }
  | { type: "skiHire"; a: "away"; on: boolean };
