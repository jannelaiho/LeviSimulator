/**
 * Emote wheel + equipment wheel (src/ui/radialWheel.ts), and the local emote state.
 *
 *   hold Y (or Tab)      emote wheel: mouse / WASD / 1–8 to pick, release the key (or click) to play
 *   hold I (Shift+Tab)  equipment wheel: drink, smoke, weapon, hands free, phone, butt-slide, skis
 *   1–8 (wheel closed)  use that equipment slot directly (same order, clockwise from the top)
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

interface EquipSlot extends WheelSlot {
  run?: () => void;
}

export class Wheels {
  private emoteW: RadialWheel;
  /** (conga) extra emote-wheel entries after the emotes (src/player/conga.ts: start / stop a conga); slot() is called on open */
  readonly emoteExtras: { slot: (s: SimState) => WheelSlot; run: () => void }[] = [];
  private equipW: RadialWheel;
  /** which wheel is open and the key that opened it (release = choose) */
  private open: { w: "emote" | "equip"; key: string } | null = null;
  private equip: EquipSlot[] = [];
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

    // locked pointer: any click chooses the highlighted slot
    document.addEventListener(
      "mousedown",
      (e) => {
        if (!this.open || !o.controls.locked) return;
        e.preventDefault();
        e.stopPropagation();
        this.close(true);
      },
      true,
    );
    window.addEventListener("blur", () => this.close(false));
  }

  get isOpen(): boolean {
    return !!this.open;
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
    const w = this.wheel();
    if (w) {
      if (code === "Escape") this.close(false);
      else if (w.digit(code) >= 0) this.close(true);
      else w.dirKey(code, true);
      return true; // the wheel eats every key while open
    }
    const shift = e.shiftKey || this.o.controls.down("ShiftLeft") || this.o.controls.down("ShiftRight");
    if (code === "KeyY") return this.openWheel("emote", code), true;
    if (code === "Tab") return this.openWheel(shift ? "equip" : "emote", code), true; // old alias
    if (code === "KeyI") return this.openWheel("equip", code), true;
    if (this.hotkey(code)) return true;
    if (this.cur && MOVE_KEYS.has(code)) this.stop();
    return false;
  }

  onRelease(code: string): void {
    const w = this.wheel();
    if (!w) return;
    if (code === this.open!.key) this.close(true);
    else w.dirKey(code, false);
  }

  /** Feed the frame's mouse deltas: while a wheel is open they steer it and the camera stays still. */
  filterMouse<M extends { dx: number; dy: number }>(m: M): M {
    const w = this.wheel();
    if (w) {
      w.move(m.dx, m.dy);
      m.dx = m.dy = 0;
    }
    return m;
  }

  private openWheel(which: "emote" | "equip", key: string): void {
    const s = this.o.getState();
    if (s.blackout) return;
    if (which === "emote") {
      if (!this.canEmote(s)) return this.warn();
      const slots: WheelSlot[] = EMOTES.map((d) => ({ icon: d.icon, label: d.name, sub: d.dur ? undefined : "until you move" }));
      for (const x of this.emoteExtras) slots.push(x.slot(s)); // (conga) extra entries (e.g. "Start a conga")
      this.emoteW.open(slots);
    } else {
      const m = s.player.mode;
      if (!s.interior && m !== "walk" && m !== "ski" && m !== "lift") return;
      this.equip = this.equipSlots(s);
      this.refreshT = 0;
      this.equipW.open(this.equip);
    }
    this.open = { w: which, key };
    this.o.controls.enabled = false; // no walking / punching while choosing
  }

  private close(commit: boolean): void {
    const op = this.open;
    if (!op) return;
    const w = this.wheel()!;
    this.open = null;
    const i = w.close();
    this.o.controls.enabled = true;
    if (!commit || i < 0) return;
    if (op.w === "emote" && i >= EMOTES.length) this.emoteExtras[i - EMOTES.length]?.run(); // (conga)
    else if (op.w === "emote") this.start(i + 1);
    else this.equip[i]?.run?.();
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
    this.o.npcs.bubbles.say(text, pos, { who: r.nick, seconds: 2.6, follow: () => (r.visible ? pos.copy(r.head).setY(r.head.y + 0.15) : null) });
  }

  /** Someone nearby answers a greeting / toast / dance. */
  private npcReply(lines: string[]): void {
    const p = this.o.getState().player;
    const n = this.o.npcs.nearestTalkable(p.x, p.z, p.yaw, 9);
    if (!n || Math.random() < 0.25) return;
    const b = n.body;
    window.setTimeout(() => {
      const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
      this.o.npcs.bubbles.say(pick(lines), pos, { who: n.label, seconds: 2.4, small: true, follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z) });
    }, 600 + Math.random() * 500);
  }

  /** Every frame, before avatar.update(). */
  update(dt: number): void {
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
          this.equip = this.equipSlots(s);
          this.equipW.setSlots(this.equip);
        }
      }
    }
    if (this.open?.w === "emote" && !this.canEmote(s)) this.close(false);
  }

  // ------------------------------------------------------------------ equipment

  // ------------------------------------------------------------------ (touch2) touch fan (src/ui/touch.ts)
  private touchEquip: EquipSlot[] = [];

  /** Slots for a touch fan page, or null when that page can't open now (the same rules as the wheels). */
  touchSlots(which: "equip" | "emote"): WheelSlot[] | null {
    const s = this.o.getState();
    if (s.blackout) return null;
    if (which === "emote") {
      if (!this.canEmote(s)) return null;
      const slots: WheelSlot[] = EMOTES.map((d) => ({ icon: d.icon, label: d.name, sub: d.dur ? undefined : "until you move" }));
      for (const x of this.emoteExtras) slots.push(x.slot(s)); // (conga) / (pee) entries
      return slots;
    }
    const m = s.player.mode;
    if (!s.interior && m !== "walk" && m !== "ski" && m !== "lift") return null;
    this.touchEquip = this.equipSlots(s);
    return this.touchEquip;
  }

  /** Use slot i of a touch fan page (the slots last returned by touchSlots). */
  touchRun(which: "equip" | "emote", i: number): void {
    if (which === "emote") {
      if (i >= EMOTES.length) this.emoteExtras[i - EMOTES.length]?.run();
      else this.start(i + 1);
      return;
    }
    const sl = this.touchEquip[i];
    if (sl && !sl.disabled) sl.run?.();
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
    const slot = this.equipSlots(this.o.getState())[Number(m[1]) - 1];
    if (!slot) return false;
    if (slot.disabled || !slot.run) this.o.toast(slot.sub ? `${slot.label}: ${slot.sub}` : slot.label);
    else slot.run();
    return true;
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
    const busy = p.mode === "crashed";

    const drink: EquipSlot = hand
      ? hand.sips > 0
        ? { icon: "🍺", label: `Sip ${drinkName(hand.item)}`, sub: `${hand.sips}/${hand.total} sips`, disabled: busy, run: push({ type: "carry", cmd: { a: "use" } }) }
        : { icon: "🥛", label: "Empty glass", sub: "put it down", disabled: busy, run: push({ type: "carry", cmd: { a: "drop", put: true } }) }
      : { icon: "🍺", label: "No drink", sub: "bars sell drinks to go", disabled: true };

    const cig: EquipSlot = smoke
      ? { icon: "🚬", label: "Take a drag", sub: `${smoke.drags} left`, disabled: busy, run: push({ type: "carry", cmd: { a: "use", smoke: true } }) }
      : cigs > 0
        ? { icon: "🚬", label: "Light up", sub: inside ? "…indoors? bold." : `${cigs} in the pack`, disabled: busy, run: push({ type: "carry", cmd: { a: "use", smoke: true } }) }
        : { icon: "🚬", label: "No smokes", sub: "the shop sells them", disabled: true };

    let weapon: EquipSlot = wp && wdef
      ? wdef.throwable && (walk || ski)
        ? { icon: "🎯", label: `Throw the ${wdef.name.toLowerCase()}`, sub: `${wdef.name} in hand`, run: () => o.brawl.swing("haymaker") }
        : { icon: "🏏", label: `Put the ${wdef.name.toLowerCase()} down`, sub: `${wdef.name} in hand`, run: push({ type: "crime", cmd: { a: "drop" } }) }
      : { icon: "🏏", label: "No weapon", sub: "find something to swing", disabled: true };
    // (touch2) touch: an empty weapon slot scoops a snowball (the E button stays quiet about snow, src/player/crime.ts)
    const scoop = TOUCH && !wp ? actionById("crime:snowball") : null;
    if (scoop && scoop.label(s) !== null) weapon = { icon: "", label: "Snowball", sub: "scoop one up", disabled: busy, run: () => void scoop.run(o.getState(), o.commands) };
    // (guns) src/player/guns.ts: draw an owned gun (the next one if one is drawn), or sling the only one
    const guns = ownedGuns(s);
    if (guns.length && (!wp || isGun(wp.id))) {
      const cur = wp && isGun(wp.id) ? guns.indexOf(wp.id) : -1;
      const next = guns[(cur + 1) % guns.length];
      const rounds = (id: typeof next) => `${s.crime?.guns?.[id] ?? 0} ${GUNS[id].ammoName}`;
      if (cur >= 0 && guns.length === 1) weapon = { icon: "🎯", label: `Sling the ${WEAPONS[next].name.toLowerCase()}`, sub: rounds(next), run: push({ type: "crime", cmd: { a: "gun", op: "holster", w: next } }) };
      else if (!(walk || ski)) weapon = { icon: "🎯", label: WEAPONS[next].name, sub: inside ? "not indoors" : "not now", disabled: true };
      else weapon = { icon: "🎯", label: `${cur >= 0 ? "Swap to" : "Draw"} the ${WEAPONS[next].name.toLowerCase()}`, sub: `${rounds(next)} · RMB aim`, run: push({ type: "crime", cmd: { a: "gun", op: "draw", w: next } }) };
    }

    const handsFull = !!(wp || hand || smoke);
    const free: EquipSlot = handsFull
      ? { icon: "🖐️", label: "Hands free", sub: wp ? "put the weapon down" : hand ? "put the drink down" : "stub it out", run: wp ? push({ type: "crime", cmd: { a: "drop" } }) : push({ type: "carry", cmd: { a: "drop", put: true } }) }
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
    const skisDown: EquipSlot =
      ground && ground.kind === "skis"
        ? { icon: "⛷️", label: "Pick up skis", sub: "right here", run: push({ type: "carry", cmd: { a: "drop" } }) }
        : stash && stash.type === "skiHire" && stash.a === "stash"
          ? { icon: "⛷️", label: stash.rack ? "Skis in the rack" : "Skis in the snow", sub: "stash them", run: push(stash) }
        : walk && hasSkis && !s.drive?.skis // (sweepfix) your own skis are inventory (sim/carry.ts drop refuses): not offered
          ? { icon: "⛷️", label: "Skis in the snow", sub: "not here (road / indoors)", disabled: true }
          : walk && hasSkis
          ? handsFull
            ? { icon: "⛷️", label: "Skis in the snow", sub: "hands full", disabled: true }
            : { icon: "⛷️", label: "Skis in the snow", sub: "put them down", run: push({ type: "carry", cmd: { a: "drop", put: true } }) }
          : { icon: "⛷️", label: "Skis in the snow", sub: hasSkis ? "not now" : "no skis", disabled: true };

    const skis: EquipSlot = ski
      ? p.butt
        ? { icon: "🎿", label: "Skis", sub: "get up first", disabled: true }
        : { icon: "🎿", label: "Skis off", sub: p.speed > 0.5 ? "stop first" : "click-clack", disabled: p.speed > 0.5, run: push({ type: "toggleSkis" }) }
      : walk && hasSkis
        ? { icon: "🎿", label: "Skis on", sub: p.onRoad ? "on the road? sure." : "clip in", run: push({ type: "toggleSkis" }) }
        : { icon: "🎿", label: hasSkis ? "Skis" : "No skis", sub: hasSkis ? (inside ? "cloakroom has them" : "not now") : "phone → SkiBuddy", disabled: true }; // (skis)

    // clockwise from the top
    // (skistash) put your own pair away (owned, not on the shoulder; Q still puts them on) / carry them again
    const away = skisAwayPref(s);
    const skisAway: EquipSlot = canPutAway(s)
      ? { icon: "🎒", label: away ? "Carry skis" : "Put skis away", sub: away ? "back on your shoulder" : "Q still puts them on", run: push({ type: "skiHire", a: "away", on: !away }) }
      : { icon: "🎒", label: away ? "Carry skis" : "Put skis away", sub: s.drive?.skis ? "not the borrowed pair" : "no skis", disabled: true };

    return [drink, cig, weapon, free, phone, butt, skisDown, skis, skisAway]; // (skistash) + skisAway (9th: wheel / fan only, no digit key)
  }
}
