import type { Mark } from "../../../../game/src/coffeecard/types";

type Stamp = readonly Mark[];

const round = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
const oval = (x: number, y: number, rx: number, ry: number): string => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
/** A line that stays apart from what it crosses. */
const over = (line: string, w: number, gap = 4): Stamp => [
  { line, w: w + gap, cut: true },
  { line, w },
];

export const maze: Stamp = [
  { line: "M42 92H8V8H92V92H58", w: 5 },
  { line: "M58 92V78M42 22H22V78H42M58 22H78V64", w: 5 },
  { line: "M78 78H58M42 8V22M22 50H36", w: 5 },
  { line: "M58 36H36V64H64V36", w: 5 },
  { line: "M64 50H78", w: 5 },
  { ink: round(50, 50, 5) },
];

const mug = (x: number, y: number): Stamp => [
  { ink: `M${x} ${y}h16v13q0 5 -5 5h-6q-5 0 -5 -5Z` },
  { line: `M${x + 16} ${y + 4}h3q3 0 3 4t-3 4h-3`, w: 2.6 },
  { line: `M${x + 8} ${y - 7}v5`, w: 2.6 },
];
export const mugs: Stamp = [
  ...[12, 41, 70].flatMap((x, i) => [13, 43, 73].flatMap((y, j) => (i === 1 && j === 1 ? [{ line: `M${x + 8} ${y - 7}v5q0 3 3 3`, w: 2.6 }] : mug(x, y)))),
];

export const kalevi: Stamp = [
  { line: "M32 20L50 6L68 20", w: 2.6 },
  { ink: "M14 20H86V95H14Z" },
  { cut: "M22 28H78V87H22Z" },
  { ink: "M27 87Q29 72 50 72Q71 72 73 87Z" },
  { ink: "M38 46H62V58Q62 71 50 71Q38 71 38 58Z" },
  { ink: "M33 45Q35 33 50 33Q65 33 66 42L74 46V49H33Z" },
  { cut: round(44.5, 55, 4) },
  { cut: round(56.5, 55, 4) },
  { cut: "M44 64H57V66.5H44Z" },
  { cut: "M35 46.5H72V48H35Z" },
  { line: "M62 12L95 45", w: 13, cut: true },
  { line: "M62 12L95 45", w: 8 },
];

export const zero: Stamp = [
  { ink: round(50, 50, 46) },
  { cut: round(50, 50, 40) },
  { line: "M50 11V17M27 18L30 23M73 18L70 23M14 37L20 39M86 37L80 39M12 58L18 57M88 58L82 57", w: 3.4 },
  { text: "0", x: 50, y: 31, px: 25 },
  { line: "M50 72V44", w: 4 },
  { ink: round(50, 72, 6) },
  { line: "M22 70H32M68 70H78M73 65V75", w: 3.4 },
];

export const secondPrize: Stamp = [
  { line: "M31 18H16Q13 42 35 47M69 18H84Q87 42 65 47", w: 5 },
  { ink: "M28 9H72V34Q72 57 55 61V72H64V79H36V72H45V61Q28 57 28 34Z" },
  { cut: "M31 13H69V15H31Z" },
  { text: "2", x: 50, y: 36, px: 33, cut: true },
  { ink: "M26 82H74V95H26Z" },
  { text: "1987", x: 50, y: 88.8, px: 11, cut: true },
];

export const sackOfLight: Stamp = [
  { ink: "M32 42Q12 58 17 84Q19 95 50 95Q81 95 83 84Q88 58 68 42Z" },
  { ink: "M37 33Q27 22 37 17Q50 26 63 17Q73 22 63 33Z" },
  { ink: "M34 35H66V40H34Z" },
  { line: "M50 14V3M36 13L30 4M64 13L70 4M24 28L12 21M76 28L88 21M20 42L7 40M80 42L93 40", w: 3.6 },
  { cut: round(50, 69, 9) },
  { line: "M50 56V50M50 82V88M37 69H31M63 69H69M41 60L36.5 55.5M59 60L63.5 55.5M41 78L36.5 82.5M59 78L63.5 82.5", w: 3.4, cut: true },
];

export const horse: Stamp = [
  { ink: "M57 5L63 17Q90 32 94 95H52Q58 76 50 60L32 68Q20 73 15 63Q12 56 20 49L38 27Q44 18 53 17Z" },
  { cut: round(45, 34, 3.4) },
  { cut: round(21.5, 58, 2.3) },
  { cut: "M22 65Q30 62 35 58L36 60Q30 66 23 67Z" },
  { line: "M60 20Q74 30 78 48M66 34Q78 46 82 62M69 50Q82 62 86 80", w: 3, cut: true },
  { ink: oval(24, 91, 20, 4.4) },
  { line: `M4 84a20 4.4 0 0 0 40 0`, w: 3.4 },
  { ink: oval(24, 78, 18, 4) },
];

const ski = (x: number, top: number): Mark => ({
  ink: `M${x} 95V${top + 16}Q${x} ${top + 3} ${x + 10} ${top}L${x + 11} ${top + 3}Q${x + 8} ${top + 7} ${x + 8} ${top + 17}V95Z`,
});
export const skiFence: Stamp = [
  ...[ski(6, 9), ski(20.5, 17), ski(35, 5), ski(49.5, 13), ski(64, 21), ski(78.5, 7)],
  ...over("M2 44H98", 6),
  ...over("M2 76H98", 6),
];

export const kettle: Stamp = [
  { line: "M46 26V14Q46 7 54 7H86Q93 7 93 14V95", w: 5.4 },
  { ink: "M12 56Q13 32 40 27H52Q79 32 80 56Z" },
  { ink: "M10 60H82V86Q82 95 73 95H19Q10 95 10 86Z" },
  { cut: "M22 48Q25 37 37 34L38 37Q29 40 26 49Z" },
  { cut: round(56, 45, 6) },
  { text: "Ö", x: 46, y: 79, px: 27, cut: true },
];

const star = (x: number, y: number, r: number): string =>
  `M${Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const d = i % 2 ? r * 0.44 : r;
    return `${(x + Math.cos(a) * d).toFixed(1)} ${(y + Math.sin(a) * d).toFixed(1)}`;
  }).join("L")}Z`;
export const floorStar: Stamp = [{ ink: "M5 5H95V95H5Z" }, { line: "M5 5H95V95H5Z", w: 1 }, { cut: star(50, 53, 44) }, { text: "YOU", x: 50, y: 56, px: 17 }];

export const cricket: Stamp = [
  { line: "M80 34Q95 10 66 6Q44 4 30 15M76 33Q86 16 62 14Q48 13 40 20", w: 2.4 },
  { ink: "M8 66Q34 40 70 40Q82 46 72 60Q44 76 8 66Z" },
  { cut: "M14 64Q38 48 66 47L66 49.5Q40 52 16 66Z" },
  { ink: round(80, 43, 11) },
  { cut: round(84, 40, 3.4) },
  ...over("M50 60L26 20", 7),
  { line: "M26 20L10 92L22 93", w: 4 },
  { line: "M44 66L36 92M56 66L54 80", w: 3.6 },
  { ink: oval(76, 72, 9, 7.5) },
  { ink: oval(64, 78, 11, 9) },
  { line: "M80 70L95 62", w: 4 },
  { cut: round(65, 78, 2.6) },
  ...over("M50 60L84 94", 2.6, 4),
];

export const savingsPig: Stamp = [
  { line: "M12 52Q3 50 5 43Q9 38 11 45", w: 3 },
  { ink: "M22 70H36V94H22ZM56 70H70V94H56Z" },
  { ink: oval(45, 58, 34, 25) },
  { ink: round(76, 54, 16) },
  { ink: "M86 48H97V62H86Z" },
  { ink: "M64 42L66 24L80 38Z" },
  { cut: round(80, 49, 2.6) },
  { cut: "M90 52H92V58H90ZM94 52H95.5V58H94Z" },
  { cut: "M34 36H58V40H34Z" },
  { ink: "M36 32a11 11 0 1 1 20 0Z" },
  { text: "€", x: 46, y: 24, px: 12, cut: true },
  { line: "M26 66L38 56M27 56L37 67", w: 4, cut: true },
];

export const sixClocks: Stamp = [18, 50, 82].flatMap((x) =>
  [30, 70].flatMap(
    (y): Stamp => [
      { ink: round(x, y, 15.6) },
      { cut: round(x, y, 13) },
      { line: `M${x} ${y - 10}V${y + 6}M${x - 10.5} ${y}h.1M${x + 10.5} ${y}h-.1`, w: 2.6 },
      { line: `M${x} ${y}V${y + 6}`, w: 4 },
    ],
  ),
);

export const lostMitten: Stamp = [
  { ink: "M46 74H54V97H46Z" },
  { ink: "M34 56V28Q34 5 53 5Q72 5 72 28V60H34Z" },
  { ink: "M36 57L17 43Q10 36 16 30Q23 25 30 32L38 40Z" },
  { ink: "M31 63H75V77H31Z" },
  { cut: "M36 67H70V69H36ZM36 72H70V74H36Z" },
  { cut: star(53, 34, 13) },
  { cut: "M40 51H44V55H40ZM51 51H55V55H51ZM62 51H66V55H62Z" },
];

export const viewStage: Stamp = [
  { ink: "M4 5H96V19Q88 26 80 19Q73 26 65 19Q58 26 50 19Q42 26 35 19Q27 26 20 19Q12 26 4 19Z" },
  { ink: "M4 18H30Q30 48 14 60Q20 72 17 86H4Z" },
  { ink: "M96 18H70Q70 48 86 60Q80 72 83 86H96Z" },
  { line: "M12 26Q12 46 8 56M21 26Q20 44 13 54M88 26Q88 46 92 56M79 26Q80 44 87 54M9 66V84M91 66V84", w: 2.4, cut: true },
  { ink: "M22 82Q34 52 44 49Q50 47 56 50Q68 56 78 82Z" },
  { cut: "M40 58Q50 53 53 58Q49 66 53 80H49Q44 66 40 58Z" },
  { ink: round(61, 37, 4.4) },
  { ink: "M4 88H96V95H4Z" },
];

export const cuckooClock: Stamp = [
  { ink: "M18 42L50 18L82 42V74H18Z" },
  { line: "M6 48L50 12L94 48", w: 7 },
  { cut: "M42 28H58V40H42Z" },
  { ink: "M44 40Q43 31 50 31Q54 31 55 34L62 36L55 38V40Z" },
  { cut: round(50, 58, 13) },
  { line: "M50 58V49M50 58L56 62", w: 3 },
  { line: "M36 74V82M64 74V90", w: 2.4 },
  { ink: "M32 82H40L38 94H34ZM60 88H68L66 98H62Z" },
  { line: "M50 74V84", w: 2.4 },
  { ink: round(50, 87, 5) },
];

export const coffeePump: Stamp = [
  { ink: round(38, 12, 10) },
  { cut: round(38, 12, 6.4) },
  { ink: "M34 20H42V28H34Z" },
  { ink: "M16 27H60V90H16Z" },
  { ink: "M10 90H66V96H10Z" },
  { cut: "M22 33H54V55H22Z" },
  { text: "95", x: 38, y: 44.6, px: 20 },
  { cut: "M22 62H54V65H22ZM22 70H54V73H22ZM22 78H54V81H22Z" },
  { line: "M60 40H70Q82 40 82 52V64", w: 4 },
  { ink: "M77 58H87V68L84 72H80L77 68Z" },
  { ink: "M70 77H93V88Q93 96 85 96H78Q70 96 70 88Z" },
];

export const guardedPot: Stamp = [
  { ink: "M35 30H63L70 82H28Z" },
  { ink: "M35 27Q49 16 63 27Z" },
  { ink: round(49, 14, 4) },
  { ink: "M65 50L85 28L90 32L70 68Z" },
  { line: "M35 34Q14 36 30 66", w: 5 },
  { ink: round(8, 54, 5) },
  { ink: round(92, 54, 5) },
  { line: "M8 56V95M92 56V95", w: 5 },
  ...over("M8 60Q50 92 92 60", 4.6, 6),
  { line: "M2 95H15M85 95H98", w: 5 },
];
