/**
 * The Locals list in the phone's Quests app: the holiday title, standing, and each giver's arc as three pips with what
 * it is about or the favour it earned. Builds escaped HTML only; the Profile sheet places it.
 */
import type { SimState } from "../sim";
import { PROMOTION } from "../cutscene/scenes-more";
import { GIVERS } from "../quests/defs";
import { ARC_BY_GIVER, ARC_STEPS, LOCALS } from "./arcs";
import { LOCAL_STANDING, legendOf, REGULAR_STANDING, standingOf, stepOf, titleOf } from "./state";

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const pips = (n: number) => "●".repeat(n) + "○".repeat(ARC_STEPS - n);

function nextTitle(standing: number): string {
  if (standing < REGULAR_STANDING) return ` · Regular at ${REGULAR_STANDING}`;
  if (standing < LOCAL_STANDING) return ` · Local at ${LOCAL_STANDING}`;
  return "";
}

/** The latest cutscene of this giver the character has seen, which the row offers to replay. */
function replayOf(seen: readonly string[] | undefined, g: string): string | null {
  if (!seen) return null;
  for (const kind of ["finale", "meet"]) if (seen.includes(`${g}_${kind}`)) return `${g}_${kind}`;
  return null;
}

export function localsHtml(s: SimState): string {
  const standing = standingOf(s);
  const seen = legendOf(s).seen;
  const rows = LOCALS.map((g) => {
    const arc = ARC_BY_GIVER.get(g);
    const name = esc(GIVERS[g].label);
    if (!arc) return `<div class="rw locked"><span class="n">${name}</span><span>${pips(0)}</span></div>`;
    const n = stepOf(s, g);
    const note = n >= ARC_STEPS ? `Favour: ${arc.favour.label}` : arc.problem;
    const replay = replayOf(seen, g);
    const btn = replay ? `<button data-replay="${replay}" title="Replay the scene">▶</button>` : "";
    return `<div class="rw" data-local="${g}"><span class="n">${name}<br><small>${esc(note)}</small></span><span>${pips(n)}</span>${btn}</div>`;
  }).join("");
  const promo = seen?.includes(PROMOTION.id) ? ` <button data-replay="${PROMOTION.id}" title="Replay the scene">▶</button>` : "";
  return `<div class="ph-sec" style="margin-top:8px">Locals</div>
    <div class="st" data-legend-title>${esc(titleOf(s).name)} · standing ${standing}${nextTitle(standing)}${promo}</div>${rows}`;
}
