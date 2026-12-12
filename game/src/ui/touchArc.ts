/**
 * The thumb-arc layout for touch controls: the right-thumb buttons sit in a fixed 3 × 2 grid in the corner, so a
 * button keeps its place from mode to mode and the thumb can learn it.
 *
 *   top row      [guard]  [HANDS]  [context: skis / kick]
 *   bottom row   [hit]    [E]      [JUMP]
 *
 * E is a round button with only its icon; what it does is a caption above the grid that touches pass through.
 * Emotes are reached from the HANDS wheel's Emotes tab, so the separate emote button is not shown.
 * Only the walking, skiing, seated and lift modes use it so far; the other modes keep the layout in touchModes.ts.
 * Menu is a round button left of the phone button in the top-right corner, and opens its items as a list below it.
 */

export const MENU_ICON = `<span class="ic"><svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg></span>`;
/** Grid columns and rows, as offsets of each button's right / bottom edge from the screen corner. */
const C1 = "16px";
const C2 = "calc(16px + 84px*var(--u))";
const C3 = "calc(16px + 164px*var(--u))";
const R1 = "16px";
const R2 = "calc(16px + 88px*var(--u))";

const S = String.raw;
const ON = S`.tc.arc:is([data-m=foot],[data-m=ski],[data-m=seated],[data-m=lift])`;

export const ARC_CSS = S`
${ON} .tc-jump{right:${C1};bottom:${R1};width:calc(76px*var(--u));height:calc(76px*var(--u))!important;border-radius:50%;font-size:16px}
${ON} .b.tc-e{right:${C2};bottom:calc(${R1} + 4px*var(--u));width:calc(68px*var(--u));height:calc(68px*var(--u));padding:0;border-radius:50%;justify-content:center;gap:0}
${ON} .b.tc-e .ic{width:30px;height:30px}
${ON} .b.tc-e .ring{border-radius:50%}
/* the caption: right-aligned to the screen edge above the top row; touches go through to the look drag */
${ON} .b.tc-e .tx{position:absolute;right:calc(-84px*var(--u));bottom:calc(148px*var(--u) + 12px);width:max-content;max-width:min(300px,38vw);
  padding:7px 12px 6px;box-sizing:border-box;background:var(--plate);color:var(--paper);border-left:4px solid var(--sign);pointer-events:none}
${ON} .b.tc-e.danger .tx{border-left-color:var(--bad,#d9503f)}
${ON} .b.tc-e .t,${ON} .b.tc-e.long .t,${ON} .b.tc-e.xlong .t{font:700 14px/1.2 var(--f-body);white-space:normal;-webkit-line-clamp:2}
${ON} .b.tc-e .h{font:500 11px/1.2 var(--f-body);white-space:normal;opacity:.75}
${ON} .b.tc-e.dn .tx{background:var(--plate)}
${ON} .b.tc-h{right:${C2};bottom:${R2};width:calc(64px*var(--u));height:calc(64px*var(--u));border-radius:50%}
${ON} .tc-c{right:calc(${C1} + 12px*var(--u));bottom:${R2};width:calc(54px*var(--u));height:calc(54px*var(--u))!important;padding:3px 4px 0;
  border-radius:50%;font-size:11px!important;line-height:1.05;white-space:normal;text-align:center}
${ON} :is(.tc-f,.tc-g){right:${C3};bottom:calc(${R1} + 8px*var(--u));width:calc(56px*var(--u));height:calc(56px*var(--u))!important;border-radius:50%}
${ON} .tc-emo{display:none!important}
/* a fight, on foot or on skis: KICK takes the context spot, GUARD the free top-left spot, HIT stays bottom-left */
${ON}.tc-combat .b.x3.kick{right:calc(${C1} + 12px*var(--u));bottom:${R2};width:calc(54px*var(--u));height:calc(54px*var(--u))!important;border-radius:50%}
${ON}.tc-combat .b.x3.grd{right:${C3};bottom:${R2};width:calc(56px*var(--u));height:calc(56px*var(--u))!important;border-radius:50%}
/* the skis button moves one column out so a fight does not take away the way to put them on or off */
${ON}.tc-combat .tc-c{right:calc(16px + 244px*var(--u));bottom:${R2};width:calc(54px*var(--u));height:calc(54px*var(--u))!important}
/* Menu: round, top-right beside the phone button (placePhone sets its right); the items drop down as a list */
.tc.arc .tc-top{left:auto;right:128px;top:6px;transform:none;flex-direction:column;align-items:flex-end;gap:6px}
.tc.arc .tc-top .b.tc-menu{width:48px;height:48px;min-width:0;padding:0;border-radius:50%;font-size:22px}
.tc.arc .tc-top .tc-menu .ic{width:24px;height:24px}
.tc.arc .tc-top .b:not(.tc-menu){min-width:140px;height:44px;justify-content:flex-start;padding:3px 16px 0;background:var(--plate-solid)}
/* the open list is taller than the gap above the thumb grid on small phones; the grid steps aside until it folds */
html.phone.tc-menu-open .tc.arc .tc-act>:not(.tc-ph){visibility:hidden}
/* tablets keep a minimap in the bottom-right: lift it clear of the E caption */
html.touch:not(.phone):has(.tc.arc) .minimap{bottom:320px}
html.touch:not(.phone):has(.tc.arc) .minimap-zoom{bottom:506px}
`;
