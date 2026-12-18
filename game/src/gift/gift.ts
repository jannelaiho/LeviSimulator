export const GIFT_SKIS = "gift_fire_skis";
export const GIFT_OVERALLS = "gift_fire_overalls";
export const GIFT_BEANIE = "gift_fire_beanie";
export const GIFT_IDS: readonly string[] = [GIFT_SKIS, GIFT_OVERALLS, GIFT_BEANIE];
export const FOUNDER_GEAR = 0xff4a12;
export const FIRE_PANTS = 0x1a1413;

const CODE_HASHES: readonly string[] = [
  "4332d35ef1c4bbf32e3d1325adbf170018dd0f679f373e35fa0c9bb404cbe15b",
  "7acf89a3c2246da823c302fb8fc05977893f8dac0aa575726583aa02c67ef714",
];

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

export const giftEligible = (name: string, unlocked: readonly string[]): boolean =>
  /^\s*(spheroid|rotsi-janne)\s*$/i.test(name) && GIFT_IDS.some((id) => !unlocked.includes(id));
