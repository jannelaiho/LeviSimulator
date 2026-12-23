export type VenueStyle =
  | "apres"
  | "pub"
  | "karaoke"
  | "club"
  | "arena"
  | "lappish"
  | "seafood"
  | "asian"
  | "fastfood"
  | "cafe"
  | "kiosk"
  | "hotel"
  | "shop"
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

export const HAPPY_STYLES = new Set<string>(["bar", "club", "apres", "pub", "karaoke", "arena"]);

export interface StyleCopy {
  sub: string;
  line: string[];
  board: string;
}
export const STYLE_COPY: Record<VenueStyle, StyleCopy> = {
  apres: {
    sub: "at the bar",
    line: ["The bartender pours four beers without looking.", '"Happy hour is 15 to 18. Unhappy hour is the bus home."', '"BOOTS STAY ON, DRINKS GO DOWN!"'],
    board: "APRÈS · ANNISKELU",
  },
  pub: {
    sub: "at the bar",
    line: [
      "The publican raises one eyebrow. That's Finnish for \"What'll it be?\"",
      '"The stout is dark as January. The IPA is bitter as February."',
      '"House rule: nobody beats Kalevi at darts."',
    ],
    board: "OLUTLISTA · BEER LIST",
  },
  karaoke: {
    sub: "at the bar",
    line: [
      '"Drinks first, then the song book."',
      'The bartender has earplugs in. "WHAT CAN I GET YOU?"',
      '"A Revontuli before you sing? It glows. So will you."',
    ],
    board: "KARAOKE BAR",
  },
  club: {
    sub: "at the bar",
    line: ['"WHAT CAN I GET YOU?"', '"VODKA-PATTERI? GOOD CHOICE! TERRIBLE CHOICE!"', "The bartender reads your lips, nods, and pours something blue."],
    board: "DRINKS",
  },
  arena: { sub: "at the bar", line: ['"Quick, before the next song! What\'ll it be?"'], board: "DRINKS" },
  lappish: {
    sub: "order food",
    line: [
      '"The reindeer is very fresh today."',
      "\"Salmon soup is today's favourite. Yesterday's too. Since 1974.\"",
      'The waiter recommends the leipäjuusto: "It squeaks."',
    ],
    board: "MENU · RUOKALISTA",
  },
  seafood: {
    sub: "order food",
    line: [
      '"The king crab\'s legs are longer than yours."',
      '"Muikku: tiny fried fish, heads included."',
      "The waiter ties a bib on you before you even order.",
    ],
    board: "MERI · SEAFOOD",
  },
  asian: {
    sub: "order food",
    line: [
      '"Our chef\'s grandmother was from Osaka. The other one from Kittilä."',
      '"The wasabi is Finnish horseradish. Don\'t tell anyone."',
      '"Chopsticks or a fork? No judgement. Some judgement."',
    ],
    board: "ITÄ · FUSION",
  },
  fastfood: {
    sub: "order at the counter",
    line: [
      '"Number? Sauce? Garlic or extra garlic?"',
      '"You want makkaraperunat. Everyone wants makkaraperunat."',
      '"Pizza takes 8 minutes. Your sobriety takes longer."',
    ],
    board: "GRILLI · PIZZA",
  },
  cafe: {
    sub: "café counter",
    line: ['"Coffee? Pulla? Both is the correct answer."', '"Fresh from the oven. Like you, if you\'d slept."', '"Finns drink four cups. Pace yourself."'],
    board: "KAHVILA · CAFÉ",
  },
  kiosk: {
    sub: "kiosk counter",
    line: [
      '"Pump four? No? Atomi then?"',
      "\"Grill's on until three. Coffee's been on since Tuesday.\"",
      '"Energy drink and a meat pie? The breakfast of rally drivers."',
    ],
    board: "GRILLI · KIOSKI",
  },
  hotel: {
    sub: "lobby bar",
    line: [
      "The bartender folds a napkin into a reindeer.",
      '"Our cloudberry liqueur is aged three weeks."',
      '"Kahvi avec? Very civilised. Very Finnish grandparent."',
    ],
    board: "LOBBY BAR",
  },
  shop: { sub: "checkout", line: ['"Bag? Points card? Salmiakki?"'], board: "TARJOUS" },
  sauna: { sub: "beer cooler (honesty box)", line: ['A sign: "SAUNAOLUT. Pay in the box. Finland trusts you."'], board: "SAUNA" },
  rental: { sub: "rental counter", line: ['"Boot size?" The teenager doesn\'t look up.'], board: "RENTAL" },
  cabin: { sub: "party table", line: ['Teemu: "Help yourself!"'], board: "BILEET" },
};
