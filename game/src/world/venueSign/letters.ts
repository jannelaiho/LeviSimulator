/** Letters drawn as strokes on a cap height of 100, so that a neon tube, a gouge and a cut plate share one hand and look alike on every device. */
const GLYPHS: Record<string, [width: number, path: string]> = {
  A: [72, "M0 100L36 0L72 100M13 64H59"],
  B: [58, "M32 48H0M32 0A24 24 0 0 1 32 48A26 26 0 0 1 32 100H0V0H32"],
  C: [64, "M64 22C58 6 48 0 35 0C12 0 0 20 0 50S12 100 35 100C48 100 58 94 64 78"],
  D: [64, "M0 0V100H24C50 100 64 82 64 50S50 0 24 0Z"],
  E: [50, "M50 0H0V100H50M0 48H44"],
  F: [48, "M48 0H0V100M0 50H42"],
  G: [68, "M66 22C60 6 48 0 36 0C12 0 0 20 0 50S12 100 36 100C52 100 68 92 68 72V54H40"],
  H: [62, "M0 0V100M62 0V100M0 49H62"],
  I: [0, "M0 0V100"],
  J: [40, "M40 0V70C40 90 32 100 19 100C8 100 2 94 0 82"],
  K: [60, "M0 0V100M58 0L0 60M20 40L60 100"],
  L: [46, "M0 0V100H46"],
  M: [78, "M0 100V0L39 62L78 0V100"],
  N: [64, "M0 100V0L64 100V0"],
  O: [74, "M37 0C12 0 0 20 0 50S12 100 37 100S74 80 74 50S62 0 37 0Z"],
  P: [56, "M0 100V0H30A27 27 0 0 1 30 54H0"],
  Q: [76, "M37 0C12 0 0 20 0 50S12 100 37 100S74 80 74 50S62 0 37 0ZM48 74L76 104"],
  R: [60, "M0 100V0H30A27 27 0 0 1 30 54H0M28 54L60 100"],
  S: [58, "M55 18C51 6 42 0 29 0C13 0 3 10 3 25C3 42 16 46 30 50C46 54 58 59 58 75C58 91 46 100 29 100C13 100 4 93 0 80"],
  T: [60, "M0 0H60M30 0V100"],
  U: [62, "M0 0V64C0 88 11 100 31 100S62 88 62 64V0"],
  V: [68, "M0 0L34 100L68 0"],
  W: [100, "M0 0L24 100L50 14L76 100L100 0"],
  X: [64, "M0 0L64 100M64 0L0 100"],
  Y: [66, "M0 0L33 50L66 0M33 50V100"],
  Z: [58, "M0 0H58L0 100H58"],
  0: [62, "M31 0C10 0 0 20 0 50S10 100 31 100S62 80 62 50S52 0 31 0Z"],
  1: [22, "M0 20L22 0V100"],
  2: [56, "M0 24C3 7 13 0 27 0C43 0 54 10 54 27C54 45 36 58 0 100H56"],
  3: [56, "M2 0H52L24 40C44 40 56 52 56 70C56 90 44 100 27 100C13 100 4 94 0 82"],
  4: [58, "M42 100V0L0 70H58"],
  5: [56, "M50 0H8L4 44C10 40 18 38 26 38C44 38 56 50 56 69C56 88 44 100 26 100C13 100 4 94 0 84"],
  6: [56, "M46 0C18 14 0 40 0 68A28 32 0 0 0 56 68A28 32 0 0 0 1 62"],
  7: [54, "M0 0H54L18 100"],
  8: [54, "M27 46A23 23 0 1 1 27.1 46A27 27 0 1 1 26.9 46"],
  9: [56, "M10 100C38 86 56 60 56 32A28 32 0 0 0 0 32A28 32 0 0 0 55 38"],
  "&": [70, "M70 100L16 32C6 18 14 0 31 0S50 18 40 30C34 38 0 48 0 74C0 90 12 100 28 100C48 100 62 84 64 58"],
  "'": [0, "M0 0V24"],
  "-": [30, "M0 52H30"],
  ".": [0, "M0 98V100"],
  " ": [22, ""],
};
/** What stands over a letter, from its middle; the Finnish Ä and Ö are the reason a sign needs room above the letters. */
const MARKS: Record<string, string> = {
  "\u0308": "M-15 -25V-23M15 -25V-23",
  "\u030a": "M0 -40A9 9 0 1 1 -0.1 -40",
  "\u0301": "M-10 -18L16 -40",
  "\u0300": "M10 -18L-16 -40",
};
const TIGHT = /[TVWYPF]A|A[TVWY]|L[TVWY]/;
const TIGHTER = 15;

export const drawnText = (text: string): string => text.toUpperCase().normalize("NFD");
export const canWrite = (text: string): boolean => [...drawnText(text)].every((c) => c in GLYPHS || c in MARKS);

export interface Stroke {
  x: number;
  path: string;
  /** A point with no length, which a pen with cut ends would leave out. */
  dot?: boolean;
}
const isDot = (c: string): boolean => c === "\u0308" || c === ".";
export const hasMarks = (text: string): boolean => [...drawnText(text)].some((c) => c in MARKS);

/** The strokes of a line, each at its own x, and the width between the middles of the outermost strokes. `gap` is the space between letters. */
export function layLetters(text: string, gap: number): { width: number; strokes: Stroke[] } {
  const strokes: Stroke[] = [];
  let x = 0,
    middle = 0,
    before = "";
  for (const c of drawnText(text)) {
    if (c in MARKS) {
      strokes.push({ x: middle, path: MARKS[c], dot: isDot(c) });
      continue;
    }
    const [w, path] = GLYPHS[c] ?? GLYPHS[" "];
    if (before) x += gap - (TIGHT.test(before + c) ? TIGHTER : 0);
    if (path) strokes.push({ x, path, dot: isDot(c) });
    middle = x + w / 2;
    x += w;
    before = c;
  }
  return { width: x, strokes };
}

const ICONS = {
  mug: "M20 32H62V86H20ZM62 44H80V70H62M20 32C14 20 26 14 32 20C38 10 52 12 54 20C64 16 68 26 62 32M34 46V72M48 46V72",
  note: "M38 74V20L76 12V66M38 74A11 9 0 1 1 37.9 73.9M76 66A11 9 0 1 1 75.9 65.9",
  fork: "M34 14V88M22 14V34C22 48 46 48 46 34V14M68 88V14C54 24 54 48 68 54",
  cup: "M20 42H66V62C66 78 56 86 43 86S20 78 20 62ZM66 48C84 46 84 68 65 68M34 30C28 23 40 19 34 11M52 30C46 23 58 19 52 11",
  bed: "M12 24V84M12 68H88V84M88 68V56C88 48 82 46 74 46H40V68M28 54V56",
  basket: "M12 40H88L78 84H22ZM34 40L46 14M66 40L54 14M40 54V70M60 54V70",
  skis: "M22 88L70 18C74 10 82 12 82 20M78 88L30 18C26 10 18 12 18 20",
  steam: "M18 52H82L74 88H26ZM34 40C24 30 44 24 34 10M50 40C40 30 60 24 50 10M66 40C56 30 76 24 66 10",
} as const;
export type SignIcon = keyof typeof ICONS;
export const iconStrokes = (icon: SignIcon): { width: number; strokes: Stroke[] } => ({
  width: 100,
  strokes: [{ x: 0, path: ICONS[icon] }],
});

export interface Pen {
  color: string;
  /** Stroke width where the capitals are 100 high. */
  weight: number;
  cap?: CanvasLineCap;
  join?: CanvasLineJoin;
  dx?: number;
  dy?: number;
  alpha?: number;
  /** How far the top leans to the right of the foot, in parts of the height. */
  slant?: number;
}

/** Goes over the strokes once with every pen, first pen lowest. x is the middle of the first stroke, y the top of the capitals. */
export function stroke(g: CanvasRenderingContext2D, strokes: Stroke[], x: number, y: number, capH: number, pens: Pen[]): void {
  const k = capH / 100;
  const paths = strokes.map((s) => ({ x: s.x, dot: s.dot, path: new Path2D(s.path) }));
  for (const p of pens) {
    g.save();
    g.translate(x + (p.dx ?? 0) * k, y + (p.dy ?? 0) * k);
    g.scale(k, k);
    if (p.slant) g.transform(1, 0, -p.slant, 1, p.slant * 100, 0);
    g.lineWidth = p.weight;
    g.strokeStyle = p.color;
    g.globalAlpha = p.alpha ?? 1;
    g.lineJoin = p.join ?? "round";
    for (const s of paths) {
      g.lineCap = s.dot && p.cap !== "square" ? "round" : (p.cap ?? "round");
      g.translate(s.x, 0);
      g.stroke(s.path);
      g.translate(-s.x, 0);
    }
    g.restore();
  }
}
