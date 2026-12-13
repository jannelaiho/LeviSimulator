/**
 * The thumb-arc layout for touch controls: JUMP is the one large button in the corner, and every other right-thumb
 * button is the same size and sits on an arc around it, so the thumb rolls from JUMP to each without stretching and a
 * button keeps its place from mode to mode. This follows the common layout of mobile 3D action games (Roblox's corner
 * jump, a primary button with equal secondary buttons around it).
 *
 *   inner arc (one step from JUMP)    E at 9 o'clock, HANDS at half past 10, the context button (skis / kick) at 12
 *   outer arc (two steps)             hit or guard, and in a fight the skis button, which a kick pushed out of its spot
 *
 * E is a round button with only its icon; what it does is a caption attached to its left side that touches pass
 * through, so the label is read where the thumb is going. The row left of E is kept free for it.
 * Emotes are reached from the HANDS wheel's Emotes tab, so the separate emote button is not shown.
 * Only the walking, skiing, seated and lift modes use it so far; the other modes keep the layout in touchModes.ts.
 * Menu, phone and items are small round buttons in a row beside the money in the top-right corner; Menu opens a list.
 */

export const MENU_ICON = `<span class="ic"><svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg></span>`;
/** The corner margin; JUMP's size and the size of every arc button. */
const M = "16px";
const J = 76;
const B = 60;
/** Arc radii from JUMP's centre to an arc button's centre. */
const R_IN = 100;
const R_OUT = 170;
/** The right / bottom offsets that put an arc button's centre at `deg` (180 is left of JUMP, 90 straight above). */
const at = (r: number, deg: number): string => {
  const a = (deg * Math.PI) / 180;
  const dx = Math.round(J / 2 - r * Math.cos(a) - B / 2);
  const dy = Math.round(J / 2 + r * Math.sin(a) - B / 2);
  return `right:calc(${M} + ${dx}px*var(--u));bottom:calc(${M} + ${dy}px*var(--u))`;
};
const SIZE = `width:calc(${B}px*var(--u));height:calc(${B}px*var(--u))!important;border-radius:50%`;

const S = String.raw;
const ON = S`.tc.arc:is([data-m=foot],[data-m=ski],[data-m=seated],[data-m=lift])`;

export const ARC_CSS = S`
${ON} .tc-jump{right:${M};bottom:${M};width:calc(${J}px*var(--u));height:calc(${J}px*var(--u))!important;border-radius:50%;font-size:15px}
${ON} .b.tc-e{${at(R_IN, 180)};${SIZE};padding:0;justify-content:center;gap:0}
${ON} .b.tc-e .ic{width:28px;height:28px}
${ON} .b.tc-e .ring{border-radius:50%}
/* the caption: attached to E's left side, centred on it; touches go through to the look drag */
${ON} .b.tc-e .tx{position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);width:max-content;max-width:min(280px,34vw);
  padding:6px 12px 5px;box-sizing:border-box;background:var(--plate);color:var(--paper);border-radius:8px;border-right:3px solid var(--sign);pointer-events:none}
${ON} .b.tc-e.danger .tx{border-right-color:var(--bad,#d9503f)}
${ON} .b.tc-e .t,${ON} .b.tc-e.long .t,${ON} .b.tc-e.xlong .t{font:700 14px/1.2 var(--f-body);white-space:normal;-webkit-line-clamp:2}
${ON} .b.tc-e .h{font:500 11px/1.2 var(--f-body);white-space:normal;opacity:.75}
${ON} .b.tc-e.dn .tx{background:var(--plate)}
${ON} .b.tc-h{${at(R_IN, 135)};${SIZE}}
${ON} .tc-c{${at(R_IN, 90)};${SIZE};padding:3px 4px 0;font-size:11px!important;line-height:1.05;white-space:normal;text-align:center}
${ON} :is(.tc-f,.tc-g){${at(R_OUT, 150)};${SIZE}}
${ON} .tc-emo{display:none!important}
/* a fight, on foot or on skis: KICK takes the context spot, GUARD the outer arc above HANDS, HIT stays on HANDS */
${ON}.tc-combat .b.x3.kick{${at(R_IN, 90)};${SIZE}}
${ON}.tc-combat .b.x3.grd{${at(R_OUT, 125)};${SIZE}}
/* the skis button moves out to the top of the outer arc so a fight does not take away the way to put them on or off */
${ON}.tc-combat .tc-c{${at(R_OUT, 90)};${SIZE}}
/* Menu: round, top-right beside the phone button (placePhone sets its right); the items drop down as a list.
   The top-right row is secondary, so its buttons look small and light: a 40 px disc inside a transparent 2 px border keeps
   the 44 px touch target. */
.tc.arc .tc-top{left:auto;right:116px;top:8px;transform:none;flex-direction:column;align-items:flex-end;gap:6px}
.tc.arc .tc-top .b.tc-menu{width:44px;height:44px;min-width:0;padding:0;border-radius:50%;font-size:20px}
.tc.arc .tc-top .tc-menu .ic{width:20px;height:20px}
.tc.arc :is(.b.tc-ph,.b.tc-items){top:8px;width:44px;height:44px}
.tc.arc :is(.b.tc-ph,.b.tc-items,.tc-top .b.tc-menu){border:2px solid transparent;background-clip:padding-box}
.tc.arc :is(.tc-ph,.tc-items) .ic{width:20px;height:20px}
.tc.arc :is(.b.tc-ph,.b.tc-items,.tc-top .b.tc-menu):not(.dn){background-color:rgba(14,18,24,.55)}
.tc.arc .tc-top .b:not(.tc-menu){min-width:140px;height:44px;justify-content:flex-start;padding:3px 16px 0;background:var(--plate-solid)}
/* the open list is taller than the gap above the thumb grid on small phones; the grid steps aside until it folds */
html.phone.tc-menu-open .tc.arc .tc-act>:not(.tc-ph){visibility:hidden}
/* tablets keep a minimap in the bottom-right: lift it clear of the tallest arc stack (the skis button in a fight) */
html.touch:not(.phone):has(.tc.arc) .minimap{bottom:320px}
html.touch:not(.phone):has(.tc.arc) .minimap-zoom{bottom:506px}
`;
