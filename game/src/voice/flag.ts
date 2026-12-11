// Hooks into proximity voice chat (src/voice) for the rest of the client.

export const voiceApi: {
  setTalking?: (on: boolean) => void;
  available?: () => boolean;
  talkPill?: () => "talk" | "mute" | "unmute";
  roomOpenMic?: { get(): boolean; set(on: boolean): void };
  /** is this player (remote id, or the local player's own net id) talking right now (~300 ms)? */
  talking?: (id: number) => boolean;
  speaking?: () => ReadonlySet<number>;
} = {};

export const voiceTakesT = (e?: { isTrusted?: boolean }): boolean => e?.isTrusted !== false;
