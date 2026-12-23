/** What a touch screen shows only while it is useful. `html.hud-quiet` switches the HUD part on for a mode. */
export const QUIET_MODES: ReadonlySet<string> = new Set([
  "drive",
  "foot",
  "ski",
  "seated",
  "lift",
  "gun",
  "mount",
  "husky",
  "sleigh",
  "conga",
  "crashed",
  "derby",
  "shotski",
  "game",
]);

const MOVING_FROM = 2.5;
const MOVING_UNTIL = 1;

/** Metres per second in; the gap between the two limits keeps buttons from blinking at walking pace. */
export const isMoving = (was: boolean, speed: number): boolean => Math.abs(speed) > (was ? MOVING_UNTIL : MOVING_FROM);

export const TASK_OPEN_MS = 6000;

export class TaskFold {
  private sig = "";
  private until = 0;

  read(task: string, now: number): void {
    const sig = task.replace(/\d+/g, "");
    if (sig === this.sig) return;
    this.sig = sig;
    if (sig) this.open(now);
  }

  isOpen(now: number): boolean {
    return now < this.until;
  }

  open(now: number): void {
    this.until = now + TASK_OPEN_MS;
  }
}

const S = String.raw;
const Z = 0.66;
const px = (n: number): string => `${(n / Z).toFixed(1)}px`;

/** Trouble that builds up stays in sight while the plate is folded. Never name [style] inside :has(): the browser then checks the whole HUD again at every style change on the page. */
const WARNING = ".hud-warns";
export function showWarning(bar: HTMLElement, on: boolean): void {
  if (bar.classList.contains("hud-warns") === on) return;
  bar.classList.toggle("hud-warns", on);
  bar.style.display = on ? "" : "none";
}

export const QUIET_CSS = S`
html.phone.hud-quiet .hud-tl{top:${px(8)};left:${px(116)}}
html.phone.hud-quiet:has(.minimap.hid) .hud-tl{left:${px(16)}}
html.phone:has(.ph.show) .hud-prompt,html.phone.hud-quiet:not(.drive-moving) .hud-bl{visibility:hidden}
html.phone .tc-stick{width:92px;height:92px;margin:-46px 0 0 -46px}
html.phone .tc-stick i{width:36px;height:36px;margin:-18px 0 0 -18px}
html.phone.hud-quiet .drv-heat{white-space:normal;box-sizing:border-box;max-width:188px}
html.phone.hud-quiet .drv-speed{font-size:${px(18)}}
html.phone.hud-quiet .hud-tr{top:${px(14)};right:${px(108)}}
html.phone.hud-quiet .hud-tr.idle{visibility:hidden;opacity:0}
html.phone.hud-quiet:not(.task-open) .hud-tl{display:flex;align-items:baseline;max-width:min(${px(188)},calc((100vw - 290px)/${Z}));white-space:nowrap}
html.phone.hud-quiet:not(.has-task) .hud-tl:not(:has(${WARNING})){visibility:hidden}
html.phone.hud-quiet:not(.task-open) .hud-tl::after{content:"";position:absolute;inset:-12px 0 -14px;pointer-events:auto}
html.phone.hud-quiet:not(.task-open) .hud-tl :is(.bar:not(.hud-heat,.hud-chill),.enc-line,.hud-coat,.hud-clock,.qt.show~.arr,.qt>:not(.qt-t,.qt-p)){display:none!important}
html.phone.hud-quiet:not(.task-open) .hud-tl:has(${WARNING}){flex-direction:column}
html.phone.hud-quiet:not(.task-open) .hud-tl .qt.show{display:flex;align-items:baseline;gap:8px;min-width:0;margin:0;padding:0;border:0}
html.phone.hud-quiet:not(.task-open) .hud-tl .qt :is(.qt-t,.qt-p){margin:0;line-height:1.25}
html.phone.hud-quiet:not(.task-open) .hud-tl .qt-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
`;
