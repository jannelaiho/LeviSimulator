function keycaps(k: string): string {
  return k.replace(/\b([A-Z]|[1-8]–[1-8]|Space|Shift|Esc|Backspace|Tab|Enter)\b/g, "<kbd>$1</kbd>");
}

// Contextual help is explained by the prompt when it applies. Don't add contextual rows.
const RULES: [string, string, string][] = [
  ["E", "The world", "Talk, sit, open, ride, get off. Hold to grab, dig or pick up."],
  ["Q", "Your hand", "Use what you hold. Empty hands punch. Hold to throw it."],
  ["C", "Your skis", "On and off. Hold to stash them. Shift+C to butt-slide."],
];
const KEYS: [string, string][] = [
  ["W A S D", "Move, Shift to run"],
  ["Space", "Jump, hold for higher"],
  ["Tab", "Hold for your stuff and emotes"],
  ["1–8", "Use a slot"],
  ["R", "Snowball, or reload a gun"],
  ["F / G / V", "Punch, shove, kick"],
  ["P / M", "Phone and map"],
  ["Enter", "Chat"],
  ["T", "Hold to talk"],
  ["U / K", "Join or skip other players"],
  ["L", "Hold to call everyone to you"],
  ["J", "Today's list"],
  ["N", "Sound on or off"],
  ["Esc", "Close what is open, or the menu"],
  ["Backspace ×2", "Quit the tracked quest"],
];
const TOUCHES: [string, string][] = [
  ["Left thumb", "Move · push to the rim to run"],
  ["Right thumb", "Drag to look around"],
  ["Jump", "Jump (Pole / Kick / Brake when that is what it does)"],
  ["Action button", 'Says what it does right now · "hold:" for the second action · a red ring = hold to confirm'],
  ["Hands", "Tap: use what you hold · start dragging at once: items and emotes"],
  ["Labels in the world", "Tap one to use that thing"],
  ["Car / snowmobile", "Stick steers · Gas and Brake pedals (hold Brake to reverse)"],
  ["Gun", "Aim toggles · Fire shoots, drag from it to aim · Reload, scope, hold breath · Holster puts it away"],
  ["Menu", "Map, chat, settings, back to the title · the phone has its own button"],
];

const card = (body: string, foot: string, close: string): string =>
  `<div class="card"><h2>How to Lapland</h2>${body}<div class="menu-foot"><span>${foot}</span><span>${close}</span></div></div>`;

export function helpCard(touch: boolean): string {
  if (touch) return card(`<ul class="help-keys">${TOUCHES.map(([k, v]) => `<li><b>${k}</b><span>${v}</span></li>`).join("")}</ul>`, "", "Tap to close");
  return card(
    `<div class="help-rules">${RULES.map(([k, t, d]) => `<div class="help-rule"><kbd>${k}</kbd><b>${t}</b><span>${d}</span></div>`).join("")}</div>
     <ul class="help-keys">${KEYS.map(([k, v]) => `<li><span class="k">${keycaps(k)}</span><span>${v}</span></li>`).join("")}</ul>`,
    "The prompt at the bottom always says what E and Q do right now.",
    "H or Esc closes",
  );
}
