import type { ScreenShare } from "./screen";

// Hooks into proximity voice chat (src/voice) for the rest of the client.

export const voiceApi: {
  setTalking?: (on: boolean) => void;
  available?: () => boolean;
  talkPill?: () => "talk" | "mute" | "unmute";
  /** a hold-to-talk tap on a touch control is keeping the mic open; false in the open-mic meeting room */
  touchTalking?: () => boolean;
  /** the open-mic meeting room, where Talk mutes instead */
  inOpenMeeting?: () => boolean;
  roomOpenMic?: { get(): boolean; set(on: boolean): void };
  /** is this player (remote id, or the local player's own net id) talking right now (~300 ms)? */
  talking?: (id: number) => boolean;
  speaking?: () => ReadonlySet<number>;
  /** screen sharing in the meeting room: always set, so any client can watch; starting one needs SCREEN_SHARE_ENABLED */
  screen?: ScreenShare;
} = {};

export const voiceTakesT = (e?: { isTrusted?: boolean }): boolean => e?.isTrusted !== false;
