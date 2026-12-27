export const MENU_ICON = `<span class="ic"><svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg></span>`;
const M = "16px";
const J = 52;
const B = 44;
const R_IN = 66;
const R_OUT = 116;
const at = (r: number, deg: number): string => {
  const a = (deg * Math.PI) / 180;
  const dx = Math.round(J / 2 - r * Math.cos(a) - B / 2);
  const dy = Math.round(J / 2 + r * Math.sin(a) - B / 2);
  return `right:calc(${M} + ${dx}px*var(--u));bottom:calc(${M} + ${dy}px*var(--u))`;
};
const DISC = "border:2px solid var(--disc-line,transparent);background-clip:padding-box";
const SIZE = `width:calc(${B}px*var(--u));height:calc(${B}px*var(--u))!important;min-width:0;padding:0;border-radius:50%;${DISC}`;

const S = String.raw;
const ON = S`.tc.arc:not([data-m=drive]):not([data-m=game])`;
const GUN = S`${ON}[data-m=gun]`;
const WORD = "font:600 12px/1 var(--f-body);letter-spacing:0;text-transform:none";
const BIG = `width:calc(${J}px*var(--u));height:calc(${J}px*var(--u))!important;min-width:0;padding:0;border:2px solid var(--disc-line,transparent);border-radius:50%;${WORD}`;
const CORNER = `right:${M};bottom:${M};${BIG}`;
const CAPTION =
  "position:absolute;right:calc(100% + 6px);top:50%;transform:translateY(-50%);width:max-content;box-sizing:border-box;background:var(--plate);color:var(--paper);border-radius:8px;pointer-events:none";

/** Buttons are drawn small; ::after makes the place a thumb can hit larger, up to the next button and out to the screen corner. */
export const ARC_CSS = S`
html.phone .tc.arc:not([data-m=drive]){--u:1}
${ON} .sm .ic,${ON} .b.tc-e .ic{width:20px;height:20px}
${ON} .sm::after,${ON} .b.tc-e::after{content:"";position:absolute;inset:-5px;border-radius:50%}
${ON} :is(.tc-jump,.x3.big,.x3.fire)::after,.tc-gp .b.big::after{content:"";position:absolute;inset:-10px -16px -16px -10px;border-radius:36px 36px 0 36px}
${ON} .tc-jump{${CORNER}}
${ON} .b.tc-e{${at(R_IN, 180)};${SIZE};justify-content:center;gap:0}
${ON} .b.tc-e .ring{border-radius:50%}
/* the caption: attached to E's left side, centred on it; touches go through to the look drag */
${ON} .b.tc-e .tx{${CAPTION};max-width:min(240px,32vw);padding:5px 10px 4px;border-right:3px solid var(--sign)}
${ON} .b.tc-e.danger .tx{border-right-color:var(--bad,#d9503f)}
${ON} .b.tc-e .t,${ON} .b.tc-e.long .t,${ON} .b.tc-e.xlong .t{font:600 13px/1.2 var(--f-body);white-space:normal;-webkit-line-clamp:2}
${ON} .b.tc-e .h{font:500 11px/1.2 var(--f-body);white-space:normal;opacity:.75}
${ON} .b.tc-e.dn .tx{background:var(--plate)}
${ON} .b.tc-h{${at(R_IN, 135)};${SIZE}}
${ON} .tc-h .cap{${CAPTION};max-width:120px;padding:4px 8px 3px;margin:0;font:600 12px/1.2 var(--f-body)}
/* Punch stands where the words would be */
${ON} .tc-h.crowded .cap{display:none}
${ON} :is(.tc-c,.tc-s){${at(R_IN, 90)};${SIZE}}
/* above its button: the Hands button stands on its left */
${ON} :is(.tc-c,.tc-s) .cap{${CAPTION};text-transform:none;letter-spacing:0;top:auto;right:0;bottom:calc(100% + 6px);transform:none;padding:4px 8px 3px;font:600 12px/1.2 var(--f-body)}
${ON} :is(.tc-f,.tc-g){${at(R_OUT, 156)};${SIZE}}
${ON} .tc-emo{display:none!important}
/* a fight, on foot or on skis: KICK takes the context spot, GUARD the outer arc above HANDS, HIT stays on HANDS */
${ON}.tc-combat .b.x3.kick{${at(R_IN, 90)};${SIZE}}
${ON}.tc-combat .b.x3.grd{${at(R_OUT, 122)};${SIZE}}
/* the skis button moves out to the top of the outer arc so a fight does not take away the way to put them on or off */
/* three lines of words hang from the button's top here, clear of Punch above them */
${ON}.tc-combat .b.tc-e .tx{top:0;transform:none}
${ON}.tc-combat .tc-c{${at(R_OUT, 90)};${SIZE}}
/* a caption goes once it has been read; it is back when the action changes, or under a finger */
html.phone ${ON} :is(.b.tc-e .tx,.b:is(.tc-h,.tc-c,.tc-s) .cap){transition:opacity .3s}
html.phone ${ON} :is(.b.tc-e.read:not(.dn) .tx,.b:is(.tc-h,.tc-c,.tc-s).read:not(.dn) .cap){opacity:0}
/* nothing to jump with here: the action takes the corner */
${ON}:is([data-m=seated],[data-m=sleigh],[data-m=crashed]) .b.tc-e{${CORNER}}
${ON}:is([data-m=seated],[data-m=sleigh],[data-m=crashed]) .b.tc-e .ic{width:24px;height:24px}
.tc.arc[data-m=shotski] .tc-h{display:none!important}
/* riding and the sled race: the held button takes the corner, the rest go round it */
${ON} .b.x3.big{${CORNER}}
${ON} .b.x3.alt,${ON}[data-m=mount] .tc-jump{${at(R_IN, 180)};${SIZE};${WORD}}
${ON}[data-m=mount] .tc-jump{font-size:11px}
${ON}[data-m=mount] .tc-jump::after{inset:-5px;border-radius:50%}
${ON}:is([data-m=mount],[data-m=derby]) .b.tc-e{${at(R_IN, 90)}}
/* above its button here, because the buttons of the arc stand on its left */
${ON}:is([data-m=mount],[data-m=derby],[data-m=gun]) .b.tc-e .tx{right:0;top:auto;bottom:calc(100% + 6px);transform:none}
/* the gun: FIRE in the corner; first AIM, HOLSTER and the action, then SCOPE and BREATH in their places while aimed */
${GUN} .tc-h{display:none!important}
${GUN} .b.x3.fire{${CORNER}}
${GUN} .b.x3.aim{${at(R_IN, 180)};${SIZE}}
${GUN} .b.x3:is(.hol,.scp){${at(R_IN, 135)};${SIZE};${WORD}}
${GUN} .b.x3.brt,${GUN} .b.tc-e{${at(R_IN, 90)};${SIZE}}
${GUN} .b.x3.rld{${at(R_OUT, 156)};${SIZE}}
${GUN} .b.x3.rld.busy{opacity:.5}
${GUN} .b.x3.sid{${at(R_OUT, 112)};${SIZE}}
/* minigame pads */
.tc-gp .b.sm{${SIZE}}
.tc-gp .b.big{${BIG}}
.tc-gp .r1{${`right:${M};bottom:${M}`}}
.tc-gp .r2{${at(R_IN, 90)}}
.tc-gp .r3{${at(R_IN, 180)}}
.tc-gp .b.key{${BIG};font-size:22px}
.tc-gp .b.key::after{content:"";position:absolute;inset:-28px -12px -16px}
.tc-gp .l1{left:20px;bottom:${M}}
.tc-gp .l2{left:calc(32px + ${J}px*var(--u) + 12px);bottom:${M}}
.tc-gp .k1{right:calc(32px + ${J}px*var(--u) + 12px);bottom:${M}}
.tc-gp .k2{right:20px;bottom:${M}}
.tc-gp .b.quit{left:12px;top:6px;height:44px!important;min-width:0;padding:0 14px;border:4px solid transparent;background-clip:padding-box;box-shadow:none;border-radius:22px;${WORD}}
.tc.arc :is(.tc-x,.b.x3.talk){width:44px;height:44px!important;min-width:0;padding:0;border-radius:50%;${DISC}}
.tc.arc :is(.tc-x,.b.x3.talk)::after{content:"";position:absolute;inset:-7px;border-radius:50%}
.tc.arc .tc-x{left:12px;top:8px;font-size:20px!important}
.tc.arc .b.x3.talk .ic{width:20px;height:20px}
html.phone.touch .gun-ammo,html.touch:not(.phone):has(.tc.arc) .gun-ammo{right:calc(196px + env(safe-area-inset-right));bottom:24px}
html.phone.touch .hunt-lic,html.touch:not(.phone):has(.tc.arc) .hunt-lic{right:calc(196px + env(safe-area-inset-right));bottom:58px}
html.phone.touch:has(.tc[data-m=gun]) .hunt-lic{animation:tc-read 6s forwards}
@keyframes tc-read{90%{opacity:1}to{opacity:0}}
/* Menu: round, top-right beside the phone button (placePhone sets its right); the items drop down as a list.
   The top-right row is secondary, so its buttons look small and light: a 40 px disc inside a transparent 2 px border keeps
   the 44 px touch target. */
.tc.arc .tc-top{left:auto;right:116px;top:8px;transform:none;flex-direction:column;align-items:flex-end;gap:0}
.tc.arc .tc-top.open{display:grid;grid-template-columns:auto auto;grid-auto-flow:row}
.tc.arc .tc-top.open .tc-menu{grid-column:2;justify-self:end}
.tc.arc .tc-top .b.tc-menu{width:44px;height:44px;min-width:0;padding:0;border-radius:50%;font-size:20px}
.tc.arc .tc-top .tc-menu .ic{width:20px;height:20px}
.tc.arc .b.tc-ph{top:8px;width:44px;height:44px}
.tc.arc :is(.b.tc-ph,.tc-top .b.tc-menu){border:2px solid transparent;background-clip:padding-box}
.tc.arc .tc-ph .ic{width:20px;height:20px}
.tc.arc :is(.b.tc-ph,.tc-top .b.tc-menu):not(.dn){background-color:rgba(14,18,24,.55)}
.tc.arc .tc-top .b:not(.tc-menu){min-width:128px;height:44px;justify-content:flex-start;padding:0 12px;border:3px solid transparent;background:var(--plate-solid);background-clip:padding-box;box-shadow:none;border-radius:10px;font:500 13px/1 var(--f-body);letter-spacing:0;text-transform:none}
/* the open list is taller than the gap above the thumb grid on small phones; the grid steps aside until it folds */
html.phone.tc-menu-open .tc.arc :is(.tc-act>:not(.tc-ph),.x3){visibility:hidden}
/* tablets keep a minimap in the bottom-right: lift it clear of the tallest arc stack (the skis button in a fight) */
html.touch:not(.phone):has(.tc.arc) .minimap{bottom:236px}
html.touch:not(.phone):has(.tc.arc) .minimap-zoom{bottom:422px}
`;
