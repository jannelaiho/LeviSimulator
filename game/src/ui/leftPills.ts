export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LeftPills {
  x: number;
  y: number;
  beside: boolean;
  /** Next to the button, when the microphone chip's usual place would cover the warnings or the button; null leaves it there. */
  chip: { x: number; y: number } | null;
}

const EDGE = 16;
const GAP = 8;
const PLATE_GAP = 6;
const BESIDE_TOP = 134;
const BUTTON = 44;
const CHIP_H = 34;
const CHIP_LEFT = 54;
const CHIP_UP = 164;
const CHIP_GAP = 2;

export function placePills(root: Box, plate: Box, warnings: Box | null): LeftPills {
  const under = warnings && warnings.top >= plate.bottom && warnings.left < plate.right ? warnings : null;
  const bottom = under ? under.bottom : plate.bottom;
  const height = root.bottom - root.top;
  const beside = bottom - root.top > height * 0.5;
  const x = beside ? Math.round(Math.max(plate.right, under ? under.right : plate.right) - root.left + GAP) : EDGE;
  const y = beside ? BESIDE_TOP : Math.round(bottom - root.top + GAP);
  const chipTop = height - CHIP_UP - CHIP_H;
  const onWarnings = under && chipTop < bottom - root.top;
  const onButton = x + BUTTON > CHIP_LEFT && x < CHIP_LEFT && chipTop < y + BUTTON && chipTop + CHIP_H > y;
  const chip = onWarnings || onButton ? { x: x + BUTTON + CHIP_GAP, y: y + (BUTTON - CHIP_H) / 2 } : null;
  return { x, y, beside, chip };
}

export function besideContest(contestRight: number, width: number, money: Box | null): { x: number; y: number | null } {
  const x = contestRight + PLATE_GAP;
  const meets = money && x < money.right && money.left < x + width + PLATE_GAP;
  return { x, y: meets ? money.bottom + PLATE_GAP : null };
}
