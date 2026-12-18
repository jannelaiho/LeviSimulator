export interface ClimbAct {
  k: number;
  t: number;
  dur: number;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  ey: number;
  fx: number;
  fz: number;
  nx: number;
  nz: number;
  id: number;
  fail?: boolean;
  sv?: number;
  vy?: number;
}

export interface Perch {
  id: number;
  px: number;
  pz: number;
  pyaw: number;
  vx: number;
  vz: number;
  car: boolean;
  roof: boolean;
  cop: boolean;
  slick: number;
  seen?: boolean;
  air?: number;
  thrown?: boolean;
  tvx?: number;
  tvz?: number;
}

export type ClimbCommand = { type: "climbSeen" };
