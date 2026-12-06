/**
 * The choice wheel: conversations, counters, desks and machines as a radial wheel over the game, opened with a tap
 * of E and open until a choice ends it or the player leaves. It shows choices; what a choice does is the caller's
 * business (onPick pushes the commands). It knows nothing of game state: main.ts puts the
 * speaker's line on the prompt line and hands the wallet in through tick().
 *
 * Long lists (more than ten) become a ring of groups first, by each choice's `group` (src/ui/choiceLayout.ts). A
 * counter (`stay`) stays open after a purchase, on the same ring, so you can buy again. Keys: see choiceKey().
 * Touch: the wheel stretches into a wide ellipse on a landscape phone; tap a slot (or slide to it), tap the middle
 * to go back, × leaves.
 */
import { RadialWheel, type WheelGeometry, type WheelSlot } from "./radialWheel";
import { choiceKey, layoutChoices, stepSlot } from "./choiceLayout";
import { keysHint, type WheelNode } from "./wheelKeys";
import { stripEmoji } from "./theme";

export interface Choice {
  id: string;
  /** the label on the wheel: short (choiceLayout LABEL_MAX) */
  label: string;
  /** the whole text, shown in the hub while highlighted */
  full?: string;
  /** small second line: a price, a reward, a state */
  sub?: string;
  /** what it costs, euros (summarised on a group's slot) */
  price?: number;
  /** can't be chosen right now (can't afford it, sold out) */
  disabled?: boolean;
  /** which group it sits in once the list is long enough to be grouped (ChoiceSpec.groups id) */
  group?: string;
}

export interface ChoiceGroup {
  id: string;
  label: string;
  /** shown in the hub while the group is highlighted */
  full?: string;
}

export interface ChoiceSpec<C extends Choice = Choice> {
  /** the hub's title: who you talk to, the counter, the machine */
  title: string;
  /** what they say, on the prompt line while the wheel is open (main.ts keeps it in state.venueLine, so the sim and
   *  callers can change it while it is open) */
  line?: string;
  choices: C[];
  /** the groups of a long list, in ring order (clockwise from the top), and where unknown ones go */
  groups?: readonly ChoiceGroup[];
  rest?: ChoiceGroup;
  /** a counter: stays open after a choice, on the same ring */
  stay?: boolean;
  /** with stay: the choices after which it closes all the same (they start something elsewhere) */
  leaves?(c: C): boolean;
  /** prices are involved: show what is in the wallet in the hub */
  wallet?: boolean;
  /** opening with the key of the wheel already open refreshes it in place (ring and highlight kept). Default: title */
  key?: string;
  /** the hub's big line while nothing is highlighted */
  idle?: string;
  /** a counter's fresh choices after a purchase (money, stock and pockets changed) */
  rebuild?(): C[];
  /** the wheel closes by itself once this is false (walked away, left the building) */
  keep?(): boolean;
  onPick(c: C): void;
  /** Esc / the hub on the first ring: back to what opened this one (it opens its own wheel) */
  onBack?(): void;
  /** the wheel went away without a choice ending it: E, Esc, ×, walked off, closed by code */
  onLeave?(): void;
}

export interface ChoiceHooks {
  /** a wheel was opened or refreshed (main.ts: the line) */
  shown(spec: ChoiceSpec): void;
  /** the first wheel opened: the game stops taking input */
  opened(): void;
  /** the last wheel closed: the game takes input again */
  closed(): void;
}

const CSS = `
.rwheel.choice{touch-action:none}
.rwheel.choice .ring,.rwheel.choice .hl{-webkit-mask:radial-gradient(closest-side,transparent 0 48.5%,#000 49% 99.3%,transparent 99.8%);mask:radial-gradient(closest-side,transparent 0 48.5%,#000 49% 99.3%,transparent 99.8%)}
.rwheel.choice .slot{width:var(--sw,110px);margin:0 0 0 calc(var(--sw,110px) / -2);transform:translateY(-50%)}
.rwheel.choice .slot .lb{font:700 15px/1.05 var(--f-display);letter-spacing:.03em;padding-top:1px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rwheel.choice .slot .sb{font:600 12px/1.15 var(--f-body);color:var(--sign);margin-top:3px}
.rwheel.choice .slot.sel .sb{color:var(--ink)}
.rwheel.choice .slot.off{opacity:.42}
.rwheel.choice .stick{display:none}
.rwheel.choice .mid .t{line-height:1.15}
.rwheel.choice .mid .c{font:700 19px/1.05 var(--f-display);max-height:3.2em;overflow:hidden;min-height:0}
html.touch .rwheel.choice .slot .n{display:none}
html.touch .rwheel.choice .slot .lb{font-size:14px}
html.phone .rwheel.choice{transform:scale(.96)}
html.phone .rwheel.choice.show{transform:none}
html.touch.choice-open .ui .hud-prompt{bottom:6px!important;max-width:calc(100vw - 120px)}
html.phone.choice-open .ui .hud-prompt{zoom:.8}
html.tc-dup.choice-open .ui .hud-prompt{visibility:visible}
html.choice-open .nt-ban,html.choice-open .ui .toasts{visibility:hidden}
html.choice-open:not(.touch) .ui .hud-prompt{top:var(--choice-below,auto)!important;bottom:auto!important}
html.touch.choice-open .ui .hud-tl{visibility:hidden}
`;

/** the hub's share of the wheel's width and height */
const HUB = 0.5;
/** desktop: the largest wheel, px, and what is kept free below it for the prompt line (two lines) and above it */
const DESKTOP_MAX = 480;
const PROMPT_ROOM = 190;
const TOP_ROOM = 16;
/** how long after a pick a line counts as its answer */
const PICK_ANSWER_MS = 1500;
/** desktop: between the wheel's lower edge and the speaker's line */
const PROMPT_GAP = 12;
/** a wheel of two or three choices lights its slot, not half the screen */
const HIGHLIGHT_MAX_DEG = 90;
/** touch: the speaker's line sits below the wheel, at the bottom edge (the buttons are hidden while it is open) */
const TOUCH_LINE_ROOM = 62;
const TOUCH_TOP = 8;

type Ring = { node: WheelNode | null; choice: number };

export class ChoiceWheel {
  private w: RadialWheel;
  private spec: ChoiceSpec | null = null;
  private nodes: WheelNode[] | null = null;
  /** the group shown (null = the first ring) */
  private grp: string | null = null;
  /** what each slot of the ring shown stands for */
  private ring: Ring[] = [];
  private shownIds: string[] = [];
  /** the highlight came from the keys (E chooses only that; a hovering mouse must not buy anything with E) */
  private keyed = false;
  /** a counter was used: rebuild it on the next tick, after the sim has run the command */
  private dirty = false;
  private money = Number.NaN;
  /** when the last pick was made (performance.now) and how many there have been */
  private pickedAt = -1e9;
  private picks = 0;
  private geo: WheelGeometry = { w: DESKTOP_MAX, h: DESKTOP_MAX, hubW: DESKTOP_MAX * HUB, hubH: DESKTOP_MAX * HUB, rx: 180, ry: 180 };

  constructor(
    parent: HTMLElement,
    private hooks: ChoiceHooks,
  ) {
    if (!document.getElementById("choice-css")) {
      const st = document.createElement("style");
      st.id = "choice-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.w = new RadialWheel(parent, "", "", { cls: "choice", hover: true, maxArcDeg: HIGHLIGHT_MAX_DEG });
    this.w.onClick = (i) => this.choose(i);
    this.w.onCentre = () => this.back(true);
    addEventListener("resize", () => this.spec && this.place());
  }

  get isOpen(): boolean {
    return !!this.spec;
  }

  /** The open wheel's key (ChoiceSpec.key, else its title; "" = none). */
  get openKey(): string {
    return this.spec ? (this.spec.key ?? this.spec.title) : "";
  }

  /** The open wheel's latest pick, while its answer may still be coming (the sim runs a command on its next tick); 0 = none. */
  get recentPick(): number {
    return this.spec && performance.now() - this.pickedAt < PICK_ANSWER_MS ? this.picks : 0;
  }

  /** The open wheel's title ("" = none). */
  get title(): string {
    return this.spec?.title ?? "";
  }

  /** Open a wheel, or refresh the one open if it has the same key (ring and highlight kept). */
  open<C extends Choice>(spec: ChoiceSpec<C>): void {
    const prev = this.spec;
    const same = !!prev && (prev.key ?? prev.title) === (spec.key ?? spec.title);
    this.spec = spec;
    this.dirty = false;
    if (!prev) {
      document.documentElement.classList.add("choice-open");
      this.hooks.opened();
    }
    if (!same) {
      this.grp = null;
      this.keyed = false;
      this.w.open([]);
      this.place();
    }
    this.relayout(same);
    this.hooks.shown(this.spec);
  }

  /** Close by code (counts as leaving: onLeave runs). */
  close(): void {
    this.end(true);
  }

  /** Every 0.1 s while playing: the wallet, a counter's rebuild after a purchase, keep(). */
  tick(money: number): void {
    const s = this.spec;
    if (!s) return;
    if (s.keep && !s.keep()) return this.end(true);
    // money moved (a purchase, a refund, a tip): what can be afforded changed
    if (s.rebuild && Math.round(money) !== Math.round(this.money)) this.dirty = true;
    this.money = money;
    if (this.dirty && s.rebuild) {
      this.dirty = false;
      s.choices = s.rebuild();
      this.relayout(true);
    }
    const foot = s.wallet ? `You have €${Math.round(money)}` : "";
    if (this.w.foot !== foot) {
      this.w.foot = foot;
      this.w.highlight(this.w.selected);
    }
  }

  /** A key while open. Always true: the open wheel takes every key (number keys never leak into the game). */
  key(code: string): boolean {
    const s = this.spec;
    if (!s) return false;
    const sel = this.w.selected;
    const k = choiceKey(code, {
      highlighted: sel >= 0,
      keyHighlighted: sel >= 0 && this.keyed,
      canBack: !!this.grp || !!s.onBack,
      slots: this.ring.length,
    });
    switch (k.a) {
      case "pick":
        if (this.w.digit(code) >= 0) this.choose(k.i);
        break;
      case "step": {
        const i = stepSlot(
          this.ring.map((_, j) => this.slotOff(j)),
          sel,
          k.d,
        );
        if (i >= 0) {
          this.w.highlight(i);
          this.keyed = true;
        }
        break;
      }
      case "commit":
        if (sel >= 0) this.choose(sel);
        break;
      case "back":
        this.back(false);
        break;
      case "leave":
        this.end(true);
        break;
    }
    return true;
  }

  /** For tests (window.__levi.choice): what is on screen. */
  get info(): { open: boolean; title: string; group: string | null; labels: string[]; ids: string[]; subs: string[]; off: boolean[]; sel: number } {
    const slots = this.slotsShown();
    return {
      open: this.isOpen,
      title: this.title,
      group: this.grp,
      labels: slots.map((q) => q.label),
      ids: this.shownIds.slice(),
      subs: slots.map((q) => q.sub ?? ""),
      off: slots.map((q) => !!q.disabled),
      sel: this.w.selected,
    };
  }

  /** For tests: the screen point of slot i of the ring shown (to tap it), or of the hub (i = -1). */
  slotPoint(i: number): { x: number; y: number } | null {
    const el = this.w.element;
    if (!this.spec) return null;
    const r = el.getBoundingClientRect();
    if (i < 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const s = el.querySelector<HTMLElement>(`.slot[data-i="${i}"]`);
    if (!s) return null;
    const b = s.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }

  // ------------------------------------------------------------------ rings

  private relayout(keep: boolean): void {
    const s = this.spec!;
    const rest = s.rest ?? { id: "other", label: "Other" };
    const groups = s.groups ?? [];
    this.nodes = layoutChoices(s.choices, groups, rest);
    if (this.grp && !this.groupNode(this.grp)) this.grp = null;
    const before = keep ? this.shownIds[this.w.selected] : undefined;
    const at = this.w.selected;
    this.buildRing();
    const slots = this.slotsShown();
    this.sizeSlots();
    this.w.setSlots(slots);
    const keyed = this.keyed;
    this.retitle(); // (clears the highlight)
    // a refresh keeps the highlight only on the same thing in the same place (a new set of choices starts clean)
    if (before !== undefined && this.shownIds[at] === before && !slots[at]?.disabled) {
      this.w.highlight(at);
      this.keyed = keyed;
    } else this.keyed = false;
  }

  private groupNode(id: string): Extract<WheelNode, { kind: "group" }> | null {
    const n = this.nodes?.find((x) => x.kind === "group" && x.id === id);
    return n && n.kind === "group" ? n : null;
  }

  private buildRing(): void {
    const s = this.spec!;
    const g = this.grp ? this.groupNode(this.grp) : null;
    if (!this.nodes) this.ring = s.choices.map((_, i) => ({ node: null, choice: i }));
    else if (g) this.ring = g.items.map((i) => ({ node: null, choice: i }));
    else this.ring = this.nodes.map((n) => (n.kind === "item" ? { node: null, choice: n.item } : { node: n, choice: -1 }));
    this.shownIds = this.ring.map((r) => (r.node && r.node.kind === "group" ? `group:${r.node.id}` : s.choices[r.choice].id));
  }

  private slotOff(j: number): boolean {
    const r = this.ring[j];
    return !r.node && !!this.spec!.choices[r.choice].disabled;
  }

  private slotsShown(): WheelSlot[] {
    const s = this.spec;
    if (!s) return [];
    const groups = s.groups ?? [];
    return this.ring.map((r): WheelSlot => {
      const node = r.node;
      if (node && node.kind === "group") {
        const items = node.items.map((i) => s.choices[i]);
        const prices = items.filter((c) => c.price !== undefined && !c.disabled).map((c) => c.price!);
        const def = groups.find((q) => q.id === node.id) ?? (s.rest?.id === node.id ? s.rest : undefined);
        return {
          icon: "",
          label: node.label,
          full: def?.full,
          sub: prices.length ? `from €${Math.min(...prices)}` : `${items.length} more`,
        };
      }
      const c = s.choices[r.choice];
      return { icon: "", label: stripEmoji(c.label), full: c.full ? stripEmoji(c.full) : undefined, sub: c.sub, disabled: c.disabled };
    });
  }

  private retitle(): void {
    const s = this.spec!;
    const touch = document.documentElement.classList.contains("touch");
    const g = this.grp ? this.groupNode(this.grp) : null;
    const canBack = !!g || !!s.onBack;
    const n = this.ring.length;
    const hint = touch ? (canBack ? "Tap here to go back" : "Tap to choose") : `${keysHint(n)}${canBack ? " · Esc back" : " · E leave"}`;
    this.w.retitle(g ? `${stripEmoji(s.title)} › ${g.label}` : stripEmoji(s.title), hint, s.idle ?? "…");
    if (this.keyed && this.w.selected < 0) this.keyed = false;
  }

  private choose(j: number): void {
    const s = this.spec;
    const r = this.ring[j];
    if (!s || !r) return;
    if (r.node && r.node.kind === "group") {
      this.grp = r.node.id;
      this.keyed = false;
      this.buildRing();
      this.sizeSlots();
      this.w.setSlots(this.slotsShown());
      this.w.highlight(-1);
      this.retitle();
      return;
    }
    const c = s.choices[r.choice];
    if (!c || c.disabled) return;
    this.pickedAt = performance.now();
    this.picks++;
    s.onPick(c);
    // the pick may have opened another wheel (that one stays); otherwise a counter stays, anything else closes
    if (this.spec !== s) return;
    if (s.stay && !s.leaves?.(c)) this.dirty = true;
    else this.end(false);
  }

  /** Esc / Backspace / the hub. From the hub with nowhere to go back to, it leaves. */
  private back(hub: boolean): void {
    const s = this.spec;
    if (!s) return;
    if (this.grp) {
      this.grp = null;
      this.keyed = false;
      this.buildRing();
      this.sizeSlots();
      this.w.setSlots(this.slotsShown());
      this.w.highlight(-1);
      this.retitle();
    } else if (s.onBack) s.onBack();
    else if (hub) this.end(true);
  }

  private end(leave: boolean): void {
    const s = this.spec;
    if (!s) return;
    this.spec = null;
    this.nodes = null;
    this.ring = [];
    this.shownIds = [];
    this.grp = null;
    this.w.close();
    document.documentElement.classList.remove("choice-open");
    this.hooks.closed();
    if (leave) s.onLeave?.();
  }

  /** Size the wheel for the screen: a circle above the prompt line on a desktop, a wide ellipse on a landscape phone. */
  private place(): void {
    const vw = innerWidth,
      vh = innerHeight;
    let g: WheelGeometry;
    if (document.documentElement.classList.contains("touch")) {
      const h = Math.max(200, vh - TOUCH_LINE_ROOM - TOUCH_TOP);
      const w = Math.min(vw - 24, Math.max(h, h * 2.1));
      g = { w, h, hubW: w * HUB, hubH: h * HUB, rx: (w * (1 + HUB)) / 4, ry: (h * (1 + HUB)) / 4, top: TOUCH_TOP + h / 2 };
    } else {
      const d = Math.max(320, Math.min(DESKTOP_MAX, vh - PROMPT_ROOM - TOP_ROOM));
      g = {
        w: d,
        h: d,
        hubW: d * HUB,
        hubH: d * HUB,
        rx: (d * (1 + HUB)) / 4,
        ry: (d * (1 + HUB)) / 4,
        top: Math.min(vh / 2, TOP_ROOM + d / 2 + Math.max(0, (vh - PROMPT_ROOM - TOP_ROOM - d) / 2)),
      };
      // the speaker's line hangs from the wheel's lower edge, so however many lines it wraps to it never covers the wheel
      document.documentElement.style.setProperty("--choice-below", `${Math.round(g.top! + d / 2 + PROMPT_GAP)}px`);
    }
    this.geo = g;
    this.sizeSlots();
    this.w.setGeometry(g);
  }

  private sizeSlots(): void {
    this.w.element.style.setProperty("--sw", `${Math.round(slotWidth(this.geo, this.ring.length || 8))}px`);
  }
}

/** How wide a slot's text may be: most of the room between it and its neighbours, within reason. */
function slotWidth(g: WheelGeometry, n: number): number {
  const around = (2 * Math.PI * Math.min(g.rx, g.ry * 1.6)) / Math.max(n, 3);
  return Math.max(88, Math.min(150, around * 0.86));
}
