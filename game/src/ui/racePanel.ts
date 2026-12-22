import { TOUCH } from "./device";

const CSS = `
.ev-race{position:absolute;top:64px;left:50%;transform:translateX(-50%);padding:10px 18px;text-align:center;font-size:14px;pointer-events:none;min-width:320px;max-width:560px}
html.phone .ev-race{left:calc(env(safe-area-inset-left) + 312px);top:calc(env(safe-area-inset-top) + 8px);transform:none;padding:5px 10px 6px;font-size:12px;line-height:1.3;box-sizing:border-box;
  min-width:140px;width:max-content;max-width:calc(100vw - env(safe-area-inset-left) - env(safe-area-inset-right) - 525px)}
html.phone .ev-race>div:first-child{font-size:16px!important;padding:1px 0 2px}
html.touch .ui .toasts{top:max(84px,calc(var(--race-b,0px) + 6px))}
html.phone .ui .toasts{top:max(calc(64px + env(safe-area-inset-top)),calc(var(--race-b,0px) + 6px))}
html.phone .ui.racing .toasts{width:min(480px,56vw)}
@media (max-width:759px){
html.phone .ev-race{left:calc(env(safe-area-inset-left) + 208px);top:calc(env(safe-area-inset-top) + 104px);max-width:calc(100vw - env(safe-area-inset-left) - env(safe-area-inset-right) - 288px)}
html.phone .ui.racing .toasts{width:auto;left:calc(env(safe-area-inset-left) + 208px);right:calc(env(safe-area-inset-right) + 80px)}}
`;

/** The score panel of a race or match. On a touch screen the toasts move below it, through --race-b. */
export function racePanel(parent: HTMLElement, cls = ""): HTMLDivElement {
  if (!document.getElementById("race-panel-css")) {
    const st = document.createElement("style");
    st.id = "race-panel-css";
    st.textContent = CSS;
    document.head.append(st);
  }
  const e = document.createElement("div");
  e.className = `panel ev-race ${cls}`.trim();
  e.style.display = "none";
  parent.append(e);
  if (TOUCH)
    new ResizeObserver(() => {
      let bottom = 0;
      for (const p of parent.querySelectorAll(".ev-race")) bottom = Math.max(bottom, p.getBoundingClientRect().bottom);
      parent.style.setProperty("--race-b", `${Math.round(bottom)}px`);
      parent.classList.toggle("racing", bottom > 0);
    }).observe(e);
  return e;
}
