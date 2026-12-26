export const PHONE_CSS = `
.ph{position:absolute;right:24px;top:50%;transform:translateY(-50%);width:300px;height:560px;max-height:92vh;display:none;flex-direction:column;box-sizing:border-box;
  border-radius:28px;padding:10px 10px 18px;--pr:12px;--pline:rgba(35,42,51,.09);background:#0c0e11;border:1px solid rgba(255,255,255,.12);box-shadow:0 14px 40px rgba(0,0,0,.4);
  font:500 13px/1.35 var(--f-body);color:#232a33;pointer-events:auto;z-index:30}
.ph.show{display:flex}
/* bigger phone off touch phones: Phone.fit() sets zoom, width and height inline; .short = a squatter phone on low windows (home grid in 4 columns) */
.ph.short .ph-home.many{grid-template-columns:repeat(4,minmax(0,1fr))}
.ph.short .ph-home.many .ph-app b{white-space:normal}
.ph-top{display:flex;justify-content:space-between;align-items:center;padding:2px 8px 8px;font:600 13px/1 var(--f-display);color:var(--muted)}
.ph-top .brand{color:var(--paper)}
.ph-scr{position:relative;flex:1;min-height:0;background:#eef1f4;border-radius:18px;overflow:hidden;display:flex;flex-direction:column}
.ph-was{position:absolute;inset:0;display:flex;flex-direction:column}
.ph-head{display:flex;align-items:center;gap:8px;padding:12px 12px 9px;background:#fff;color:#232a33;border-bottom:1px solid var(--pline);font:600 17px/1 var(--f-display);letter-spacing:-.005em}
.ph-head button{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;background:rgba(35,42,51,.08);color:#232a33;font:500 13px/1 var(--f-display)}
.ph-head button:focus-visible{outline:2px solid var(--sign)}
.ph-body{flex:1;min-height:0;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
.ph-body>*{flex-shrink:0}
.ph-foot{padding:6px 12px 8px;font:600 11px/1.3 var(--f-display);color:#646d79;text-align:center}
.ph-home{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:16px 12px}
.ph-home.many{grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 4px;padding:8px 6px} /* more than 6 apps: three columns, smaller tiles (achv) tighter: four rows + the footer fit the 560 px phone */
.ph-home.many .ph-app{padding:6px 2px;gap:4px}
html:not(.touch) .ph-home.many .ph-k{left:0}
html.touch .ph-k{display:none} /* a finger needs no key number: it only crowded the names */
html.touch .ph-home~.ph-foot{display:none} /* the key hints mean nothing to a finger; the grid gets the room */
.ph-home.many .ph-app i{width:48px;height:48px;font-size:31px}
.ph-home.many .ph-app b{font-size:13px}
.ph-home.many .ph-app small{font-size:10px}
/* must stay below the 48 px rules above: later wins, and the 269 px landscape phone needs the smaller icons */
@media (max-height:640px){.ph-home.many{padding:6px}.ph-home.many .ph-app{padding:4px 1px;gap:3px}.ph-home.many .ph-app small{display:none}.ph-home.many .ph-app b{font-size:12px;white-space:nowrap}.ph-home.many .ph-app i{width:36px;height:36px;font-size:24px;padding-top:4px}}
.ph-app{all:unset;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:5px;padding:10px 4px;text-align:center}
.ph-app:hover,.ph-app:focus-visible{background:rgba(255,255,255,.85);border-radius:16px;box-shadow:0 1px 3px rgba(35,42,51,.12)}
.ph-app i{font-style:normal;width:56px;height:56px;display:grid;place-items:center;color:#fff;font:600 36px/1 var(--f-display);padding-top:5px;box-sizing:border-box}
.ph-app i::after{content:attr(data-l)}
/* SVG icon tiles (src/player/phoneIcons.ts): no letter, no padding; small in the app header */
.ph-app i.pi{padding:0}.ph-app i.pi::after{content:none}
.ph-head .pi{width:24px;height:24px;margin:-2px 0 -1px}
.ph .ph-home .ph-app>.cn-badge{right:auto;top:1px;left:calc(50% + 19px)}
.ph .ph-home.many .ph-app>.cn-badge{top:-3px;left:calc(50% + 15px)}
@media (max-height:640px){.ph .ph-home.many .ph-app>.cn-badge{top:-5px;left:calc(50% + 9px)}}
.ph-app b{font:600 16px/1.1 var(--f-display);white-space:nowrap}
/* beside the icon, clear of the unread and count badges that sit on its top corners */
.ph-k{position:absolute;top:26px;left:6px;min-width:14px;padding:2px 3px;border-radius:4px;background:rgba(35,42,51,.1);color:#4a5360;font:600 10px/1 var(--f-display);text-align:center;box-sizing:border-box}
.ph .ph-home .ph-app{position:relative}
.ph-app small{font:500 10.5px/1.25 var(--f-body);opacity:.75;text-wrap:balance}
.ph-card{padding:9px 11px;border-radius:var(--pr);background:#fff;border:1px solid var(--pline);line-height:1.35}
.ph-card.hi{background:linear-gradient(160deg,#313b47,#1f252d);border-radius:12px;box-shadow:0 1px 2px rgba(35,42,51,.18);color:#f2f4f6;border-color:transparent}
.ph-row{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;align-items:center;gap:8px;padding:8px 8px;border-radius:10px;border-bottom:1px solid var(--pline)}
.ph-row:hover,.ph-row:focus-visible{background:rgba(35,42,51,.07)}
.ph-row[disabled]{opacity:.62;cursor:default}
.ph-row>span:first-child:empty{display:none}
.ph-row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ph-row small{font-size:11px}
.ph-row .m{opacity:.75;font-size:11.5px;white-space:nowrap}
.ph-row .ar{display:inline-block;width:16px;text-align:center;font-weight:800}
.ph-sec{font:600 12px/1 var(--f-display);color:#5d6672;margin:8px 2px 0}
.ph-in{display:flex;gap:6px}
.ph-in input{flex:1;min-width:0;font:inherit;padding:8px 11px;border-radius:10px;border:1px solid rgba(35,42,51,.2);background:#fff;color:#232a33;outline:none}
.ph-in input::placeholder{color:#6b7480}
.ph-btn{all:unset;cursor:pointer;padding:10px 14px;border-radius:10px;background:#232a33;color:#f2f4f6;font:500 14px/1 var(--f-display);text-align:center}
.ph-btn:focus-visible,.ph-btn:hover{background:#3a434f}
.ph-btn.alt{background:none;color:#232a33;box-shadow:inset 0 0 0 1px rgba(35,42,51,.25);background:#fff}
.ph-log{display:flex;flex-direction:column;gap:3px;font-size:12px}
.ph-log div{padding:5px 10px;border-radius:10px;background:#fff;border:1px solid var(--pline);word-wrap:break-word}
.ph-log div.sys{background:none;opacity:.65;font-style:italic;padding:1px 4px}
.ph-sf{position:absolute;inset:0;display:none;pointer-events:none;z-index:29}
.ph-sf.show{display:block}
.ph-sf .vf{position:absolute;inset:18px 18px 92px;pointer-events:none;
  --c:rgba(255,255,255,.92);
  background:
    linear-gradient(var(--c),var(--c)) 0 0/28px 2px,linear-gradient(var(--c),var(--c)) 0 0/2px 28px,
    linear-gradient(var(--c),var(--c)) 100% 0/28px 2px,linear-gradient(var(--c),var(--c)) 100% 0/2px 28px,
    linear-gradient(var(--c),var(--c)) 0 100%/28px 2px,linear-gradient(var(--c),var(--c)) 0 100%/2px 28px,
    linear-gradient(var(--c),var(--c)) 100% 100%/28px 2px,linear-gradient(var(--c),var(--c)) 100% 100%/2px 28px;
  background-repeat:no-repeat}
.ph-sf .vf::after{content:"";position:absolute;inset:0;opacity:.28;
  background:linear-gradient(#fff,#fff) 33.3% 0/1px 100% no-repeat,linear-gradient(#fff,#fff) 66.6% 0/1px 100% no-repeat,linear-gradient(#fff,#fff) 0 33.3%/100% 1px no-repeat,linear-gradient(#fff,#fff) 0 66.6%/100% 1px no-repeat}
.ph-sf[data-lens=front] .vf::before{content:"";position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px;border-radius:50%;border:2px solid rgba(255,255,255,.5)}
html.touch .ph-sf .hint{display:none}
html.touch .ph-sf .bar .emo:nth-of-type(n+6){display:none} /* four emotes fit a phone's bar; the keys reach all eight */
html.touch .ph-sf[data-lens=back] .bar .emo:nth-of-type(n+5){display:none} /* the zoom button takes the fourth place */
@media (max-width:760px){html.touch .ph-sf .bar .emo:nth-of-type(n+4){display:none}}
@media (max-width:640px){html.touch .ph-sf .bar .emo:nth-of-type(n+3){display:none}}
html.touch:has(.ph-sf.show:not(.sheetonly)) .tc .x3{display:none!important} /* kick / guard / pedals must not fire (or flip the lens) behind the frame */
html:has(.ph-sf.show) :is(.hud-prompt,.hud-equip,.hud-tl,.hud-bl,.drv-heat,.tc-tags){visibility:hidden} /* a clear frame to walk and shoot in */
.ph-sf .bar button.lens{padding:0 10px}
.ph-sf .bar button.zm{min-width:34px;font-variant-numeric:tabular-nums}
.ph-sf[data-lens=front] .bar button.zm{display:none}
.ph-sf.sheetonly>:not(.fg-sheet){display:none}
.ph-sf .rec{position:absolute;left:50%;transform:translateX(-50%);top:28px;padding:5px 10px 3px;background:#c0202c;font:600 15px/1 var(--f-display);color:#fff}
.ph-sf .bar{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:4px;align-items:center;padding:8px 10px;background:var(--plate-solid);pointer-events:auto;font:600 12px var(--f-body);color:var(--paper);white-space:nowrap}
.ph-sf .bar button{all:unset;cursor:pointer;min-width:30px;height:34px;padding:0 6px;display:grid;place-items:center;background:rgba(255,255,255,.08);font:600 12px var(--f-body)}
.ph-sf .bar button:hover,.ph-sf .bar button:focus-visible{background:rgba(255,255,255,.22)}
.ph-sf .bar button.snap{background:var(--sign);color:var(--ink);font:600 17px/1 var(--f-display);padding:0 14px}
.ph-sf .bar .sep{width:1px;height:24px;background:var(--rule);margin:0 3px}
.ph-sf .bar img{height:34px;border:1px solid var(--paper);display:none}
html.touch .ph-sf .bar img{height:44px;box-sizing:border-box}
.ph-sf .flash{position:fixed;inset:0;background:#fff;opacity:0;transition:opacity .35s}
.ph-sf .hint{position:absolute;left:50%;bottom:76px;transform:translateX(-50%);font:600 12px/1 var(--f-display);color:var(--paper);background:var(--plate);border-radius:var(--r-sm);padding:6px 10px;white-space:nowrap}
html:not(.touch):has(.ph-sf.show) :is(.hud-tr,.snd-btn){visibility:hidden}
`;
