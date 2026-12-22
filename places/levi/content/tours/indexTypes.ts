export interface SleighAct {
  kind: "reindeer";
  phase: "ride" | "farm";
  s: number;
  v: number;
  stopT: number;
  stopped: boolean;
  lineT: number;
  line: number;
  lichen: number;
  feedT: number;
  fedAll: boolean;
  juice: boolean;
  farmT: number;
  steppedAway: boolean;
  x: number;
  z: number;
  yaw: number;
}

export interface AuroraAct {
  kind: "aurora";
  phase: "sled" | "bus" | "watch";
  sled: boolean;
  s: number;
  v: number;
  t: number;
  lineT: number;
  best: number;
  shots: number;
  seen: number;
  lastShot: string | null;
  x: number;
  z: number;
  yaw: number;
}
