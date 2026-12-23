const GAP = 12;
const MIN_W = 320;

export interface PromptRoom {
  /** the widest the line may ever be */
  most: number;
  /** the height of the window */
  height: number;
  /** the middle of the prompt line */
  centre: number;
  /** its distance from the bottom edge when nothing is in the way */
  bottom: number;
  /** right edge of the chat lines, 0 without any */
  chat: number;
  /** the box of the item in hand, null when it is not shown */
  slot: { left: number; top: number } | null;
}

/** The width that keeps a line centred at `centre` left of a plate, or `want` when nothing is there. */
export function widthBeside(want: number, centre: number, plateLeft: number): number {
  return Math.round(Math.min(want, Math.max(MIN_W, 2 * (plateLeft - GAP - centre))));
}

/** How wide the prompt line may be and how high it sits, so that it never runs under the item box: it wraps beside the box, or goes above it where that is too narrow to read. */
const TOAST_LEAST = 200;
const TOAST_EDGE = 12;

/** On a phone, messages share the top with a game's panel: beside it where a line still fits, else below it. */
export function toastSpot(panel: { right: number; bottom: number } | null, screen: number): { width: string; top: string } {
  if (!panel) return { width: "", top: "" };
  const free = Math.round(screen - panel.right - TOAST_EDGE - 8);
  if (free >= Math.min(380, screen * 0.42)) return { width: "", top: "" };
  return free >= TOAST_LEAST ? { width: `${free}px`, top: "" } : { width: "", top: `${Math.round(panel.bottom + 6)}px` };
}

export function promptSpot(r: PromptRoom): { width: number; bottom: number } {
  let width = Math.max(MIN_W, r.most);
  if (r.chat) width = Math.min(width, Math.max(MIN_W, 2 * (r.centre - r.chat - GAP)));
  if (!r.slot) return { width: Math.round(width), bottom: r.bottom };
  const above = r.height - r.slot.top + 6;
  if (r.bottom >= above) return { width: Math.round(width), bottom: r.bottom };
  const beside = 2 * (r.slot.left - GAP - r.centre);
  if (beside >= MIN_W) return { width: Math.round(Math.min(width, beside)), bottom: r.bottom };
  return { width: Math.round(width), bottom: Math.round(above) };
}
