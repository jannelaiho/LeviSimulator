/**
 * The wheel: one wheel with two tabs, Gear and Emotes, and similar gear stacked in one slot (ONEWHEEL_ENABLED; with it
 * off, src/player/wheels.ts keeps the two old wheels for one more release). It only shows and chooses; what a slot does
 * is the slot's own run(), built by wheels.ts; dropping a thing goes back to wheels.ts too (host.drop).
 *
 *   hold I / Y / Shift+Tab / Tab  open on Gear / Emotes / Gear / the tab used last
 *   Y, I, Tab, Q, RMB (open)      Y Emotes, I Gear; Tab, Q, a right click and a second tap of the opening key switch tabs
 *   1–9, 0                        a plain slot is used at once; a stack is highlighted, the same key again shows its next thing
 *   ← → A D                       step round the tab;  ↑ ↓ W S on a stack: its previous / next thing (elsewhere a step)
 *   mouse wheel                   the next / previous thing in the highlighted stack
 *   release the key, click, Enter (E after keys)   use what is shown; a quick tap of the key leaves it open
 *   G                             drop the highlighted thing (the one a stack shows)
 *   touch                         tap a tab or swipe across the middle; tap ‹ › on a stack or swipe across it; tap or
 *                                 slide onto a slot to use it; press and hold a slot of the open wheel to drop its thing
 *                                 (a slide from HANDS never drops: lifting there always uses the slot); the middle or × closes
 */
import type { SimState } from "../sim";
import { isGun } from "../combat/weapons";
import { AT_HUB, RadialWheel, type WheelSlot } from "../ui/radialWheel";
import {
  cycleAt,
  extraMember,
  FAMILY_NAME,
  fixedMember,
  isSwipe,
  otherTab,
  movedOffTap,
  stackGear,
  swallowsDrag,
  SWIPE_PX,
  tabFor,
  tapKeepsOpen,
  tabKey,
  type GearFamily,
  type Stack,
  type StackMember,
  type WheelTab,
} from "../ui/tabWheelLayout";
import { keysHint, stepSlot } from "../ui/wheelKeys";
import { ICON, slotIcon } from "../ui/touch";
import { EMOTES } from "./emotes";
import { DROP_KEY, emoteIcon, HELD_LABEL, placeWheel, pocketIcon, ringLabel, wheelCss, wheelGeometry, type TabWheelHost, type WheelEntry } from "./wheelParts";

/** the hub's share of the wheel: it carries the tabs */
const HUB = 0.52;
/** desktop: the largest wheel, px */
const DESKTOP_MAX = 540;
/** how often the slots are rebuilt while open, s */
const REFRESH_S = 0.25;
/** a highlight never spans more than this, degrees */
const HIGHLIGHT_MAX_DEG = 60;
/** a key let go this soon after it was pressed, ms, with nothing highlighted, leaves the wheel open (a tap, not a hold) */
const TAP_MS = 250;
/** touch: a slot of the open wheel pressed and held this long drops its thing, ms (the old fan's ALT_HOLD_MS) */
const DROP_HOLD_MS = 600;

// touch: the HUD is zoomed to about 0.8, so the 60 px tabs and the ‹ › with their 8 px of extra reach are 44 px or
// more on screen, the least a finger can hit reliably; the hub's text moves down out of the taller tabs' way
const CSS = `
.rwheel.one.tabbed .slot .sb{display:block;font-size:10.5px;line-height:1.15;margin-top:2px;color:var(--muted);max-height:2.3em;overflow:hidden}
.rwheel.one.tabbed .slot.sel .sb{color:var(--ink)}
.rwheel.one.tabbed .slot .mk{display:inline-flex;align-items:center;gap:2px;margin-top:3px;padding:1px 2px;border-radius:9px;background:rgba(244,241,232,.14);font:700 11px/1 var(--f-display);letter-spacing:.04em;color:var(--sign)}
.rwheel.one.tabbed .slot.sel .mk{background:rgba(17,22,28,.18);color:var(--ink)}
.rwheel.one.tabbed .slot .mk .cy{display:inline-block;padding:2px 6px;font-size:13px;cursor:pointer}
html.touch .rwheel.one.tabbed .slot .mk{margin-top:4px}
html.touch .rwheel.one.tabbed .slot .mk .cy{position:relative;display:inline-grid;place-items:center;min-width:44px;min-height:44px;padding:0;font-size:20px}
html.touch .rwheel.one.tabbed .slot .mk .cy::after{content:"";position:absolute;inset:-8px}
.rwheel.one.tabbed .tabbar{position:absolute;transform:translateX(-50%);display:flex;gap:4px;z-index:1}
.rwheel.one.tabbed .tabbar b{font:700 13px/1 var(--f-display);letter-spacing:.12em;text-transform:uppercase;padding:6px 12px 5px;border-radius:13px;background:rgba(244,241,232,.12);color:var(--paper);cursor:pointer;white-space:nowrap}
.rwheel.one.tabbed .tabbar b .k{display:inline-block;margin-right:6px;padding:1px 4px 0;border-radius:2px;background:var(--paper);color:var(--ink);font-size:11px}
.rwheel.one.tabbed .tabbar b.on{background:var(--sign);color:var(--ink)}
.rwheel.one.tabbed .tabbar b.on .k{background:var(--ink);color:var(--sign)}
.rwheel.one.tabbed .tabbar b.off{opacity:.4}
html.touch .rwheel.one.tabbed .tabbar b{padding:0 20px;min-height:60px;display:inline-grid;place-items:center;font-size:15px;border-radius:30px}
html.touch .rwheel.one.tabbed .tabbar b .k{display:none}
html.touch .rwheel.one.tabbed .mid{transform:translateY(calc(-50% + 26px))}
html.touch .rwheel.one.tabbed .mid .c{max-height:2.1em}
.rwheel.one.tabbed .tabbar .sw{align-self:center;font:700 10px/1 var(--f-display);letter-spacing:.08em;color:var(--muted);white-space:nowrap}
html.touch .rwheel.one.tabbed .tabbar .sw{display:none}
`;

type GearMember = WheelEntry & StackMember;

export class TabWheel {
  private w: RadialWheel;
  private tabsEl: HTMLDivElement;
  private tabEls: Record<WheelTab, HTMLElement>;
  /** the key that opened it or switched the tab last (release = choose; "" = touch), whether it is still down, the tab */
  private op: { key: string; held: boolean; focus: WheelTab } | null = null;
  /** when the key that chooses on release was pressed (performance.now ms) */
  private pressAt = 0;
  /** the tab shown last: plain Tab opens on it */
  private lastTab: WheelTab = "gear";
  private members: GearMember[] = [];
  private stacks: Stack[] = [];
  private emotes: WheelEntry[] = [];
  /** what each slot of the tab shown uses (a stack's member shown, or an emote) */
  private slotEntry: (WheelEntry | null)[] = [];
  private off: boolean[] = [];
  /** family → key of the thing last used from it (kept between openings) */
  private last = new Map<string, string>();
  /** family → key of the thing shown while open (cycling changes it; using it makes it `last`) */
  private view = new Map<string, string>();
  private refreshT = 0;
  /** a press on the wheel: where, and on which slot or the hub (for a swipe); swallowed = a tab or ‹ › took it */
  private press: { x: number; y: number; i: number; swallowed: boolean } | null = null;
  /** a finger pressed on gear slot i of the open wheel (-1 = none) since t, at x, y: held long enough, it drops the thing */
  private rest = { i: -1, t: 0, x: 0, y: 0 };

  constructor(private host: TabWheelHost) {
    wheelCss();
    if (!document.getElementById("tabwheel-css")) {
      const st = document.createElement("style");
      st.id = "tabwheel-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.w = new RadialWheel(host.hudRoot, "", "", {
      cls: "one tabbed",
      hover: true,
      evenArc: true,
      noStick: true,
      keepKeyed: true,
      maxArcDeg: HIGHLIGHT_MAX_DEG,
    });
    const el = this.w.element;
    this.tabsEl = document.createElement("div");
    this.tabsEl.className = "tabbar";
    this.tabsEl.innerHTML = `<b data-tab="gear"><span class="k">I</span>Gear</b><span class="sw">Q · RMB</span><b data-tab="emotes"><span class="k">Y</span>Emotes</b>`;
    el.append(this.tabsEl);
    this.tabEls = { gear: this.tabsEl.children[0] as HTMLElement, emotes: this.tabsEl.children[2] as HTMLElement };
    // a right click switches the tab (wheels.ts); with a free pointer no browser menu either
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    this.w.onClick = (i) => this.commit(i);
    this.w.onCentre = () => this.close();
    // before the wheel's own press handling: the tabs, the ‹ › of a stack, a swipe across a stack
    el.addEventListener("pointerdown", (e) => this.pointerDown(e), true);
    el.addEventListener("pointerup", (e) => this.pointerUp(e), true);
    el.addEventListener(
      "pointermove",
      (e) => {
        const r = this.rest;
        if (r.i >= 0 && Math.hypot(e.clientX - r.x, e.clientY - r.y) > SWIPE_PX) r.i = -1;
      },
      true,
    );
    // the mouse wheel steps through the highlighted stack, and never zooms the camera behind the open wheel
    addEventListener(
      "wheel",
      (e) => {
        if (!this.op) return;
        e.preventDefault();
        e.stopPropagation();
        const sel = this.w.selected;
        if (e.deltaY && sel >= 0 && this.stacked(sel)) this.cycle(sel, e.deltaY > 0 ? 1 : -1);
      },
      { capture: true, passive: false },
    );
    addEventListener("resize", () => this.op && this.place());
  }

  get isOpen(): boolean {
    return !!this.op;
  }

  /** For tests (window.__levi.wheels.info while it is open). */
  get info(): {
    open: "tabs";
    group: null;
    labels: string[];
    off: boolean[];
    sel: number;
    focus: WheelTab;
    keys: string[];
    stacks: { fam: GearFamily; at: number; of: number; labels: string[] }[];
  } {
    const focus = this.op?.focus ?? "gear";
    return {
      open: "tabs",
      group: null,
      labels: this.slotEntry.map((e) => e?.label ?? ""),
      off: this.off.slice(),
      sel: this.w.selected,
      focus,
      keys: this.slotEntry.map((_, i) => (i < 9 ? String(i + 1) : i === 9 ? "0" : "")),
      stacks:
        focus === "gear"
          ? this.stacks.map((st) => ({ fam: st.fam, at: st.at, of: st.members.length, labels: st.members.map((m) => this.members[m].label) }))
          : [],
    };
  }

  slotPoint(i: number): { x: number; y: number } | null {
    if (!this.op) return null;
    const el = this.w.element;
    const r = el.getBoundingClientRect();
    if (i < 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const s = el.querySelector<HTMLElement>(`.slot[data-i="${i}"]`);
    if (!s) return null;
    const b = s.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }

  private canOpen(s: SimState): boolean {
    return !s.blackout && (this.host.canGear(s) || this.host.canEmote(s));
  }

  /** Open on a tab (null = the tab used last). key = the key held ("" = touch: open until a tap). */
  open(tab: WheelTab | null, key: string): boolean {
    const s = this.host.getState();
    if (!this.canOpen(s)) return false;
    let focus = tab ?? this.lastTab;
    if (focus === "emotes" && !this.host.canEmote(s)) focus = "gear";
    if (focus === "gear" && !this.host.canGear(s)) focus = "emotes";
    this.op = { key, held: key !== "", focus };
    this.lastTab = focus;
    this.pressAt = performance.now();
    this.refreshT = REFRESH_S;
    this.view = new Map(this.last);
    this.build(s);
    this.w.open(this.slotsShown());
    this.place();
    this.retitle();
    document.documentElement.classList.add("wheel-open");
    this.host.setInput(false);
    return true;
  }

  /** A key while open. Always true: the open wheel takes every key. */
  onPress(code: string, repeat = false): boolean {
    const op = this.op;
    if (!op) return false;
    const w = this.w;
    if (code === "Escape" || code === "Backspace") {
      this.close();
      return true;
    }
    if (code === DROP_KEY) {
      if (!repeat && w.selected >= 0) this.dropAt(w.selected);
      return true;
    }
    const to = tabFor(code, { tab: op.focus, openKey: op.key, held: op.held, repeat });
    if (to) {
      // Q only switches; Y, I and Tab also become the key whose release chooses
      this.switchTab(to, code === "KeyQ" ? null : code);
      return true;
    }
    const k = tabKey(code, {
      slots: this.slotEntry.length,
      sel: w.selected,
      stacked: (i) => this.stacked(i),
      off: (i) => this.off[i],
      keyHighlighted: w.keyHighlighted,
    });
    switch (k.a) {
      case "pick":
        this.commit(k.i);
        break;
      case "highlight":
        w.highlight(k.i, true);
        break;
      case "cycle":
        this.cycle(w.selected, k.d);
        break;
      case "step": {
        const i = stepSlot(this.off, w.selected, k.d);
        if (i >= 0) w.highlight(i, true);
        break;
      }
      case "commit":
        this.commit(w.selected);
        break;
    }
    return true;
  }

  onRelease(code: string): void {
    const op = this.op;
    if (!op || code !== op.key) return;
    op.held = false;
    const sel = this.w.selected;
    if (sel >= 0) this.commit(sel);
    else if (performance.now() - this.pressAt > TAP_MS || !tapKeepsOpen(this.host.getState().player)) this.close();
  }

  move(dx: number, dy: number): void {
    this.w.move(dx, dy);
  }

  /** A click with a locked pointer: use the highlight, or close with nothing highlighted. */
  click(): void {
    const sel = this.w.selected;
    if (sel >= 0) this.commit(sel);
    else this.close();
  }

  /** A right click: the other tab. */
  toggleTab(): void {
    if (this.op) this.switchTab(otherTab(this.op.focus), null);
  }

  update(dt: number): void {
    if (!this.op) return;
    const r = this.rest;
    if (r.i >= 0 && performance.now() - r.t >= DROP_HOLD_MS) {
      const i = r.i;
      r.i = -1;
      this.dropAt(i);
      if (!this.op) return;
    }
    this.refreshT -= dt;
    if (this.refreshT > 0) return;
    this.refreshT = REFRESH_S;
    const s = this.host.getState();
    if (!this.canOpen(s) || movedOffTap({ held: this.op.held, key: this.op.key, player: s.player })) return this.close();
    const n = this.slotEntry.length;
    this.build(s);
    this.w.setSlots(this.slotsShown());
    if (n !== this.slotEntry.length) this.place();
  }

  slide(x: number, y: number): void {
    if (!this.op) return;
    const i = this.w.pointAt(x, y);
    if (i !== this.w.selected) this.w.highlight(i >= 0 ? i : -1);
  }

  lift(x: number, y: number): boolean {
    this.rest.i = -1;
    if (!this.op) return false;
    const i = this.w.pointAt(x, y);
    if (i < 0 || this.off[i]) return false;
    this.commit(i);
    return true;
  }

  close(): void {
    if (!this.op) return;
    this.op = null;
    this.press = null;
    this.rest.i = -1;
    this.w.close();
    document.documentElement.classList.remove("wheel-open");
    this.host.setInput(true);
  }

  /** Number key n with the wheel closed: what Gear slot n shows (the thing last used from its stack). */
  hotkeyEntry(n: number): WheelEntry | null {
    const s = this.host.getState();
    if (!this.op) this.view = new Map(this.last);
    this.gather(s);
    const st = this.stacks[n - 1];
    if (!st) return null;
    const m = st.members[st.at];
    const e = m === undefined ? null : this.members[m];
    if (e && !e.disabled) {
      // run() through here, so the stack remembers it as the last one used
      const run = e.run;
      return { ...e, run: () => (this.last.set(st.fam, e.key), run?.()) };
    }
    return e;
  }

  // ------------------------------------------------------------------ inside

  private stacked(i: number): boolean {
    return this.op?.focus === "gear" && (this.stacks[i]?.members.length ?? 0) > 1;
  }

  private commit(i: number): void {
    const e = this.slotEntry[i];
    if (!e || e.disabled) return;
    const st = this.op?.focus === "gear" ? this.stacks[i] : null;
    if (st) this.last.set(st.fam, this.members[st.members[st.at]].key);
    this.close();
    e.run?.();
  }

  /** Drop the thing gear slot i shows (a stack: the member shown), if it can go: the wheel closes first. */
  private dropAt(i: number): void {
    const entry = this.op?.focus === "gear" ? this.slotEntry[i] : undefined;
    if (entry?.disabled) return;
    const what = entry?.what;
    if (!what || !this.host.canDrop(what)) return;
    this.close();
    this.host.drop(what);
  }

  /** A finger pressed slot i of the open wheel (-1 = none there): the hold starts over. */
  private restOn(i: number, x: number, y: number): void {
    const r = this.rest;
    r.i = i >= 0 && this.op?.focus === "gear" && this.slotEntry[i]?.what ? i : -1;
    r.t = performance.now();
    r.x = x;
    r.y = y;
  }

  /** Show the next (d = 1) or previous thing of the stack in slot i; the highlight stays on it. */
  private cycle(i: number, d: 1 | -1): void {
    const st = this.stacks[i];
    if (!st || st.members.length < 2 || this.op?.focus !== "gear") return;
    st.at = cycleAt(st, d);
    this.view.set(st.fam, this.members[st.members[st.at]].key);
    this.pickEntries();
    const keyed = this.w.keyHighlighted;
    this.w.setSlots(this.slotsShown());
    this.w.highlight(i, keyed);
  }

  /** Show a tab; key (null = leave it) becomes the key whose release chooses. */
  private switchTab(to: WheelTab, key: string | null): void {
    const op = this.op!;
    const s = this.host.getState();
    if (key !== null) {
      op.key = key;
      op.held = key !== "";
      this.pressAt = performance.now();
    }
    // the same tab, or one with nothing to do here (no emotes on skis): it stays as it is
    if (to === op.focus || (to === "emotes" && !this.host.canEmote(s)) || (to === "gear" && !this.host.canGear(s))) return;
    op.focus = to;
    this.lastTab = to;
    this.build(s);
    this.w.setSlots(this.slotsShown());
    this.place();
    this.retitle();
  }

  /** The gear members and their stacks. */
  private gather(s: SimState): void {
    const h = this.host;
    const gear = h.gear(s);
    const fixed = Math.min(h.fixedCount, gear.length);
    const guns = h.guns(s);
    const wp = s.crime?.weapon ?? null;
    // with guns of your own the weapon stack has one entry per gun; the fixed weapon slot then only stays for a bat or
    // a shovel in hand (put it down), since drawing a gun drops that
    const gunSlot = guns.length > 0;
    const melee = !!wp && !isGun(wp.id);
    const c = s.carry;
    const p = s.player;
    const held = [!!c?.hand, !!c?.smoke, !!wp, false, false, p.mode === "ski" && !!p.butt, false, p.mode === "ski" && !p.butt, false];
    const out: GearMember[] = [];
    for (let i = 0; i < gear.length; i++) {
      const g = gear[i];
      if (i === 2 && gunSlot && !melee) continue;
      const m = i < fixed ? fixedMember(i) : { ...extraMember(g.label, (g as { group?: string }).group), rank: 1 };
      out.push({
        ...g,
        ...m,
        held: i < fixed ? held[i] : HELD_LABEL.test(g.label),
        icon: i < fixed ? ICON[slotIcon(g.label)] : pocketIcon(g.label),
      });
    }
    if (gunSlot) for (const g of guns) out.push({ ...g, fam: "weapon", key: g.id ?? g.label, rank: 0, icon: ICON.gun, held: !!wp && g.id === `gun:${wp.id}` });
    this.members = out;
    this.stacks = stackGear(out, this.view);
  }

  private build(s: SimState): void {
    this.gather(s);
    const h = this.host;
    const can = h.canEmote(s);
    const playing = h.playing();
    const why = s.player.mode === "ski" ? "not on skis" : s.interior ? "not sitting down" : "not now";
    this.emotes = h.emotes(s);
    for (let i = 0; i < this.emotes.length; i++) {
      const e = this.emotes[i];
      e.icon = emoteIcon(e.label);
      e.held = (i < EMOTES.length && EMOTES[i].id === playing) || HELD_LABEL.test(e.label);
      if (!can) {
        e.disabled = true;
        e.sub = why;
      }
    }
    this.pickEntries();
  }

  /** What each slot of the tab shown uses: a stack's member shown, or an emote. */
  private pickEntries(): void {
    if (this.op?.focus === "emotes") this.slotEntry = this.emotes;
    else this.slotEntry = this.stacks.map((st) => (st.members.length ? this.members[st.members[st.at]] : null));
    this.off = this.slotEntry.map((e) => !e || !!e.disabled);
  }

  private slotsShown(): WheelSlot[] {
    const gear = this.op?.focus !== "emotes";
    const touch = document.documentElement.classList.contains("touch");
    return this.slotEntry.map((e, i) => {
      const st = gear ? this.stacks[i] : null;
      if (!e) return { icon: "", label: st ? FAMILY_NAME[st.fam] : "", disabled: true };
      const n = st?.members.length ?? 0;
      return {
        icon: e.icon,
        label: ringLabel(e.label),
        full: e.label,
        sub: e.sub,
        disabled: e.disabled,
        held: e.held,
        stack: n > 1 && st ? { at: st.at + 1, of: n } : undefined,
        // the hub's second line for the highlighted thing: G, or on a phone pressing and holding it on the open wheel
        alt: gear && e.alt ? (touch ? { key: "Press & hold", text: e.alt.text } : e.alt) : undefined,
      };
    });
  }

  private retitle(): void {
    const op = this.op!;
    const touch = document.documentElement.classList.contains("touch");
    const n = this.slotEntry.length;
    const stacks = op.focus === "gear" && this.stacks.some((st) => st.members.length > 1);
    const hint = touch
      ? stacks
        ? "Swipe here: tab · ‹ ›: next in a stack"
        : "Swipe here: tab · tap here: close"
      : `${keysHint(n)} · RMB / Q: tab${stacks ? " · ↑↓ / wheel: stack" : ""}`;
    this.w.retitle("", hint, "…");
    const s = this.host.getState();
    this.tabEls.gear.classList.toggle("on", op.focus === "gear");
    this.tabEls.emotes.classList.toggle("on", op.focus === "emotes");
    this.tabEls.gear.classList.toggle("off", !this.host.canGear(s));
    this.tabEls.emotes.classList.toggle("off", !this.host.canEmote(s));
  }

  private place(): void {
    const g = wheelGeometry(HUB, DESKTOP_MAX);
    placeWheel(this.w, g, HUB, this.slotEntry.length);
    // the tabs across the top of the hub, inside its rim
    const t = this.tabsEl.style;
    t.left = `${g.w / 2}px`;
    t.top = `${g.h / 2 - g.hubH / 2 + Math.max(10, g.hubH * 0.1)}px`;
  }

  // ------------------------------------------------------------------ pointer: tabs, ‹ ›, swipes

  private pointerDown(e: PointerEvent): void {
    if (!this.op) return;
    const t = e.target as HTMLElement;
    const tab = t.closest<HTMLElement>(".tabbar b");
    const arrow = t.closest<HTMLElement>(".mk .cy");
    if (tab || arrow) {
      e.preventDefault();
      e.stopPropagation();
      this.press = { x: e.clientX, y: e.clientY, i: -1, swallowed: true };
      if (tab) this.switchTab(tab.dataset.tab === "emotes" ? "emotes" : "gear", null);
      else {
        const i = Number(arrow!.closest<HTMLElement>(".slot")?.dataset.i ?? -1);
        if (i >= 0) this.cycle(i, arrow!.dataset.d === "-1" ? -1 : 1);
      }
      return;
    }
    this.press = { x: e.clientX, y: e.clientY, i: this.w.pointAt(e.clientX, e.clientY), swallowed: false };
    if (e.pointerType !== "mouse") this.restOn(this.press.i, e.clientX, e.clientY);
  }

  private pointerUp(e: PointerEvent): void {
    const p = this.press;
    this.press = null;
    this.rest.i = -1;
    if (!this.op || !p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    // sideways across a stack: its next thing; across the middle: the other tab (instead of closing). A slanted drag
    // that ends on the stack it began on is neither, and uses nothing; one that slides onto another slot chooses it
    const onStack = p.i >= 0 && this.stacked(p.i);
    const swipe = isSwipe(dx, dy) && (onStack || p.i === AT_HUB);
    const slanted = swallowsDrag({
      from: p.i,
      to: this.w.pointAt(e.clientX, e.clientY),
      stacked: onStack,
      swipe,
      moved: Math.hypot(dx, dy),
    });
    if (!p.swallowed && !swipe && !slanted) return;
    e.preventDefault();
    e.stopPropagation();
    if (swipe && p.i === AT_HUB) this.toggleTab();
    else if (swipe) this.cycle(p.i, dx > 0 ? 1 : -1);
  }
}
