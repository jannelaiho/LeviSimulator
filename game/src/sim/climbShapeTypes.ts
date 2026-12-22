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
  gable?: GableTop | null;
}

/** A roof with two faces, as it is drawn. Without one a roof rises from all its walls alike, and its gable ends are metres too low. */
export interface GableTop {
  x: number;
  z: number;
  /** Across the ridge, a unit vector. */
  nx: number;
  nz: number;
  ridgeY: number;
  eaveY: number;
  slope: number;
  /** Snow that carries people above the roof, in metres. */
  lift?(x: number, z: number): number;
}

export interface TopGrid {
  nx: number;
  nz: number;
  gx: number;
  gz: number;
  h: Float32Array;
}
