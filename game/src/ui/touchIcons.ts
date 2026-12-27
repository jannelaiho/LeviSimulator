export const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

const SKI = '<path d="M5 21L17 5.2c.8-1 2-1.2 3.2-.4M19 21L7 5.2C6.2 4.2 5 4 3.8 4.8"/>';
const SMALL_SKI = `<g transform="translate(-1.5 -2) scale(.8)">${SKI}</g>`;
const PUNCH =
  '<path d="M5 11V8.5a1.8 1.8 0 0 1 3.5 0V7a1.8 1.8 0 0 1 3.5 0v.5a1.8 1.8 0 0 1 3.5 0V9A1.8 1.8 0 0 1 19 9v5c0 4-2.7 6.5-6.5 6.5S5 18 5 14.5zM5 11.5h6.5a2 2 0 0 1 0 4H9.5"/>';
const MIC = '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>';
const OFF = '<path d="M3.5 3.5l17 17"/>';

/** Pictures for the small buttons, whose names no longer fit on them; the name stays as the aria-label. */
export const BTN_ICON = {
  skisOn: svg(`${SMALL_SKI}<path d="M19.5 22v-7.5M16.5 17.5l3-3 3 3"/>`),
  skisOff: svg(`${SMALL_SKI}<path d="M19.5 14v7.5M16.5 18.5l3 3 3-3"/>`),
  stow: svg(
    '<path d="M15.5 9L19 1.8M19 10.5L22.5 3.5"/><rect x="3" y="8" width="14.5" height="14" rx="4"/><path d="M7 8V6.5a3.2 3.2 0 0 1 6.4 0V8M6.5 15H14v3.5H6.5z"/>',
  ),
  putDown: svg('<path d="M12 3v13M6.5 10.5L12 16l5.5-5.5M4 21h16"/>'),
  getUp: svg('<path d="M12 16V4M6.5 9.5L12 4l5.5 5.5M4 21h16"/>'),
  punch: svg(PUNCH),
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

export const ICON = {
  door: svg('<path d="M6 21V3h12v18M3 21h18M14.5 12h.5"/>'),
  out: svg('<path d="M13 4H5v16h8M10 12h11M17 8l4 4-4 4"/>'),
  car: svg('<path d="M3 16v-4l2.2-5h13.6L21 12v4zM3 12h18"/><circle cx="7" cy="16.5" r="1.8"/><circle cx="17" cy="16.5" r="1.8"/>'),
  lift: svg('<path d="M2 4l20 3M12 5.6V11M7 11h10v4H7zM8.5 15v4M15.5 15v4"/>'),
  talk: svg('<path d="M4 5h16v11H9.5L5 20v-4H4z"/>'),
  buy: svg('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.6a4.2 4.2 0 1 0 0 6.8M7 11h6.5M7 13.5h6.5"/>'),
  seat: svg('<path d="M7 3v18M7 13h10v8"/>'),
  bag: svg('<path d="M9.5 5V3h5v2"/><rect x="5" y="5" width="14" height="16" rx="4"/><path d="M8.5 13.5h7V18h-7zM5 11h14"/>'),
  hand: svg(
    '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8.5c0 3.8-2.4 6.5-5.8 6.5-2.4 0-3.8-1.2-5-3.2L4.3 14a1.5 1.5 0 0 1 2.6-1.5z"/>',
  ),
  drink: svg('<path d="M6 3h12l-1.6 17.5H7.6zM6.5 8.5h11"/>'),
  food: svg('<path d="M4.5 14.5a3.5 3.5 0 0 0 5 5L19.5 9.5a3.5 3.5 0 0 0-5-5zM9.5 13.5l1.5 1.5M12.5 10.5l1.5 1.5M15.5 7.5l1.5 1.5"/>'),
  smoke: svg('<path d="M2.5 15h15v3h-15zM20 15v3M19.5 12c0-2-2-2-2-4s2-2 2-4"/>'),
  ski: svg(SKI),
  board: svg('<path d="M8 3l3-1 5 2-1 17-6 1-3-3 1-14z"/><path d="M8.5 9h5M8.5 14h5"/>'),
  gun: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  weapon: svg('<path d="M4.5 19.5l9.5-9.5M14 10l4.5-6.5 2 2L14 10M3 21l2-2"/>'),
  phone: svg('<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>'),
  smile: svg('<circle cx="12" cy="12" r="9"/><path d="M8 14c1 2 2.4 3 4 3s3-1 4-3M9 9.5h.01M15 9.5h.01"/>'),
  fish: svg('<path d="M14 2v12a4.5 4.5 0 1 1-9 0V12M14 2l3 2.5"/>'),
  game: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  down: svg('<path d="M12 3v13M6.5 10.5L12 16l5.5-5.5M4 21h16"/>'),
  sled: svg('<path d="M3 15h14a4 4 0 0 0 4-4M6.5 15v3M14 15v3M2.5 18h16.5"/>'),
  ball: svg('<circle cx="12" cy="13" r="7"/><path d="M8 11c1-1.5 2.5-2 4-2"/>'),
  horn: svg('<path d="M3 10v4h3l7 4.5v-13L6 10zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>'),
  tap: svg(
    '<path d="M9.5 21.5l-3.8-5a1.5 1.5 0 0 1 2.4-1.8l1.4 1.8V9a1.5 1.5 0 0 1 3 0v4.5l4.4.9a2 2 0 0 1 1.6 2.3l-.8 4.8"/><path d="M6.5 8a4.5 4.5 0 0 1 9 0"/>',
  ),
  eye: svg('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  rest: svg('<path d="M3 5v15M3 16h18v4M21 16v-3.5a3 3 0 0 0-3-3h-7.5V16"/><circle cx="6.8" cy="12.5" r="1.8"/>'),
  punch: svg(PUNCH),
  up: svg('<path d="M12 16V4M6.5 9.5L12 4l5.5 5.5M4 21h16"/>'),
  camera: svg('<path d="M3 7.5h4L8.8 5h6.4L17 7.5h4V19H3z"/><circle cx="12" cy="13" r="3.4"/>'),
  heli: svg('<path d="M4 4h15M11.5 4v4M2 10.5h6M2 8.5v4M8 8h5.5c4 0 7 2.6 7 6.5H12c-2.5 0-4-1.5-4-4zM9 19h11M12 14.5V19M17 14.5V19"/>'),
  fire: svg('<path d="M12 21a6.5 6.5 0 0 1-6.5-6.5c0-3 2-4.5 3-7 1.5 1 2 2 2 3.500C13 9 13.5 6 12.5 3c3.5 2 6 6.5 6 11.500A6.5 6.5 0 0 1 12 21z"/>'),
  music: svg('<path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  flag: svg('<path d="M6 21V3M6 4h13l-3 4.5 3 4.500H6"/>'),
  deer: svg('<path d="M9.5 12.5C6 11.5 4.5 8 5 3M5.3 8L2.5 6M14.5 12.5C18 11.5 19.5 8 19 3M18.7 8l2.8-2M9 12.5h6L14 20.5h-4zM9 13.5l-3 1M15 13.5l3 1"/>'),
  bath: svg('<path d="M3 13h18l-1.5 7.500h-15zM8 3c-1.5 2 1.5 4 0 6.500M12 3c-1.5 2 1.5 4 0 6.500M16 3c-1.5 2 1.5 4 0 6.5"/>'),
  mic: svg('<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>'),
};
export type IconName = keyof typeof ICON;
const E_ICONS: [RegExp, IconName][] = [
  // These go by the verb alone: the name that follows may be any villager's or player's ("ski instructor").
  [/^join (the |.*'s (snowmobile |kick-sled |car )?)race\b/, "flag"],
  [/^(talk|ask|join(?! the conga\b))\b/, "talk"],
  [/^call\b(?! it a night\b)|^answer the ringing\b/, "phone"],
  [/^(pickpocket|rob)\b|^go through\b.*\bpockets$/, "hand"],
  [/^give (something )?to\b/, "hand"],
  [/^clink glasses with\b/, "drink"],
  [/^ride along\b/, "car"],
  [/^(read|check the|watch(?! the sky))\b/, "eye"],
  [/\b(guest book|notice board)\b/, "eye"],
  [/^get out\b(?! to\b)/, "out"],
  [/^get up$/, "up"],
  [/^(enter|go|head out|walk in|knock|leave|exit)\b/, "door"],
  [/\b(photo|selfie)\b/, "camera"],
  [/^(buy|rent|order|pay|sell|book|hire)\b|\b(atm|vending machine)\b/, "buy"],
  [/\b(jump off|let go|get off|stand up|bail out|step down)\b/, "down"],
  [/\bhelicopter\b/, "heli"],
  [/\bhot tub\b/, "bath"],
  [/^(register|sign up)\b|\b(time trial|slalom)\b|^race\b/, "flag"],
  [/^(sit|take a seat)\b/, "seat"],
  [/\b(conga|busking|clap|sing|karaoke)\b/, "music"],
  [/^(put|get) .*\bskis? on\b/, "ski"],
  [/\bcigarette\b|^light up\b/, "smoke"],
  [/\b(coffee|juice|cocoa)\b/, "drink"],
  [/\b(sparkler|rocket|firecracker|torch|on the fire)\b/, "fire"],
  [/\b(toboggan|snow tube)\b/, "sled"],
  [/^roll\b/, "ball"],
  [/^(pat|take|pick up|grab|collect|carry|give|hand|put|return|feed|keep|calm|load|open|catch|fit|pull|swap)\b/, "hand"],
  [/\bride\b.*\breindeer\b/, "deer"],
  [/\b(bus|coach)\b/, "car"],
  [/\b(get in|get out|drive|hop in|steal|snowmobile|ride along|taxi|take the wheel|bonnet|brush)\b/, "car"],
  [/\b(ride|lift|gondola|chairlift|board)\b/, "lift"],
  [/\b(enter|go in|go inside|walk in|knock|leave|exit|go out|head out|door)\b/, "door"],
  [/\b(order|buy|rent|pay|book|sell|tip|hire)\b/, "buy"],
  [/\b(talk|chat|ask|greet|say|join)\b/, "talk"],
  [/\b(sit|seat|bench|stool|sauna)\b/, "seat"],
  [/\b(drill|fish|jig|pilkki|hole)\b/, "fish"],
  [/\b(dart|darts|play|game|bet|race|wrestle|mölkky)\b/, "game"],
  [/\b(drink|sip|kippis|shot|beer)\b/, "drink"],
  [/\b(ski|skis)\b/, "ski"],
  [/\b(pick up|take|grab|scoop|collect|carry|pat|pet|stroke|scratch|hug|feed|shake)\b/, "hand"],
  [/\b(snowball|snowman|snow angel|pack)\b/, "ball"],
  [/\b(lie down|lie|nap|sleep|rest|watch the sky)\b/, "rest"],
  [/\b(look|read|watch|check|admire|peek|inspect|view)\b/, "eye"],
  [/\b(phone|mute|unmute|speak)\b/, "mic"],
];
export function iconFor(label: string): IconName {
  const l = label.toLowerCase();
  for (const [re, n] of E_ICONS) if (re.test(l)) return n;
  return "tap";
}

export function handsIcon(held: IconName, verb: string, label: string): IconName {
  if (!label) return verb === "Punch" ? "punch" : "bag";
  return held === "hand" ? iconFor(label) : held;
}
