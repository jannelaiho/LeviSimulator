import { RadialWheel, type WheelGeometry, type WheelSlot } from "./radialWheel";
import { choiceKey, layoutChoices, refusal, stepSlot } from "./choiceLayout";
import { keysHint, type WheelNode } from "./wheelKeys";
import { keyText, padButtons } from "./keyLayout";
import { stripEmoji } from "./theme";

export interface Choice {
  id: string;
  label: string;
  full?: string;
  sub?: string;
  price?: number;
  disabled?: boolean;
  group?: string;
}

export interface ChoiceGroup {
  id: string;
  label: string;
  full?: string;
}

export interface ChoiceSpec<C extends Choice = Choice> {
  title: string;
  line?: string;
  choices: C[];
  groups?: readonly ChoiceGroup[];
  rest?: ChoiceGroup;
  stay?: boolean;
  leaves?(c: C): boolean;
  wallet?: boolean;
  key?: string;
  idle?: string;
  rebuild?(): C[];
  keep?(): boolean;
  onPick(c: C): void;
  onBack?(): void;
  onLeave?(): void;
}

const REFUSED_MS = 2500;

export interface ChoiceHooks {
  shown(spec: ChoiceSpec): void;
  opened(): void;
  closed(): void;
}

const CSS = `
.rwheel.choice{touch-action:none}
.rwheel.choice .ring,.rwheel.choice .hl{-webkit-mask:radial-gradient(closest-side,transparent 0 48.5%,#000 49% 99.3%,transparent 99.8%);mask:radial-gradient(closest-side,transparent 0 48.5%,#000 49% 99.3%,transparent 99.8%)}
.rwheel.choice .slot{container-type:inline-size;width:var(--sw,110px);margin:0 0 0 calc(var(--sw,110px) / -2);transform:translateY(-50%)}
.rwheel.choice .hub{padding:1px;background-clip:content-box;box-shadow:none}
.rwheel.choice .slot.side{width:var(--side);margin-left:calc(var(--side) / -2)}
html.touch .rwheel.choice .slot.side.long{width:var(--sw,110px);margin-left:calc(var(--sw,110px) / -2)}
.rwheel.choice .slot .lb{font:600 15px/1.05 var(--f-display);padding-top:1px;padding-bottom:.15em;margin-bottom:-.15em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rwheel.choice .slot .lb.wrap{width:72%;margin-inline:auto}
.rwheel.choice .slot .sb{font:600 12px/1.15 var(--f-body);color:var(--sign);margin-top:3px}
.rwheel.choice .slot.sel .sb{color:var(--ink)}
.rwheel.choice .slot.off .sb{color:inherit}
.rwheel.choice .stick{display:none}
.rwheel.choice .mid .t{line-height:1.15}
.rwheel.choice .mid .c{font:600 19px/1.05 var(--f-display);max-height:3.2em;overflow:hidden;min-height:0}
.rwheel.choice .mid.small .c{font-size:17px}
.rwheel.choice .mid.smaller .c{font-size:15px}
html.touch .rwheel.choice .slot .n{display:none}
html.touch .rwheel.choice .slot .lb{font-size:14px}
@container (max-width:85px){.rwheel.choice .slot.side .lb,html.touch .rwheel.choice .slot.side .lb{font-size:12.5px}}
.rwheel.choice .slot .lb.tight.lb{font-size:12px}
html.touch .rwheel.choice .slot.side .lb.tight{font-size:11.5px}
html.touch.choice-open .ui .hud-prompt{bottom:6px!important;max-width:calc(100vw - 120px)}
html.phone.choice-open .ui .hud-prompt{zoom:.8}
html.tc-dup.choice-open .ui .hud-prompt{visibility:visible}
html.choice-open .nt-ban{visibility:hidden}
@media (max-width:1100px){html.choice-open:not(.touch) .ui :is(.hud-equip,.hud-tl){visibility:hidden}}
html.touch.choice-open .ui .toasts{top:4px;right:auto;bottom:auto;left:50%;transform:translateX(-50%);width:calc(100vw - 150px);align-items:center;zoom:1}
html.touch.choice-open .ui .toast{font-size:13px;line-height:1.3;text-align:center}
html.touch.choice-open .ui .toast.out{display:none}
html.choice-open:not(.touch) .ui .hud-prompt{top:var(--choice-below,auto)!important;bottom:auto!important}
html.touch.choice-open .ui .hud-tl{visibility:hidden}
`;

const HUB = 0.5;
const DESKTOP_MAX = 480;
const PROMPT_ROOM = 190;
const TOP_ROOM = 16;
const PROMPT_GAP = 12;
const HIGHLIGHT_MAX_DEG = 90;
const TOUCH_LINE_ROOM = 62;
const TOUCH_TOP = 50;
const TOUCH_MAX_H = 260;
const SIDE_GAP = 22;
const SIDE_MIN = 72;

type Ring = { node: WheelNode | null; choice: number };

export class ChoiceWheel {
  private w: RadialWheel;
  private spec: ChoiceSpec | null = null;
  private nodes: WheelNode[] | null = null;
  private grp: string | null = null;
  private ring: Ring[] = [];
  private shownIds: string[] = [];
  private keyed = false;
  private refusedUntil = 0;
  private dirty = false;
  private money = Number.NaN;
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
    this.w = new RadialWheel(parent, "", "", { cls: "choice", hover: true, maxArcDeg: HIGHLIGHT_MAX_DEG, fitLabels: true });
    this.w.onClick = (i) => this.choose(i);
    this.w.onOffClick = (i) => this.refuse(i);
    this.w.onCentre = () => this.back(true);
    addEventListener("resize", () => this.spec && this.place());
  }

  get isOpen(): boolean {
    return !!this.spec;
  }

  get openKey(): string {
    return this.spec ? (this.spec.key ?? this.spec.title) : "";
  }

  get title(): string {
    return this.spec?.title ?? "";
  }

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

  close(): void {
    this.end(true);
  }

  tick(money: number): void {
    const s = this.spec;
    if (!s) return;
    if (s.keep && !s.keep()) return this.end(true);
    if (s.rebuild && Math.floor(money) !== Math.floor(this.money)) this.dirty = true;
    this.money = money;
    if (this.refusedUntil && performance.now() > this.refusedUntil) {
      const at = this.w.selected;
      const keyed = this.keyed;
      this.retitle();
      this.w.highlight(at);
      this.keyed = keyed;
    }
    if (this.dirty && s.rebuild) {
      this.dirty = false;
      s.choices = s.rebuild();
      this.relayout(true);
    }
    const foot = s.wallet ? `You have €${Math.floor(money)}` : "";
    if (this.w.foot !== foot) {
      this.w.foot = foot;
      this.w.highlight(this.w.selected);
    }
  }

  aim(x: number, y: number): void {
    if (!this.spec) return;
    this.w.aim(x, y);
    this.keyed = this.w.selected >= 0;
  }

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
        else this.refuse(k.i);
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
    this.retitle();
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

  private retitle(why = ""): void {
    const s = this.spec!;
    this.refusedUntil = 0;
    const touch = document.documentElement.classList.contains("touch");
    const g = this.grp ? this.groupNode(this.grp) : null;
    const canBack = !!g || !!s.onBack;
    const n = this.ring.length;
    const pad = padButtons();
    const hint = touch
      ? canBack
        ? "Tap here to go back"
        : "Tap to choose"
      : pad
        ? `${pad.south} choose · ${pad.east} ${canBack ? "back" : "leave"}`
        : `${keysHint(n)}${canBack ? " · Esc back" : ` · ${keyText("E")} leave`}`;
    this.w.retitle(g ? `${stripEmoji(s.title)} › ${g.label}` : stripEmoji(s.title), hint, why || (s.idle ?? ""));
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
    s.onPick(c);
    // the pick may have opened another wheel (that one stays); otherwise a counter stays, anything else closes
    if (this.spec !== s) return;
    if (s.stay && !s.leaves?.(c)) this.dirty = true;
    else this.end(false);
  }

  private refuse(j: number): void {
    const r = this.ring[j];
    if (!this.spec || !r || !this.slotOff(j)) return;
    this.retitle(refusal(this.spec.choices[r.choice], this.money));
    this.refusedUntil = performance.now() + REFUSED_MS;
  }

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

  private place(): void {
    const vw = innerWidth,
      vh = innerHeight;
    let g: WheelGeometry;
    if (document.documentElement.classList.contains("touch")) {
      const room = Math.max(200, vh - TOUCH_LINE_ROOM - TOUCH_TOP);
      const h = Math.min(room, TOUCH_MAX_H);
      const w = Math.min(vw - 24, h * 1.9);
      g = { w, h, hubW: w * HUB, hubH: h * HUB, rx: (w * (1 + HUB)) / 4, ry: (h * (1 + HUB)) / 4, top: TOUCH_TOP + room / 2 };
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
    this.w.element.style.setProperty("--side", `${Math.round(Math.max(SIDE_MIN, (this.geo.w * (1 - HUB)) / 2 - SIDE_GAP))}px`);
  }
}

function slotWidth(g: WheelGeometry, n: number): number {
  const around = (2 * Math.PI * Math.min(g.rx, g.ry * 1.6)) / Math.max(n, 3);
  return Math.max(88, Math.min(150, around * 0.95));
}
