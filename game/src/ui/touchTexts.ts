import { TOUCH } from "./device";

const NAME: Record<string, string> = { E: "action button", Q: "Hands button", C: "Skis button" };

const KEY = "[A-Z]|Space|SPACE|Shift|Esc|Enter|Tab|WASD";
export const KEYCAP = new RegExp(`^(?:Hold |Press )?(?:${KEY})$`);
const CAP = new RegExp(String.raw`<(b|kbd)>((?:Hold |Press )?(?:${KEY}))</\1>(?:<i class="kc-sep">:</i>)?`, "g");
const HAS_KEY = new RegExp(String.raw`(?<![\p{L}\p{N}_'’.&°-])(?:${KEY}|LMB|RMB|[Cc]lick|[Mm]ouse|WASD|↑/↓|[←→] ?/ ?[←→])(?![\p{L}\p{N}_'’&]|-\p{L})`, "u");
const NOT_IN_WORD = String.raw`(?<![\p{L}\p{N}_'’.&°-])`;
const END = String.raw`(?![\p{L}\p{N}_'’&]|-\p{L})`;
const word = (re: string, flags = "g"): RegExp => new RegExp(NOT_IN_WORD + re + END, `${flags}u`);

const PHRASES: [RegExp, string][] = [
  [/Space \/ F \/ <b>Click<\/b> on the pulse/g, "PULL on the pulse"],
  [/Mouse \/ WASD aim · <b>Click<\/b> \/ F \/ Space throw/g, "Drag to aim · THROW"],
  [/Tap W\/Space on the beat to jig/g, "Tap JIG on the beat"],
  [/Mouse \/ <b>A D<\/b> aim · <b>W S<\/b> power · Space \/ click throw/g, "Drag to aim · Power + and − · THROW"],
  [/<b>1<\/b>(?:–<b>\d+<\/b>)? choose/g, "Tap one to choose"],
  [/Press (<b>[^<]*<\/b>) \(or <b>D F J K<\/b>\)/g, "Tap $1"],
  [/(?: · )?Esc(?::| \/ E)? (?:never mind|give up|quit|get up|stand up|flee the stage|to close)/g, ""],
  [/(Snow tube|Toboggan): E sit/g, "$1 · E sit"],
  [/E\/WASD/g, "E"],
  [/hold Q throw/g, "hold Q: throw"],
  [/\bE somewhere/g, "Tap E somewhere"],
  [/Thumb throttle is W\. Brake is S\./g, "GAS is the throttle. BRAKE is the brake."],
  [/W kick, Shift run/g, "stick forward: kick, all the way: run"],
  [/\bM: map,/g, "Map:"],
  [/then hold S backflip · W frontflip · A\/D spin/g, "then stick back: backflip · forward: frontflip · sideways: spin"],
  [/\bthen E(?=$| near)/g, "then tap E"],
  [/ ?\((?:E|M|P)\)/g, ""],
  [/Shift\+LMB: throw/g, "THROW: throw"],
  [/\bLMB: throw/g, "THROW: throw"],
  [/with LMB\b/g, "with the HIT button"],
  [/\bHit back with F\b/g, "Hit back with the Hands button"],
  [/\bLMB\b/g, "HIT"],
  [/\bRMB aim\b/g, "AIM to aim"],
  [/\bRMB\b/g, "AIM"],
  [/G\/right mouse aim · Q\/left mouse fire/g, "AIM · FIRE"],
  [/R scoop · hold R big ball · R\/left mouse throw/g, "The action button on open snow: scoop · THROW: throw"],
  [/Scoop with R, throw with R/g, "Scoop with the action button, throw with the THROW button"],
  [/F punch \(hold: haymaker\) · G shove\/guard · V kick/g, "PUNCH (hold: haymaker) · GUARD · KICK"],
  [/\bHold I to\b/g, "In the menu, open Gear and emotes to"],
  [/\bHold I: draw/g, "Gear and emotes in the menu: draw"],
  [/\(hold I\)/g, "(Gear and emotes in the menu)"],
  [/\bShift\+C\b/g, "Butt-slide, under Gear and emotes in the menu"],
  [/\bHold Y: emotes/g, "Gear and emotes in the menu"],
  [/\(hold Y\)/g, "(Gear and emotes in the menu)"],
  [/Hold T to talk \(touch: the TALK pill\) · chat stays on Enter/g, "Hold TALK to talk · chat is in the menu"],
  [/\bHold T to talk/g, "Hold TALK to talk"],
  [/\bT mutes/g, "MUTE mutes"],
  [/Press (?:T|Enter) to chat/g, "Chat is in the menu"],
  [/Enter to chat, Esc to cancel/g, "chat is in the menu"],
  [/\bEnter to chat/g, "chat is in the menu"],
  [/\bM(?=:| [→·])/g, "Map"],
  [/\bClick\b(?!\.)/g, "Tap"],
  [/\bclick\b/g, "tap"],
  [/W = "Hyvä poro!"( ?\([^)]*\)), S = brake|W = "Hyvä poro!"( ?\([^)]*\)) · S = brake/g, '"Hyvä poro!" button$1$2 · WHOA = brake'],
  [/\bEase off the W\b/g, "Ease off the button"],
  [/W, S, W, S/g, "Gas, Brake, Gas, Brake"],
  [/(vehicle|stop) \(S\)/g, "$1 (Brake)"],
  [/Stuck! S reverse/g, "Stuck! Hold Brake to reverse"],
  [/W kick · A\/D steer · S brake/g, "GAS: kick · the stick steers · BRAKE"],
  [/W\/S throttle · A\/D steer/g, "GAS and BRAKE · the stick steers"],
  [/W\/S power/g, "Power + and −"],
  [/tap W\/Space to jig, hold to reel/g, "tap JIG, hold it to reel"],
  [/S\/W flip, A\/D spin/g, "stick back / forward: flip, left / right: spin"],
  [/\blet go of W\b/g, "let go of the stick"],
  [/· Shift gallop/g, "· GALLOP"],
  [/C camera · Space snap/g, "Camera · the round button snaps"],
];

const STICK: [RegExp, string][] = [
  [word("([Hh])old W"), "$1old the stick forward"],
  [word("([Hh])old S"), "$1old the stick back"],
  [word("([Hh])old A ?/ ?D"), "$1old the stick left or right"],
  [word("Tap W"), "Nudge the stick forward"],
];
const STICK_AT: Record<string, string> = { W: "stick forward", S: "stick back", "A/D": "stick left / right", "A / D": "stick left / right" };

const VERB: Record<string, string> = { press: "tap", pressing: "tapping", tap: "tap", hold: "hold" };
const PRESSED = word("(press|pressing|tap|hold) (E|Q|C|Space)", "gi");
const TO_DO = word("([EQC])(?=(?: again)? to )");
const AFTER_A_NAME = String.raw`(?<!\p{Lu}\p{L}+ )`;
const NAMED = word(String.raw`(${AFTER_A_NAME}[EQCWS](?!\.\d)|A ?/ ?D|Space|SPACE)(?=( [\p{Ll}-]+)?)`);
const JOINS = /^ (?:at|on|near|next|behind|right|when|again|in|of|for|and|or|to|starts|still|button)$/;
const STARTS = /(?:^|[.!?"“]|[.!?>"“] |· |\) |>)$/;

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const namesKey = (text: string): boolean => HAS_KEY.test(text);

/** Puts what a touch screen shows in place of the keyboard keys a text names. `jump` is the jump button's label now. */
export function touchText(text: string, jump = "Jump"): string {
  let t = text.replace(CAP, "$2");
  if (!namesKey(t)) return text;
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  for (const [re, to] of STICK) t = t.replace(re, to);
  const button = (k: string): string => NAME[k.toUpperCase()] ?? `${jump.toUpperCase()} button`;
  const cased = (s: string, i: number, all: string): string => (STARTS.test(all.slice(0, i)) ? upper(s) : s);
  t = t.replace(PRESSED, (_m, v: string, k: string, i: number, all: string) => cased(`${VERB[v.toLowerCase()]} the ${button(k)}`, i, all));
  t = t.replace(TO_DO, (_m, k: string, i: number, all: string) => cased(`tap the ${button(k)}`, i, all));
  return t.replace(NAMED, (_m, k: string, next: string | undefined, i: number, all: string) => {
    const colon = next && !JOINS.test(next) ? ":" : "";
    const before = all.slice(0, i);
    const label = STICK_AT[k] ?? button(k);
    const bare = !!STICK_AT[k] || STARTS.test(before) || /[(:] ?$/.test(before);
    return (bare ? cased(label, i, all) : `the ${label}`) + colon;
  });
}

export const onTouch = (text: string): string => (TOUCH ? touchText(text) : text);
