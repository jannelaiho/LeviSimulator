import { JOB_BOARDS, BASE_PAY, PAY_PER_KM } from "../jobs/rules";
import { CLOSES_H, lessonsOpen } from "../jobs/lesson";
import { priceOf, soldToday, subjectOf, wantedOn } from "../pressphoto/rules";
import { bannedAt } from "../sim/brawl";
import { shiftKey, spawnTaken } from "../sim/crime";
import type { GuideCtx, GuideEntry, Pos } from "./catalogue";
import { inTurn } from "./evening";

export interface WorkAim {
  title: string;
  line: string;
  /** where today's work is, when it is not where the guide's row points */
  at?: Pos;
  /** the weather makes this the work of the day */
  first?: boolean;
}

export type Work = Omit<WorkAim, "at"> & Pos & Pick<GuideEntry, "id" | "name" | "icon">;

const dayOf = (c: GuideCtx): number => Math.floor(c.s.time / 1440) + 1;
const SHOVEL_M = 15;
const DRIVE_KEY = "drive:";
/** game hours to get to the slope and find the class before the school closes */
const LESSON_SPARE_H = 2;

export function deliveryWork(c: GuideCtx): WorkAim | null {
  const hiring = JOB_BOARDS.flatMap((b) => c.world.features.venues.find((v) => v.id === b.venue) ?? []);
  if (!hiring.length) return null;
  const v = hiring[dayOf(c) % hiring.length];
  return { title: `Deliver for ${v.name}`, line: `€${BASE_PAY} a run + €${PAY_PER_KM} per km. Tips for speed.`, at: { x: v.door[0], z: v.door[1] } };
}

export function lessonWork(c: GuideCtx): WorkAim | null {
  if (!lessonsOpen(c.hour * 60) || c.hour > CLOSES_H - LESSON_SPARE_H || c.weather() === "blizzard") return null;
  return { title: "Teach a ski class", line: "Paid per class, with a tip if nobody falls. Bring skis." };
}

export function pressWork(c: GuideCtx): WorkAim | null {
  const day = dayOf(c);
  const key = wantedOn(day);
  if (soldToday(c.s, key) || c.s.press?.roll.some((r) => r.key === key)) return null;
  return {
    title: `Photograph ${subjectOf(key, "").name}`,
    line: `The paper pays triple for it today, up to €${priceOf(key, "", 1, day)}. Sell it at the newspaper case.`,
  };
}

export const shiftWork = (c: GuideCtx, bar: string | undefined): WorkAim | null =>
  bar && !spawnTaken(c.s, shiftKey(bar)) && !bannedAt(c.s, bar)
    ? { title: "Work a bar shift", line: "€15 for five customers, and tips if you pour what they meant." }
    : null;

export const clearedDriveway = (c: GuideCtx): boolean => Object.keys(c.s.crime?.taken ?? {}).some((k) => k.startsWith(DRIVE_KEY));

/** Those still to clear, with a shovel by the same house or in the hand: the line on the card promises one. */
export function snowyDriveways(c: GuideCtx): readonly Pos[] {
  const inHand = c.s.crime?.weapon?.id === "shovel";
  const shovels = c.crime?.weapons.filter((w) => w.w === "shovel" && !spawnTaken(c.s, w.key)) ?? [];
  const hasShovel = (d: Pos): boolean => inHand || shovels.some((w) => Math.hypot(w.x - d.x, w.z - d.z) < SHOVEL_M);
  return c.crime?.driveways.filter((d) => !spawnTaken(c.s, d.key) && hasShovel(d)) ?? [];
}

export function drivewayWork(c: GuideCtx): WorkAim | null {
  if (c.weather() === "blizzard") return null;
  const first = c.weather() === "powder";
  return { title: "Clear driveways", line: `${first ? "After the storm: €8 to €16 each. Shovels" : "€8 to €16 each. Snow shovels"} lean by the doors.`, first };
}

export function pickWork(entries: readonly GuideEntry[], c: GuideCtx, posOf: (e: GuideEntry) => Pos | null): Work | null {
  const all = entries.filter((e) => e.work);
  const can = inTurn(all, dayOf(c), c).flatMap((e) => {
    const aim = e.work?.(c);
    const p = aim && (aim.at ?? posOf(e));
    return p ? [{ title: aim.title, line: aim.line, first: aim.first, x: p.x, z: p.z, id: e.id, name: e.name, icon: e.icon }] : [];
  });
  return can.find((w) => w.first) ?? can[0] ?? null;
}
