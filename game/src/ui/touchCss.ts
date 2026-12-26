export const TOUCH_CSS = `
html.touch,html.touch body{overscroll-behavior:none;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}
html.touch canvas.gl{touch-action:none}
html.touch .overlay,html.touch .ph,html.touch .ph *,html.touch .map-side,html.touch .ev-panel,html.touch .snd-panel,html.touch .snd-body{touch-action:pan-y}
html.touch button,html.touch .map-btn{touch-action:manipulation}
html.touch .ui{left:env(safe-area-inset-left);right:env(safe-area-inset-right);top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom)}
html.touch .hud-lock,html.touch .hud-hint{display:none!important}
html.touch .menu-foot span:first-child{display:none}
html.touch .map-zoom button{width:44px;height:44px}
html.touch .map-btn{min-height:44px}
html.touch .snd-btn{display:none}
html.phone:has(.today.show) .tc-e .tx{visibility:hidden}
html.touch .snd-panel{left:50%;top:calc(8px + env(safe-area-inset-top));transform:translateX(-50%);width:min(420px,calc(100% - 24px));max-height:min(460px,calc(100% - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));z-index:75}
html.touch .snd-panel .snd-x{min-width:44px;height:44px;margin:-12px -14px -10px auto;font-size:26px}
html.touch .snd-panel .snd-tabs button{min-height:44px;font-size:15px}
html.phone:has(.snd-panel.show) .minimap{visibility:hidden}
html.touch .snd-panel input[type=range]{width:150px;height:28px}
html.touch .snd-panel input[type=checkbox]{width:22px;height:22px}
html.touch .snd-panel label{min-height:40px;margin:0}
html.touch .snd-panel select{min-height:36px;width:190px;font-size:14px}
html.touch .vc-dlg .btn{min-height:55px} /* voice opt-in buttons: 44 px under the phone .card zoom (.8) */
html.touch .map .legend>span:last-child{display:none}
html.tc-dup .hud-prompt{visibility:hidden}
html.tc-cov .minimap,html.tc-cov .drv-panel{visibility:hidden}
html.touch .bg-hud .opt,html.touch .mg .extra>div{pointer-events:auto;min-height:40px;display:flex;align-items:center;justify-content:center;gap:8px;margin:2px 0;background:rgba(255,255,255,.06)}
html.touch .bg-hud b,html.touch .mg .help b,html.touch .so-line b,html.touch .mg .extra b{pointer-events:auto}
.tc{position:fixed;left:env(safe-area-inset-left);right:env(safe-area-inset-right);top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom);z-index:70;pointer-events:none;font-family:var(--f-display);color:var(--paper);display:none}
.tc.on{display:block}
.tc .b{position:absolute;pointer-events:auto;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:var(--plate);color:var(--paper);
  font:600 15px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;min-width:44px;height:44px;padding:3px 10px 0;border-radius:var(--r);white-space:nowrap;touch-action:none}
.tc .b *{pointer-events:none} /* a finger on an icon that is swapped mid-press would never send its touchend to the button */
.tc .b.dn{background:var(--sign);color:var(--ink)}
.tc .b.round{border-radius:50%;padding:3px 0 0}
.tc .b .k{display:inline-block;min-width:20px;padding:2px 4px 0;margin-right:8px;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:600 15px/17px var(--f-display);text-align:center}
.tc .b.dn .k{background:var(--ink);color:var(--sign)}
.tc .b .t{overflow:hidden;padding-bottom:.1em;margin-bottom:-.1em;text-overflow:ellipsis;max-width:34vw;text-transform:none;letter-spacing:0;font:600 14px/1.1 var(--f-body)}
.tc .hide{display:none!important}
.tc-g{right:96px;bottom:74px;width:54px;height:54px!important}
.tc-c{right:356px;bottom:14px;height:44px!important;font-size:13px!important} /* skis pill, left of the USE plate */
/* E: a fixed-size plate (icon · what it does · "hold: …"); Q is the round HANDS button */
.tc .b.tc-e{justify-content:flex-start;gap:8px;background:var(--sign);color:var(--ink);border-radius:10px;text-transform:none;letter-spacing:0}
.tc .b.tc-e.dn{background:var(--paper)}
.tc-e .tx{display:flex;flex-direction:column;min-width:0;gap:2px;text-align:left}
.tc .b.tc-e .t{max-width:none;font:700 15px/1.1 var(--f-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc .b.tc-e.long .t{font-size:13px;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.tc-e .h{font:500 11px/1.1 var(--f-body);opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc-e .h:empty{display:none}
.tc .ic{display:grid;place-items:center;flex:none;width:28px;height:28px}
.tc .ic svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.tc .b.tc-h{flex-direction:column;gap:1px;padding:4px 0 0;border-radius:50%}
.tc-h .ic{width:26px;height:26px}
.tc-h .cap{font:700 11px/1 var(--f-body);padding-bottom:.15em;margin-bottom:-.15em;text-transform:none;letter-spacing:0;max-width:56px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-h .cap:empty{display:none}
.tc .b.tc-emo{width:48px;height:48px;padding:0;border-radius:50%}
.tc-emo .ic{width:26px;height:26px}
.tc .b.tc-ph{right:72px;top:6px;width:48px;height:48px;padding:0;border-radius:50%} /* right: follows the money plate (placePhone) */
.tc-ph .ic{width:24px;height:24px}
/* phone: full size (no zoom), 44 px back button and rows, the screen scrolls */
html.touch .ph-head button{min-width:44px;min-height:44px;box-sizing:border-box;display:grid;place-items:center;font-size:24px;padding:0}
html.touch .ph-head{padding:4px 10px 4px 4px}
html.touch .ph .ph-in :is(input,button){min-height:40px;box-sizing:border-box}
html.touch .ph :is(.pf-sheet .rw :is(button,input),.nt-list button,.ph-tg .ph-btn){box-sizing:border-box;min-width:44px;min-height:40px}
html.touch .ph :is(.pf-sheet .rw button,.ph-tg .ph-btn){display:inline-flex;align-items:center;justify-content:center;padding:0 11px}
html.touch .ph .ph-row input[type=checkbox]{width:22px;height:22px}
html.touch .ph-row{min-height:44px}
html.touch .vc-pip .ln button{width:40px;height:40px;border-radius:50%;font-size:16px}
html.phone .vc-pip{transform:none}
html.touch .ph-scr{overflow-y:auto}
html.touch .ph-sf .bar button{min-width:44px;height:44px}
.tc-jump.drink{background:var(--sign);color:var(--ink)}
.tc-top{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:4px;pointer-events:none}
.tc-top .b{position:static;font-size:13px;padding:3px 9px 0}
/* the utility row is folded into one Menu button; E / Q buttons need no keycaps on a touch screen */
.tc-top:not(.open) .b:not(.tc-menu){display:none}
.tc-top .tc-menu{min-width:58px}
.tc .b.tc-e .k,.tc .b.tc-q .k{display:none}
html.touch:not(.tc-menu-open) .net-status{display:none!important}
/* phones: no minimap (Menu → Map) */
html.phone .minimap{display:none!important}
/* phones: the close X takes the top-left corner while a screen covers the game, so the clock and quest card step aside;
   an open Menu list sits where toasts appear */
html.tc-cov .hud-tl,html.phone:is(.tc-cov,.tc-game) :is(.drv-heat,.hud-bl){visibility:hidden}
html.phone:has(.ph-sf.show:not(.sheetonly)) :is(.hud-tr,.tc-stick:not(.act)){visibility:hidden}
html.tc-menu-open .ui .toasts,html.tc-menu-open .nt-ban{visibility:hidden}
.tc-x{left:12px;top:12px;width:48px;height:48px!important;font-size:24px!important;background:var(--plate-solid)!important}
.tc-pad{position:absolute;right:18px;bottom:18px;display:flex;flex-direction:row-reverse;gap:28px;align-items:center;pointer-events:none}
.tc-pad .b{position:relative;box-sizing:border-box;width:44px;min-width:0;height:44px;padding:0 4px;border-radius:50%;justify-content:center;text-align:center;font:600 12px/1 var(--f-body);letter-spacing:0;text-transform:none;white-space:normal}
.tc-pad .b::after{content:"";position:absolute;inset:-14px}
.tc-pad .b.big{width:52px;height:52px;background:var(--sign);color:var(--ink)}
.tc-pad .b.big.dn{background:var(--paper)}
.tc-stick{position:absolute;width:116px;height:116px;margin:-58px 0 0 -58px;border-radius:50%;background:rgba(35,42,51,.28);box-shadow:inset 0 0 0 2px rgba(255,255,255,.35);pointer-events:none;opacity:.55;transition:opacity .15s}
.tc-stick.act{opacity:1}
.tc-stick i{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:var(--paper);opacity:.85}
.tc-stick.run i{background:var(--sign)}
.tc-rot{position:fixed;inset:0;z-index:200;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--ink);color:var(--paper);text-align:center;padding:24px;box-sizing:border-box}
.tc-rot b{font:600 34px/1 var(--f-display);color:var(--sign)}
.tc-rot span{font:400 15px/1.4 var(--f-body);color:var(--muted);max-width:280px}
@media (orientation:portrait){html.phone .tc-rot{display:flex}}
/* phones: smaller HUD plates (the 3D view needs the room) */
html.phone .hud-tl,html.phone .hud-tr,html.phone .hud-bl,html.phone .toasts,html.phone .minimap,html.phone .minimap-zoom,html.phone .drv-panel,
html.phone .wanted,html.phone .net-chat,html.phone .net-status,html.phone .so-line,html.phone .ev-panel:not(.ev-mirror),html.phone .q-tracker,
html.phone .hud-prompt,html.phone .bg-hud,html.phone .mg,html.phone .bg-meter{zoom:.66}
/* minigame panels: top left beside Quit, clear of the left stick */
html.phone .mg{left:200px;top:10px;max-width:440px}
html.phone .drv-heat{top:8px;font-size:12px;padding:6px 8px 4px;white-space:nowrap}
html.phone .drv-police{left:116px;top:66px;transform:none;font-size:14px;padding:8px 9px 6px;white-space:nowrap}
html.phone .wanted{left:473px;transform:none}
/* text inside the plates above: 17 px is 11 px on the glass after the .66 zoom */
html.phone .hud-tl{max-width:290px}
html.phone :is(.hud-tl,.hud-bl,.hud-tr) :is(.bar,small,.hud-cash,.hud-piste),html.phone .drv-panel :is(.drv-name,.drv-tag,.drv-speed small),
html.phone :is(.enc-line,.hud-prompt,.hud-prompt b,.wanted .state,.net-chat,.net-chat .ln .ts,.net-status,.so-line,.so-line .k,.so-line .k b),
html.phone .ev-panel:not(.ev-mirror),html.phone .ev-panel:not(.ev-mirror) .row :is(.t,small),html.phone .ev-panel:not(.ev-mirror) .foot,
html.phone :is(.bg-hud,.bg-hud .h,.bg-hud .opt b,.bg-meter .lab,.mg,.mg .msg,.mg .help,.mg table){font-size:17px}
html.phone .hud-tl .bar{width:auto}
html.phone .ui:has(.net-chat-in.show) .drv-heat{visibility:hidden}
html.phone .enc-line{position:relative;width:fit-content;max-width:100%;padding:5px 7px}
html.phone .enc-line>:first-child{white-space:normal}
html.phone .enc-line::after{content:"";position:absolute;inset:-26px 0 -6px}
html.phone .qt.show~.enc-line{margin-top:16px}
html.phone .qt.show~.enc-line::after{inset:-14px 0}
html.phone:has(.net-chat-in.show) :is(.hud-tl,.minimap){visibility:hidden}
html.phone .hud-coat{font-size:17px!important;white-space:normal!important}
html.phone .qt{margin-top:8px;padding-top:8px}
html.phone .qt :is(.qt-h,.qt-s,.qt-p){font-size:17px;line-height:1.25}
html.phone .qt .qt-h :is(span,.qt-x){color:var(--paper)!important}
html.phone .qt .qt-x{position:relative}
html.phone .qt .qt-x::after{content:"";position:absolute;inset:-18px -14px -22px -34px}
html.phone .qt .qt-w,html.phone .qt.show~.arr .qt-s{display:none}
html.touch .net-status{right:auto;left:50%;transform:translateX(-50%);bottom:auto;top:16px}
html.phone .net-chat{bottom:auto;top:calc(var(--chat-y,calc(100vh - 217px)) / .66);left:calc(var(--chat-x,105px) / .66)}
html.phone .hud-prompt{bottom:190px;max-width:max(320px,calc(100vw - 460px))}
html.phone .hud-bl,html.phone .drv-panel{left:250px}
html.phone .minimap-zoom{display:none}
html.phone .card{zoom:.8;max-height:118vh;overflow:auto;min-width:0}
html.phone :is(.map.card,.air-invite .card){zoom:1}
html.phone .title-menu{padding:8px 0 8px calc(16px + env(safe-area-inset-left));width:min(440px,58vw)}
html.phone .pf-chars{zoom:.72}
/* 56 px is 40 px on the glass after the .72 zoom */
html.phone .pf-acts{gap:0 22px}
html.phone .pf-chars :is(.pf-link,.pf-play,.net-title label){display:inline-flex;align-items:center;box-sizing:border-box;min-height:56px}
html.phone .pf-chars :is(.pf-link,.net-title label){font-size:16px!important}
html.phone .pf-chars .pf-side{flex:1 1 200px;flex-flow:row wrap;justify-content:flex-start;gap:0 22px}
html.phone .pf-chars .pf-side .pf-hotel{flex-direction:column;align-items:flex-start;justify-content:center;text-align:left}
html.phone .pf-side .pf-hotel small{margin-left:0}
html.phone .pf-chars .net-title{gap:0 22px}
html.phone .pf-chars .net-title input:is([type=checkbox],[type=radio]){width:20px!important;height:20px!important}
html.phone .pf-chars :is(.pf-card .sub,.pf-first,.pf-play){font-size:16px}
html.phone .pf-more::after{content:"";position:absolute;inset:-14px -13px}
html.phone .title-styles button{padding:12px 4px}
html.phone .title h1{font-size:24px}
html.phone .title p{margin:4px 0 10px;font-size:13px}
html.phone .title .fine .credits{display:none}
html.phone .title .fine a{display:block;padding:8px 4px}
html.phone .ph{top:calc(8px + env(safe-area-inset-top));bottom:calc(8px + env(safe-area-inset-bottom));transform:none;height:auto;max-height:none;right:calc(12px + env(safe-area-inset-right))} /* full size, was zoom .75 */
html.phone .ph .ph-top{padding-bottom:4px}
html.touch:has(.gm.show) .tc{visibility:hidden}
html.touch .gm{max-height:calc(100% - 16px);overflow-y:auto;touch-action:pan-y}
html.touch .pf-sw{gap:6px}
html.touch .pf-sw button:not(.rw){width:32px;height:32px}
html.touch :is(.pf-seg button,.pf-sw button.rw){display:inline-flex;align-items:center;min-height:36px;padding:0 11px;box-sizing:border-box}
/* tablets: the speed plates stand clear of the stick, and the line under the clock takes a finger */
html.touch:not(.phone) :is(.hud-bl,.drv-panel){left:220px}
html.touch:not(.phone):has(.tc[data-m=drive]) .hud-prompt{bottom:136px}
html.touch:not(.phone) .enc-line{position:relative}
html.touch:not(.phone) .enc-line::after{content:"";position:absolute;inset:-10px 0 -9px}
@media (max-width:900px){html.touch:not(.phone) .hud-bl{bottom:110px}}
html.touch:not(.phone) .tc[data-m=drive][data-drive-action=exit] .b.tc-e .t{font-size:14px}
html.touch:not(.phone) .net-chat{bottom:200px}
html.touch:not(.phone) .net-chat-in{left:27%;width:46%;top:56px;bottom:auto;z-index:5}
html.touch:not(.phone) .net-chat-in input{font-size:16px}
html.touch:not(.phone) .net-chat.open{left:27%;width:46%;top:106px;bottom:auto;max-height:36vh;z-index:5}
/* between the stick and the handbrake, above the horn: its answers are buttons too */
html.phone:has(.tc[data-m=drive]:not(.tc-passenger)) .so-line{left:calc(156px/.66);right:calc(170px/.66);width:fit-content;max-width:none;margin:0 auto;transform:none;box-sizing:border-box}
html.phone:has(.tc[data-m=drive][data-drive-action=context]:not(.tc-passenger)) .so-line{right:calc(204px/.66)}
html.phone:has(.tc[data-m=drive]:not(.tc-passenger)) .so-line .t{white-space:normal}
/* 667 and 568 px wide phones */
@media (max-width:720px){
html.phone .hud-bl{bottom:136px}
html.phone:has(.tc[data-m=gun]) .hud-bl,html.phone.tc-menu-open :is(.minimap,.drv-heat,.hud-bl){visibility:hidden}
html.phone:has(.tc[data-m=drive]) .ui .toast{-webkit-line-clamp:5;line-clamp:5}
html.phone .overlay.help h2{margin-left:62px}
html.phone .net-chat:not(.open) .ln:nth-last-child(n+4){display:none}
}
@media (max-width:620px){
html.phone.tc-menu-open .hud-tl{visibility:hidden}
html.phone .ui .toasts{width:190px}
html.phone:has(.clock-plate.on:not(.off)) .ui .toasts{width:236px}
html.phone .ui .toast{font-size:12px;line-height:1.25}
html.phone:has(.tc[data-m=drive]) .ui .toast{-webkit-line-clamp:4;line-clamp:4}
html.phone .net-chat:not(.open){width:380px}
html.phone:has(.tc[data-m=drive]) .net-chat:not(.open){width:236px}
html.phone .net-chat:not(.open) .ln:nth-last-child(n+3){display:none}
html.phone .drv-panel{left:215px;max-width:236px;box-sizing:border-box}
html.phone .drv-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html.phone .ph-sf .bar{gap:3px;padding:8px 6px}
html.phone .ph-sf .bar .sep{display:none}
html.phone .title-menu{width:94vw}
html.phone .pf-foot{padding:8px 10px;gap:5px}
html.phone .pf-foot .grow{display:none}
html.phone .pf-foot .btn{font-size:14px;padding:9px 8px 7px}
}
`;
