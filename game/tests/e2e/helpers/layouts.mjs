// What French (AZERTY) and German (QWERTZ) keyboards type, by physical key, where it differs from an American one.
const digits = (typed) => Object.fromEntries([...typed].map((key, i) => [`Digit${(i + 1) % 10}`, key]));

export const LAYOUTS = {
  fr: {
    plain: {
      ...{ KeyQ: "a", KeyA: "q", KeyW: "z", KeyZ: "w", KeyM: ",", Semicolon: "m", Comma: ";", Period: ":", Slash: "!" },
      ...{ Minus: ")", BracketLeft: "Dead", BracketRight: "$", Quote: "ù", Backquote: "²", Backslash: "*", IntlBackslash: "<" },
      ...digits("&é\"'(-è_çà"),
    },
    shifted: {
      ...{ KeyM: "?", Comma: ".", Period: "/", Slash: "§", Minus: "°", BracketRight: "£", Quote: "%", Backslash: "µ", IntlBackslash: ">" },
      ...digits("1234567890"),
    },
  },
  de: {
    plain: {
      ...{ KeyY: "z", KeyZ: "y", Semicolon: "ö", Quote: "ä", BracketLeft: "ü", BracketRight: "+", Minus: "ß" },
      ...{ Equal: "Dead", Slash: "-", Backslash: "#", IntlBackslash: "<", Backquote: "Dead" },
    },
    shifted: {
      ...{ Comma: ";", Period: ":", Slash: "_", Backquote: "°", Minus: "?", BracketRight: "*", Backslash: "'", IntlBackslash: ">" },
      ...digits('!"§$%&/()='),
    },
  },
};

/** The `key` that a press of the physical key `code` carries on that layout, or null where an American keyboard says the same. */
export function typedOn(layout, code, shift = false) {
  const { plain, shifted } = LAYOUTS[layout];
  if (shift && shifted[code] !== undefined) return shifted[code];
  const key = plain[code] ?? (/^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : undefined);
  if (key === undefined) return null;
  if (shift && /^\p{Ll}$/u.test(key)) return key.toUpperCase();
  return plain[code] === undefined ? null : key;
}
