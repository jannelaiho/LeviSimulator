import type { Stock } from "./stocks";

type Tone = Stock["paper"];
const css = (v: Tone) => `rgb(${Math.round(v.x * 255)} ${Math.round(v.y * 255)} ${Math.round(v.z * 255)})`;
const key = (v: Tone) => (Math.round(v.x * 255) << 16) | (Math.round(v.y * 255) << 8) | Math.round(v.z * 255);

let paper = -1;
let ink = -1;

/** Prints the menus on the page's own paper. Called every frame; it touches the page only when the colours change. */
export function printMenus(stock: Stock, root = document.documentElement): void {
  const p = key(stock.paper);
  const i = key(stock.ink);
  if (p === paper && i === ink) return;
  paper = p;
  ink = i;
  root.style.setProperty("--mp", css(stock.paper));
  root.style.setProperty("--mi", css(stock.ink));
}
