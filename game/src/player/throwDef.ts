export interface ThrowDef {
  mass: number;
  vmin: number;
  vmax: number;
  drag: number;
  bounce: number;
  mu: number;
  big: boolean;
  elev: number;
  spin: number;
  charge: number;
  breaks?: "glass" | "snow";
  snd: "wood" | "metal" | "plastic" | "soft" | "glass" | "can" | "snow";
}
