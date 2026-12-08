// Proximity voice chat (src/voice). The switch is VOICE_ENABLED in src/flags.ts, for client AND server
import { VOICE_ENABLED } from "../flags";

export const voiceApi: {
  setTalking?: (on: boolean) => void;
  available?: () => boolean;
  talkPill?: () => "talk" | "mute" | "unmute";
  roomOpenMic?: { get(): boolean; set(on: boolean): void };
  /** is this player (remote id, or the local player's own net id) talking right now (~300 ms)? */
  talking?: (id: number) => boolean;
  speaking?: () => ReadonlySet<number>;
} = {};

export const voiceTakesT = (e?: { isTrusted?: boolean }): boolean => VOICE_ENABLED && e?.isTrusted !== false;
