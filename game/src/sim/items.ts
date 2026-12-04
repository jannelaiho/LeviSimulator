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
    name: "Jägerhirvi shot",
    price: 7,
    intox: 15,
    fun: 3,
    lines: ["The deer on the bottle winks at you.", "Medicinal. Probably.", "A herbal decision."],
  },
  kossu: {
    name: "Koskenkorpi shot (\"kossu\")",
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
  salmari: {
    name: "Salmari shot (salty liquorice vodka)",
    price: 7,
    intox: 14,
    fun: 4,
    lines: ["Black, salty, sweet. Tastes like a Finnish childhood that went wrong.", "Your tongue is now black. You look like a happy reindeer.", "Salmari! The tourists next to you gag. You feel superior."],
  },
  fisu: {
    name: "Fisu shot (menthol liquorice fire)",
    price: 7,
    intox: 13,
    warmth: 8,
    fun: 3,
    lines: ["Menthol. Liquorice. Pain. Your sinuses are now clear until March.", "It burns going down and somehow also going up.", "Cough-drop vodka. Medicinal. Allegedly."],
  },
  jaloviina: {
    name: "Jalopiina \"one star\" brandy",
    price: 8,
    intox: 16,
    warmth: 6,
    fun: 2,
    lines: ["One star. The star is for effort.", "Grandpa's drink. You feel 40 years older and 40% braver.", "Smooth as a gravel road in April."],
  },
  vissy: {
    name: "Kossu-vissy (shot + mineral water)",
    price: 9,
    intox: 12,
    fun: 2,
    lines: ["Kossu and fizzy water: the Finnish cocktail. Recipe complexity: 2.", "Bubbles! Fancy. You raise your pinky.", "Hydrating AND not. Balance."],
  },
  cider: {
    name: "Pear cider (päärynäsiideri)",
    price: 9,
    intox: 9,
    fun: 2,
    lines: ["Sweet pear cider. Dangerous: tastes like juice, behaves like a reindeer.", "You can't taste the alcohol. That's the trap.", "Päärynä! A word you can now almost pronounce."],
  },
  teraglogi: {
    name: "Spiked glögi (terästetty)",
    price: 9,
    warmth: 26,
    intox: 10,
    fun: 2,
    lines: ["Glögi with a splash of 'yes'. Raisins AND regret.", "Warm on the outside, warm on the inside, wobbly in the middle.", "The almonds are drunk too."],
  },
  minttu: {
    name: "Mynttu-kaakao (cocoa + mint liqueur)",
    price: 11,
    warmth: 30,
    intox: 11,
    fun: 3,
    lines: ["Hot cocoa with a mint liqueur rocket inside. The official drink of the slopes.", "Whipped cream moustache acquired. Wear it with pride.", "Tastes like an after-dinner mint that wants to fight."],
  },
  gambina: {
    name: "Gampiina (the student's \"port wine\")",
    price: 8,
    intox: 13,
    fun: 3,
    lines: ["Gampiina: vermouth-ish, gin-ish, regret-ish. Student classic.", "It's pink-brown. It's legendary. It's €8 of questionable choices.", "Somewhere a Finnish student nods in respect."],
  },
  kuohari: {
    name: "Bottle of kuohari (sparkling, sprayable)",
    price: 45,
    intox: 24,
    fun: 8,
    lines: ["The bottle is empty. Was it a victory? Every bottle is a victory.", "You drank sparkling wine straight from the bottle in ski boots. Iconic.", "Bubbles: 0. Dignity: also 0. Fun: maximum."],
  },
  metri: {
    name: "Shot metre (10 shots for the gang)",
    price: 55,
    intox: 16,
    fun: 18,
    lines: ["A metre-long board of shots lands on the bar. Strangers become family. KIPPIS!", "Ten shots, eight new best friends, one of them is a reindeer herder named Jussi.", "The bar counts down in Finnish. You join in. Yksi, kaksi, KOLME!"],
  },
  pontikka: {
    name: "Teemu's pontikka (do not ask)",
    price: 3,
    intox: 26,
    warmth: 10,
    fun: 8,
    lines: ["Teemu's home-made moonshine. Tastes like a tractor's soul.", "You can see sounds now. Teemu nods proudly.", "\"Made it in the sauna,\" says Teemu. You decide not to ask which part."],
  },
  flask: {
    name: "Taskumatti (hip flask of Jalopiina)",
    price: 24,
    intox: 40,
    warmth: 16,
    fun: 6,
    lines: ["The flask is empty. A true Lapland survival tool.", "Your grandfather would be proud. Your liver files a complaint.", "Empty. You shake it anyway. Twice."],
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
    intox: -3,
    lines: ["Finns drink the most coffee in the world. Now you know why.", "Cinnamon bun the size of your face."],
  },
  liftpass: {
    name: "Lift pass (day)",
    price: 62,
    lines: ["Lift pass acquired. It is beeping with potential."],
  },
  smokes: {
    name: "Pohjantähti Lights (10)",
    price: 9,
    lines: ["The pack has a picture of a sad lung on it. Very motivating.", "Lapland prices: each cigarette costs about as much as a reindeer sausage.", "The cashier hands them over without looking up. A silent judgement."],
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

/** Happy hour: après-ski 15–18 at bars and clubs, drinks 30% off (sim/party.ts applies the same at the till). */
export function happyHour(kind: VenueKind | "booth" | string | undefined, hour: number | undefined): boolean {
  if (hour === undefined || (kind !== "bar" && kind !== "club")) return false;
  const h = ((hour % 24) + 24) % 24;
  return h >= 15 && h < 18;
}
export const HAPPY = 0.7;

/** Menu for a venue kind. With `hour`, drinks at bars / clubs show happy-hour prices. */
export function venueMenu(kind: VenueKind | "booth", hour?: number): MenuEntry[] {
  const hh = happyHour(kind, hour);
  const d = (id: ItemId): MenuEntry => {
    const e = item(id);
    if (hh && (ITEMS[id].intox ?? 0) > 0) {
      e.price = Math.round(ITEMS[id].price * HAPPY);
      e.label += " (happy hour!)";
    }
    return e;
  };
  switch (kind) {
    case "bar":
      return [d("beer"), d("lonkero"), d("cider"), d("kossu"), d("salmari"), d("fisu"), d("jager"), d("vissy"), d("teraglogi"), d("minttu"), d("kuohari"), d("metri"), item("water"), act("kippis", "Round for the house! (€40)"), act("contest", "Drinking contest vs. a local (€20 stake)"), act("roulette", "Shot roulette (€12, one of six is evil)"), act("dance", "Dance in ski boots"), act("karaoke", "Karaoke")];
    case "club":
      return [d("beer"), d("lonkero"), d("cider"), d("kossu"), d("salmari"), d("jager"), d("gambina"), d("kuohari"), d("metri"), item("water"), act("kippis", "Round for the house! (€40)"), act("roulette", "Shot roulette (€12, one of six is evil)"), act("dance", "Dance floor"), act("karaoke", "Karaoke")];
    case "restaurant":
      return [item("stew"), item("glogi"), d("teraglogi"), d("beer"), d("cider"), d("jaloviina"), item("water")];
    case "cafe":
      return [item("coffee"), d("minttu"), item("glogi"), item("stew"), item("water")];
    case "hotel":
      return [act("sleep", "Sleep until 09:00"), item("water"), item("beer"), item("jaloviina")];
    case "rental":
    case "booth":
      return [item("rental"), item("liftpass")];
    case "sauna":
      return [act("sauna", "Sit in the sauna"), item("beer"), item("cider"), item("lonkero"), item("water")];
    case "shop":
      return [item("water"), item("beer"), item("lonkero"), item("cider"), item("gambina"), item("coffee"), item("flask"), item("smokes")];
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
