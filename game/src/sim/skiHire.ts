/**
 * (skis) Skis for the whole trip: rental contracts, cheap re-issue of lost rental skis, and the SkiBuddy
 * courier's handover (the courier itself lives on the render side: src/player/skiHire.ts).
 *
 *  - Renting downhill / XC skis anywhere (Ski Rental, the lift-base huts, hotel ski storage, a lift ticket booth,
 *    SkiBuddy) puts a contract on stats.skiRental. The skis then stay with you for the trip: indoors, in cars, in saves,
 *    and over midnight (only the lift pass is a day pass, sim/stats.ts).
 *  - Lose them (dropped and nicked, sunk in the lake, an owner took "his" pair back…) and any rental point or the app
 *    hands you a fresh pair of the same kind for REISSUE_FEE.
 *  - Plain TS over SimState, no three.js (same rules as the rest of src/sim).
 */
import { ITEMS } from "./items";
import { toast } from "./state";
import type { SimState, SimWorld } from "./types";
import { XC_ENABLED } from "../flags";
import type { MenuEntry } from "./items";
import { applySkiStashCommand, stashOf, stashName, STASH_FETCH_FEE, type SkiStashCommand } from "./skiStash"; // (skistash)

export type SkiKind = "downhill" | "classic" | "skate";
export type SkiHireCommand =
  | { type: "skiHire"; a: "reissue" }
  /** the courier is standing next to you: pay and take the bag (fee = delivery fee, clamped here) */
  | { type: "skiHire"; a: "deliver"; kind: SkiKind; pass: boolean; fee: number }
  | SkiStashCommand; // (skistash) stash / fetch your skis, put them away / carry them (sim/skiStash.ts)

/** fresh pair on an existing contract */
export const REISSUE_FEE = 8;
export const DELIVERY_MIN = 9;
export const DELIVERY_MAX = 29;

const RENT_ITEM = { downhill: "rental", classic: "xcclassic", skate: "xcskate" } as const;
export const SKI_LABEL: Record<SkiKind, string> = { downhill: "downhill skis", classic: "XC classic skis", skate: "XC skate skis" };

/** What a delivery of `kind` (+ a lift pass) costs this player right now: skis part, pass part, delivery fee. */
export function deliveryQuote(
  s: SimState,
  kind: SkiKind,
  pass: boolean,
  fee: number,
): { skis: number; pass: number; fee: number; total: number; nothing: boolean } {
  const st = s.stats;
  const same = st.skiRental === kind;
  const have = st.hasSkis && !s.drive?.skis && (kind === "downhill" ? !st.xcSkis : st.xcSkis === kind);
  const skis = have ? 0 : same ? REISSUE_FEE : ITEMS[RENT_ITEM[kind]].price;
  const lp = pass && kind === "downhill" && !st.hasLiftPass ? ITEMS.liftpass.price : 0;
  const f = Math.max(DELIVERY_MIN, Math.min(DELIVERY_MAX, Math.round(fee)));
  return { skis, pass: lp, fee: f, total: skis + lp + f, nothing: have && !lp };
}

/** Called by buy() after a rental: the contract follows the pair you walked out with. */
export function noteRental(s: SimState, kind: SkiKind): void {
  s.stats.skiRental = kind;
}

/** Entries for a rental hut / hotel ski storage (menus open through main.ts; "skihire:*" actions come back to SkiHire.onPick). */
export function skiHireMenu(s: SimState, opts: { xc?: boolean; pass?: boolean } = {}): MenuEntry[] {
  const st = s.stats;
  const out: MenuEntry[] = [];
  const stash = stashOf(s); // (skistash) a stashed own pair: the counter fetches it instead of a re-issue
  if (stash && !stash.stolen && !st.hasSkis)
    out.push({
      kind: "action",
      id: "skihire:stash",
      label: `Fetch ${stashName(stash)} from where you left them`,
      short: "Fetch your skis",
      price: STASH_FETCH_FEE,
    });
  else if (st.skiRental && !st.hasSkis)
    out.push({
      kind: "action",
      id: "skihire:reissue",
      label: `Lost your rental ${SKI_LABEL[st.skiRental]}? Fresh pair on your contract`,
      short: "Fresh rental pair",
      price: REISSUE_FEE,
    });
  const it = (id: keyof typeof ITEMS): MenuEntry => ({ kind: "item", id, label: ITEMS[id].name, price: ITEMS[id].price });
  out.push(it("rental"));
  if (opts.pass !== false) out.push(it("liftpass"));
  if (XC_ENABLED && opts.xc) out.push(it("xcclassic"), it("xcskate"));
  return out;
}

export function applySkiHireCommand(s: SimState, c: SkiHireCommand, _w: SimWorld): void {
  const st = s.stats;
  if (c.a === "stash" || c.a === "fetchStash" || c.a === "shopStash" || c.a === "away") return applySkiStashCommand(s, c); // (skistash)
  if (c.a === "reissue") {
    if (!st.skiRental) return toast(s, "No rental on file. The clerk checks twice, then shrugs.", "bad");
    if (st.hasSkis) return toast(s, "You've still got a pair. Two pairs would be greedy.", "info");
    if (st.money < REISSUE_FEE) return toast(s, `A fresh pair is €${REISSUE_FEE}. Your wallet says no.`, "bad");
    st.money -= REISSUE_FEE;
    give(s, st.skiRental);
    return toast(s, `"Lost them? Happens every day." A fresh pair of ${SKI_LABEL[st.skiRental]}, same contract, €${REISSUE_FEE}. Q to put them on.`, "good");
  }
  // deliver
  const q = deliveryQuote(s, c.kind, c.pass, c.fee);
  if (st.money < q.total) return toast(s, `Card declined (€${q.total}). The courier sighs, zips the bag shut and leaves.`, "bad");
  st.money -= q.total;
  const bits: string[] = [];
  if (q.skis > 0 || !st.hasSkis) {
    if (s.drive?.skis) {
      s.drive.skis = null; // the courier "returns" the borrowed pair. No questions asked.
      s.drive.chaser = null;
    }
    give(s, c.kind);
    bits.push(SKI_LABEL[c.kind]);
  }
  if (q.pass > 0) {
    st.hasLiftPass = true;
    bits.push("a lift pass");
  }
  toast(s, `SkiBuddy: ${bits.length ? bits.join(" + ") : "a hug"} delivered. €${q.total} (incl. €${q.fee} delivery). Q to put them on.`, "good");
}

function give(s: SimState, kind: SkiKind): void {
  const st = s.stats;
  st.hasSkis = true;
  st.xcSkis = kind === "downhill" ? undefined : kind;
  st.skiRental = kind;
}
