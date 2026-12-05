// (voice) proximity voice chat (src/voice). The one switch for client AND server (worker/voice.ts VOICE_SERVER_ON).
// false = no settings row, no chunk fetched, nothing sent; the room swallows a / i / d (no relay, no credentials, no ledger).
// With the flag on, voice still stays off for every player until they opt in (Sound & settings → Voice chat),
// and the server answers "unavailable" until the TURN secrets are set (worker/voice.ts header lists them).
export const VOICE_ENABLED: boolean = false; // release 2: set true (turns on the client AND the worker switch)

/** (voice) Eager, tiny hook for other modules (touch talk button): filled by the lazy chunk once it is loaded.
 *  voiceApi.setTalking?.(true) while the talk button is held; voiceApi.available?.() = show the button. */
export const voiceApi: { setTalking?: (on: boolean) => void; available?: () => boolean } = {};

/** (voice) With the feature on, T is always push-to-talk and chat is Enter or /. With it off, T opens chat as before.
 *  Synthetic (untrusted) key events, e.g. the touch Chat button's KeyT, always mean chat. */
export const voiceTakesT = (e?: { isTrusted?: boolean }): boolean => VOICE_ENABLED && e?.isTrusted !== false;
