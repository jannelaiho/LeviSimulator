export interface BenchSeat {
  x: number;
  z: number;
  yaw: number;
  h: number;
  key: string;
}

export type SitCommand = { type: "benchSit"; seat: BenchSeat | null };
