/** Nickname, outfit and "play online" preference, persisted in localStorage. */
import * as THREE from "three";
import type { Look } from "../npc/rig";
import { cleanNick, type WireLook } from "./protocol";
import { wireExtras } from "../profiles/look"; // (profiles)
import { SHIRT_BIT, shirtLook } from "../npc/shirt"; // (coat)

const KEY = "levisim.net.v1";

const ADJ = [
  "Tipsy",
  "Frosty",
  "Wobbly",
  "Sleepy",
  "Turbo",
  "Fuzzy",
  "Brave",
  "Soggy",
  "Sneaky",
  "Jolly",
  "Grumpy",
  "Shiny",
  "Loud",
  "Lost",
  "Sauna",
  "Polar",
  "Crispy",
  "Dizzy",
  "Mighty",
  "Cosy",
];
const NOUN = [
  "Lemming",
  "Reindeer",
  "Moose",
  "Snowman",
  "Husky",
  "Owl",
  "Gnome",
  "Yeti",
  "Elf",
  "Wolverine",
  "Salmon",
  "Lynx",
  "Mitten",
  "Sausage",
  "Pancake",
  "Penguin",
  "Troll",
  "Ptarmigan",
  "Kicksled",
  "Muikku",
];

export function randomNick(): string {
  const r = (a: string[]) => a[Math.floor(Math.random() * a.length)];
  return `${r(ADJ)}${r(NOUN)}${Math.floor(Math.random() * 90) + 10}`.slice(0, 16);
}

const JACKETS = [0xe8412c, 0xff7a1a, 0xffd23a, 0x2fb3e8, 0x1d5fd6, 0x3ac46a, 0xc42a7a, 0x7a3ad6, 0xf2f2f2, 0x16a6a0, 0xff4f8b, 0x9bd93a, 0xff5a1f, 0x1b1e24];
const PANTS = [0x15171c, 0x20242c, 0x2c3444, 0x23324f, 0x1d2a40, 0x4a4f58, 0xe9e9e9, 0x3b2a1e];
const HATS = [0xd62828, 0xf0f0f0, 0x1d3557, 0x2a9d8f, 0xe9c46a, 0xf4a261, 0x6d597a, 0x111111, 0xff006e, 0x8ac926, 0x3a86ff, 0x1fd1c1];
const GEAR = [0xf2f2f2, 0x111111, 0xe63946, 0xffd166, 0x06d6a0, 0x118ab2, 0xff7b00, 0x8338ec, 0xffe14a];
export const SKINS = [0xf3d2bd, 0xeac0a2, 0xdca587, 0xc68863, 0xa8704c, 0x7d4f33, 0xf6dccb];

export function randomLook(): WireLook {
  const r = (a: number[]) => a[Math.floor(Math.random() * a.length)];
  const jacket = r(JACKETS);
  return [jacket, r(PANTS), r(HATS), Math.random() < 0.5 ? jacket : r(HATS), r(GEAR), Math.floor(Math.random() * SKINS.length), Math.random() < 0.7 ? 0 : 1];
}

const col = (n: number) => new THREE.Color(n);
export function toLook(w: WireLook): Look {
  const l = toLook0(w);
  return (l.feat ?? 0) & SHIRT_BIT ? shirtLook(l) : l; // (coat) jacket in a coat check: the under-layer (src/npc/shirt.ts)
}
function toLook0(w: WireLook): Look {
  return wireExtras(
    {
      // (profiles) hair / build / height / accent + more skin tones from a character look
      jacket: col(w[0]),
      pants: col(w[1]),
      hat: col(w[2]),
      glove: col(0x1a1a1a),
      boot: col(0x2a2a2a),
      scarf: col(w[3]),
      skin: col(SKINS[w[5]] ?? SKINS[0]),
      gear: col(w[4]),
      hatType: (w[6] as 0 | 1 | 2) ?? 0,
      scale: 1,
      bulk: 1.05,
    },
    w,
  );
}

export interface Identity {
  nick: string;
  look: WireLook;
  online: boolean;
}

export function loadIdentity(): Identity {
  let id: Partial<Identity> = {};
  try {
    id = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Identity>;
  } catch {
    /* fresh */
  }
  const ident: Identity = {
    nick: cleanNick(id.nick) || randomNick(),
    look: Array.isArray(id.look) && (id.look.length === 7 || id.look.length === 12) ? /* (profiles) */ (id.look as WireLook) : randomLook(),
    online: id.online !== false,
  };
  saveIdentity(ident);
  return ident;
}

export function saveIdentity(id: Identity): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(id));
  } catch {
    /* private mode */
  }
}
