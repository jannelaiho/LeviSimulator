/**
 * (venues) What kind of establishment a venue really is. The map data only knows eight broad kinds
 * (bar, club, restaurant, cafe, ...); the name tells the rest: a pub is not an après-ski barn, a pizza
 * place is not a reindeer restaurant and a petrol-station grill is not a café. Pure and deterministic,
 * so the sim (prices, happy hour), the interior layouts and the menus all agree.
 */
export type VenueStyle =
  | "apres" // après-ski bar: ski boots, helmets, long tables, a stage
  | "pub" // dark wood, beer list, darts
  | "karaoke" // karaoke bar: big stage, lyric screens, sofas
  | "club" // nightclub: dance floor, DJ, lasers, coat check
  | "arena" // live-music hall (interiors/arena.ts)
  | "lappish" // restaurant / reindeer grill: booths, kitchen pass, food menu
  | "seafood" // crab / fish restaurant: tank, nets, crab legs and vendace
  | "asian" // Asian-fusion: lanterns, ramen and Arctic sushi
  | "fastfood" // pizza / burger / sub place: late-night food
  | "cafe" // café / bakery / pancake house
  | "kiosk" // petrol-station grill kiosk
  | "hotel" // hotel lobby (+ lobby bar)
  | "shop" // supermarket
  | "sauna"
  | "rental"
  | "cabin";

export function venueStyle(kind: string, name: string): VenueStyle {
  const n = name.toLowerCase();
  switch (kind) {
    case "bar":
      if (/karaoke|iihku/.test(n)) return "karaoke";
      if (/pals|panim|pub|olut|beer|tavern|^bar$/.test(n)) return "pub";
      return "apres";
    case "club":
      return /areena|arena/.test(n) ? "arena" : "club";
    case "restaurant":
      if (/karaoke|iihku/.test(n)) return "karaoke";
      if (/pitsa|pizza|burger|kuningas|sabwei|kebab|grilli|xpress|hesbur|nakki/.test(n)) return "fastfood";
      if (/caf[eé]|kahv|pannukakku|leipomo|bakery/.test(n)) return "cafe";
      if (/crab|rapu|kala|fish|seafood|lohi/.test(n)) return "seafood";
      if (/utsu|sushi|ramen|wok|thai|asia|noodle/.test(n)) return "asian";
      return "lappish";
    case "cafe":
      return /bensis|bensa|huolto|kiosk|grilli|asema/.test(n) ? "kiosk" : "cafe";
    case "hotel":
    case "shop":
    case "sauna":
    case "rental":
    case "cabin":
      return kind;
    default:
      return "lappish";
  }
}

/** Styles where drinks get the après happy-hour discount (15–18). */
export const HAPPY_STYLES = new Set<string>(["bar", "club", "apres", "pub", "karaoke", "arena"]);

/** Per-style copy: the menu sub-title, the staff line when the menu opens, the menu-board title. */
export interface StyleCopy {
  /** sub-title of the counter menu (the bar menus keep "at the bar": shot ski / odd jobs key off it) */
  sub: string;
  line: string[];
  board: string;
}
export const STYLE_COPY: Record<VenueStyle, StyleCopy> = {
  apres: {
    sub: "at the bar",
    line: [
      "The bartender pours four beers without looking. \"Après! What'll it be?\"",
      "\"Happy hour is 15 to 18. Unhappy hour is the bus home.\"",
      "The bartender shouts over the schlager: \"BOOTS STAY ON, DRINKS GO DOWN!\"",
    ],
    board: "APRÈS · ANNISKELU",
  },
  pub: {
    sub: "at the bar",
    line: [
      "The publican polishes a glass and raises one eyebrow. That's Finnish for \"What'll it be?\"",
      "\"The stout is dark as January. The IPA is bitter as February.\"",
      "\"House rule: whoever loses at darts buys the next round. House rule two: nobody beats Kalevi.\"",
    ],
    board: "OLUTLISTA · BEER LIST",
  },
  karaoke: {
    sub: "at the bar",
    line: [
      "\"Drinks first, then the song book. That's the safe order.\"",
      "The bartender has earplugs in. \"WHAT CAN I GET YOU?\"",
      "\"A Revontuli before you sing? It glows. So will you.\"",
    ],
    board: "KARAOKE BAR",
  },
  club: {
    sub: "at the bar",
    line: [
      "The bartender leans in: \"WHAT CAN I GET YOU?\" (It's loud.)",
      "\"VODKA-PATTERI? GOOD CHOICE! TERRIBLE CHOICE! BOTH!\"",
      "The bartender reads your lips, nods, and pours something blue.",
    ],
    board: "DRINKS",
  },
  arena: { sub: "at the bar", line: ["\"Quick, before the next song! What'll it be?\""], board: "DRINKS" },
  lappish: {
    sub: "order food",
    line: [
      "\"The reindeer is very fresh today.\" You decide not to ask how fresh.",
      "\"Salmon soup is today's favourite. Yesterday's too. Since 1974.\"",
      "The waiter recommends the leipäjuusto: \"It squeaks. That's how you know it loves you.\"",
    ],
    board: "MENU · RUOKALISTA",
  },
  seafood: {
    sub: "order food",
    line: [
      "\"The king crab came from the Barents Sea this morning. Its legs are longer than yours.\"",
      "\"Muikku: tiny fried fish, eaten whole. Heads included. Courage included.\"",
      "The waiter ties a bib on you before you even order. A professional.",
    ],
    board: "MERI · SEAFOOD",
  },
  asian: {
    sub: "order food",
    line: [
      "\"Reindeer ramen? Our chef's grandmother was from Osaka. The other one from Kittilä.\"",
      "\"The sushi is Arctic char and salmon. The wasabi is Finnish horseradish. Don't tell anyone.\"",
      "\"Chopsticks or a fork? No judgement. Some judgement.\"",
    ],
    board: "ITÄ · FUSION",
  },
  fastfood: {
    sub: "order at the counter",
    line: [
      "\"Number? Sauce? Garlic or extra garlic?\"",
      "The cook doesn't look up from the grill: \"It's 2 a.m. You want makkaraperunat. Everyone wants makkaraperunat.\"",
      "\"Pizza takes 8 minutes. Your sobriety takes longer.\"",
    ],
    board: "GRILLI · PIZZA",
  },
  cafe: {
    sub: "café counter",
    line: [
      "\"Coffee? Pulla? Both is the correct answer.\"",
      "The barista slides a korvapuusti across the glass. \"Fresh from the oven. Like you, if you'd slept.\"",
      "\"Refills are free. Finns drink four cups. Pace yourself.\"",
    ],
    board: "KAHVILA · CAFÉ",
  },
  kiosk: {
    sub: "kiosk counter",
    line: [
      "\"Pump four? No? Atomi then?\" The clerk already has the tongs out.",
      "The clerk yawns. \"Grill's on until three. Coffee's been on since Tuesday.\"",
      "\"Energy drink and a meat pie? The breakfast of rally drivers.\"",
    ],
    board: "GRILLI · KIOSKI",
  },
  hotel: {
    sub: "lobby bar",
    line: [
      "The lobby bartender folds a napkin into a reindeer. \"Something warm by the fire?\"",
      "\"Our cloudberry liqueur is aged three weeks. That's ancient, for cloudberries.\"",
      "\"Kahvi avec? Coffee with a cognac in it. Very civilised. Very Finnish grandparent.\"",
    ],
    board: "LOBBY BAR",
  },
  shop: { sub: "checkout", line: ["\"Bag? Points card? Salmiakki?\" the cashier recites, in one breath."], board: "TARJOUS" },
  sauna: { sub: "beer cooler (honesty box)", line: ["A sign: \"SAUNAOLUT. Pay in the box. Finland trusts you.\""], board: "SAUNA" },
  rental: { sub: "rental counter", line: ["\"Boot size?\" the teenager asks, without looking up from a phone."], board: "RENTAL" },
  cabin: { sub: "party table", line: ["Teemu: \"Help yourself!\""], board: "BILEET" },
};
