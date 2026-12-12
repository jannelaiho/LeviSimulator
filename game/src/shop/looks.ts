/**
 * The wardrobe pieces sold at the ski rental counters (src/shop/catalogue.ts). No imports, so the wardrobe list in
 * src/sim/progress.ts can read it without an import cycle.
 */
export interface ShopLook {
  id: string;
  name: string;
  /** the wheel's short label */
  short: string;
  price: number;
  line: string;
}

/** Ordered cheapest first; ids are saved in the wardrobe, so never rename one. */
export const SHOP_LOOKS: readonly ShopLook[] = [
  { id: "shop_knit_scarf", name: "Reindeer-knit scarf", short: "Knit scarf", price: 35, line: "Hand-knitted, says the tag. By a machine called Hand." },
  {
    id: "shop_bobble_beanie",
    name: "Red bobble beanie",
    short: "Bobble beanie",
    price: 45,
    line: "The bobble adds four centimetres and all of your confidence.",
  },
  { id: "shop_down_parka", name: "Glacier-blue down parka", short: "Down parka", price: 320, line: "Rated to minus forty. You will mostly wear it in a bar." },
  { id: "shop_race_skis", name: "Carbon race skis", short: "Race skis", price: 390, line: "The teenager nods at you for the first time." },
  { id: "shop_retro_suit", name: "Retro neon one-piece", short: "Neon one-piece", price: 480, line: "Last sold in 1989. It has been waiting for you." },
  {
    id: "shop_chrome_skis",
    name: "Chrome skis",
    short: "Chrome skis",
    price: 1200,
    line: "The most expensive skis in Sirkka. They are not faster. Everyone can see them.",
  },
];
