export interface LiftDrop {
  h: number;
  kind: 0 | 1 | 2;
  t: number;
  landed: boolean;
  lt: number;
  impact: number;
  deep: boolean;
  adj?: boolean;
  liftId: string;
  liftType: string;
  liftS: number;
}
