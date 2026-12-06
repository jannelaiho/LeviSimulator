/**
 * (phoneicons) App icons for the NOKKIA phone (src/player/phone.ts home grid and app headers).
 *
 * One original drawing per app on a 24 x 24 grid, flat and chunky so it reads at 36-56 base px and stays crisp
 * under the phone's zoom (it is vector). Two colours only: the glyph (--pi-g, light) and "cut-outs" drawn in the
 * tile colour (--pi-t), so an icon can be recoloured with two CSS variables. The tile is a rounded square in the
 * app's own colour. The palette is the phone's own muted retro one; parody apps must never borrow a real
 * service's logo, colours or trade dress, so the colours here are deliberately not the real brands' ones.
 *
 * Adding an app: add one entry to ICONS (key = the app id you pass to the phone) and mark the line with your tag.
 * Unknown ids get FALLBACK.
 */

export interface PhoneIcon {
  /** tile colour (the rounded square behind the glyph, also the cut-out colour) */
  bg: string;
  /** SVG body on a 24 x 24 grid. Plain shapes fill with the glyph colour; class "c" = cut-out (tile colour),
   *  class "s" = glyph-colour stroke, class "k" = cut-out stroke, class "f" = glyph colour, faded */
  svg: string;
}

/** five-pointed star path centred on (cx, cy) */
function star(cx: number, cy: number, R: number, r = R * 0.45): string {
  let d = "";
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5,
      q = i % 2 ? r : R;
    d += `${i ? "L" : "M"}${(cx + q * Math.cos(a)).toFixed(2)} ${(cy + q * Math.sin(a)).toFixed(2)}`;
  }
  return d + "Z";
}

/** a small six-armed snowflake (three strokes) centred on (cx, cy), arm length l */
function flake(cx: number, cy: number, l: number): string {
  let d = "";
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3,
      dx = l * Math.sin(a),
      dy = l * Math.cos(a);
    d += `M${(cx - dx).toFixed(2)} ${(cy - dy).toFixed(2)}L${(cx + dx).toFixed(2)} ${(cy + dy).toFixed(2)}`;
  }
  return d;
}

export const ICONS: Record<string, PhoneIcon> = {
  // Ruber: a taxi from the front, roof sign with a checker
  taxi: {
    bg: "#c98f00",
    svg:
      `<rect x="8.6" y="2.4" width="6.8" height="2.8" rx=".6"/><rect class="c" x="9.6" y="3.1" width="1.4" height="1.4"/><rect class="c" x="13" y="3.1" width="1.4" height="1.4"/>` +
      `<path d="M5.4 11 7.5 5.9h9l2.1 5.1z"/><path class="c" d="M7.9 10.3 9.2 7.1h5.6l1.3 3.2z"/>` +
      `<rect x="2.4" y="10.2" width="19.2" height="7.2" rx="1.8"/><circle class="c" cx="6.1" cy="13.7" r="1.5"/><circle class="c" cx="17.9" cy="13.7" r="1.5"/>` +
      `<rect class="c" x="9.6" y="12.9" width="4.8" height="1.5" rx=".5"/><rect x="3.8" y="16.4" width="4.2" height="3.8" rx="1"/><rect x="16" y="16.4" width="4.2" height="3.8" rx="1"/>`,
  },
  // WhatsSnow: a speech bubble with a snowflake in it
  friends: {
    bg: "#c4572c",
    svg:
      `<path d="M5.5 3h13a3 3 0 0 1 3 3v8.5a3 3 0 0 1-3 3H11.5l-5.2 4.2v-4.2h-.8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"/>` +
      `<path class="k" stroke-width="1.6" d="${flake(12, 10.25, 4.6)}"/>`,
  },
  // Frostagram: an old box camera with a big lens
  selfie: {
    bg: "#2f8a9c",
    svg:
      `<path d="M8.6 4.4h6.8l1.7 2.6h2.4a2 2 0 0 1 2 2v9.2a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2.4z"/>` +
      `<circle class="c" cx="12" cy="13.4" r="4.7"/><circle cx="12" cy="13.4" r="2.7"/><circle class="c" cx="18.4" cy="9.9" r="1"/><rect class="c" x="3.9" y="8.6" width="2.6" height="1.2" rx=".4"/>`,
  },
  // Moogle Maps: a map pin standing on the ground
  maps: {
    bg: "#3d6b2f",
    svg:
      `<ellipse class="s" cx="12" cy="19.6" rx="7.4" ry="2.2" fill="none" stroke-width="1.5"/>` +
      `<path d="M12 2.2a6.6 6.6 0 0 1 6.6 6.6c0 4.7-6.6 11.4-6.6 11.4S5.4 13.5 5.4 8.8A6.6 6.6 0 0 1 12 2.2z"/><circle class="c" cx="12" cy="8.8" r="2.6"/>`,
  },
  // Profile: a person in a bobble hat
  profile: {
    bg: "#5e4e6a",
    svg:
      `<circle cx="12" cy="9" r="4.4"/><circle cx="12" cy="3.4" r="1.4"/><rect class="c" x="7.4" y="7.4" width="9.2" height="1.1"/>` +
      `<path d="M3.8 21.4c.4-4.7 3.9-7.4 8.2-7.4s7.8 2.7 8.2 7.4z"/>`,
  },
  // SkiBuddy: two skiers side by side
  ski: {
    bg: "#1d7fae",
    svg:
      `<circle cx="7" cy="5.2" r="2"/><circle cx="16.4" cy="4.2" r="2"/>` +
      `<path class="s" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="M7 8.3 8.4 13.2 6.6 16.6M16.4 7.3 17.8 12.2 16 15.6"/>` +
      `<path class="s" fill="none" stroke-width="1.5" stroke-linecap="round" d="M2.4 17.6 11.6 20.4M11.8 16.6 21.2 19.4"/>` +
      `<path class="s" fill="none" stroke-width=".9" stroke-linecap="round" d="M9.4 10.4 11 17.6M18.8 9.4 20.4 16.6"/>`,
  },
  // Overpromise Safaris: a reindeer head with antlers
  tours: {
    bg: "#8a5a2b",
    svg:
      `<path class="s" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M10 8.6C9 5.8 7.2 4.4 4.4 4M7.3 5 6.8 2.2M8.9 6.6 5.6 7.3M14 8.6c1-2.8 2.8-4.2 5.6-4.6M16.7 5l.5-2.8M15.1 6.6l3.3.7"/>` +
      `<ellipse cx="7" cy="10.4" rx="2.4" ry="1.2" transform="rotate(20 7 10.4)"/><ellipse cx="17" cy="10.4" rx="2.4" ry="1.2" transform="rotate(-20 17 10.4)"/>` +
      `<path d="M8.6 8.8h6.8l-1.1 10.4a2.3 2.3 0 0 1-4.6 0z"/><circle class="c" cx="10.6" cy="12.2" r=".8"/><circle class="c" cx="13.4" cy="12.2" r=".8"/><circle class="c" cx="12" cy="19.2" r="1.3"/>`,
  },
  // Bufo Album: a frog on a trading card (a second card behind it)
  cards: {
    bg: "#3f8f4a",
    svg:
      `<rect class="f" x="5" y="2.6" width="15" height="18.6" rx="2" transform="rotate(10 12.5 12)"/>` +
      `<rect x="3.6" y="2.6" width="15" height="18.6" rx="2"/>` +
      `<path class="c" d="M5.8 13.4c0-1.8 2.2-3.2 5.3-3.2s5.3 1.4 5.3 3.2v1.4c0 2.2-2.3 3.8-5.3 3.8s-5.3-1.6-5.3-3.8z"/>` +
      `<circle class="c" cx="8.4" cy="9.4" r="2.3"/><circle class="c" cx="13.8" cy="9.4" r="2.3"/><circle cx="8.4" cy="9.3" r="1.1"/><circle cx="13.8" cy="9.3" r="1.1"/>` +
      `<path class="s" fill="none" stroke-width="1.1" stroke-linecap="round" d="M8 14.4q3.1 2.2 6.2 0"/>`,
  },
  // Achievements: a medal on a ribbon, a star in it
  achv: {
    bg: "#9a3b3b",
    svg:
      `<path d="M6.6 2.2h3.7l3 6.6H9.6zM17.4 2.2h-3.7l-3 6.6h3.7z"/><circle cx="12" cy="15" r="6.6"/>` +
      `<circle class="k" cx="12" cy="15" r="5.1" fill="none" stroke-width=".8"/><path class="c" d="${star(12, 15.3, 3.5)}"/>`,
  },
  // Kunniataulu: a winners' podium with a star over the top step
  scores: {
    bg: "#a87908",
    svg:
      `<path d="${star(12, 5.2, 3.6)}"/><rect x="8.7" y="10.4" width="6.6" height="10.8" rx=".5"/><rect x="2.4" y="14" width="5.8" height="7.2" rx=".5"/><rect x="15.8" y="16" width="5.8" height="5.2" rx=".5"/>` +
      `<rect class="c" x="11.3" y="12.6" width="1.4" height="4.4"/>`,
  },
  // (guide) Visit Sirkka: a tri-fold tourist brochure with an "i"
  guide: {
    bg: "#8a3b2a",
    svg:
      `<path d="M2.6 5.2 8.6 3.4 15.4 5.2 21.4 3.4V18.8L15.4 20.6 8.6 18.8 2.6 20.6z"/>` +
      `<path class="k" stroke-width="1" d="M8.6 3.6V18.6M15.4 5.4V20.4"/>` +
      `<circle class="c" cx="12" cy="8.2" r="1.3"/><rect class="c" x="10.9" y="10.4" width="2.2" height="6.2" rx=".6"/>`,
  },
  // spare: Today (daily challenges), a calendar page with a tick
  today: {
    bg: "#5f7324",
    svg:
      `<rect x="3" y="4.4" width="18" height="17" rx="2"/><rect class="c" x="5" y="9.2" width="14" height="10.2" rx=".8"/><rect x="7" y="2.4" width="2.2" height="4.4" rx="1.1"/><rect x="14.8" y="2.4" width="2.2" height="4.4" rx="1.1"/>` +
      `<path class="s" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M8.3 14.3 10.9 16.9 15.9 11.7"/>`,
  },
  // spare: Radio, a transistor set with an aerial
  radio: {
    bg: "#7a5230",
    svg:
      `<path class="s" fill="none" stroke-width="1.4" stroke-linecap="round" d="M7 8.4 17.4 2.6"/><rect x="2.4" y="8" width="19.2" height="12.8" rx="2"/>` +
      `<circle class="c" cx="8.4" cy="14.4" r="3.7"/><circle cx="8.4" cy="14.4" r="1.5"/><rect class="c" x="13.4" y="10.8" width="5.8" height="2.4" rx=".5"/><circle class="c" cx="14.6" cy="17" r="1.2"/><circle class="c" cx="18" cy="17" r="1.2"/>`,
  },
  // spare: Weather, a cloud with snow falling
  weather: {
    bg: "#3f73a0",
    svg:
      `<path d="M7.2 15.4a4 4 0 0 1-.5-8 5.6 5.6 0 0 1 10.8 1.4 3.3 3.3 0 0 1 .1 6.6z"/>` +
      `<path class="s" fill="none" stroke-width="1.2" stroke-linecap="round" d="${flake(7.6, 19.2, 1.7)}${flake(12.4, 21, 1.7)}${flake(17.2, 19.2, 1.7)}"/>`,
  },
};

/** any app without an entry: four tiles */
export const FALLBACK: PhoneIcon = {
  bg: "#4c5640",
  svg: `<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.6"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.6"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.6"/><rect x="13" y="13" width="7.5" height="7.5" rx="1.6"/>`,
};

export const iconOf = (id: string): PhoneIcon => ICONS[id] ?? FALLBACK;

/** The icon as markup: an <i class="pi"> tile holding the SVG. bg overrides the tile colour (e.g. the app's own). */
export function iconHtml(id: string, cls = "", bg?: string): string {
  const ic = iconOf(id);
  return `<i class="pi${cls ? " " + cls : ""}" style="--pi-t:${bg ?? ic.bg}" aria-hidden="true"><svg viewBox="0 0 24 24">${ic.svg}</svg></i>`;
}

/** CSS for the tiles: phone.ts injects it with its own. */
export const ICON_CSS = `
.pi{--pi-g:#f6f3e4;flex:none;display:grid;place-items:center;font-style:normal;background:var(--pi-t);border-radius:24%;box-shadow:inset 0 -2px 0 rgba(0,0,0,.22),0 1px 0 rgba(255,255,255,.25)}
.pi svg{width:74%;height:74%;display:block;fill:var(--pi-g);overflow:visible}
.pi svg .c{fill:var(--pi-t)}
.pi svg .s{stroke:var(--pi-g)}
.pi svg .k{stroke:var(--pi-t);fill:none;stroke-linecap:round}
.pi svg .f{opacity:.5}
`;
