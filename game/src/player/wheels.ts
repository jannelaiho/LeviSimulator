import { roleName } from "../npc/talk";
import { canPutAway, skisAwayPref } from "../sim/skiStash";
import { stashCommand } from "./skiStash";
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { drinkName, reachable } from "../sim";
import { GUNS, WEAPONS, isGun, type WeaponId } from "../combat/weapons";
import { ownedGuns } from "../sim/guns";
import type { Controls } from "./controls";
import type { Avatar } from "./avatar";
import type { NpcSystem } from "../npc";
import type { InteriorSystem } from "../interiors";
import type { Net } from "../net";
import type { CameraRig } from "./cameraRig";
import type { BrawlGlue } from "./brawl";
import { buttSlide } from "./builtinActions";
import type { WheelSlot } from "../ui/radialWheel";
import { applyEmote, emoteDef, emoteEvents, emoteToBits, EMOTES } from "./emotes";
import { TOUCH } from "../ui/device";
import { actionById, type ContextAction } from "./actions";
import { ladderClimbing } from "../sim/climb";
import { TabWheel } from "./tabWheel";
import type { WheelIcon } from "./wheelParts";
import { openTab } from "../ui/tabWheelLayout";
import { SKIS_KEY } from "../sim/keyNames";
import { onBoard } from "../sim/board";
import { pick } from "../math.ts";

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
  openPhone?: () => void;
  toast: (text: string) => void;
  digitsBusy?: () => boolean;
}

const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);

export interface EquipSlot extends Omit<WheelSlot, "icon"> {
  icon: WheelIcon;
  run?: () => void;
  id?: string;
  group?: string;
  what?: string;
  showWhenDisabled?: boolean;
}

export interface WheelDrop {
  label(s: SimState, what: string): string | null;
  run(what: string): void;
}

const FIXED_GROUPS = ["food", "food", "weapon", "hands", "hands", "skis", "skis", "skis", "skis"];

export interface WheelsInfo {
  open: "tabs" | null;
  group: string | null;
  labels: string[];
  off: boolean[];
  sel: number;
  focus?: "gear" | "emotes";
  keys?: string[];
}

interface EquipCtx {
  s: SimState;
  o: WheelsOptions;
  push: (c: Command) => () => void;
  p: SimState["player"];
  inside: boolean;
  walk: boolean;
  ski: boolean;
  hand: NonNullable<SimState["carry"]>["hand"] | null;
  smoke: NonNullable<SimState["carry"]>["smoke"] | null;
  cigs: number;
  wp: NonNullable<SimState["crime"]>["weapon"] | null;
  wdef: (typeof WEAPONS)[keyof typeof WEAPONS] | null;
  hasSkis: boolean;
  busy: boolean;
  handsFull: boolean;
}

function drinkSlot(q: EquipCtx): EquipSlot {
  const { push, hand, busy } = q;
  const drink: EquipSlot = hand
    ? hand.sips > 0
      ? {
          icon: "drink",
          label: `Sip ${drinkName(hand.item)}`,
          sub: `${hand.sips}/${hand.total} sips`,
          disabled: busy,
          run: push({ type: "carry", cmd: { a: "use" } }),
          what: "drink",
        }
      : { icon: "drink", label: "Empty glass", sub: "put it down", disabled: busy, run: push({ type: "carry", cmd: { a: "drop", put: true } }) }
    : { icon: "drink", label: "No drink", sub: "bars sell drinks to go", disabled: true };
  return drink;
}

function cigSlot(q: EquipCtx): EquipSlot {
  const { push, inside, smoke, cigs, busy } = q;
  const cig: EquipSlot = smoke
    ? { icon: "smoke", label: "Take a drag", sub: `${smoke.drags} left`, disabled: busy, run: push({ type: "carry", cmd: { a: "use", smoke: true } }) }
    : cigs > 0
      ? {
          icon: "smoke",
          label: "Light up",
          sub: inside ? "…indoors? bold." : `${cigs} in the pack`,
          disabled: busy,
          run: push({ type: "carry", cmd: { a: "use", smoke: true } }),
        }
      : { icon: "smoke", label: "No smokes", sub: "the shop sells them", disabled: true };
  if (cigs > 0) cig.what = "cigs";
  return cig;
}

const weaponIcon = (id: WeaponId): WheelIcon => (id === "snowball" ? "ball" : id === "ski" || id === "pole" ? "ski" : "weapon");

function weaponSlot(q: EquipCtx): EquipSlot {
  const { s, o, push, inside, walk, ski, wp, wdef, busy } = q;
  let weapon: EquipSlot =
    wp && wdef
      ? wdef.throwable && (walk || ski)
        ? { icon: weaponIcon(wp.id), label: `Throw the ${wdef.name.toLowerCase()}`, sub: `${wdef.name} in hand`, run: () => o.brawl.swing("haymaker") }
        : {
            icon: weaponIcon(wp.id),
            label: `Put the ${wdef.name.toLowerCase()} down`,
            sub: `${wdef.name} in hand`,
            run: push({ type: "crime", cmd: { a: "drop" } }),
          }
      : { icon: "weapon", label: "No weapon", sub: "find something to swing", disabled: true };
  if (wp && !isGun(wp.id)) weapon.what = "weapon";
  const scoop = !wp ? actionById("crime:snowball") : null;
  if (scoop && scoop.label(s) !== null)
    weapon = { icon: "ball", label: "Snowball", sub: "scoop one up", disabled: busy, run: () => scoopOnce(scoop, o.getState(), o.commands) };
  const guns = ownedGuns(s);
  if (guns.length && (!wp || isGun(wp.id))) {
    const cur = wp && isGun(wp.id) ? guns.indexOf(wp.id) : -1;
    const next = guns[(cur + 1) % guns.length];
    const rounds = (id: typeof next) => `${s.crime?.guns?.[id] ?? 0} ${GUNS[id].ammoName}`;
    if (cur >= 0 && guns.length === 1)
      weapon = {
        icon: "gun",
        label: `Sling the ${WEAPONS[next].name.toLowerCase()}`,
        sub: rounds(next),
        run: push({ type: "crime", cmd: { a: "gun", op: "holster", w: next } }),
      };
    else if (!(walk || ski)) weapon = { icon: "gun", label: WEAPONS[next].name, sub: inside ? "not indoors" : "not now", disabled: true };
    else
      weapon = {
        icon: "gun",
        label: `${cur >= 0 ? "Swap to" : "Draw"} the ${WEAPONS[next].name.toLowerCase()}`,
        sub: `${rounds(next)} · RMB aim`,
        run: push({ type: "crime", cmd: { a: "gun", op: "draw", w: next } }),
      };
    weapon.what = `gun:${cur >= 0 ? guns[cur] : next}`;
  }
  return weapon;
}

function handsFreeSlot(q: EquipCtx): EquipSlot {
  const { o, push, inside, walk, ski, hand, wp, busy, handsFull } = q;
  const free: EquipSlot = handsFull
    ? {
        icon: "hand",
        label: "Hands free",
        sub: wp ? "put the weapon down" : hand ? "put the drink down" : "stub it out",
        run: wp ? push({ type: "crime", cmd: { a: "drop" } }) : push({ type: "carry", cmd: { a: "drop", put: true } }),
      }
    : TOUCH && !busy && (walk || ski || (inside && o.brawl.indoorOk))
      ? { icon: "hand", label: "Punch", sub: "put your fists up", run: () => o.brawl.swing("punch") }
      : { icon: "hand", label: "Hands free", sub: "already empty", disabled: true };
  return free;
}

function skisDownSlot(q: EquipCtx): EquipSlot {
  const { s, push, walk, hasSkis, handsFull } = q;
  const ground = !hasSkis && walk ? reachable(s) : null;
  const stash = stashCommand(s);
  const board = onBoard(s);
  const gear = board ? "Snowboard" : "Skis";
  const downIcon = board ? "board" : "down";
  const skisDown: EquipSlot =
    ground && ground.kind === "skis"
      ? {
          icon: ground.stolen?.kind === "board" ? "board" : "down",
          label: ground.stolen?.kind === "board" ? "Pick up snowboard" : "Pick up skis",
          sub: "right here",
          run: push({ type: "carry", cmd: { a: "drop" } }),
        }
      : stash && stash.type === "skiHire" && stash.a === "stash"
        ? {
            icon: stash.rack && !board ? "ski" : downIcon,
            label: stash.rack ? `${gear} in the rack` : `${gear} in the snow`,
            sub: "stash it",
            run: push(stash),
          }
        : walk && hasSkis && !s.drive?.skis
          ? { icon: downIcon, label: `${gear} in the snow`, sub: "not here (road / indoors)", disabled: true }
          : walk && hasSkis
            ? handsFull
              ? { icon: downIcon, label: `${gear} in the snow`, sub: "hands full", disabled: true }
              : { icon: downIcon, label: `${gear} in the snow`, sub: "put it down", run: push({ type: "carry", cmd: { a: "drop", put: true } }) }
            : { icon: downIcon, label: `${gear} in the snow`, sub: hasSkis ? "not now" : "no equipment", disabled: true };

  if (hasSkis) skisDown.what = s.drive?.skis ? "skis" : "skis:own";
  return skisDown;
}

function skisSlot(q: EquipCtx): EquipSlot {
  const { push, p, inside, walk, ski, hasSkis } = q;
  const board = onBoard(q.s);
  const gear = board ? "Snowboard" : "Skis";
  const gearIcon = board ? "board" : "ski";
  const skis: EquipSlot = ski
    ? p.butt
      ? { icon: gearIcon, label: gear, sub: "get up first", disabled: true }
      : { icon: gearIcon, label: `${gear} off`, sub: p.speed > 0.5 ? "stop first" : "clip out", disabled: p.speed > 0.5, run: push({ type: "toggleSkis" }) }
    : walk && hasSkis
      ? { icon: gearIcon, label: `${gear} on`, sub: p.onRoad ? "on the road? sure." : "clip in", run: push({ type: "toggleSkis" }) }
      : { icon: gearIcon, label: hasSkis ? gear : "No skis", sub: hasSkis ? (inside ? "cloakroom has it" : "not now") : "phone → SkiBuddy", disabled: true };
  return skis;
}

function skisAwaySlot(q: EquipCtx): EquipSlot {
  const { s, push } = q;
  const board = onBoard(q.s);
  const gear = board ? "Snowboard" : "Skis";
  const away = skisAwayPref(s);
  const skisAway: EquipSlot = canPutAway(s)
    ? {
        icon: board ? "board" : "ski",
        label: away ? `Carry ${gear.toLowerCase()}` : `Put ${gear.toLowerCase()} away`,
        sub: away ? "back on your shoulder" : `${SKIS_KEY} still puts them on`,
        run: push({ type: "skiHire", a: "away", on: !away }),
      }
    : {
        icon: board ? "board" : "ski",
        label: away ? `Carry ${gear.toLowerCase()}` : `Put ${gear.toLowerCase()} away`,
        sub: s.drive?.skis ? "not the borrowed gear" : "no skis",
        disabled: true,
      };
  return skisAway;
}

/** Friends see a gesture start when its id changes, so the same one again needs a short pause on the wire. */
const AGAIN_S = 0.25;

export class Wheels {
  private one: TabWheel;
  readonly emoteExtras: { slot: (s: SimState) => EquipSlot; run: () => void }[] = [];
  readonly equipExtras: ((s: SimState) => EquipSlot[])[] = [];
  drop: WheelDrop | null = null;
  private cur: { id: number; t0: number } | null = null;
  private lastStart = 0;
  private againT = 0;
  private warnT = 0;
  private bubblePos = new THREE.Vector3();

  constructor(private o: WheelsOptions) {
    this.one = new TabWheel({
      hudRoot: o.hudRoot,
      getState: o.getState,
      gear: (s) => this.equipSlots(s),
      fixedCount: FIXED_GROUPS.length,
      emotes: (s) => this.emoteEntries(s),
      canEmote: (s) => this.canEmote(s),
      canGear: (s) => this.canGear(s),
      playing: () => this.cur?.id ?? 0,
      setInput: (on) => {
        o.controls.enabled = on;
      },
      guns: (s) => this.markDrops(s, this.gunEntries(s)),
      canDrop: (what) => !!this.drop?.label(o.getState(), what),
      drop: (what) => this.drop?.run(what),
    });

    const prevEmote = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const c = this.cur;
      if (!c || mode !== "walk" || o.getState().interior) return prevEmote?.(t, mode, time) ?? null;
      return applyEmote(t, c.id, this.at(), !!o.getState().carry?.hand, o.rig.pitch - 0.3);
    };
    o.interiors.playerOverlay = (p) => {
      const c = this.cur;
      if (c) applyEmote(p, c.id, this.at(), !!o.getState().carry?.hand, o.rig.pitch - 0.3);
    };
    const prevBits = o.net.emoteBits;
    o.net.emoteBits = () => (this.cur && performance.now() / 1000 >= this.againT ? emoteToBits(this.cur.id) : (prevBits?.() ?? 0));
    emoteEvents.onRemote = (id, em) => this.remoteBubble(id, em);

    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.one.isOpen || e.button !== 2) return;
        e.preventDefault();
        e.stopPropagation();
        this.one.toggleTab();
      },
      true,
    );
    document.addEventListener(
      "mousedown",
      (e) => {
        if (!this.one.isOpen || !(o.controls.locked || e.button === 2)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.button === 0) this.one.click();
      },
      true,
    );
    window.addEventListener("blur", () => this.one.close());
  }

  get isOpen(): boolean {
    return this.one.isOpen;
  }

  get info(): WheelsInfo {
    return this.one.isOpen ? this.one.info : { open: null, group: null, labels: [], off: [], sel: -1 };
  }

  get emote(): number {
    return this.cur?.id ?? 0;
  }

  private at(): number {
    return this.cur ? performance.now() / 1000 - this.cur.t0 : 0;
  }

  onPress(code: string, e: KeyboardEvent): boolean {
    if (this.one.isOpen) return this.one.onPress(code, e.repeat);
    if (code === "KeyY" || code === "KeyI" || code === "Tab") {
      const shift = e.shiftKey || this.o.controls.down("ShiftLeft") || this.o.controls.down("ShiftRight");
      const tab = openTab(code, shift, null);
      const s = this.o.getState();
      if (tab === "emotes" && !this.canEmote(s)) {
        if (!s.blackout) this.warn();
        return true;
      }
      this.one.open(tab, code);
      return true;
    }
    if (this.hotkey(code)) return true;
    if (this.cur && MOVE_KEYS.has(code)) this.stop();
    return false;
  }

  onRelease(code: string): void {
    if (this.one.isOpen) this.one.onRelease(code);
  }

  filterMouse<M extends { dx: number; dy: number }>(m: M): M {
    if (this.one.isOpen) {
      this.one.move(m.dx, m.dy);
      m.dx = m.dy = 0;
    }
    return m;
  }

  aim(x: number, y: number): void {
    if (this.one.isOpen) this.one.aim(x, y);
  }

  private canGear(s: SimState): boolean {
    if (s.blackout) return false;
    const m = s.player.mode;
    return !!s.interior || m === "walk" || m === "ski" || m === "lift";
  }

  private emoteEntries(s: SimState): EquipSlot[] {
    const out: EquipSlot[] = EMOTES.map((d) => ({
      icon: d.picture,
      label: d.name,
      sub: d.dur ? undefined : "until you move",
      group: "emote",
      run: () => this.start(d.id),
    }));
    for (const x of this.emoteExtras) out.push({ ...x.slot(s), group: "more", run: x.run });
    return out;
  }
  private canEmote(s: SimState): boolean {
    if (s.blackout) return false;
    const b = s.brawl;
    if (b && (b.downT > 0 || b.swing)) return false;
    if (s.interior) return s.interior.seat < 0;
    return s.player.mode === "walk" && s.player.grounded && !s.player.bench;
  }

  private warn(): void {
    const now = performance.now();
    if (now - this.warnT < 4000) return;
    this.warnT = now;
    this.o.toast("Emotes are for standing on your own two feet.");
  }

  start(id: number): void {
    const def = emoteDef(id);
    const s = this.o.getState();
    if (!def || !this.canEmote(s)) return this.warn();
    const now = performance.now() / 1000;
    if (now - this.lastStart < 0.6) return;
    this.lastStart = now;
    if (id === 2) {
      if (s.interior) s.interior.yaw = this.o.rig.yaw;
      else s.player.yaw = this.o.rig.yaw;
    }
    if (this.cur?.id === id) this.againT = now + AGAIN_S;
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
    if (!def?.say || !r || r.muted) return;
    const text = pick(def.say);
    if (this.o.interiors.chatBubble(id, r.nick, text, false)) return;
    if (!r.visible) return;
    const pos = r.head.clone().setY(r.head.y + 0.15);
    this.o.npcs.bubbles.say(text, pos, { who: r.nick, seconds: 2.6, speaker: id, follow: () => (r.visible ? pos.copy(r.head).setY(r.head.y + 0.15) : null) });
  }

  private npcReply(lines: string[]): void {
    const p = this.o.getState().player;
    const n = this.o.npcs.nearestTalkable(p.x, p.z, p.yaw, 9);
    if (!n || Math.random() < 0.25) return;
    const b = n.body;
    window.setTimeout(
      () => {
        const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
        this.o.npcs.bubbles.say(pick(lines), pos, {
          who: roleName(n.role),
          seconds: 2.4,
          small: true,
          speaker: b,
          follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z),
        });
      },
      600 + Math.random() * 500,
    );
  }

  update(dt: number): void {
    this.one.update(dt);
    const s = this.o.getState();
    if (this.cur) {
      const def = emoteDef(this.cur.id);
      const speed = s.player.speed;
      if (!def || !this.canEmote(s) || speed > 0.7 || (def.dur > 0 && this.at() > def.dur)) this.stop();
    }
  }

  touchOne(page: "equip" | "emote"): boolean {
    if (page === "emote" && !this.canEmote(this.o.getState())) return false;
    return this.one.open(page === "emote" ? "emotes" : "gear", "");
  }

  touchSlide(x: number, y: number): void {
    this.one.slide(x, y);
  }

  touchLift(x: number, y: number): boolean {
    return this.one.lift(x, y);
  }

  canEmoteNow(): boolean {
    return this.canEmote(this.o.getState());
  }

  private hotkey(code: string): boolean {
    const m = /^(?:Digit|Numpad)([1-8])$/.exec(code);
    if (!m || this.o.digitsBusy?.()) return false;
    const slot = this.one.hotkeyEntry(Number(m[1]));
    if (!slot) return false;
    if (slot.disabled || !slot.run) this.o.toast(slot.sub ? `${slot.label}: ${slot.sub}` : slot.label);
    else slot.run();
    return true;
  }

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
          icon: "gun",
          id: `gun:${id}`,
          what,
          label: `Sling the ${name}`,
          sub: rounds,
          disabled: !free || undefined,
          run: () => void o.commands.push({ type: "crime", cmd: { a: "gun", op: "holster", w: id } }),
        };
      if (!free) return { icon: "gun", id: `gun:${id}`, what, label: WEAPONS[id].name, sub: inside ? "not indoors" : "not now", disabled: true };
      return {
        icon: "gun",
        id: `gun:${id}`,
        what,
        label: `${drawn ? "Swap to" : "Draw"} the ${name}`,
        sub: `${rounds} · RMB aim`,
        run: () => void o.commands.push({ type: "crime", cmd: { a: "gun", op: "draw", w: id } }),
      };
    });
  }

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
    const wp = s.crime?.weapon ?? null;
    const onLadder = ladderClimbing(s);
    const q: EquipCtx = {
      s,
      o,
      push,
      p,
      inside,
      walk,
      ski,
      hand,
      smoke,
      cigs: c?.cigs ?? 0,
      wp,
      wdef: wp ? WEAPONS[wp.id] : null,
      hasSkis: s.stats.hasSkis,
      busy: p.mode === "crashed" || onLadder,
      handsFull: !!(wp || hand || smoke),
    };
    const phone: EquipSlot = {
      icon: "phone",
      label: "Phone",
      sub: "taxi · friends · selfie · map",
      run: () => (o.openPhone ? o.openPhone() : o.toggleMap(true)),
    };

    const butt: EquipSlot =
      walk || (ski && !p.butt)
        ? { icon: "sled", label: "Butt-slide", sub: "sit and slide", run: () => void buttSlide(o.getState(), o.commands) }
        : ski && p.butt
          ? { icon: "sled", label: "Get up", run: push({ type: "toggleSkis" }) }
          : { icon: "sled", label: "Butt-slide", sub: inside ? "not on this floor" : "not now", disabled: true };

    const all: EquipSlot[] = [drinkSlot(q), cigSlot(q), weaponSlot(q), handsFreeSlot(q), phone, butt, skisDownSlot(q), skisSlot(q), skisAwaySlot(q)];
    all.forEach((x, i) => (x.group ??= FIXED_GROUPS[i]));
    for (const x of this.equipExtras) all.push(...x(s));
    const entries = this.markDrops(s, all);
    if (onLadder) {
      for (const entry of entries) {
        entry.disabled = true;
        entry.alt = undefined;
      }
    }
    return entries;
  }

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

function scoopOnce(a: ContextAction, s: SimState, commands: Command[]): void {
  if (!TOUCH && a.hold) {
    a.hold(s, commands);
    a.release?.(s, commands);
  } else a.run(s, commands);
}
