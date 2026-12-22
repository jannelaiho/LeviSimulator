export const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

const SKI = '<path d="M5 21L18 3M10 21L21 6"/><path d="M3.5 18.5l3 1M8.5 18.5l3 1"/>';
const MIC = '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>';
const OFF = '<path d="M3.5 3.5l17 17"/>';

/** Pictures for the small buttons, whose names no longer fit on them; the name stays as the aria-label. */
export const BTN_ICON = {
  skisOn: svg(SKI),
  skisOff: svg(SKI + OFF),
  punch: svg(
    '<path d="M5 11V8.5a1.8 1.8 0 0 1 3.5 0V7a1.8 1.8 0 0 1 3.5 0v.5a1.8 1.8 0 0 1 3.5 0V9A1.8 1.8 0 0 1 19 9v5c0 4-2.7 6.5-6.5 6.5S5 18 5 14.5zM5 11.5h6.5a2 2 0 0 1 0 4H9.5"/>',
  ),
  kick: svg('<path d="M8 3v9.5l-3 3V20h15v-1.5c0-2-1.5-3-3.5-3.5L13 13.5V3zM5 17h15"/>'),
  guard: svg('<path d="M12 3l7.5 2.8v5.7c0 4.5-3 7.7-7.5 9.5-4.5-1.8-7.5-5-7.5-9.5V5.8z"/>'),
  aim: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>'),
  holster: svg('<path d="M3 5h15v4h-7.5l-1.5 4H5.5L7 9H3zM17.5 13v7M14.5 17l3 3 3-3"/>'),
  reload: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3v4.5H15"/>'),
  scope: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 8v5M8 10.5h5"/>'),
  breath: svg('<path d="M3 9h10.5a2.7 2.7 0 1 0-2.5-3.7M3 13h15a2.7 2.7 0 1 1-2.5 3.7M3 17h7"/>'),
  shoulder: svg('<path d="M4 8h15M15.5 4.5L19 8l-3.5 3.5M20 16H5M8.5 12.5L5 16l3.5 3.5"/>'),
  whoa: svg('<path d="M9 5v14M15 5v14"/>'),
  talk: svg(MIC),
  muted: svg(MIC + OFF),
  leave: svg('<path d="M13 4H5v16h8M10 12h11M17.5 8.5L21 12l-3.5 3.5"/>'),
};
export type BtnIcon = keyof typeof BTN_ICON;

export function setPicture(b: HTMLElement, icon: BtnIcon, name: string): void {
  if (b.ariaLabel === name) return;
  b.ariaLabel = name;
  b.innerHTML = `<span class="ic">${BTN_ICON[icon]}</span>`;
}
