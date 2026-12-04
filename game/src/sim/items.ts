import type { ItemId } from "./types";
import type { VenueKind } from "../types";

export interface ItemDef {
  name: string;
  price: number;
  intox?: number;
  warmth?: number;
  energy?: number;
  fun?: number;
  /** Random comedic lines when consumed */
  lines: string[];
}

export const ITEMS: Record<ItemId, ItemDef> = {
  beer: {
    name: "Beer (big one)",
    price: 9,
    intox: 12,
    fun: 2,
    lines: ["Cold beer at −20 °C. Bold.", "The foam freezes into a tiny moustache.", "Kippis!"],
  },
  lonkero: {
    name: "Lonkero long drink",
    price: 10,
    intox: 12,
    fun: 2,
    lines: ["Gin and grapefruit. Finland's national beverage since 1952.", "Lonkero means 'tentacle'. Nobody knows why.", "Tastes like summer. It is not summer."],
  },
  jager: {
    name: "Shot of Jägermeister",
    price: 7,
    intox: 15,
    fun: 3,
    lines: ["The deer on the bottle winks at you.", "Medicinal. Probably.", "A herbal decision."],
  },
  kossu: {
    name: "Koskenkorva shot",
    price: 7,
    intox: 15,
    fun: 3,
    warmth: 5,
    lines: ["Kossu! A Finn nods at you approvingly.", "Clear as a Lapland night. Hits like one too.", "Your ancestors felt that."],
  },
  glogi: {
    name: "Hot glögi",
    price: 6,
    warmth: 30,
    fun: 1,
    lines: ["Warm, spicy, raisins at the bottom. Hygge, but Finnish.", "Your fingers remember they exist.", "Almonds! In a drink! Glorious."],
  },
  stew: {
    name: "Lappish reindeer stew",
    price: 24,
    energy: 45,
    warmth: 15,
    intox: -5,
    fun: 1,
    lines: ["Sautéed reindeer, mash, lingonberries. Sorry, Rudolph.", "You feel 40% more Lappish.", "A hug from the inside."],
  },
  water: {
    name: "Glass of water",
    price: 2,
    intox: -6,
    lines: ["Hydration! Your liver sends a thank-you card.", "Water. The responsible choice. Boring, but responsible."],
  },
  coffee: {
    name: "Coffee & korvapuusti",
    price: 6,
    energy: 15,
    warmth: 10,
    lines: ["Finns drink the most coffee in the world. Now you know why.", "Cinnamon bun the size of your face."],
  },
  liftpass: {
    name: "Lift pass (day)",
    price: 62,
    lines: ["Lift pass acquired. It is beeping with potential."],
  },
  rental: {
    name: "Ski rental (day)",
    price: 45,
    lines: ["Skis, boots, poles. The boots fit like medieval torture devices. Press Q to put skis on."],
  },
};

export interface MenuEntry {
  kind: "item" | "action";
  id: string;
  label: string;
  price?: number;
}

const item = (id: ItemId): MenuEntry => ({ kind: "item", id, label: ITEMS[id].name, price: ITEMS[id].price });
const act = (id: string, label: string): MenuEntry => ({ kind: "action", id, label });

export function venueMenu(kind: VenueKind | "booth"): MenuEntry[] {
  switch (kind) {
    case "bar":
      return [item("beer"), item("lonkero"), item("jager"), item("kossu"), item("glogi"), item("water"), act("dance", "Dance in ski boots"), act("karaoke", "Karaoke")];
    case "club":
      return [item("beer"), item("lonkero"), item("jager"), item("kossu"), item("water"), act("dance", "Dance floor"), act("karaoke", "Karaoke")];
    case "restaurant":
      return [item("stew"), item("glogi"), item("beer"), item("water")];
    case "cafe":
      return [item("coffee"), item("glogi"), item("stew"), item("water")];
    case "hotel":
      return [act("sleep", "Sleep until 09:00"), item("water"), item("beer")];
    case "rental":
    case "booth":
      return [item("rental"), item("liftpass")];
    case "sauna":
      return [act("sauna", "Sit in the sauna"), item("beer"), item("water")];
    case "shop":
      return [item("water"), item("beer"), item("lonkero"), item("coffee")];
  }
}

export const VENUE_GREETING: Record<VenueKind | "booth", string> = {
  bar: "Après-ski! Someone is dancing on a table in ski boots.",
  club: "Bass so loud the snow outside is vibrating.",
  restaurant: "It smells of reindeer and butter.",
  cafe: "Warm, quiet, cinnamon. A Finn is silently reading a newspaper.",
  hotel: "Your room. The bed looks like a cloud.",
  shop: "Fluorescent lights and overpriced hand warmers.",
  rental: "Rows of skis. A bored teenager asks your boot size.",
  sauna: "The hot wooden room. Towel optional (it's Finland).",
  booth: "Lift ticket booth. The cashier is wearing three hats.",
};

export const KARAOKE_SOBER = [
  "Too sober. You mumble half of 'Hard Rock Hallelujah' and flee the stage.",
  "You sing quietly and correctly. Nobody notices. Very Finnish of you.",
];
export const KARAOKE_TIPSY = [
  "Your 'Bohemian Rhapsody' gets a polite Finnish nod. That's a standing ovation here.",
  "You nail the high note. A reindeer outside looks up.",
];
export const KARAOKE_DRUNK = [
  "You performed 'My Heart Will Go On' with the passion of the Titanic sinking. Legendary.",
  "You forgot the words and invented new ones about lingonberries. The crowd chants with you.",
  "You sang a Finnish tango. In a language that does not exist. Encore!",
];

export const DANCE_LINES = [
  "You dance in ski boots like a robot learning love.",
  "Your moves: 50% disco, 50% falling slowly.",
  "Someone films you. This will haunt you.",
  "The worm. On a sticky floor. Respect.",
];

export const SAUNA_LINES = [
  "Löyly hits you like a warm reindeer. Fully thawed.",
  "Someone throws a full bucket on the stones. You see the face of god. Warmth: full.",
  "A naked Finn tells you about his snowmobile for 20 minutes. You are warm now.",
];

export const PATROL_LINES = [
  "SKI PATROL: 'Sir, that was a slalom between the snowcats.' Lift pass confiscated, €50 fine.",
  "SKI PATROL: 'You just high-fived a lift pole.' Lift pass confiscated, €50 fine.",
  "SKI PATROL: 'Blow into this... it's a mitten? Never mind.' Lift pass confiscated, €50 fine.",
];

export const CRASH_LINES = [
  "YARD SALE! Skis, poles, dignity — scattered across the piste.",
  "YARD SALE! One ski is still going. It has a better career ahead than you.",
  "YARD SALE! A child on a snowboard asks if you're OK.",
];
