import type { ActionKind } from "../player/actionKind";

export interface TouchCtx {
  playing: boolean;
  overlay: boolean;
  card?: boolean;
  camera?: boolean;
  wheel: boolean;
  game: null | "game" | "karaoke";
  e: string;
  eKind?: ActionKind | null;
  q: string;
  c?: string;
  gun: boolean;
  mode: string;
  passenger?: boolean;
  speed?: number;
  skisWorn?: boolean;
  shotski?: boolean;
  xc?: boolean;
  mg?: string | null;
  ride?: boolean;
  tour?: "husky" | "seat" | null;
  derby?: boolean;
  conga?: boolean;
  seated?: boolean;
  radio?: boolean;
  fighting?: boolean;
}
