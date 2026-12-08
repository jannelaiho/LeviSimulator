/**
 * Emote wheel + equipment wheel (src/ui/radialWheel.ts), and the local emote state.
 *
 *   hold Y (or Tab)      emote wheel: mouse / arrows or WASD (one slot per press) / 1–9, 0 to pick, release the key
 *                        (or click, Enter, E) to play
 *   hold I (Shift+Tab)  equipment wheel: drink, smoke, weapon, hands free, phone, butt-slide, skis
 *   1–8 (wheel closed)  use that equipment slot directly (same order, clockwise from the top)
 *   Y / I / Tab (open)  swap to the other wheel in place; let go of the key that swapped to pick
 *
 * (wheelkeys) Every slot's label is its key (1–9, then 0). A wheel with more than ten entries (the equipment wheel once
 * the pockets fill up) shows a ring of groups first (src/ui/wheelKeys.ts layoutWheel): pick a group (key / click /
 * release on it / Enter), then the entry (key / click / release / I again / Enter). Esc, Backspace or a click on the
 * hub = back. The group remembers what you last used from it; with nothing highlighted, Enter or I again repeats that.
 *
 * Emotes are cosmetic (no sim state): a pose overlay on the avatar (outdoors: Avatar.emote, indoors:
 * InteriorSystem.playerOverlay), a speech bubble, and bits in the wire state so other players see them
 * (src/net/protocol.ts EMOTE_SHIFT). Any movement key, getting knocked about or a mode change cancels.
 * The equipment wheel only issues the existing commands (carry / crime / toggleSkis / swing / map).
 *
 * main.ts wiring: onPress() early in controls.onPress, onRelease() in controls.onRelease,
 * filterMouse() around controls.consumeMouse(), update() before avatar.update().
 */
import { canPutAway, skisAwayPref } from "../sim/skiStash"; // (skistash)
import { stashCommand } from "./skiStash"; // (skistash)
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { drinkName, reachable } from "../sim";
import { GUNS, WEAPONS, isGun } from "../combat/weapons";
import { ownedGuns } from "../sim/guns"; // (guns)
import type { Controls } from "./controls";
import type { Avatar } from "./avatar";
import type { NpcSystem } from "../npc";
import type { InteriorSystem } from "../interiors";
import type { Net } from "../net";
import type { CameraRig } from "./cameraRig";
import type { BrawlGlue } from "./brawl";
import { buttSlide } from "./builtinActions";
import { RadialWheel, type WheelSlot } from "../ui/radialWheel";
import { applyEmote, emoteDef, emoteEvents, emoteToBits, EMOTES } from "./emotes";
import { TOUCH } from "../ui/device"; // (touch2)
import { actionById } from "./actions"; // (touch2) the snowball slot
import { ladderClimbing } from "../sim/climb";
import { confirmsHighlight, keysHint, layoutWheel, type WheelGroup, type WheelNode } from "../ui/wheelKeys";
import { ONEWHEEL_ENABLED } from "../flags";
import { TabWheel } from "./tabWheel";
import { DROP_KEY } from "./wheelParts";
import { openTab } from "../ui/tabWheelLayout";

export interface WheelsOptions {
  hudRoot: HTMLElement;
  controls: Controls;
  avatar: Avatar;
  npcs: NpcSystem;
  interiors: InteriorSystem;
  net: Net;
  rig: CameraRig;
  brawl: BrawlGlue;
  commands: Command[];
  getState: () => SimState;
  toggleMap: (on: boolean) => void;
  /** the phone (src/player/phone.ts); falls back to the map */
  openPhone?: () => void;
  toast: (text: string) => void;
  /** something else wants the number keys right now (taxi picker…): no equipment hotkeys */
  digitsBusy?: () => boolean;
}

const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export interface EquipSlot extends WheelSlot {
  // (loot) exported for equipExtras
  run?: () => void;
  /** what it is, where the label changes with its state (a gun: "gun:rifle") */
  id?: string;
  /** (wheelkeys) which group it sits in once the wheel is grouped (EQUIP_GROUPS id; none / unknown = "pockets") */
  group?: string;
  /** which inventory entry the slot is about, for dropping it (src/drops/sim.ts DropWhat) */
  what?: string;
  /** keep owned stock in a tabbed stack even while it cannot be used */
  showWhenDisabled?: boolean;
}

/** Dropping the highlighted slot's thing (src/drops): G on the wheel, a long touch on a fan slot. */
export interface WheelDrop {
  /** the hint for that entry ("drop it", or why not), null = no drop route */
  label(s: SimState, what: string): string | null;
  run(what: string): void;
}

// (wheelkeys) groups of a wheel with more than ten entries (src/ui/wheelKeys.ts); the last is where the rest go
const EQUIP_GROUPS: WheelGroup[] = [
  { id: "food", label: "Food & drink", icon: "🍺" },
  { id: "weapon", label: "Weapons", icon: "🏏" },
  { id: "hands", label: "Hands & phone", icon: "🖐️" },
  { id: "skis", label: "Skis & sleds", icon: "🎿" },
];
const EQUIP_REST: WheelGroup = { id: "pockets", label: "Pockets", icon: "🎒" };
/** (wheelkeys) the fixed slots in their order: drink, cig, weapon, free, phone, butt, skisDown, skis, skisAway */
const FIXED_GROUPS = ["food", "food", "weapon", "hands", "hands", "skis", "skis", "skis", "skis"];
const EMOTE_GROUPS: WheelGroup[] = [{ id: "emote", label: "Emotes", icon: "👋" }];
const EMOTE_REST: WheelGroup = { id: "more", label: "More", icon: "💃" };
const BACK_SLOT: WheelSlot = { icon: "", label: "‹ Back" }; // (wheelkeys) touch fan: first slot of a group's page

/** What window.__levi.wheels.info reports: the ring on screen. The tabbed wheel adds its tab and the number keys. */
export interface WheelsInfo {
  open: "emote" | "equip" | "tabs" | null;
  group: string | null;
  labels: string[];
  off: boolean[];
  sel: number;
  focus?: "gear" | "emotes";
  keys?: string[];
}

export class Wheels {
  private emoteW: RadialWheel;
  /** equipment and emotes on one wheel with two tabs (ONEWHEEL_ENABLED), in place of the two wheels */
  private one: TabWheel | null = null;
  /** (conga) extra emote-wheel entries after the emotes (src/player/conga.ts: start / stop a conga); slot() is called on open */
  readonly emoteExtras: { slot: (s: SimState) => WheelSlot; run: () => void }[] = [];
  private equipW: RadialWheel;
  /** (loot) extra equipment-wheel slots after the fixed ones (src/loot: the things in your pockets); called on open / refresh */
  readonly equipExtras: ((s: SimState) => EquipSlot[])[] = [];
  /** set by src/drops when DROPS_ENABLED */
  drop: WheelDrop | null = null;
  /** which wheel is open and the key that opened it (release = choose)
   *  (wheelkeys) nodes = the group ring (null = flat), grp = the group shown (null = the top ring), held = the key is still down */
  private open: { w: "emote" | "equip"; key: string; nodes: WheelNode[] | null; grp: string | null; held: boolean } | null = null;
  /** (wheelkeys) everything the open wheel offers (emotes too, with run) */
  private entries: EquipSlot[] = [];
  /** (wheelkeys) what the open ring shows right now */
  private shown: WheelSlot[] = [];
  /** (wheelkeys) "equip:skis" → label of what was last used from that group */
  private lastIn = new Map<string, string>();
  private refreshT = 0;
  /** the local player's emote */
  private cur: { id: number; t0: number } | null = null;
  private lastStart = 0;
  private warnT = 0;
  private bubblePos = new THREE.Vector3();

  constructor(private o: WheelsOptions) {
    this.emoteW = new RadialWheel(o.hudRoot, "Emotes", "release Y · 1–8 · click");
    this.equipW = new RadialWheel(o.hudRoot, "Equipment", "release to use · 1–8 · click");
    this.emoteW.onClick = () => this.close(true);
    this.equipW.onClick = () => this.close(true);
    this.emoteW.onCentre = this.equipW.onCentre = () => (this.open?.grp ? this.back() : this.close(false)); // (wheelkeys)
    if (ONEWHEEL_ENABLED) {
      this.one = new TabWheel({
        hudRoot: o.hudRoot,
        getState: o.getState,
        gear: (s) => this.equipSlots(s),
        fixedCount: FIXED_GROUPS.length,
        emotes: (s) => this.emoteEntries(s),
        canEmote: (s) => this.canEmote(s),
        canGear: (s) => this.allowed("equip", s),
        playing: () => this.cur?.id ?? 0,
        setInput: (on) => {
          o.controls.enabled = on;
        },
        guns: (s) => this.markDrops(s, this.gunEntries(s)),
        canDrop: (what) => !!this.drop?.label(o.getState(), what),
        drop: (what) => this.drop?.run(what),
      });
    }

    o.avatar.emote = (t, mode) => {
      const c = this.cur;
      if (!c || mode !== "walk" || o.getState().interior) return null;
      return applyEmote(t, c.id, this.at(), !!o.getState().carry?.hand, o.rig.pitch - 0.3);
    };
    o.interiors.playerOverlay = (p) => {
      const c = this.cur;
      if (c) applyEmote(p, c.id, this.at(), !!o.getState().carry?.hand, o.rig.pitch - 0.3);
    };
    o.net.emoteBits = () => (this.cur ? emoteToBits(this.cur.id) : 0);
    emoteEvents.onRemote = (id, em) => this.remoteBubble(id, em);

    // the tabbed wheel: a right click switches the tab, locked or not. Taken at pointerdown, before the wheel's own
    // press handling, and cancelled there, so no mousedown follows to aim a gun or shove
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.one?.isOpen || e.button !== 2) return;
        e.preventDefault();
        e.stopPropagation();
        this.one.toggleTab();
      },
      true,
    );
    // locked pointer: any click chooses the highlighted slot
    document.addEventListener(
      "mousedown",
      (e) => {
        if (this.one?.isOpen && (o.controls.locked || e.button === 2)) {
          e.preventDefault();
          e.stopPropagation();
          if (e.button === 0) this.one.click();
          return;
        }
        if (!this.open || !o.controls.locked) return;
        e.preventDefault();
        e.stopPropagation();
        this.close(true);
      },
      true,
    );
    window.addEventListener("blur", () => {
      this.close(false);
      this.one?.close();
    });
  }

  /** For tests: which wheel Y and I open. */
  get variant(): "tabs" | "two" {
    return this.one ? "tabs" : "two";
  }

  get isOpen(): boolean {
    return !!this.open || !!this.one?.isOpen;
  }

  /** For tests (window.__levi.wheels): the ring on screen and its highlight. */
  get info(): WheelsInfo {
    if (this.one?.isOpen) return this.one.info;
    const op = this.open;
    return {
      open: op ? op.w : null,
      group: op ? op.grp : null,
      labels: op ? this.shown.map((s) => s.label) : [],
      off: op ? this.shown.map((s) => !!s.disabled) : [],
      sel: this.wheel()?.selected ?? -1,
    };
  }

  /** The emote currently playing (0 = none). */
  get emote(): number {
    return this.cur?.id ?? 0;
  }

  private at(): number {
    return this.cur ? performance.now() / 1000 - this.cur.t0 : 0;
  }

  private wheel(): RadialWheel | null {
    return this.open ? (this.open.w === "emote" ? this.emoteW : this.equipW) : null;
  }

  // ------------------------------------------------------------------ input

  /** Key down. True = consumed. */
  onPress(code: string, e: KeyboardEvent): boolean {
    if (this.one) {
      if (this.one.isOpen) return this.one.onPress(code, e.repeat);
      if (code === "KeyY" || code === "KeyI" || code === "Tab") {
        const shift = e.shiftKey || this.o.controls.down("ShiftLeft") || this.o.controls.down("ShiftRight");
        const tab = openTab(code, shift, null);
        const s = this.o.getState();
        // Y asks for an emote: where none can play (skis, a lift) it only says so and keeps the controls
        if (tab === "emotes" && !this.canEmote(s)) {
          if (!s.blackout) this.warn();
          return true;
        }
        this.one.open(tab, code);
        return true;
      }
    }
    const w = this.wheel();
    if (w) {
      const op = this.open!;
      if (code === DROP_KEY && op.w === "equip" && this.drop) this.dropHighlighted();
      else if ((code === "Escape" || code === "Backspace") && op.grp)
        this.back(); // (wheelkeys) a group: back to the groups
      else if (code === "Escape") this.close(false);
      else if (w.digit(code) >= 0)
        this.close(true); // (wheelkeys) a group drills in (stays open), an entry is used
      else if (code !== op.key && (code === "Tab" || code === (op.w === "equip" ? "KeyY" : "KeyI")))
        // the other wheel's key (or Tab) swaps to it in place; the key that swapped is now the one to let go of
        this.swap(op.w === "equip" ? "emote" : "equip", code);
      else if (code === "Enter" || code === "NumpadEnter" || code === "KeyE" || (code === op.key && !op.held && !e.repeat && op.grp)) {
        // Enter picks the highlight on any ring (a group opens), E only one made with the arrows / WASD (the rule the
        // choice wheel uses); inside a group I again picks too, and with nothing highlighted Enter or I again repeat
        // what was last used from it
        if (op.grp) op.held = code === op.key;
        const sel = w.selected >= 0;
        if (code === op.key ? sel : confirmsHighlight(code, { highlighted: sel, keyHighlighted: w.keyHighlighted })) this.close(true);
        else if (op.grp && !sel && code !== "KeyE" && !this.repeatLast()) this.close(false);
      } else w.stepKey(code);
      return true; // the wheel eats every key while open (number keys never leak)
    }
    const shift = e.shiftKey || this.o.controls.down("ShiftLeft") || this.o.controls.down("ShiftRight");
    if (code === "KeyY") return (this.openWheel("emote", code), true);
    if (code === "Tab") return (this.openWheel(shift ? "equip" : "emote", code), true); // old alias
    if (code === "KeyI") return (this.openWheel("equip", code), true);
    if (this.hotkey(code)) return true;
    if (this.cur && MOVE_KEYS.has(code)) this.stop();
    return false;
  }

  onRelease(code: string): void {
    if (this.one?.isOpen) return this.one.onRelease(code);
    const w = this.wheel();
    if (!w) return;
    const op = this.open!;
    if (code === op.key) {
      op.held = false;
      if (op.grp && w.selected < 0) return; // (wheelkeys) inside a group nothing highlighted: stays open for a key / click
      this.close(true);
    }
  }

  /** Feed the frame's mouse deltas: while a wheel is open they steer it and the camera stays still. */
  filterMouse<M extends { dx: number; dy: number }>(m: M): M {
    if (this.one?.isOpen) {
      this.one.move(m.dx, m.dy);
      m.dx = m.dy = 0;
      return m;
    }
    const w = this.wheel();
    if (w) {
      w.move(m.dx, m.dy);
      m.dx = m.dy = 0;
    }
    return m;
  }

  /** Whether that wheel may open now (emotes only on your own two feet; equipment walking, skiing, on a lift, indoors). */
  private allowed(which: "emote" | "equip", s: SimState): boolean {
    if (s.blackout) return false;
    if (which === "emote") return this.canEmote(s);
    const m = s.player.mode;
    return !!s.interior || m === "walk" || m === "ski" || m === "lift";
  }

  /**
   * Swap the open wheel for the other one, nothing highlighted. Releasing the key that opened the first wheel then
   * does nothing: only `key` picks on release. Where the other wheel can't open, the open one stays as it is.
   */
  private swap(to: "emote" | "equip", key: string): void {
    if (!this.allowed(to, this.o.getState())) return;
    this.wheel()?.close();
    this.open = null;
    this.openWheel(to, key);
  }

  private openWheel(which: "emote" | "equip", key: string): void {
    const s = this.o.getState();
    if (!this.allowed(which, s)) {
      if (which === "emote" && !s.blackout) this.warn();
      return;
    }
    if (which === "emote") {
      this.entries = this.emoteEntries(s); // (wheelkeys) (conga) extra entries (e.g. "Start a conga") after the emotes
    } else {
      this.entries = this.equipSlots(s);
      this.refreshT = 0;
    }
    this.open = { w: which, key, nodes: this.layout(which, this.entries), grp: null, held: true };
    this.shown = this.view();
    const w = this.wheel()!;
    w.open(this.shown);
    w.retitle(which === "emote" ? "Emotes" : "Equipment", this.topHint());
    this.o.controls.enabled = false; // no walking / punching while choosing
  }

  // ------------------------------------------------------------------ (wheelkeys) grouped wheels

  private emoteEntries(s: SimState): EquipSlot[] {
    const out: EquipSlot[] = EMOTES.map((d) => ({
      icon: d.icon,
      label: d.name,
      sub: d.dur ? undefined : "until you move",
      group: "emote",
      run: () => this.start(d.id),
    }));
    for (const x of this.emoteExtras) out.push({ ...x.slot(s), group: "more", run: x.run });
    return out;
  }

  private layout(which: "emote" | "equip", entries: EquipSlot[]): WheelNode[] | null {
    return which === "emote" ? layoutWheel(entries, EMOTE_GROUPS, EMOTE_REST) : layoutWheel(entries, EQUIP_GROUPS, EQUIP_REST);
  }

  private groupNode(nodes: WheelNode[] | null, id: string | null): Extract<WheelNode, { kind: "group" }> | null {
    const n = id && nodes ? nodes.find((x) => x.kind === "group" && x.id === id) : null;
    return n && n.kind === "group" ? n : null;
  }

  /** remembered per base group ("pockets#1" → "pockets") */
  private lastKey(which: string, id: string): string {
    return `${which}:${id.split("#")[0]}`;
  }

  /** The slots of a ring: flat = every entry; top ring = groups (and lone entries); a group = its entries. */
  private ringSlots(which: "emote" | "equip", entries: EquipSlot[], nodes: WheelNode[] | null, grp: string | null): WheelSlot[] {
    if (!nodes) return entries;
    const g = this.groupNode(nodes, grp);
    if (g) return g.items.map((i) => entries[i]);
    return nodes.map((n) => {
      if (n.kind === "item") return entries[n.item];
      const last = this.lastIn.get(this.lastKey(which, n.id));
      const ok = n.items.filter((i) => !entries[i].disabled).length;
      return { icon: n.icon, label: n.label, sub: last ? `last: ${last}` : `${ok}/${n.items.length} ready` };
    });
  }

  private view(): WheelSlot[] {
    const op = this.open!;
    return this.ringSlots(op.w, this.entries, op.nodes, op.grp);
  }

  private topHint(): string {
    const op = this.open!;
    const n = this.shown.length;
    return op.nodes
      ? `${keysHint(n)} · a group, then the thing`
      : `release ${op.key === "KeyI" ? "I" : op.key === "KeyY" ? "Y" : ""} · ${keysHint(n)} · click`.replace("  ", " ");
  }

  private drill(id: string): void {
    const op = this.open!;
    const g = this.groupNode(op.nodes, id);
    if (!g) return;
    op.grp = id;
    this.shown = this.view();
    const w = this.wheel()!;
    w.setSlots(this.shown);
    const last = this.lastIn.get(this.lastKey(op.w, id));
    w.retitle(`${op.w === "emote" ? "Emotes" : "Equipment"} › ${g.label}`, `${keysHint(this.shown.length)} · Esc back`, last ? `↺ ${last}` : "‹ back");
  }

  private back(): void {
    const op = this.open;
    if (!op?.grp) return;
    op.grp = null;
    this.shown = this.view();
    const w = this.wheel()!;
    w.setSlots(this.shown);
    w.retitle(op.w === "emote" ? "Emotes" : "Equipment", this.topHint());
  }

  /** Inside a group with nothing highlighted: use what was last used from it. False = nothing to repeat. */
  private repeatLast(): boolean {
    const op = this.open;
    const g = op && this.groupNode(op.nodes, op.grp);
    const last = g && this.lastIn.get(this.lastKey(op.w, g.id));
    const i = last ? g.items.find((k) => this.entries[k].label === last && !this.entries[k].disabled) : undefined;
    if (i === undefined) return false;
    this.finish(i);
    return true;
  }

  /** G with the equipment wheel open: drop the highlighted entry's thing (a group or a slot without one: nothing). */
  private dropHighlighted(): void {
    const op = this.open!;
    const w = this.wheel()!;
    const sel = w.selected;
    if (sel < 0 || !this.drop) return;
    const g = this.groupNode(op.nodes, op.grp);
    const n = !op.nodes || g ? null : op.nodes[sel];
    const i = !op.nodes ? sel : g ? (g.items[sel] ?? -1) : n?.kind === "item" ? n.item : -1;
    const entry = this.entries[i];
    if (entry?.disabled) return;
    const what = entry?.what;
    if (!what || !this.drop.label(this.o.getState(), what)) return;
    this.open = null;
    w.close();
    this.o.controls.enabled = true;
    this.drop.run(what);
  }

  /** Close the wheel and use entry i (of this.entries), remembering it for its group. */
  private finish(i: number): void {
    const op = this.open!;
    const w = this.wheel()!;
    this.open = null;
    w.close();
    this.o.controls.enabled = true;
    this.use(op.w, this.entries, op.nodes, i);
  }

  private use(which: "emote" | "equip", entries: EquipSlot[], nodes: WheelNode[] | null, i: number): void {
    const e = entries[i];
    if (!e) return;
    const g = nodes?.find((n) => n.kind === "group" && n.items.includes(i));
    if (g && g.kind === "group") this.lastIn.set(this.lastKey(which, g.id), e.label);
    e.run?.();
  }

  private close(commit: boolean): void {
    const op = this.open;
    if (!op) return;
    const w = this.wheel()!;
    // (wheelkeys) the highlighted slot of the ring shown → a group to open (the wheel stays open) or an entry to use
    const sel = commit ? w.selected : -1;
    let run = -1;
    if (sel >= 0 && !this.shown[sel]?.disabled) {
      const g = this.groupNode(op.nodes, op.grp);
      const n = !op.nodes || g ? null : op.nodes[sel];
      if (n?.kind === "group") return this.drill(n.id);
      run = !op.nodes ? sel : g ? (g.items[sel] ?? -1) : n ? n.item : -1;
    }
    this.open = null;
    w.close();
    this.o.controls.enabled = true;
    if (run >= 0) this.use(op.w, this.entries, op.nodes, run); // (conga) emote extras run through their entry
  }

  // ------------------------------------------------------------------ emotes

  private canEmote(s: SimState): boolean {
    if (s.blackout) return false;
    const b = s.brawl;
    if (b && (b.downT > 0 || b.swing)) return false;
    if (s.interior) return s.interior.seat < 0;
    return s.player.mode === "walk" && s.player.grounded && !s.player.bench; // (sit) not while sitting on a bench
  }

  private warn(): void {
    const now = performance.now();
    if (now - this.warnT < 4000) return;
    this.warnT = now;
    this.o.toast("Emotes are for standing on your own two feet. (Not on skis, at the wheel or face-down in the snow.)");
  }

  /** Play emote id (1..8). */
  start(id: number): void {
    const def = emoteDef(id);
    const s = this.o.getState();
    if (!def || !this.canEmote(s)) return this.warn();
    const now = performance.now() / 1000;
    if (now - this.lastStart < 0.6) return;
    this.lastStart = now;
    if (id === 2) {
      // point where the camera looks: turn to face that way first
      if (s.interior) s.interior.yaw = this.o.rig.yaw;
      else s.player.yaw = this.o.rig.yaw;
    }
    this.cur = { id, t0: now };
    if (def.say) this.selfBubble(pick(def.say));
    if (def.reply && !s.interior) this.npcReply(def.reply);
  }

  stop(): void {
    this.cur = null;
  }

  private selfBubble(text: string): void {
    const nick = this.o.net.id.nick || "You";
    if (this.o.interiors.chatBubble(this.o.net.selfId, nick, text, true)) return;
    const root = this.o.avatar.root;
    const pos = this.bubblePos;
    this.o.npcs.bubbles.say(text, pos.copy(root.position).setY(root.position.y + 2.1), {
      who: nick,
      seconds: 2.6,
      speaker: this.o.net.selfId,
      follow: () => (root.visible ? pos.copy(root.position).setY(root.position.y + 2.1) : null),
    });
  }

  private remoteBubble(id: number, em: number): void {
    const def = emoteDef(em);
    const r = this.o.net.remotes.map.get(id);
    if (!def?.say || !r) return;
    const text = pick(def.say);
    if (this.o.interiors.chatBubble(id, r.nick, text, false)) return;
    if (!r.visible) return;
    const pos = r.head.clone().setY(r.head.y + 0.15);
    this.o.npcs.bubbles.say(text, pos, { who: r.nick, seconds: 2.6, speaker: id, follow: () => (r.visible ? pos.copy(r.head).setY(r.head.y + 0.15) : null) });
  }

  /** Someone nearby answers a greeting / toast / dance. */
  private npcReply(lines: string[]): void {
    const p = this.o.getState().player;
    const n = this.o.npcs.nearestTalkable(p.x, p.z, p.yaw, 9);
    if (!n || Math.random() < 0.25) return;
    const b = n.body;
    window.setTimeout(
      () => {
        const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
        this.o.npcs.bubbles.say(pick(lines), pos, {
          who: n.label,
          seconds: 2.4,
          small: true,
          speaker: b,
          follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z),
        });
      },
      600 + Math.random() * 500,
    );
  }

  /** Every frame, before avatar.update(). */
  update(dt: number): void {
    this.one?.update(dt);
    const s = this.o.getState();
    if (this.cur) {
      const def = emoteDef(this.cur.id);
      const speed = s.player.speed;
      if (!def || !this.canEmote(s) || speed > 0.7 || (def.dur > 0 && this.at() > def.dur)) this.stop();
    }
    if (this.open?.w === "equip") {
      this.refreshT -= dt;
      if (this.refreshT <= 0) {
        this.refreshT = 0.25;
        const m = s.player.mode;
        if (!s.interior && m !== "walk" && m !== "ski" && m !== "lift") this.close(false);
        else {
          // (wheelkeys) refresh the ring shown; a group that went away (or the wheel back to flat) → the top ring
          const op = this.open;
          this.entries = this.equipSlots(s);
          const nodes = this.layout("equip", this.entries);
          const regroup = !op.nodes !== !nodes || (op.nodes?.length ?? 0) !== (nodes?.length ?? 0) || (op.grp !== null && !this.groupNode(nodes, op.grp));
          op.nodes = nodes;
          if (regroup) op.grp = null;
          this.shown = this.view();
          this.equipW.setSlots(this.shown);
          if (regroup) this.equipW.retitle("Equipment", this.topHint());
        }
      }
    }
    if (this.open?.w === "emote" && !this.canEmote(s)) this.close(false);
  }

  // ------------------------------------------------------------------ equipment

  // ------------------------------------------------------------------ (touch2) touch fan (src/ui/touch.ts)
  private touchEquip: EquipSlot[] = [];
  /** (wheelkeys) per fan page: the entries / groups last shown, the group shown (null = top), a group to show on the next open */
  private touchPg: Record<"equip" | "emote", { entries: EquipSlot[]; nodes: WheelNode[] | null; grp: string | null; next: string | null }> = {
    equip: { entries: [], nodes: null, grp: null, next: null },
    emote: { entries: [], nodes: null, grp: null, next: null },
  };

  /** Slots for a touch fan page, or null when that page can't open now (the same rules as the wheels). */
  touchSlots(which: "equip" | "emote"): WheelSlot[] | null {
    const s = this.o.getState();
    if (s.blackout) return null;
    if (which === "emote") {
      if (!this.canEmote(s)) return null;
    } else {
      const m = s.player.mode;
      if (!s.interior && m !== "walk" && m !== "ski" && m !== "lift") return null;
    }
    // (wheelkeys) the same grouping as the wheels: more than ten → groups first; a group's page starts with "‹ Back"
    const pg = this.touchPg[which];
    pg.entries = which === "emote" ? this.emoteEntries(s) : (this.touchEquip = this.equipSlots(s)); // (conga) / (pee) entries
    pg.nodes = this.layout(which, pg.entries);
    pg.grp = this.groupNode(pg.nodes, pg.next) ? pg.next : null;
    pg.next = null;
    const slots = this.ringSlots(which, pg.entries, pg.nodes, pg.grp);
    return pg.grp ? [BACK_SLOT, ...slots] : slots;
  }

  /** Use slot i of a touch fan page (the slots last returned by touchSlots). (wheelkeys) True = open the page again (a group / back). */
  touchRun(which: "equip" | "emote", i: number): boolean {
    const pg = this.touchPg[which];
    const g = this.groupNode(pg.nodes, pg.grp);
    if (g) {
      if (i === 0) return true; // ‹ Back: the top ring
      i = g.items[i - 1] ?? -1;
    } else if (pg.nodes) {
      const n = pg.nodes[i];
      if (n?.kind === "group") return ((pg.next = n.id), true);
      i = n ? n.item : -1;
    }
    const sl = pg.entries[i];
    if (sl && !sl.disabled) this.use(which, pg.entries, pg.nodes, i);
    return false;
  }

  /** The one wheel from a touch button (it opens in place of the fan). False = it is off or can't open now. */
  touchOne(page: "equip" | "emote"): boolean {
    if (page === "emote" && !this.canEmote(this.o.getState())) return false;
    return !!this.one && this.one.open(page === "emote" ? "emotes" : "gear", "");
  }

  /** The finger that opened the one wheel from a button moves: highlight the slot under it. */
  touchSlide(x: number, y: number): void {
    this.one?.slide(x, y);
  }

  /** That finger lifts: true = it chose a slot (otherwise the wheel stays open for a tap). */
  touchLift(x: number, y: number): boolean {
    return !!this.one?.lift(x, y);
  }

  /** For tests: the screen point of slot i of the one wheel (-1 = its hub), or null when it is not open. */
  oneSlotPoint(i: number): { x: number; y: number } | null {
    return this.one?.slotPoint(i) ?? null;
  }

  /** A long touch on slot i of a touch fan page: drop its thing. True = dropped. */
  touchDrop(which: "equip" | "emote", i: number): boolean {
    const pg = this.touchPg[which];
    if (which !== "equip" || !this.drop) return false;
    const g = this.groupNode(pg.nodes, pg.grp);
    if (g) i = i === 0 ? -1 : (g.items[i - 1] ?? -1);
    else if (pg.nodes) {
      const n = pg.nodes[i];
      i = n?.kind === "item" ? n.item : -1;
    }
    const entry = pg.entries[i];
    if (entry?.disabled) return false;
    const what = entry?.what;
    if (!what || !this.drop.label(this.o.getState(), what)) return false;
    this.drop.run(what);
    return true;
  }

  /** What the touch HANDS button shows. */
  touchHand(): "drink" | "smoke" | "gun" | "weapon" | "skis" | "none" {
    const s = this.o.getState();
    const wp = s.crime?.weapon;
    if (wp) return isGun(wp.id) ? "gun" : "weapon";
    if (s.carry?.hand) return "drink";
    if (s.carry?.smoke) return "smoke";
    return s.player.mode === "ski" ? "skis" : "none";
  }

  /** Emotes possible right now (the touch emote button only shows then). */
  canEmoteNow(): boolean {
    return this.canEmote(this.o.getState());
  }

  /** Number keys with the wheel closed: use equipment slot n straight away. True = consumed. */
  private hotkey(code: string): boolean {
    const m = /^(?:Digit|Numpad)([1-8])$/.exec(code);
    if (!m || this.o.digitsBusy?.()) return false;
    // the tabbed wheel: what its Gear slot n shows, so a number means the same with the wheel open or closed
    const slot = this.one?.hotkeyEntry ? this.one.hotkeyEntry(Number(m[1])) : this.equipSlots(this.o.getState())[Number(m[1]) - 1];
    if (!slot) return false;
    if (slot.disabled || !slot.run) this.o.toast(slot.sub ? `${slot.label}: ${slot.sub}` : slot.label);
    else slot.run();
    return true;
  }

  /** One entry per gun you own: draw it, swap to it, or sling the one drawn (the tabbed wheel stacks them). */
  private gunEntries(s: SimState): EquipSlot[] {
    const guns = ownedGuns(s);
    if (!guns.length) return [];
    const o = this.o;
    const p = s.player;
    const inside = !!s.interior || p.mode === "inside";
    const free = (p.mode === "walk" || p.mode === "ski") && !inside && !ladderClimbing(s);
    const wp = s.crime?.weapon ?? null;
    const drawn = wp && isGun(wp.id);
    return guns.map((id): EquipSlot => {
      const what = `gun:${id}`;
      const name = WEAPONS[id].name.toLowerCase();
      const rounds = `${s.crime?.guns?.[id] ?? 0} ${GUNS[id].ammoName}`;
      if (wp?.id === id)
        return {
          icon: "🎯",
          id: `gun:${id}`,
          what,
          label: `Sling the ${name}`,
          sub: rounds,
          disabled: !free || undefined,
          run: () => void o.commands.push({ type: "crime", cmd: { a: "gun", op: "holster", w: id } }),
        };
      if (!free) return { icon: "🎯", id: `gun:${id}`, what, label: WEAPONS[id].name, sub: inside ? "not indoors" : "not now", disabled: true };
      return {
        icon: "🎯",
        id: `gun:${id}`,
        what,
        label: `${drawn ? "Swap to" : "Draw"} the ${name}`,
        sub: `${rounds} · RMB aim`,
        run: () => void o.commands.push({ type: "crime", cmd: { a: "gun", op: "draw", w: id } }),
      };
    });
  }

  /** What you can equip / use right now (greyed when you don't have it). Only existing commands. */
  private equipSlots(s: SimState): EquipSlot[] {
    const o = this.o;
    const push = (c: Command) => () => void o.commands.push(c);
    const p = s.player;
    const inside = !!s.interior || p.mode === "inside";
    const walk = p.mode === "walk" && !inside;
    const ski = p.mode === "ski" && !inside;
    const c = s.carry;
    const hand = c?.hand ?? null;
    const smoke = c?.smoke ?? null;
    const cigs = c?.cigs ?? 0;
    const wp = s.crime?.weapon ?? null;
    const wdef = wp ? WEAPONS[wp.id] : null;
    const hasSkis = s.stats.hasSkis;
    const onLadder = ladderClimbing(s);
    const busy = p.mode === "crashed" || onLadder;

    const drink: EquipSlot = hand
      ? hand.sips > 0
        ? {
            icon: "🍺",
            label: `Sip ${drinkName(hand.item)}`,
            sub: `${hand.sips}/${hand.total} sips`,
            disabled: busy,
            run: push({ type: "carry", cmd: { a: "use" } }),
            what: "drink",
          }
        : { icon: "🥛", label: "Empty glass", sub: "put it down", disabled: busy, run: push({ type: "carry", cmd: { a: "drop", put: true } }) }
      : { icon: "🍺", label: "No drink", sub: "bars sell drinks to go", disabled: true };

    const cig: EquipSlot = smoke
      ? { icon: "🚬", label: "Take a drag", sub: `${smoke.drags} left`, disabled: busy, run: push({ type: "carry", cmd: { a: "use", smoke: true } }) }
      : cigs > 0
        ? {
            icon: "🚬",
            label: "Light up",
            sub: inside ? "…indoors? bold." : `${cigs} in the pack`,
            disabled: busy,
            run: push({ type: "carry", cmd: { a: "use", smoke: true } }),
          }
        : { icon: "🚬", label: "No smokes", sub: "the shop sells them", disabled: true };
    if (cigs > 0) cig.what = "cigs";

    let weapon: EquipSlot =
      wp && wdef
        ? wdef.throwable && (walk || ski)
          ? { icon: "🎯", label: `Throw the ${wdef.name.toLowerCase()}`, sub: `${wdef.name} in hand`, run: () => o.brawl.swing("haymaker") }
          : { icon: "🏏", label: `Put the ${wdef.name.toLowerCase()} down`, sub: `${wdef.name} in hand`, run: push({ type: "crime", cmd: { a: "drop" } }) }
        : { icon: "🏏", label: "No weapon", sub: "find something to swing", disabled: true };
    if (wp && !isGun(wp.id)) weapon.what = "weapon";
    // (touch2) touch: an empty weapon slot scoops a snowball (the E button stays quiet about snow, src/player/crime.ts)
    const scoop = TOUCH && !wp ? actionById("crime:snowball") : null;
    if (scoop && scoop.label(s) !== null)
      weapon = { icon: "", label: "Snowball", sub: "scoop one up", disabled: busy, run: () => void scoop.run(o.getState(), o.commands) };
    // (guns) src/player/guns.ts: draw an owned gun (the next one if one is drawn), or sling the only one
    const guns = ownedGuns(s);
    if (guns.length && (!wp || isGun(wp.id))) {
      const cur = wp && isGun(wp.id) ? guns.indexOf(wp.id) : -1;
      const next = guns[(cur + 1) % guns.length];
      const rounds = (id: typeof next) => `${s.crime?.guns?.[id] ?? 0} ${GUNS[id].ammoName}`;
      if (cur >= 0 && guns.length === 1)
        weapon = {
          icon: "🎯",
          label: `Sling the ${WEAPONS[next].name.toLowerCase()}`,
          sub: rounds(next),
          run: push({ type: "crime", cmd: { a: "gun", op: "holster", w: next } }),
        };
      else if (!(walk || ski)) weapon = { icon: "🎯", label: WEAPONS[next].name, sub: inside ? "not indoors" : "not now", disabled: true };
      else
        weapon = {
          icon: "🎯",
          label: `${cur >= 0 ? "Swap to" : "Draw"} the ${WEAPONS[next].name.toLowerCase()}`,
          sub: `${rounds(next)} · RMB aim`,
          run: push({ type: "crime", cmd: { a: "gun", op: "draw", w: next } }),
        };
      weapon.what = `gun:${cur >= 0 ? guns[cur] : next}`;
    }

    const handsFull = !!(wp || hand || smoke);
    const free: EquipSlot = handsFull
      ? {
          icon: "🖐️",
          label: "Hands free",
          sub: wp ? "put the weapon down" : hand ? "put the drink down" : "stub it out",
          run: wp ? push({ type: "crime", cmd: { a: "drop" } }) : push({ type: "carry", cmd: { a: "drop", put: true } }),
        }
      : { icon: "🖐️", label: "Hands free", sub: "already empty", disabled: true };

    const phone: EquipSlot = { icon: "📱", label: "Phone", sub: "taxi · friends · selfie · map", run: () => (o.openPhone ? o.openPhone() : o.toggleMap(true)) };

    const butt: EquipSlot =
      walk || (ski && !p.butt)
        ? { icon: "🛷", label: "Butt-slide", sub: "the original Lapland sport", run: () => void buttSlide(o.getState(), o.commands) }
        : ski && p.butt
          ? { icon: "🛷", label: "Get up", run: push({ type: "toggleSkis" }) }
          : { icon: "🛷", label: "Butt-slide", sub: inside ? "not on this floor" : "not now", disabled: true };

    const ground = !hasSkis && walk ? reachable(s) : null;
    const stash = stashCommand(s); // (skistash) a rack here / snow underfoot: stash them (touch: the HANDS fan)
    const board = s.drive?.skis?.kind === "board";
    const gear = board ? "Snowboard" : "Skis";
    const gearIcon = board ? "🏂" : "🎿";
    const skisDown: EquipSlot =
      ground && ground.kind === "skis"
        ? {
            icon: ground.stolen?.kind === "board" ? "🏂" : "⛷️",
            label: ground.stolen?.kind === "board" ? "Pick up snowboard" : "Pick up skis",
            sub: "right here",
            run: push({ type: "carry", cmd: { a: "drop" } }),
          }
        : stash && stash.type === "skiHire" && stash.a === "stash"
          ? { icon: gearIcon, label: stash.rack ? `${gear} in the rack` : `${gear} in the snow`, sub: "stash it", run: push(stash) }
          : walk && hasSkis && !s.drive?.skis // (sweepfix) your own skis are inventory (sim/carry.ts drop refuses): not offered
            ? { icon: gearIcon, label: `${gear} in the snow`, sub: "not here (road / indoors)", disabled: true }
            : walk && hasSkis
              ? handsFull
                ? { icon: gearIcon, label: `${gear} in the snow`, sub: "hands full", disabled: true }
                : { icon: gearIcon, label: `${gear} in the snow`, sub: "put it down", run: push({ type: "carry", cmd: { a: "drop", put: true } }) }
              : { icon: gearIcon, label: `${gear} in the snow`, sub: hasSkis ? "not now" : "no equipment", disabled: true };

    if (hasSkis) skisDown.what = s.drive?.skis ? "skis" : "skis:own";
    const skis: EquipSlot = ski
      ? p.butt
        ? { icon: gearIcon, label: gear, sub: "get up first", disabled: true }
        : { icon: gearIcon, label: `${gear} off`, sub: p.speed > 0.5 ? "stop first" : "clip out", disabled: p.speed > 0.5, run: push({ type: "toggleSkis" }) }
      : walk && hasSkis
        ? { icon: gearIcon, label: `${gear} on`, sub: p.onRoad ? "on the road? sure." : "clip in", run: push({ type: "toggleSkis" }) }
        : { icon: gearIcon, label: hasSkis ? gear : "No skis", sub: hasSkis ? (inside ? "cloakroom has it" : "not now") : "phone → SkiBuddy", disabled: true }; // (skis)

    // clockwise from the top
    // (skistash) put your own pair away (owned, not on the shoulder; Q still puts them on) / carry them again
    const away = skisAwayPref(s);
    const skisAway: EquipSlot = canPutAway(s)
      ? {
          icon: "🎒",
          label: away ? `Carry ${gear.toLowerCase()}` : `Put ${gear.toLowerCase()} away`,
          sub: away ? "back on your shoulder" : "Q still puts them on",
          run: push({ type: "skiHire", a: "away", on: !away }),
        }
      : {
          icon: "🎒",
          label: away ? `Carry ${gear.toLowerCase()}` : `Put ${gear.toLowerCase()} away`,
          sub: s.drive?.skis ? "not the borrowed gear" : "no skis",
          disabled: true,
        };

    const all: EquipSlot[] = [drink, cig, weapon, free, phone, butt, skisDown, skis, skisAway]; // (skistash) + skisAway (9th: wheel / fan only, no digit key)
    all.forEach((x, i) => (x.group ??= FIXED_GROUPS[i])); // (wheelkeys) where each sits once the wheel is grouped
    for (const x of this.equipExtras) all.push(...x(s)); // (loot) pocket things after the fixed slots (wheel / fan only)
    const entries = this.markDrops(s, all);
    if (onLadder) {
      for (const entry of entries) {
        entry.disabled = true;
        entry.alt = undefined;
      }
    }
    return entries;
  }

  /** The drop hint (G, or a long touch) on each entry whose thing can be dropped. */
  private markDrops(s: SimState, all: EquipSlot[]): EquipSlot[] {
    const drop = this.drop;
    if (drop)
      for (const x of all) {
        const l = x.what ? drop.label(s, x.what) : null;
        if (l) x.alt = { key: "G", text: l };
      }
    return all;
  }
}
