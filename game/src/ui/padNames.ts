import { PICK_ORDER } from "../gamepad/layout";

export type PadKind = "playstation" | "xbox";

export interface PadButtons {
  south: string;
  east: string;
  west: string;
  north: string;
  l1: string;
  r1: string;
  l2: string;
  r2: string;
  l3: string;
  r3: string;
  view: string;
  menu: string;
}

const NAMES: Record<PadKind, PadButtons> = {
  playstation: {
    south: "✕",
    east: "○",
    west: "□",
    north: "△",
    l1: "L1",
    r1: "R1",
    l2: "L2",
    r2: "R2",
    l3: "L3",
    r3: "R3",
    view: "Create",
    menu: "Options",
  },
  xbox: {
    south: "A",
    east: "B",
    west: "X",
    north: "Y",
    l1: "LB",
    r1: "RB",
    l2: "LT",
    r2: "RT",
    l3: "LS",
    r3: "RS",
    view: "View",
    menu: "Menu",
  },
};

export const padKind = (id: string): PadKind => (/xbox|xinput|microsoft|045e/i.test(id) ? "xbox" : "playstation");

/** What a key is called on the controller; must agree with `gamepad/layout.ts`. */
const keyNames = (n: PadButtons): Record<string, string> => ({
  E: n.west,
  Q: n.east,
  C: n.north,
  Space: n.south,
  SPACE: n.south,
  Esc: n.east,
  Shift: n.l3,
  Tab: n.l1,
  I: n.l1,
  R: n.r1,
  F: n.r2,
  G: n.l2,
  V: n.r3,
  Click: n.r2,
  LMB: n.r2,
  RMB: n.l2,
  M: n.view,
  H: n.menu,
  P: "D-pad ↑",
  Y: "D-pad ↓",
  J: "D-pad ←",
  K: "D-pad ←",
  T: "D-pad →",
  U: "D-pad →",
  B: "D-pad ↑",
  W: "stick ↑",
  S: "stick ↓",
  WASD: "Left stick",
  "W A S D": "Left stick",
  "A D": "stick ←→",
  "A/D": "stick ←→",
  "W S": "stick ↑↓",
  "S/W": "stick ↓↑",
  "W/S": `${n.r2} / ${n.l2}`,
});

const phrases = (n: PadButtons): [RegExp, string][] => [
  [
    /Drag · <kbd>\+<\/kbd><kbd>−<\/kbd> zoom · <kbd>M<\/kbd> close/g,
    `Stick moves · ${n.l2} ${n.r2} zoom · ${n.south} pick, again to go · ${n.west} teleport · D-pad: buttons · ${n.east} close`,
  ],
  [/W kick · A\/D steer · S brake/g, `${n.r2} kick · stick ←→ steer · ${n.l2} brake`],
  [/(?<=^|[ :(])W(?=: walk| (?:pole|push|walk|kick|pull|to ski|in rhythm)\b)/g, "stick ↑"],
  [/(?<=[ :(])S(?=: whoa| (?:plough|brake|whoa|let go|heels)\b)/g, "stick ↓"],
  [/(?<=let go of |Ease off the )W\b|(?<=Push off \()W(?=\))/g, "stick ↑"],
  [/<b>A<\/b> ?\/ ?<b>D<\/b>/g, "<b>stick ←→</b>"],
  [/\bA \/ D, A \/ D\b/g, "stick ←, stick →"],
  [/\bA \/ D\b/g, "stick ←→"],
  [/W, S, W, S/g, `${n.r2}, ${n.l2}, ${n.r2}, ${n.l2}`],
  [/(?<=\bstop |stop the vehicle )\(S\)/g, `(${n.l2})`],
  [/(?<=hold )S(?= in the air)/g, "stick ↓"],
  [/(?<=throttle is )W\b/g, n.r2],
  [/(?<=Brake is )S\b/g, n.l2],
  [/(?<=backflip! )\(S\)/g, "(stick ↓)"],
  [/<b>Esc<\/b>: flee/g, `<b>${n.menu}</b>: flee`],
  [/<b>← ↓ ↑ →<\/b> \(or <b>D F J K<\/b>\)/g, `<b>${n.west} ${n.south} ${n.north} ${n.east}</b> or the <b>D-pad</b>`],
  [/Leaderboard · Esc \/ E/g, `Leaderboard · ${n.menu}`],
  [/(?<=\bhold )I\b/gi, n.l1],
  [/H help · M map/g, `${n.menu} menu · ${n.view} map`],
  [/<b>S<\/b> reverse/g, `<b>${n.l2}</b> reverse`],
  [/(?<=stop the vehicle \()<b>S<\/b>/g, `<b>${n.l2}</b>`],
  [/<b>\d<\/b>(?:–<b>\d+<\/b>)? choose · <b>Esc<\/b>/g, `<b>${n.east}</b>`],
  [/(?:1–9 · 0|1–\d|1) · RMB \/ Q: tab( · ↑↓ \/ wheel: stack)?/g, `${n.north}: tab · ${n.south}: use`],
  [/Tap <b>W<\/b>\/<b>Space<\/b>/g, `Tap <b>${n.south}</b>`],
  [
    /WASD walk · mouse turn · V flip · Z zoom · 1–\d+ emote · F filter · Space snap/g,
    `Sticks walk and turn · ${n.north} flip · ${n.r1} zoom · D-pad ↓ emote · ${n.west} filter · ${n.south} snap`,
  ],
  [/Mouse \/ WASD aim/g, "Stick aims"],
  [/Mouse \/ <b>A D<\/b> aim/g, "<b>stick ←→</b> aim"],
  [/W\/S power/g, "stick ↑↓ power"],
  [/G\/right mouse aim · Q\/left mouse fire/g, `${n.l2} aim · ${n.r2} fire`],
  [/· Q\/left mouse fire/g, `· ${n.r2} fire`],
  [/R\/left mouse throw/g, `${n.r1} throw`],
  [/Space \/ F \/ <b>Click<\/b>/g, `<b>${n.south}</b>`],
  [/<b>Click<\/b> \/ <b>F<\/b> \/ <b>Space<\/b>/g, `<b>${n.south}</b>`],
  [/<b>Space<\/b> \/ click/g, `<b>${n.south}</b>`],
  [/<b>Space<\/b> \/ <b>F<\/b> \/ <b>Click<\/b>/g, `<b>${n.south}</b>`],
  [/(?<=on the kick · )<b>E<\/b>/g, `<b>${n.east}</b>`],
  [/<kbd>Space<\/kbd>(?=Climb)/g, `<kbd>${n.r2}</kbd>`],
  [/<kbd>Shift<\/kbd>(?=Sink)/g, `<kbd>${n.l2}</kbd>`],
  [/<kbd>E<\/kbd> or <kbd>Esc<\/kbd>/g, `<kbd>${n.east}</kbd>`],
  [/Enter answer · Backspace decline/g, "D-pad → answer · D-pad ← decline"],
  [/(?<=\bhold )T(?=$| to talk\b)/gi, "D-pad →"],
  [/(?<=[·;] )T(?=$| (?:un)?mutes\b)/g, "D-pad →"],
  [/Click: call screen/g, "Close the phone, then D-pad ↑: call screen"],
  [/Hold any key/g, "Hold any button"],
  [/\bShift\+C\b/g, `Slide, under ${n.l1}`],
  [/\bW\/Space\b/g, n.south],
];

const LETTER = "E|Q|C|R|F|G|V|M|P|J|Y|H";
const WORD = "WASD|Space|SPACE|Esc|RMB|LMB|A/D|W/S|S/W";
const PROSE_TOO = "Shift(?! over)|Tab";
const ALONE = /^(\s*)(Hold |Press )?(.+?)(\s*)$/su;
// a lone letter in running text is a key only where a key is named, never in "Plan C" or "Vitamin C"
const RUNNING = new RegExp(
  String.raw`(?<![\p{L}\p{N}_'’.&+-])(?:(${WORD})|(?<=^|[·:(,] ?|\b(?:[Hh]old|[Pp]ress|[Tt]ap|[Ww]ith|or) |/ )(?:${LETTER}|${PROSE_TOO})(?=$|[ :,.)]))(?![\p{L}\p{N}_'’&+-])`,
  "gu",
);

function named(text: string, keys: Record<string, string>): string | null {
  const m = ALONE.exec(text);
  if (!m) return null;
  const whole = keys[m[3]];
  const name = whole ?? (m[3].includes(" / ") ? combined(m[3], keys) : null);
  return name === null ? null : `${m[1]}${m[2] ?? ""}${name}${m[4]}`;
}

function combined(text: string, keys: Record<string, string>): string | null {
  const parts = text.split(" / ").map((k) => keys[k]);
  return parts.every(Boolean) ? parts.join(" / ") : null;
}

export class PadNames {
  private readonly keys: Record<string, string>;
  private readonly phrases: [RegExp, string][];

  constructor(readonly kind: PadKind) {
    this.keys = keyNames(NAMES[kind]);
    this.phrases = phrases(NAMES[kind]);
  }

  get buttons(): PadButtons {
    return NAMES[this.kind];
  }

  pick(i: number): string | undefined {
    const button = PICK_ORDER[i];
    return button && this.buttons[button];
  }

  relabel(text: string): string {
    // names written by a phrase are held back, or an Xbox "Y" or "B" would be read as a key again
    const done: string[] = [];
    let s = text;
    for (const [from, to] of this.phrases) s = s.replace(from, () => `\uE000${done.push(to) - 1}\uE001`);
    s = s.replace(/<[^>]*>|[^<]+/g, (part) => {
      if (part[0] === "<") return part;
      return named(part, this.keys) ?? part.replace(RUNNING, (key) => this.keys[key] ?? key);
    });
    return s.replace(/\uE000(\d+)\uE001/g, (_, i: string) => done[Number(i)]);
  }
}
