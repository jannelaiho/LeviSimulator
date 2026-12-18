export interface Dream {
  t: number;
  lx: number;
  lz: number;
  home: string;
  rx: number;
  rz: number;
  look: number;
  end: DreamEnd | null;
}

export type DreamEnd = "home" | "caught" | "time";
