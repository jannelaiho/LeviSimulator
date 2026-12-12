/**
 * Gift code: one code unlocks the Founding Tester set (fire beanie, fire skis, fire overalls, a nameplate title).
 * Only the SHA-256 of the code is in the repository. The code is not tied to a name, because names are not unique.
 * The skis' gear colour is outside every picker palette, so other players recognise the set from the look they
 * already receive and no wire change is needed.
 */

export const GIFT_SKIS = "gift_fire_skis";
export const GIFT_OVERALLS = "gift_fire_overalls";
export const GIFT_BEANIE = "gift_fire_beanie";
export const GIFT_IDS: readonly string[] = [GIFT_SKIS, GIFT_OVERALLS, GIFT_BEANIE];
export const FOUNDER_GEAR = 0xff4a12;
/** The overalls' trouser colour: outside every picker palette, so it also marks them for the flame decals */
export const FIRE_PANTS = 0x1a1413;
export const FOUNDER_TITLE = "★ Founding Tester";

/** Two codes: one for the player it was made for, one for the owner. */
const CODE_HASHES: readonly string[] = [
  "4332d35ef1c4bbf32e3d1325adbf170018dd0f679f373e35fa0c9bb404cbe15b",
  "7acf89a3c2246da823c302fb8fc05977893f8dac0aa575726583aa02c67ef714",
];

/** Case, spaces and dashes do not matter when typing a code. */
export const normaliseCode = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function codeValid(input: string): Promise<boolean> {
  const n = normaliseCode(input);
  if (n.length < 8 || n.length > 24 || !globalThis.crypto?.subtle) return false;
  return CODE_HASHES.includes(await sha256Hex(n));
}

export const isFounderGear = (gear: number): boolean => gear === FOUNDER_GEAR;

/** Characters the gift was made for get it on a prompt, no code. Names are not unique, so this is a courtesy, not a lock. */
export const giftEligible = (name: string, unlocked: readonly string[]): boolean =>
  /^\s*(spheroid|rotsi-janne)\s*$/i.test(name) && GIFT_IDS.some((id) => !unlocked.includes(id));
