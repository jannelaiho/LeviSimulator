/**
 * (fix3) Unopened card packs are easy to miss: you earn them while playing, but they only open in the phone's Bufo
 * Album app. This keeps them findable without adding HUD clutter:
 *   - a small count badge wherever the phone is: the touch phone button, the Bufo Album tile on the phone's home
 *     screen, the "Open a pack" button inside the album; on desktop (no phone on the HUD) a compact "Packs N · O"
 *     chip under the clock (top-left plate), only while packs are unopened. Everything is gone at 0.
 *   - a new pack: one pulse. (The "open it now" offer itself is in index.ts offer(); calm() says when it may show,
 *     firstSeen() whether to explain where packs live.)
 *   - a reminder pulse (no toast, no sound) at most every REMIND_MS while packs stay unopened, when you stand still
 *     or walk into a venue; never while skiing / driving / on a lift, in a minigame or with a weapon out.
 * Only DOM decoration: it reads the pack count each frame (4 Hz) and decorates elements other modules own.
 */
import { notify, setPacks } from "../ui/notif"; // (notif)
import type { SimState } from "../sim";

const CSS = `
.cn-badge{position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;
  background:#e8452c;color:#fff;font:700 12px/18px var(--f-display);text-align:center;pointer-events:none;box-shadow:0 0 0 2px #1b2027;z-index:2}
.ph-app.cn-hi{position:relative;outline:2px solid #e8452c;outline-offset:-2px}
.ph-app.cn-hi .cn-badge{top:2px;right:6px}
.ba-pack.cn-hi:not([disabled]){outline:2px solid #e8452c;outline-offset:-2px;position:relative}
.cn-chip{display:flex;width:max-content;margin-top:6px;padding:4px 7px 3px;background:var(--sign);color:var(--ink);font:700 12px/1 var(--f-display);
  letter-spacing:.04em;text-transform:uppercase;align-items:center;gap:5px;pointer-events:none;transform-origin:left center}
.cn-chip b{display:inline-block;min-width:14px;padding:2px 3px 1px;background:var(--ink);color:var(--sign);text-align:center}
.cn-chip kbd{font:700 11px/1 var(--f-body);padding:1px 4px;border:1.5px solid var(--ink);border-radius:3px}
html.touch .cn-chip{display:none!important}
@keyframes cnPulse{0%,100%{transform:scale(1)}20%{transform:scale(1.35)}40%{transform:scale(1)}60%{transform:scale(1.25)}80%{transform:scale(1)}}
.cn-pulse .cn-badge,.cn-chip.cn-pulse,.tc-ph.cn-pulse{animation:cnPulse 1.6s ease-in-out 1}
`;

/** a reminder pulse at most this often */
const REMIND_MS = 4 * 60_000;
/** standing still this long counts as idle */
const IDLE_MS = 4000;
const HOWTO_KEY = "levi.cards.howto";

export class PackNudge {
  private chip: HTMLDivElement;
  private n = -1;
  private t = 0;
  private pulseUntil = 0;
  private lastRemind = performance.now();
  private stillSince = 0;
  private lastRoom: string | null = null;

  constructor(private hudRoot: HTMLElement) {
    const st = document.createElement("style");
    st.textContent = CSS;
    document.head.append(st);
    this.chip = document.createElement("div");
    this.chip.className = "cn-chip";
    this.chip.style.display = "none";
  }

  private get touch(): boolean {
    return document.documentElement.classList.contains("touch");
  }

  /** True the first time ever (per device) a pack is offered: the offer then says where packs live. */
  firstSeen(): boolean {
    try {
      if (localStorage.getItem(HOWTO_KEY)) return false;
      localStorage.setItem(HOWTO_KEY, "1");
      return true;
    } catch {
      return false;
    }
  }

  /** Calm enough to offer opening a pack: on foot or inside and slow, no weapon out, no fight / police, no minigame,
   *  phone closed, no invite line showing, not riding (busy), HUD up (not the intro). */
  calm(s: SimState, busy = false): boolean {
    const p = s.player;
    const b = s.brawl;
    if (busy || (p.mode !== "walk" && p.mode !== "inside") || s.crime?.weapon || Math.hypot(p.vx, p.vz) > 3) return false;
    if (b && (b.heat > 0.5 || b.policeComing || b.downT > 0 || b.swing)) return false;
    if (this.hudRoot.classList.contains("pregame") || document.querySelector(".ph.show")) return false;
    if ([...document.querySelectorAll<HTMLElement>(".mg, .so-line")].some((e) => e.offsetParent !== null && getComputedStyle(e).display !== "none"))
      return false;
    return true;
  }

  /** a pulse on the badges / chip (once) */
  pulse(): void {
    this.pulseUntil = performance.now() + 1700;
    this.lastRemind = performance.now();
  }

  update(dt: number, packs: number, s: SimState | null, playing: boolean): void {
    this.t += dt;
    if (this.t < 0.25) return;
    this.t = 0;
    const now = performance.now();
    const n = playing ? packs : 0;
    if (this.n >= 0 && n > this.n) {
      this.pulse(); // a new pack: one pulse
      notify({ app: "cards", key: "cards", text: "A bufo pack to open", many: (k) => `${k} bufo packs to open` }); // (notif) a phone notification too
    }
    this.n = n;
    if (n > 0 && s && playing) this.remind(s, now);
    const pulsing = now < this.pulseUntil;
    // desktop chip
    const merged = setPacks(n, now < this.pulseUntil); // (notif) one chip under the clock: "Phone N · Packs M · O" (src/ui/notif.ts)
    const show = n > 0 && !this.touch && !merged;
    this.chip.style.display = show ? "" : "none";
    if (show) {
      const tl = this.hudRoot.querySelector(".hud-tl"); // under the clock
      if (tl && this.chip.parentElement !== tl) tl.append(this.chip);
      const html = `Packs <b>${n}</b> · phone <kbd>O</kbd>`;
      if (this.chip.innerHTML !== html) this.chip.innerHTML = html;
      this.chip.classList.toggle("cn-pulse", pulsing);
    }
    // touch phone button, the album tile, the album's "Open a pack" button
    const ph = document.querySelector<HTMLElement>(".tc-ph");
    if (ph) this.badge(ph, n, pulsing);
    for (const b of document.querySelectorAll<HTMLElement>(".ph-home .ph-app")) {
      const mine = /Bufo Album/i.test(b.querySelector("b")?.textContent ?? "");
      this.badge(b, mine ? n : 0, pulsing);
      b.classList.toggle("cn-hi", mine && n > 0);
    }
    const open = document.querySelector<HTMLElement>(".ba-pack[data-a=open]");
    if (open) open.classList.toggle("cn-hi", n > 0);
  }

  private badge(el: HTMLElement, n: number, pulsing: boolean): void {
    let b = el.querySelector<HTMLElement>(":scope > .cn-badge");
    if (n <= 0) {
      b?.remove();
      el.classList.remove("cn-pulse");
      return;
    }
    if (!b) {
      b = document.createElement("span");
      b.className = "cn-badge";
      el.append(b);
    }
    const txt = String(n);
    if (b.textContent !== txt) b.textContent = txt;
    el.classList.toggle("cn-pulse", pulsing);
  }

  /** the gentle reminder: a pulse when idle or on walking into a venue, at most every REMIND_MS */
  private remind(s: SimState, now: number): void {
    const p = s.player;
    const room = s.interior?.id ?? (p.mode === "inside" ? (p.venueId ?? "inside") : null);
    const entered = !!room && room !== this.lastRoom;
    this.lastRoom = room;
    const calm = this.calm(s);
    const still = Math.hypot(p.vx, p.vz) < 0.3;
    if (!calm || !still) this.stillSince = now;
    if (!calm || now - this.lastRemind < REMIND_MS) return;
    if (entered || now - this.stillSince > IDLE_MS) this.pulse();
  }
}
