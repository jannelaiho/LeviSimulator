/**
 * (achv) The Achievements phone app (src/player/phone.ts achvApp, same shape as Kunniataulu / Bufo Album):
 *   home   completion %, points, rewards waiting (Claim / Claim all), the groups with their progress
 *   group  earned first (tier marks), then locked ones with a progress bar; hidden ones are "???" until earned
 * Claiming is where packs, money, the lift pass and outfits are handed over, so nothing interrupts play.
 * Keys: ↑/↓ + Enter (the phone moves focus), ←/→ previous / next group, Esc back. Fingers: 44 px targets.
 * Everything from the catalogue is ours; nothing player-written is shown.
 */
import type { PhoneScoresApp } from "../scores/app";
import { TOUCH } from "../ui/device";
import { ACHIEVEMENTS, GROUPS, need, TIER_NAMES, totals, type AchDef, type Group, type Reward, type Targets } from "./catalogue";
import type { CharAch, Owed } from "./engine";

export interface AchAppHost {
  data: () => CharAch | null;
  targets: () => Targets;
  /** hand over owed rewards; returns a short line on what arrived / what waits */
  claim: (list: Owed[]) => string;
  lookName: (id: string) => string;
  /** false in a debug session (nothing is earned) */
  live: boolean;
  /** (daily) the daily challenges' "Today" section (src/daily/ui.ts), drawn first on the home screen */
  today?: (() => string) | null;
  todayBind?: (root: HTMLElement) => void;
}

const CSS = `
.ac-top{display:flex;flex-direction:column;gap:5px;padding:8px 10px 9px;background:#1c2418;color:#c6cfb0}
.ac-top .big{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.ac-top .big b{font:700 30px/1 var(--f-display);color:#fff;font-variant-numeric:tabular-nums}
.ac-top .big span{font:600 12px/1.2 var(--f-display);letter-spacing:.08em;text-transform:uppercase}
.ac-bar{height:7px;background:rgba(28,36,24,.18);position:relative;overflow:hidden;flex:none}
.ac-top .ac-bar{background:rgba(198,207,176,.2)}
.ac-bar i{position:absolute;left:0;top:0;bottom:0;background:#b8860b}
.ac-owed{display:flex;flex-direction:column;border:2px solid #b8860b}
.ac-owed .h{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 6px 4px 8px;background:#b8860b;color:#fff;font:700 13px/1 var(--f-display);letter-spacing:.1em;text-transform:uppercase}
.ac-o{display:flex;align-items:center;gap:8px;padding:4px 6px 4px 8px;border-top:1px solid rgba(28,36,24,.2);min-height:44px;box-sizing:border-box}
.ac-o .n{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.ac-o .n b{font:700 14px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ac-o .n small{font-size:11.5px;opacity:.85}
.ac-btn{all:unset;box-sizing:border-box;cursor:pointer;flex:none;min-height:36px;min-width:64px;padding:9px 10px 7px;background:#1c2418;color:#c6cfb0;font:700 14px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;text-align:center}
.ac-btn:hover,.ac-btn:focus-visible{background:var(--sign);color:var(--ink)}
.ac-btn.lite{background:#fff;color:#1c2418}
.ac-msg{padding:6px 9px;background:#2e5a2e;color:#f4f1e8;font-size:12.5px;line-height:1.35}
.ac-g{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;flex-direction:column;gap:4px;min-height:44px;padding:6px 6px 7px;border-bottom:1px solid rgba(28,36,24,.25)}
.ac-g:hover,.ac-g:focus-visible{background:#1c2418;color:#c6cfb0}
.ac-g .r{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.ac-g b{font:700 15px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.ac-g small{font:600 12px/1 var(--f-display);font-variant-numeric:tabular-nums;opacity:.8}
.ac-a{display:flex;gap:8px;padding:6px 4px 7px;border-bottom:1px solid rgba(28,36,24,.2)}
.ac-a .m{flex:none;width:22px;text-align:center;font:700 18px/1.1 var(--f-display);color:#8a6100}
.ac-a.lock .m{color:inherit;opacity:.35}
.ac-a .t{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.ac-a .t b{font:700 14.5px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.ac-a .t span{font-size:12px;line-height:1.3}
.ac-a .t small{font-size:11px;opacity:.75;font-variant-numeric:tabular-nums}
.ac-a.lock .t b{opacity:.7}
.ac-a .tiers{display:flex;gap:3px;flex-wrap:wrap}
.ac-a .tiers em{font:700 10.5px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;font-style:normal;padding:3px 4px 2px;box-shadow:inset 0 0 0 1px currentColor;opacity:.45}
.ac-a .tiers em.on{opacity:1;background:#1c2418;color:#e9c46a;box-shadow:none}
.ac-sec{font:700 12px/1 var(--f-display);letter-spacing:.12em;text-transform:uppercase;opacity:.6;margin:8px 0 2px}
html.touch .ac-btn{min-height:44px;min-width:72px}
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** "25 km", "once", "10 drinks", "1 bufo pack" */
export function fmtNeed(d: AchDef, n: number): string {
  if (!Number.isFinite(n)) return "all of them";
  const u = d.unit ?? "";
  const k = u === "km" || u === "kg" ? 10 : 1; // one decimal for km / kg, whole numbers otherwise
  const v = Math.floor(n * (d.scale ?? 1) * k + 1e-9) / k;
  if (u === "×") return v === 1 ? "once" : `${v} times`;
  if (!u) return `${v}`;
  if (u === "km" || u === "km/h" || u === "m" || u === "kg" || u === "pts") return `${v.toLocaleString("en-GB")} ${u}`;
  return `${v.toLocaleString("en-GB")} ${v === 1 ? u.replace(/s$/, "") : u}`;
}

export function descOf(d: AchDef, tier: number, t: Targets): string {
  return d.desc.replace("{n}", fmtNeed(d, need(d, tier, t)));
}

export function rewardText(r: { packs?: number; money?: number; pass?: boolean; look?: string }, lookName: (id: string) => string): string {
  const bits: string[] = [];
  if (r.packs) bits.push(`${r.packs} card pack${r.packs > 1 ? "s" : ""}`);
  if (r.money) bits.push(`€${r.money}`);
  if (r.pass) bits.push("day lift pass");
  if (r.look) bits.push(lookName(r.look));
  return bits.join(" · ");
}

export class AchApp {
  private body: HTMLElement | null = null;
  private group: Group | null = null;
  private msg = "";
  private scroll = 0;
  private focus = "";

  constructor(private h: AchAppHost) {}

  phoneApp(): PhoneScoresApp {
    return {
      name: "Achievements",
      sub: "trophies · rewards",
      color: "#8a6100",
      title: "Achievements",
      foot: TOUCH ? "Tap a group · Claim rewards" : "↑/↓ Enter · ←/→ group · Esc back",
      render: (body) => {
        if (!document.getElementById("achv-css")) {
          const st = document.createElement("style");
          st.id = "achv-css";
          st.textContent = CSS;
          document.head.append(st);
        }
        this.body = body;
        this.group = null;
        this.msg = "";
        this.scroll = 0;
        this.draw();
      },
      back: () => {
        if (!this.group || !this.body?.isConnected) return false;
        this.focus = this.group;
        this.group = null;
        this.msg = "";
        this.draw();
        return true;
      },
      key: (code) => {
        if (!this.body?.isConnected || !this.group) return false;
        const d = code === "ArrowRight" ? 1 : code === "ArrowLeft" ? -1 : 0;
        if (!d) return false;
        const gs = this.groups();
        const i = gs.indexOf(this.group) + d;
        if (i >= 0 && i < gs.length) {
          this.group = gs[i];
          this.draw();
        }
        return true;
      },
    };
  }

  /** groups that have achievements in this build */
  private groups(): Group[] {
    return GROUPS.filter((g) => ACHIEVEMENTS.some((d) => d.group === g));
  }

  /** (daily) plug the daily challenges' Today section in (null: take it out) */
  setToday(f: (() => string) | null, bind?: (root: HTMLElement) => void): void {
    this.h.today = f;
    this.h.todayBind = bind;
    this.refresh();
  }

  /** redraw if open (a grant / claim happened elsewhere) */
  refresh(): void {
    if (this.body?.isConnected) this.draw();
  }

  private draw(): void {
    const body = this.body;
    if (!body || !body.isConnected) return;
    const c = this.h.data();
    if (!c) {
      body.innerHTML = `<div class="ph-card">Pick a character first.</div>`;
      return;
    }
    if (this.group) this.drawGroup(body, c, this.group);
    else this.drawHome(body, c);
  }

  private drawHome(body: HTMLElement, c: CharAch): void {
    const tot = totals();
    let earned = 0;
    for (const d of ACHIEVEMENTS) earned += Math.min(d.n.length, c.got[d.id] ?? 0);
    const pct = tot.tiers ? Math.floor((earned / tot.tiers) * 100) : 0;
    let html = this.h.today ? this.h.today() : ""; // (daily) the Today section first
    html += `<div class="ac-top"><div class="big"><b>${pct}%</b><span>${earned} / ${tot.tiers} earned · ${c.pts} pts</span></div><div class="ac-bar"><i style="width:${pct}%"></i></div></div>`;
    if (!this.h.live) html += `<div class="ph-card">Debug session: nothing is earned here.</div>`;
    if (this.msg) html += `<div class="ac-msg">${esc(this.msg)}</div>`;
    if (c.owed.length) {
      html += `<div class="ac-owed"><div class="h"><span>Rewards waiting · ${c.owed.length}</span>${c.owed.length > 1 ? `<button class="ac-btn lite" data-all>Claim all</button>` : ""}</div>`;
      c.owed.forEach((o, i) => {
        const d = ACHIEVEMENTS.find((x) => x.id === o.id);
        const name = d ? `${d.name}${d.n.length > 1 ? ` · ${TIER_NAMES[o.tier] ?? ""}` : ""}` : o.id;
        html += `<div class="ac-o"><span class="n"><b>★ ${esc(name)}</b><small>${esc(rewardText(o, this.h.lookName))}</small></span><button class="ac-btn" data-claim="${i}">Claim</button></div>`;
      });
      html += `</div>`;
    }
    for (const g of this.groups()) {
      const defs = ACHIEVEMENTS.filter((d) => d.group === g);
      let n = 0,
        have = 0;
      for (const d of defs) {
        n += d.n.length;
        have += Math.min(d.n.length, c.got[d.id] ?? 0);
      }
      const gp = n ? Math.round((have / n) * 100) : 0;
      html += `<button class="ac-g" data-g="${esc(g)}"><span class="r"><b>${esc(g)}</b><small>${have} / ${n}</small></span><span class="ac-bar"><i style="width:${gp}%"></i></span></button>`;
    }
    body.innerHTML = html;
    this.h.todayBind?.(body); // (daily)
    body.querySelectorAll<HTMLButtonElement>("[data-claim]").forEach((b) => (b.onclick = () => this.claim([c.owed[Number(b.dataset.claim)]])));
    const all = body.querySelector<HTMLButtonElement>("[data-all]");
    if (all) all.onclick = () => this.claim([...c.owed]);
    body.querySelectorAll<HTMLButtonElement>(".ac-g").forEach(
      (b) =>
        (b.onclick = () => {
          this.scroll = body.scrollTop;
          this.group = b.dataset.g as Group;
          this.msg = "";
          this.draw();
        }),
    );
    body.scrollTop = this.scroll;
    if (this.focus) {
      body.querySelector<HTMLButtonElement>(`.ac-g[data-g="${this.focus}"]`)?.focus({ preventScroll: true });
      this.focus = "";
    }
  }

  private claim(list: (Owed | undefined)[]): void {
    this.msg = this.h.claim(list.filter((o): o is Owed => !!o));
    if (this.body) this.scroll = this.body.scrollTop;
    this.draw();
    if (this.body) this.body.scrollTop = 0;
  }

  private drawGroup(body: HTMLElement, c: CharAch, g: Group): void {
    const t = this.h.targets();
    const defs = ACHIEVEMENTS.filter((d) => d.group === g);
    const got = defs.filter((d) => (c.got[d.id] ?? 0) > 0);
    const locked = defs.filter((d) => !(c.got[d.id] ?? 0));
    const val = (d: AchDef) => (c.s[d.m] ? c.s[d.m].length : (c.m[d.m] ?? 0));
    const tiers = (d: AchDef, have: number) =>
      d.n.length > 1
        ? `<span class="tiers">${d.n.map((_, i) => `<em class="${i < have ? "on" : ""}">${TIER_NAMES[i]} ${esc(fmtNeed(d, need(d, i, t)))}</em>`).join("")}</span>`
        : "";
    const row = (d: AchDef) => {
      const have = Math.min(d.n.length, c.got[d.id] ?? 0);
      if (!have && d.hidden)
        return `<div class="ac-a lock"><span class="m">?</span><span class="t"><b>???</b><span>Hidden achievement. Keep playing, and behaving badly.</span></span></div>`;
      const next = Math.min(have, d.n.length - 1);
      const done = have >= d.n.length;
      const goal = need(d, next, t);
      const v = val(d);
      let prog = "";
      if (!done && Number.isFinite(goal) && goal > 1) {
        const p = Math.max(0, Math.min(100, (v / goal) * 100));
        prog = `<span class="ac-bar"><i style="width:${p.toFixed(0)}%"></i></span><small>${esc(fmtNeed(d, Math.min(v, goal)).replace(/^once$/, "1 time"))} / ${esc(fmtNeed(d, goal))} · next: ${esc(rewardText(d.rw[next] ?? {}, this.h.lookName) || "glory")}</small>`;
      } else if (!done) prog = `<small>Reward: ${esc(rewardText(d.rw[next] ?? {}, this.h.lookName) || "glory")}</small>`;
      const when = c.at[d.id] ? new Date(c.at[d.id]).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
      return `<div class="ac-a${have ? "" : " lock"}"><span class="m">${have ? "★" : "☆"}</span><span class="t"><b>${esc(d.name)}</b><span>${esc(descOf(d, next, t))}</span>${tiers(d, have)}${prog}${done && when ? `<small>Earned ${esc(when)} · ${d.pts.slice(0, have).reduce((a, b) => a + b, 0)} pts</small>` : ""}</span></div>`;
    };
    let html = `<div class="ac-sec" style="margin-top:0">${esc(g)} · ${got.length} / ${defs.length}</div>`;
    if (got.length) html += got.map(row).join("");
    if (locked.length) html += `<div class="ac-sec">Not yet</div>` + locked.map(row).join("");
    body.innerHTML = html;
    body.scrollTop = 0;
  }
}

/** for the toast: reward line of a definition's tier (tests) */
export const tierReward = (d: AchDef, t: number): Reward => d.rw[t] ?? {};
