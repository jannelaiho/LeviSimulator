export interface ShopLook {
  id: string;
  name: string;
  short: string;
  price: number;
  line: string;
}

export const SHOP_LOOKS: readonly ShopLook[] = [
  { id: "shop_knit_scarf", name: "Reindeer-knit scarf", short: "Knit scarf", price: 35, line: "Hand-knitted, by a machine called Hand." },
  {
    id: "shop_bobble_beanie",
    name: "Red bobble beanie",
    short: "Bobble beanie",
    price: 45,
    line: "The bobble adds four centimetres.",
  },
  { id: "shop_down_parka", name: "Glacier-blue down parka", short: "Down parka", price: 320, line: "You will mostly wear it in a bar." },
  { id: "shop_race_skis", name: "Carbon race skis", short: "Race skis", price: 390, line: "The teenager nods at you for the first time." },
  { id: "shop_retro_suit", name: "Retro neon one-piece", short: "Neon one-piece", price: 480, line: "Last sold in 1989." },
  {
    id: "shop_chrome_skis",
    name: "Chrome skis",
    short: "Chrome skis",
    price: 1200,
    line: "They are not faster. Everyone can see them.",
  },
];
