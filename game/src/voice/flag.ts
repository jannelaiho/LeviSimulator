import type { ScreenShare } from "./screen";

export const voiceApi: {
  setTalking?: (on: boolean) => void;
  available?: () => boolean;
  heard?: () => boolean;
  talkPill?: () => "talk" | "mute" | "unmute";
  micMuted?: () => boolean;
  touchTalking?: () => boolean;
  /** a call rings beside the game, not on the open phone */
  ringing?: () => boolean;
  inOpenMeeting?: () => boolean;
  roomOpenMic?: { get(): boolean; set(on: boolean): void };
  talking?: (id: number) => boolean;
  speaking?: () => ReadonlySet<number>;
  screen?: ScreenShare;
} = {};

export const voiceTakesT = (e?: { isTrusted?: boolean }): boolean => e?.isTrusted !== false;
