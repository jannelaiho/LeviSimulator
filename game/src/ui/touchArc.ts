export const MENU_ICON = `<span class="ic"><svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg></span>`;
const M = "16px";
const J = 76;
const B = 60;
const R_IN = 100;
const R_OUT = 170;
const at = (r: number, deg: number): string => {
  const a = (deg * Math.PI) / 180;
  const dx = Math.round(J / 2 - r * Math.cos(a) - B / 2);
  const dy = Math.round(J / 2 + r * Math.sin(a) - B / 2);
  return `right:calc(${M} + ${dx}px*var(--u));bottom:calc(${M} + ${dy}px*var(--u))`;
};
const SIZE = `width:calc(${B}px*var(--u));height:calc(${B}px*var(--u))!important;border-radius:50%`;

const S = String.raw;
const ON = S`.tc.arc:not([data-m=drive]):not([data-m=game])`;
const GUN = S`.tc.arc[data-m=gun]`;
const BIG = `width:calc(${J}px*var(--u));height:calc(${J}px*var(--u))!important;border-radius:50%`;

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
/* the caption goes once it has been read; it is back when the action changes, or under a finger */
html.phone ${ON} .b.tc-e .tx{transition:opacity .3s}
html.phone ${ON} .b.tc-e.read:not(.dn) .tx{opacity:0}
/* nothing to jump with here: the action takes the corner */
.tc.arc:is([data-m=seated],[data-m=sleigh],[data-m=crashed]) .b.tc-e{right:${M};bottom:${M};${BIG}}
.tc.arc[data-m=shotski] .tc-h{display:none!important}
/* riding and the sled race: the held button takes the corner, the rest go round it */
.tc.arc .b.x3.big{right:${M};bottom:${M};${BIG};font-size:15px}
.tc.arc .b.x3.alt,.tc.arc[data-m=mount] .tc-jump{${at(R_IN, 180)};${SIZE};font-size:14px}
.tc.arc:is([data-m=mount],[data-m=derby]) .b.tc-e{${at(R_IN, 90)}}
/* the gun: FIRE in the corner; first AIM, HOLSTER and the action, then SCOPE and BREATH in their places while aimed */
${GUN} .tc-h{display:none!important}
${GUN} .b.x3.fire{right:${M};bottom:${M};${BIG};font-size:16px}
${GUN} .b.x3.aim{${at(R_IN, 180)};${SIZE};font-size:14px}
${GUN} .b.x3:is(.hol,.scp){${at(R_IN, 135)};${SIZE};font-size:11px}
${GUN} .b.x3.scp{font-size:13px}
${GUN} .b.x3.brt,${GUN} .b.tc-e{${at(R_IN, 90)};${SIZE}}
${GUN} .b.x3.brt{font-size:12px}
${GUN} .b.x3.rld{${at(R_OUT, 150)};${SIZE}}
${GUN} .b.x3.sid{${at(R_OUT, 110)};width:44px;height:44px!important;border-radius:50%}
html.phone.touch .gun-ammo{right:calc(300px + env(safe-area-inset-right));bottom:24px}
html.phone.touch .hunt-lic{right:calc(300px + env(safe-area-inset-right));bottom:58px;animation:tc-read 6s forwards}
@keyframes tc-read{90%{opacity:1}to{opacity:0}}
html.phone .mg.show .help{overflow:hidden;animation:tc-help 9s forwards}
@keyframes tc-help{0%,92%{opacity:1;max-height:60px}to{opacity:0;max-height:0;margin:0}}
/* Menu: round, top-right beside the phone button (placePhone sets its right); the items drop down as a list.
   The top-right row is secondary, so its buttons look small and light: a 40 px disc inside a transparent 2 px border keeps
   the 44 px touch target. */
.tc.arc .tc-top{left:auto;right:116px;top:8px;transform:none;flex-direction:column;align-items:flex-end;gap:6px}
.tc.arc .tc-top.open{display:grid;grid-template-columns:auto auto;grid-auto-flow:row}
.tc.arc .tc-top.open .tc-menu{grid-column:2;justify-self:end}
.tc.arc .tc-top .b.tc-menu{width:44px;height:44px;min-width:0;padding:0;border-radius:50%;font-size:20px}
.tc.arc .tc-top .tc-menu .ic{width:20px;height:20px}
.tc.arc .b.tc-ph{top:8px;width:44px;height:44px}
.tc.arc :is(.b.tc-ph,.tc-top .b.tc-menu){border:2px solid transparent;background-clip:padding-box}
.tc.arc .tc-ph .ic{width:20px;height:20px}
.tc.arc :is(.b.tc-ph,.tc-top .b.tc-menu):not(.dn){background-color:rgba(14,18,24,.55)}
.tc.arc .tc-top .b:not(.tc-menu){min-width:140px;height:44px;justify-content:flex-start;padding:0 16px;background:var(--plate-solid);font-size:var(--t-item);letter-spacing:0;text-transform:none}
/* the open list is taller than the gap above the thumb grid on small phones; the grid steps aside until it folds */
html.phone.tc-menu-open .tc.arc .tc-act>:not(.tc-ph){visibility:hidden}
/* tablets keep a minimap in the bottom-right: lift it clear of the tallest arc stack (the skis button in a fight) */
html.touch:not(.phone):has(.tc.arc) .minimap{bottom:320px}
html.touch:not(.phone):has(.tc.arc) .minimap-zoom{bottom:506px}
`;
