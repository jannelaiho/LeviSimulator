import type { RegisteredKind } from "./registry";

// Add a new kind as the last line: two branches that both do so then conflict in git, instead of sharing a number unseen.
export const KIND_HASHES: Record<RegisteredKind, number> = {
  blackout: 19,
  wallet: 20,
  injured: 21,
  moose: 22,
  husky: 23,
  tree: 24,
  impostor: 25,
  luggage: 26,
  flight: 27,
  lost: 28,
  stranded: 29,
  wedding: 30,
  drone: 31,
  whiteout: 32,
  bolt: 33,
  lastparcels: 34,
  sunrise: 35,
  nuutti: 37,
  trulli: 38,
  kokko: 39,
};
