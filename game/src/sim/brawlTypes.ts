import type { Dodge, MoveId } from "../combat/moves";
import type { Zone } from "../combat/moves";

export interface BrawlState {
  heat: number;
  dignity: number;
  downT: number;
  downTotal: number;
  downBack?: boolean;
  downHands?: boolean;
  swing: {
    kind: SwingKind;
    t: number;
    dur: number;
    hitAt: number;
    miss: boolean;
    fell: boolean;
    move?: MoveId;
    slow?: number;
    step?: number;
    hit?: boolean;
    counter?: boolean;
  } | null;
  strikeSeq: number;
  strikeKind: SwingKind;
  strikeMiss: boolean;
  spam: number;
  calm: number;
  barBlow?: { venueId: string; since: number };
  bans: Record<string, number>;
  policeComing: boolean;
  msgCd: number;
  knockdowns: number;
  eject?: { id: string; t: number; why?: string } | null;
  barOut?: Record<string, number>;
  barBad?: boolean;
  strikeMove?: MoveId;
  combo?: number;
  sinceSwing?: number;
  guardHeld?: boolean;
  guardEase?: number;
  guard?: number;
  guardBroken?: number;
  dodge?: Dodge | null;
  dodgeCd?: number;
  stunRecent?: number;
  grace?: number;
  groggy?: number;
  react?: { zone: Zone; side: number; t: number; k: number; blocked: boolean } | null;
  hitSeq?: number;
  blocks?: number;
  slips?: number;
  counter?: number;
  strikeCounter?: boolean;
  counters?: number;
}

export type BrawlCommand =
  | { a: "swing"; kind: SwingKind; move?: MoveId; step?: number }
  | { a: "hurt" }
  | { a: "guard"; on: boolean; ease?: number }
  | { a: "dodge"; dx: number; dz: number; ease?: number }
  | {
      a: "landed";
      hit: boolean;
      knockedDown: boolean;
      deer: boolean;
      venueId: string | null;
      venueName: string | null;
      indoor?: boolean;
      blocked?: boolean;
      weapon?: boolean;
      move?: MoveId;
      onDowned?: boolean;
    }
  | { a: "rowdy"; venueId: string }
  | { a: "eject"; why?: string }
  | {
      a: "getHit";
      strength: number;
      dx: number;
      dz: number;
      by: string;
      text: string;
      zone?: Zone;
      side?: number;
      move?: MoveId;
      breaksGuard?: boolean;
    }
  | { a: "police"; coming: boolean }
  | { a: "arrested"; vx?: number; vz?: number };

export type SwingKind = "punch" | "haymaker" | "shove";
