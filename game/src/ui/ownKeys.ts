const WORDS = "WASD|SPACE|Space|Shift|Tab";
const KEY = `(?:${WORDS}|[A-Z])`;
const BEFORE = String.raw`(?<![\p{L}\p{N}_'’.&+-])`;
const AFTER = String.raw`(?![\p{L}\p{N}_'’&-])`;
const NAMED = String.raw`\b(?:[Hh]old|[Pp]ress|[Tt]ap|[Hh]it|let go of|Ease off the|throttle is|Brake is) `;

/** A piece of text that is nothing but keys, such as a key cap: "E", "Hold E", "A / D", "W A S D". */
const ONLY_KEYS = new RegExp(String.raw`^\s*(?:Hold |Press )?(?:Esc ?/ ?)?${KEY}(?: ?[/·+] ?${KEY}| ${KEY})*\s*$`, "u");
const ONE_KEY = new RegExp(`${BEFORE}${KEY}${AFTER}|(?<=\\+)[A-Z]${AFTER}`, "gu");

// a lone letter in running text is a key only where a key is named, never in "Plan C" or "I can't"
const RUNNING = [
  `${BEFORE}(?:WASD|SPACE|Space)${AFTER}`,
  `${BEFORE}Shift\\+[A-Z]${AFTER}`,
  `${BEFORE}[A-Z](?: ?/ ?(?:[A-Z]|Space))+${AFTER}`,
  `(?<=${NAMED})(?:[A-Z]|Shift|Tab)${AFTER}(?! ?[A-Z])`,
  String.raw`(?<=^|[·:(,;/] ?|\b(?:with|or|then|of) )(?:[B-HJ-Z]|Shift(?! over)|Tab)(?=$|[ :,)/;…]|\.(?![\p{L}\p{N}]))(?! [A-Z])`,
  `(?<=[.!?] )[B-HJ-Z](?=:| [a-z])`,
  String.raw`(?<= )[B-HJ-Z] and [B-HJ-Z](?= do\b)`,
].map((r) => new RegExp(r, "gu"));

/** Writes the player's own keys into a text that names the game's. `name` answers for "E", "Space", "Shift" and "Tab". */
export function relabelOwn(text: string, name: (key: string) => string): string {
  const one = (key: string): string => {
    if (key !== "WASD") return key === "SPACE" ? name("Space").toUpperCase() : name(key);
    const four = [...key].map(name);
    return four.join(four.every((k) => k.length === 1) ? "" : " ");
  };
  // each written name is held back, or a key moved to where another was would be read again
  const done: string[] = [];
  const write = (keys: string): string => keys.replace(ONE_KEY, (key) => `\uE000${done.push(one(key)) - 1}\uE001`);
  const out = text.replace(/<[^>]*>|[^<]+/g, (part) => {
    if (part[0] === "<") return part;
    if (ONLY_KEYS.test(part)) return write(part);
    return RUNNING.reduce((s, r) => s.replace(r, write), part);
  });
  return out.replace(/\uE000(\d+)\uE001/g, (_, i: string) => done[Number(i)]);
}
