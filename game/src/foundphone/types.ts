export type Plan = "back" | "sell" | "keep";

export interface Held {
  owner: number;
  /** where the owner waits */
  x: number;
  z: number;
  /** missing until the player has chosen */
  plan?: Plan;
  /** messages read so far */
  read: number;
  /** real seconds until the next message */
  next: number;
}

export interface FoundPhoneState {
  /** real seconds on foot in the village until the next one rings */
  wait: number;
  found: number;
  held?: Held;
}
