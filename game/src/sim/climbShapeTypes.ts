export interface ClimbShape {
  id: number;
  x: number;
  z: number;
  c: number;
  s: number;
  hw: number;
  hd: number;
  circle: boolean;
  base: number;
  h: number;
  ck: number;
  poly?: number[] | null;
  pitch?: number;
  rise?: number;
  slick?: number;
  cop?: boolean;
  grid?: TopGrid | null;
}

export interface TopGrid {
  nx: number;
  nz: number;
  gx: number;
  gz: number;
  h: Float32Array;
}
