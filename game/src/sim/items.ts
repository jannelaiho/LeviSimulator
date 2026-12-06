import { XC_ENABLED } from "../flags";
import type { ItemId } from "./types";
import type { VenueKind } from "../types";
import { HAPPY_STYLES, type VenueStyle } from "./venueStyle"; // (venues)

/** what kind of thing it is: a long counter groups its rows by this (src/ui/counterChoices.ts) */
export type ItemCat = "beer" | "shot" | "drink" | "hot" | "food" | "snack" | "soft" | "shop" | "skis";

export interface ItemDef {
  name: string;
  /** the label on a counter's wheel, when cutting the name down would not read well */
  short?: string;
  price: number;
  cat: ItemCat;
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
    short: "Beer",
    price: 9,
    cat: "beer",
    intox: 12,
    fun: 2,
    lines: ["Cold beer at −20 °C. Bold.", "The foam freezes into a tiny moustache.", "Kippis!"],
  },
  lonkero: {
    name: "Lonkero long drink",
    short: "Lonkero",
    price: 10,
    cat: "beer",
    intox: 12,
    fun: 2,
    lines: [
      "Gin and grapefruit. Finland's national beverage since 1952.",
      "Lonkero means 'tentacle'. Nobody knows why.",
      "Tastes like summer. It is not summer.",
    ],
  },
  jager: {
    name: "Jägerhirvi shot",
    price: 7,
    cat: "shot",
    intox: 15,
    fun: 3,
    lines: ["The deer on the bottle winks at you.", "Medicinal. Probably.", "A herbal decision."],
  },
  kossu: {
    name: 'Koskenkorpi shot ("kossu")',
    price: 7,
    cat: "shot",
    intox: 15,
    fun: 3,
    warmth: 5,
    lines: ["Kossu! A Finn nods at you approvingly.", "Clear as a Lapland night. Hits like one too.", "Your ancestors felt that."],
  },
  glogi: {
    name: "Hot glögi",
    price: 6,
    cat: "hot",
    warmth: 30,
    fun: 1,
    lines: ["Warm, spicy, raisins at the bottom. Hygge, but Finnish.", "Your fingers remember they exist.", "Almonds! In a drink! Glorious."],
  },
  salmari: {
    name: "Salmari shot (salty liquorice vodka)",
    price: 7,
    cat: "shot",
    intox: 14,
    fun: 4,
    lines: [
      "Black, salty, sweet. Tastes like a Finnish childhood that went wrong.",
      "Your tongue is now black. You look like a happy reindeer.",
      "Salmari! The tourists next to you gag. You feel superior.",
    ],
  },
  fisu: {
    name: "Fisu shot (menthol liquorice fire)",
    price: 7,
    cat: "shot",
    intox: 13,
    warmth: 8,
    fun: 3,
    lines: [
      "Menthol. Liquorice. Pain. Your sinuses are now clear until March.",
      "It burns going down and somehow also going up.",
      "Cough-drop vodka. Medicinal. Allegedly.",
    ],
  },
  jaloviina: {
    name: 'Jalopiina "one star" brandy',
    short: "Jalopiina",
    price: 8,
    cat: "drink",
    intox: 16,
    warmth: 6,
    fun: 2,
    lines: ["One star. The star is for effort.", "Grandpa's drink. You feel 40 years older and 40% braver.", "Smooth as a gravel road in April."],
  },
  vissy: {
    name: "Kossu-vissy (shot + mineral water)",
    price: 9,
    cat: "shot",
    intox: 12,
    fun: 2,
    lines: ["Kossu and fizzy water: the Finnish cocktail. Recipe complexity: 2.", "Bubbles! Fancy. You raise your pinky.", "Hydrating AND not. Balance."],
  },
  cider: {
    name: "Pear cider (päärynäsiideri)",
    price: 9,
    cat: "beer",
    intox: 9,
    fun: 2,
    lines: [
      "Sweet pear cider. Dangerous: tastes like juice, behaves like a reindeer.",
      "You can't taste the alcohol. That's the trap.",
      "Päärynä! A word you can now almost pronounce.",
    ],
  },
  teraglogi: {
    name: "Spiked glögi (terästetty)",
    price: 9,
    cat: "hot",
    warmth: 26,
    intox: 10,
    fun: 2,
    lines: [
      "Glögi with a splash of 'yes'. Raisins AND regret.",
      "Warm on the outside, warm on the inside, wobbly in the middle.",
      "The almonds are drunk too.",
    ],
  },
  minttu: {
    name: "Mynttu-kaakao (cocoa + mint liqueur)",
    price: 11,
    cat: "hot",
    warmth: 30,
    intox: 11,
    fun: 3,
    lines: [
      "Hot cocoa with a mint liqueur rocket inside. The official drink of the slopes.",
      "Whipped cream moustache acquired. Wear it with pride.",
      "Tastes like an after-dinner mint that wants to fight.",
    ],
  },
  gambina: {
    name: 'Gampiina (the student\'s "port wine")',
    price: 8,
    cat: "drink",
    intox: 13,
    fun: 3,
    lines: [
      "Gampiina: vermouth-ish, gin-ish, regret-ish. Student classic.",
      "It's pink-brown. It's legendary. It's €8 of questionable choices.",
      "Somewhere a Finnish student nods in respect.",
    ],
  },
  kuohari: {
    name: "Bottle of kuohari (sparkling, sprayable)",
    price: 45,
    cat: "drink",
    intox: 24,
    fun: 8,
    lines: [
      "The bottle is empty. Was it a victory? Every bottle is a victory.",
      "You drank sparkling wine straight from the bottle in ski boots. Iconic.",
      "Bubbles: 0. Dignity: also 0. Fun: maximum.",
    ],
  },
  metri: {
    name: "Shot metre (10 shots for the gang)",
    price: 55,
    cat: "shot",
    intox: 16,
    fun: 18,
    lines: [
      "A metre-long board of shots lands on the bar. Strangers become family. KIPPIS!",
      "Ten shots, eight new best friends, one of them is a reindeer herder named Jussi.",
      "The bar counts down in Finnish. You join in. Yksi, kaksi, KOLME!",
    ],
  },
  pontikka: {
    name: "Teemu's pontikka (do not ask)",
    price: 3,
    cat: "shot",
    intox: 26,
    warmth: 10,
    fun: 8,
    lines: [
      "Teemu's home-made moonshine. Tastes like a tractor's soul.",
      "You can see sounds now. Teemu nods proudly.",
      '"Made it in the sauna," says Teemu. You decide not to ask which part.',
    ],
  },
  flask: {
    name: "Taskumatti (hip flask of Jalopiina)",
    price: 24,
    cat: "shop",
    intox: 40,
    warmth: 16,
    fun: 6,
    lines: [
      "The flask is empty. A true Lapland survival tool.",
      "Your grandfather would be proud. Your liver files a complaint.",
      "Empty. You shake it anyway. Twice.",
    ],
  },
  stew: {
    name: "Sautéed reindeer, mash & lingonberries", // (venues) poronkäristys
    price: 24,
    cat: "food",
    energy: 45,
    warmth: 15,
    intox: -5,
    fun: 1,
    lines: ["Sautéed reindeer, mash, lingonberries. Sorry, Rudolph.", "You feel 40% more Lappish.", "A hug from the inside."],
  },
  carrot: {
    // (carrot) not eaten: it goes in your pocket for Veikko's snowman (quests/defs.ts "carrot")
    name: "Carrot (one, loose)",
    short: "Carrot",
    price: 1,
    cat: "shop",
    lines: [
      "One carrot. The cashier asks if you need a bag. For one carrot.",
      "You pocket a single carrot. It's for art. You don't explain.",
      "One carrot, €1. The cashier has questions. She asks none of them.",
    ],
  },
  water: {
    name: "Glass of water",
    price: 2,
    cat: "soft",
    intox: -6,
    lines: ["Hydration! Your liver sends a thank-you card.", "Water. The responsible choice. Boring, but responsible."],
  },
  coffee: {
    name: "Coffee & korvapuusti",
    short: "Coffee & bun",
    price: 6,
    cat: "hot",
    energy: 15,
    warmth: 10,
    intox: -3,
    lines: ["Finns drink the most coffee in the world. Now you know why.", "Cinnamon bun the size of your face."],
  },
  liftpass: {
    name: "Lift pass (day)",
    short: "Lift pass",
    price: 62,
    cat: "skis",
    lines: ["Lift pass acquired. It is beeping with potential."],
  },
  smokes: {
    name: "Pohjantähti Lights (10)",
    short: "Cigarettes",
    price: 9,
    cat: "shop",
    lines: [
      "The pack has a picture of a sad lung on it. Very motivating.",
      "Lapland prices: each cigarette costs about as much as a reindeer sausage.",
      "The cashier hands them over without looking up. A silent judgement.",
    ],
  },
  // ---------------------------------------------------------------- (venues) food: sobers you a little, gives energy
  lohikeitto: {
    name: "Salmon soup (lohikeitto) & rye bread",
    price: 17,
    cat: "food",
    energy: 30,
    intox: -5,
    fun: 1,
    lines: [
      "Creamy salmon soup with dill. Your grandmother-in-another-life approves.",
      "There is a whole potato field in this soup. Perfect.",
      "You dunk the rye bread. Nobody stops you. Freedom.",
    ],
  },
  leipajuusto: {
    name: "Leipäjuusto with cloudberry jam",
    price: 12,
    cat: "food",
    energy: 12,
    intox: -2,
    fun: 3,
    lines: [
      "Squeaky cheese! It squeaks against your teeth like fresh snow.",
      "Warm squeaky cheese and cloudberry jam. Lapland's answer to crème brûlée.",
      "Cloudberries: the orange gold of the bogs. Worth the mosquitoes. (It's winter. No mosquitoes. Bonus.)",
    ],
  },
  nieria: {
    name: "Grilled Arctic char, dill potatoes",
    price: 29,
    cat: "food",
    energy: 40,
    intox: -4,
    fun: 2,
    lines: [
      "The char was swimming under the ice yesterday. Today it's your best friend.",
      "Butter, dill, fish. The holy trinity of Lappish cooking.",
      "So fresh it nearly flops off the plate.",
    ],
  },
  poropizza: {
    name: "Pororumba pizza (smoked reindeer, chanterelles)",
    price: 15,
    cat: "food",
    energy: 35,
    intox: -5,
    fun: 2,
    lines: [
      "Smoked reindeer on a pizza. Italy has been informed. Italy is crying.",
      "You eat the whole pizza standing up, like a true après athlete.",
      "Chanterelles, reindeer, cheese. The forest, but melted.",
    ],
  },
  burger: {
    name: "Reindeer burger & fries",
    price: 17,
    cat: "food",
    energy: 35,
    intox: -5,
    fun: 2,
    lines: [
      "A reindeer burger. Somewhere a sleigh is one member short.",
      "Lingonberry mayo! A Finnish condiment revolution.",
      "You eat it in four bites. The fries in three.",
    ],
  },
  kebab: {
    name: "Kebab & fries, garlic sauce",
    price: 13,
    cat: "food",
    energy: 32,
    intox: -6,
    fun: 2,
    lines: [
      "Kebab at 2 a.m.: the true national dish, a taxi driver tells you.",
      "Garlic sauce on everything. Including, somehow, your hat.",
      "Your breath could now melt the avanto.",
    ],
  },
  makkaraperunat: {
    name: "Makkaraperunat (sausage & fries, mustard)",
    price: 9,
    cat: "food",
    energy: 24,
    intox: -5,
    fun: 2,
    lines: [
      "Sausage, fries, mustard, ketchup, regret. The Finnish nightcap.",
      "You eat it with a tiny wooden fork. It takes 40 minutes. Worth it.",
      'The grill cook nods: "Good choice. Everyone\'s choice."',
    ],
  },
  atomi: {
    name: "Atomi (meat pie, two sausages, everything)",
    price: 7,
    cat: "food",
    energy: 20,
    intox: -4,
    fun: 3,
    lines: [
      "A deep-fried meat pie split open and stuffed with two sausages and every sauce. Nuclear.",
      "The Atomi detonates in your mouth. Your stomach files a complaint.",
      "Petrol-station haute cuisine. Three stars from the Michelan tyre guide.",
    ],
  },
  makkara: {
    name: "Grilled sausage with mustard",
    price: 5,
    cat: "snack",
    energy: 12,
    intox: -2,
    fun: 1,
    lines: [
      "Sauna sausage, blistered on the stones. The only food a Finn will cook naked.",
      "Mustard, sausage, silence. Perfect.",
      "It's 60% sausage and 40% mystery. 100% delicious.",
    ],
  },
  korvapuusti: {
    name: "Korvapuusti (cinnamon bun)",
    price: 4,
    cat: "snack",
    energy: 10,
    fun: 1,
    lines: [
      "A cinnamon bun the size of your face. The name means 'slapped ear'. Nobody knows why.",
      "Cardamom, cinnamon, butter. Your mood: restored.",
      "Pearl sugar crunches like fresh snow.",
    ],
  },
  munkki: {
    name: "Munkki (sugar doughnut)",
    price: 4,
    cat: "snack",
    energy: 10,
    fun: 1,
    lines: ["Sugar on your nose, sugar on your jacket, sugar on your soul.", "A munkki and coffee. The national breakfast of people who skipped breakfast."],
  },
  mustikkapiirakka: {
    name: "Blueberry pie & vanilla sauce",
    price: 7,
    cat: "snack",
    energy: 14,
    fun: 2,
    lines: ["Wild Lapland blueberries. Your tongue is now purple. Very fashionable.", "Vanilla sauce, warm pie. You forgive the cold for a whole minute."],
  },
  pannukakku: {
    name: "Oven pancake, strawberry jam & cream",
    price: 10,
    cat: "snack",
    energy: 22,
    intox: -2,
    fun: 2,
    lines: ["A square of oven pancake as thick as a ski boot sole. Glorious.", "Jam AND cream. The Finnish way of saying 'I love you'."],
  },
  karjalanpiirakka: {
    name: "Karelian pie with egg butter",
    price: 4,
    cat: "snack",
    energy: 10,
    intox: -2,
    lines: ["Rye crust, rice porridge, egg butter. Grandma-approved.", "It looks like a little boat. It sinks into your stomach like one."],
  },
  kaakao: {
    name: "Hot cocoa & whipped cream",
    price: 5,
    cat: "hot",
    energy: 8,
    fun: 1,
    lines: ["Cocoa with a cream mountain on top. Your inner child does a slalom.", "Whipped cream moustache acquired. Wear it proudly."],
  },
  patteri: {
    name: "Patteri energy drink (blue, alarming)",
    price: 4,
    cat: "soft",
    energy: 25,
    lines: [
      "Tastes like a melted ski-wax gummy bear. Your eyes open wider than necessary.",
      "Your heart is now doing 160 bpm. The club's tempo exactly.",
      "Battery charged. Brain: not included.",
    ],
  },
  // ---------------------------------------------------------------- (venues) drinks
  ipa: {
    name: "Kaamos IPA (local craft beer)",
    price: 10,
    cat: "beer",
    intox: 13,
    fun: 3,
    lines: [
      "Hoppy, bitter, cloudy. Like the polar night, but with grapefruit.",
      "The brewer at the bar watches you sip. You nod. He exhales.",
      "It tastes like a pine forest that went to university.",
    ],
  },
  stout: {
    name: "Tunturi Stout (dark as January)",
    price: 10,
    cat: "beer",
    intox: 14,
    fun: 2,
    lines: [
      "Black as kaamos, smooth as a groomed piste.",
      "A stout with a reindeer on the label. The reindeer looks tired. Relatable.",
      "Coffee, chocolate, beer. Three food groups.",
    ],
  },
  gt: {
    name: "Napapiiri gin & tonic (lingonberry)",
    price: 13,
    cat: "drink",
    intox: 13,
    fun: 3,
    lines: [
      "Arctic gin with lingonberries and a sprig of spruce. Sophisticated. You hold it with your pinky out.",
      "The ice cubes are from a local lake. Probably.",
      "Gin tonic: Lonkero's posh cousin.",
    ],
  },
  revontuli: {
    name: "Revontuli cocktail (it glows, probably)",
    price: 14,
    cat: "drink",
    intox: 14,
    fun: 5,
    lines: [
      "Green and purple swirls in a glass. Northern lights you can drink.",
      "Tastes like aurora and blue raspberry. You can see sounds.",
      "The cocktail glows under the UV lights. So do your teeth.",
    ],
  },
  vodkapatteri: {
    name: "Vodka-Patteri (vodka + energy drink)",
    price: 12,
    cat: "drink",
    intox: 13,
    energy: 12,
    fun: 4,
    lines: ["Your heart is dancing faster than you are.", "Wide awake AND drunk. Science has gone too far.", "The tempo of the techno now matches your pulse."],
  },
  wine: {
    name: "Glass of red wine",
    price: 11,
    cat: "drink",
    intox: 11,
    fun: 2,
    lines: [
      "You swirl it. You sniff it. You have no idea what you're doing. Delicious.",
      "Notes of blackcurrant, oak and fireplace smoke.",
      "Red wine by the fire. Your ski jacket has never looked so classy.",
    ],
  },
  lakka: {
    name: "Lakka (cloudberry liqueur)",
    price: 9,
    cat: "drink",
    intox: 10,
    fun: 3,
    lines: [
      "Cloudberry liqueur: sweet, golden, dangerous. Like a Lappish summer in a tiny glass.",
      "Your grandma's favourite. Now yours. Kippis, mummo.",
      "Tastes like jam that learned to party.",
    ],
  },
  avec: {
    name: "Kahvi avec (coffee + a cognac)",
    price: 12,
    cat: "drink",
    intox: 9,
    energy: 10,
    fun: 2,
    lines: [
      "Coffee with a cognac on the side. Awake and relaxed at the same time.",
      "The fireplace crackles. You feel like a retired ski champion.",
      "Very civilised. You almost put on a cardigan.",
    ],
  },
  // ---------------------------------------------------------------- (venues) seafood + Asian fusion
  kingcrab: {
    name: "King crab legs, garlic butter",
    price: 42,
    cat: "food",
    energy: 30,
    intox: -5,
    fun: 6,
    lines: [
      "A crab leg longer than your forearm. You crack it like a ski pole. Worth every euro.",
      "Garlic butter on your chin, on your sleeve, on your soul.",
      "The crab came from the Barents Sea. It's further from home than you are.",
    ],
  },
  muikku: {
    name: "Fried vendace (muikku), mash & dill",
    price: 16,
    cat: "food",
    energy: 25,
    intox: -4,
    fun: 2,
    lines: [
      "Tiny crispy fish, eaten whole, heads and all. A Finn nods: you passed.",
      "Muikku: the popcorn of Finnish lakes.",
      "Fifty little fish look up at you. You eat them anyway.",
    ],
  },
  loimulohi: {
    name: "Flame-grilled salmon (loimulohi)",
    price: 27,
    cat: "food",
    energy: 35,
    intox: -4,
    fun: 2,
    lines: ["Salmon nailed to a plank and grilled by an open fire. Smoky, buttery, perfect.", "The salmon tastes of campfire. So does your hair now."],
  },
  whitewine: {
    name: "Glass of white wine",
    price: 11,
    cat: "drink",
    intox: 11,
    fun: 2,
    lines: ["Crisp, cold, goes with crab. You feel like a seafood sommelier.", "You swirl it like you know what 'minerality' means."],
  },
  ramen: {
    name: "Reindeer ramen",
    price: 19,
    cat: "food",
    energy: 32,
    intox: -6,
    fun: 3,
    lines: [
      "Rich broth, noodles, slices of smoked reindeer. Osaka meets Kittilä.",
      "You slurp loudly. In here it's polite. In Finland it's a scandal.",
      "The egg is perfectly jammy. You'd fight a bear for this bowl.",
    ],
  },
  sushi: {
    name: "Arctic sushi (char & salmon)",
    price: 24,
    cat: "food",
    energy: 22,
    intox: -3,
    fun: 3,
    lines: ["Arctic char nigiri. The wasabi is suspiciously Finnish horseradish.", "Eight pieces of sushi vanish in eight seconds."],
  },
  gyoza: {
    name: "Gyoza with lingonberry dip",
    price: 11,
    cat: "food",
    energy: 15,
    intox: -3,
    fun: 2,
    lines: [
      "Crispy dumplings with lingonberry dip. Fusion! Confusion! Delicious!",
      "You drop one with the chopsticks. It rolls under the table. You mourn it.",
    ],
  },
  baobun: {
    name: "Bao buns, pulled reindeer",
    price: 14,
    cat: "food",
    energy: 18,
    intox: -3,
    fun: 2,
    lines: ["A fluffy bun hugging pulled reindeer. Sorry, Rudolph. Thank you, Rudolph.", "Soft as fresh snow, twice as tasty."],
  },
  sake: {
    name: "Warm sake",
    price: 9,
    cat: "drink",
    intox: 10,
    fun: 3,
    lines: ["Warm rice wine in a tiny cup. Like glögi went on a gap year.", "Kanpai! (Kippis, but further east.)"],
  },
  rental: {
    name: "Ski rental (whole trip)", // (skis) was "(day)": rentals no longer expire at midnight
    price: 45,
    cat: "skis",
    lines: ["Skis, boots, poles. The boots fit like medieval torture devices. Press Q to put skis on."],
  },
  // (xc) cross-country skis (sim/xc.ts): no lift pass needed, the latu is free
  xcclassic: {
    name: "Cross-country skis, classic (whole trip)", // (skis)
    short: "XC skis, classic",
    price: 29,
    cat: "skis",
    lines: ["Long skinny skis with grip wax, light boots, poles up to your armpits. Q to put them on, then find the latu (dashed blue on the map)."],
  },
  xcskate: {
    name: "Cross-country skis, skate (whole trip)", // (skis)
    short: "XC skis, skate",
    price: 32,
    cat: "skis",
    lines: ["Short stiff skate skis, poles up to your chin. Q to put them on. The skate lane is the wide groomed bit next to the tracks."],
  },
  // ---------------------------------------------------------------- (clubs) club signature drinks (sim/clubs.ts)
  haalarikalja: {
    name: 'Student beer ("haalarikalja", plastic cup)',
    price: 4,
    cat: "beer",
    intox: 10,
    fun: 2,
    lines: [
      "Lukewarm, foamy, €4. It tastes exactly like student life.",
      "Half of it goes on your sleeve. That's the overalls' job.",
      "A guy in orange overalls clinks your plastic cup. Brothers now.",
    ],
  },
  discopink: {
    name: "Disco Pinkki (pink vodka lemonade, 1994 recipe)",
    price: 8,
    cat: "drink",
    intox: 12,
    fun: 5,
    lines: [
      "It's pink. It glows a little under the UV. So do your teeth.",
      "Tastes like a bubblegum that went to art school.",
      "Instant 90s. You feel an urge to wear a bucket hat.",
    ],
  },
  porsasshot: {
    name: "Hullu Porsas shot (pink, sweet, dangerous)",
    price: 5,
    cat: "shot",
    intox: 14,
    fun: 4,
    lines: [
      "The bartender oinks as you drink it. House rule.",
      "Strawberry, vodka, regret. In that order.",
      "Everyone at the bar oinks. You oink back. You belong.",
    ],
  },
  blacktaiga: {
    name: "Black Taiga (black vodka + energy, served in the dark)",
    price: 13,
    cat: "drink",
    intox: 14,
    energy: 15,
    fun: 4,
    lines: [
      "Black as the forest at 3 a.m. Your pupils are now the size of dinner plates.",
      "Tastes like liquorice and a kick drum.",
      "You can hear the bass in your teeth. Good sign.",
    ],
  },
  matepakkanen: {
    name: "Mate-Pakkanen (frosty mate soda, no alcohol)",
    price: 5,
    cat: "soft",
    energy: 30,
    lines: [
      "Yerba mate and frost. You will dance until Tuesday.",
      "Every techno person here is drinking this. It's a uniform.",
      "Your heart does 140 bpm. Locked in.",
    ],
  },
  magnum: {
    name: "Bottle service: Kuohari magnum with sparklers (VIP)",
    price: 120,
    cat: "drink",
    intox: 22,
    fun: 18,
    lines: [
      "A waitress marches it over with two sparklers and a dead-serious face. The whole club looks. Worth it.",
      "€120 of fizz. You are a VIP now: Very Indebted Person.",
      "The sparklers set off nothing, by Finnish law. You still feel like a rap video.",
    ],
  },
  tuolihissi: {
    name: "Tuolihissi (hot blueberry shot in a heated cup)",
    price: 8,
    cat: "shot",
    intox: 11,
    warmth: 18,
    fun: 3,
    lines: [
      "Hot, sweet, purple. Like riding the chairlift in a sleeping bag.",
      "Your fingers thaw. Your judgement does not.",
      "Blueberry and something strong. Mostly the strong.",
    ],
  },
  jaalasi: {
    name: "Ice-glass kossu (served in a glass made of ice)",
    price: 9,
    cat: "shot",
    intox: 15,
    fun: 4,
    lines: [
      "The glass is ice. The kossu is colder. Your lips stick to it for a second.",
      "You drink, then bite the glass. The bartender nods. Correct.",
      "Clear as the ice bar walls. Hits like a snowplough.",
    ],
  },
};

/** (clubs) The bar menu of a club, by concept (sim/clubs.ts). Shared drinks first, signatures on top. */
function clubMenu(concept: string): ItemId[] {
  switch (concept) {
    case "disco":
      return ["haalarikalja", "porsasshot", "discopink", "lonkero", "cider", "kossu", "salmari", "jager", "vodkapatteri", "metri", "water"];
    case "techno":
      return ["blacktaiga", "matepakkanen", "gt", "vodkapatteri", "beer", "lonkero", "kossu", "salmari", "kuohari", "water"];
    case "lodge":
      return ["tuolihissi", "jaalasi", "beer", "lonkero", "kossu", "fisu", "jager", "teraglogi", "minttu", "metri", "water"];
    default:
      return ["beer", "lonkero", "gt", "vodkapatteri", "revontuli", "kossu", "salmari", "jager", "gambina", "kuohari", "metri", "water"];
  }
}

export interface MenuEntry {
  kind: "item" | "action";
  id: string;
  label: string;
  price?: number;
  /** the label on a counter's wheel (default: the item's short name, or the label cut down) */
  short?: string;
  /** the counter group it sits in (default: the item's category, or the action's usual group) */
  group?: string;
  /** a small second line on the wheel when there is no price */
  note?: string;
}

const item = (id: ItemId): MenuEntry => ({ kind: "item", id, label: ITEMS[id].name, price: ITEMS[id].price });
const act = (id: string, label: string, more: Partial<MenuEntry> = {}): MenuEntry => ({ kind: "action", id, label, ...more });

/** Happy hour: après-ski 15–18 at bars and clubs, drinks 30% off (sim/party.ts applies the same at the till). */
export function happyHour(kind: VenueKind | "booth" | string | undefined, hour: number | undefined): boolean {
  if (hour === undefined || !kind || !HAPPY_STYLES.has(kind)) return false; // (venues) bar / club kinds + bar-like styles (karaoke, pub…)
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
      return [
        d("beer"),
        d("lonkero"),
        d("cider"),
        d("kossu"),
        d("salmari"),
        d("fisu"),
        d("jager"),
        d("vissy"),
        d("teraglogi"),
        d("minttu"),
        d("kuohari"),
        d("metri"),
        item("water"),
        act("kippis", "Round for the house! (€40)", { short: "Round for the house", price: 40 }),
        act("contest", "Drinking contest vs. a local (€20 stake)", { short: "Drinking contest", price: 20 }),
        act("roulette", "Shot roulette (€12, one of six is evil)", { short: "Shot roulette", price: 12 }),
        act("dance", "Dance in ski boots"),
        act("karaoke", "Karaoke"),
      ];
    case "club":
      return [
        d("beer"),
        d("lonkero"),
        d("cider"),
        d("kossu"),
        d("salmari"),
        d("jager"),
        d("gambina"),
        d("kuohari"),
        d("metri"),
        item("water"),
        act("kippis", "Round for the house! (€40)", { short: "Round for the house", price: 40 }),
        act("roulette", "Shot roulette (€12, one of six is evil)", { short: "Shot roulette", price: 12 }),
        act("dance", "Dance floor"),
        act("karaoke", "Karaoke"),
      ];
    case "restaurant":
      return [item("stew"), item("glogi"), d("teraglogi"), d("beer"), d("cider"), d("jaloviina"), item("water")];
    case "cafe":
      return [item("coffee"), d("minttu"), item("glogi"), item("stew"), item("water")];
    case "hotel":
      return [act("sleep", "Sleep until 09:00"), item("water"), item("beer"), item("jaloviina")];
    case "rental":
    case "booth":
      return XC_ENABLED ? [item("rental"), item("liftpass"), item("xcclassic"), item("xcskate")] : [item("rental"), item("liftpass")]; // (xc) XC skis behind the flag
    case "sauna":
      return [act("sauna", "Sit in the sauna"), item("beer"), item("cider"), item("lonkero"), item("water")];
    case "shop":
      return [item("water"), item("carrot"), item("beer"), item("lonkero"), item("cider"), item("gambina"), item("coffee"), item("flask"), item("smokes")]; // (carrot)
  }
}

/**
 * (venues) Menu for an establishment style (src/sim/venueStyle.ts): 6–12 items each, then the party
 * actions for bar-like places. With `hour`, drinks at happy-hour places show the discounted price.
 */
export function styleMenu(style: VenueStyle | string, hour?: number): MenuEntry[] {
  const club = style.startsWith("club:") ? style.slice(5) : null; // (clubs) "club:<concept>": the club's own menu
  const hh = happyHour(club ? "club" : style, hour);
  const d = (id: ItemId): MenuEntry => {
    const e = item(id);
    if (hh && (ITEMS[id].intox ?? 0) > 0) {
      e.price = Math.round(ITEMS[id].price * HAPPY);
      e.label += " (happy hour!)";
    }
    return e;
  };
  const party = [
    act("kippis", "Round for the house! (€40)", { short: "Round for the house", price: 40 }),
    act("contest", "Drinking contest vs. a local (€20 stake)", { short: "Drinking contest", price: 20 }),
    act("roulette", "Shot roulette (€12, one of six is evil)", { short: "Shot roulette", price: 12 }),
  ];
  if (club) return [...clubMenu(club).map((id) => (ITEMS[id].intox ? d(id) : item(id))), party[0], party[2], act("dance", "Dance floor")]; // (clubs)
  switch (style) {
    case "apres":
    case "bar":
      return [
        d("beer"),
        d("lonkero"),
        d("cider"),
        d("kossu"),
        d("salmari"),
        d("fisu"),
        d("jager"),
        d("teraglogi"),
        d("minttu"),
        d("kuohari"),
        d("metri"),
        item("water"),
        ...party,
        act("dance", "Dance in ski boots"),
        act("karaoke", "Karaoke"),
      ];
    case "pub":
      return [
        d("beer"),
        d("ipa"),
        d("stout"),
        d("cider"),
        d("lonkero"),
        d("jaloviina"),
        d("kossu"),
        d("vissy"),
        d("lakka"),
        item("makkaraperunat"),
        item("water"),
        ...party,
        act("karaoke", "Open-mic karaoke"),
      ];
    case "karaoke":
      return [
        d("beer"),
        d("lonkero"),
        d("cider"),
        d("gt"),
        d("revontuli"),
        d("kossu"),
        d("salmari"),
        d("jager"),
        d("kuohari"),
        d("metri"),
        item("water"),
        party[0],
        party[2],
        act("karaoke", "Karaoke"),
        act("dance", "Dance"),
      ];
    case "club":
    case "arena":
      return [
        d("beer"),
        d("lonkero"),
        d("gt"),
        d("vodkapatteri"),
        d("revontuli"),
        d("kossu"),
        d("salmari"),
        d("jager"),
        d("gambina"),
        d("kuohari"),
        d("metri"),
        item("water"),
        party[0],
        party[2],
        act("dance", "Dance floor"),
        act("karaoke", "Karaoke"),
      ];
    case "lappish":
    case "restaurant":
      return [
        item("stew"),
        item("lohikeitto"),
        item("nieria"),
        item("leipajuusto"),
        item("mustikkapiirakka"),
        item("glogi"),
        d("teraglogi"),
        d("beer"),
        d("wine"),
        d("lakka"),
        item("water"),
      ];
    case "seafood":
      return [
        item("kingcrab"),
        item("loimulohi"),
        item("muikku"),
        item("lohikeitto"),
        item("leipajuusto"),
        d("whitewine"),
        d("beer"),
        d("lakka"),
        item("water"),
      ];
    case "asian":
      return [item("ramen"), item("sushi"), item("gyoza"), item("baobun"), d("sake"), d("beer"), d("gt"), item("kaakao"), item("water")];
    case "fastfood":
      return [item("poropizza"), item("burger"), item("kebab"), item("makkaraperunat"), item("atomi"), item("patteri"), d("beer"), item("water")];
    case "cafe":
      return [
        item("coffee"),
        item("korvapuusti"),
        item("munkki"),
        item("mustikkapiirakka"),
        item("pannukakku"),
        item("karjalanpiirakka"),
        item("kaakao"),
        item("glogi"),
        d("minttu"),
        item("water"),
      ];
    case "kiosk":
      return [
        item("coffee"),
        item("munkki"),
        item("atomi"),
        item("makkaraperunat"),
        item("karjalanpiirakka"),
        item("patteri"),
        item("smokes"),
        item("water"),
        item("carrot"),
      ]; // (carrot)
    case "hotel":
      return [
        d("wine"),
        d("gt"),
        d("avec"),
        d("lakka"),
        d("jaloviina"),
        d("beer"),
        d("kuohari"),
        item("glogi"),
        item("coffee"),
        item("leipajuusto"),
        item("water"),
      ];
    case "shop":
      return [
        item("water"),
        item("carrot"),
        item("beer"),
        item("lonkero"),
        item("cider"),
        item("gambina"),
        item("coffee"),
        item("karjalanpiirakka"),
        item("makkara"),
        item("patteri"),
        item("flask"),
        item("smokes"),
      ]; // (carrot)
    case "sauna":
      return [item("beer"), item("cider"), item("lonkero"), item("makkara"), item("water")];
    default:
      return venueMenu(style as VenueKind, hour);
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
