// Proximity voice chat (src/voice). The switch is VOICE_ENABLED in src/flags.ts, for client AND server
// (worker/voice.ts VOICE_SERVER_ON). false = no settings row, no chunk fetched, nothing sent; the room swallows
// a / i / d (no relay, no credentials, no ledger). With the flag on, voice still stays off for every player until
// they opt in (Sound & settings → Voice chat), and the server answers "unavailable" until the TURN secrets are set
// (worker/voice.ts header lists them).
import { VOICE_ENABLED } from "../flags";

/** (voice) Eager, tiny hook for other modules (touch talk button): filled by the lazy chunk once it is loaded.
 *  voiceApi.setTalking?.(true) while the talk button is held; voiceApi.available?.() = show the button. */
export const voiceApi: {
  setTalking?: (on: boolean) => void;
  available?: () => boolean;
  /** what the talk button does now: hold to talk, or (open mic) tap to mute / unmute */
  talkPill?: () => "talk" | "mute" | "unmute";
  /** (meetroom) open mic in the meeting room: the player's saved choice (set(true) asks for the microphone) */
  roomOpenMic?: { get(): boolean; set(on: boolean): void };
  /** (meetroom) is this player (remote id, or the local player's own net id) talking right now (~300 ms)? */
  talking?: (id: number) => boolean;
  /** (meetroom) ids talking right now (remote players, plus our own net id while we transmit) */
  speaking?: () => ReadonlySet<number>;
} = {};

/** (voice) With the feature on, T is always push-to-talk and chat is Enter or /. With it off, T opens chat as before.
 *  Synthetic (untrusted) key events, e.g. the touch Chat button's KeyT, always mean chat. */
export const voiceTakesT = (e?: { isTrusted?: boolean }): boolean => VOICE_ENABLED && e?.isTrusted !== false;
