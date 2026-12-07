/**
 * Glue for the things that do something (feature flag: THINGS_ENABLED in src/flags.ts):
 *
 *  1. Warmth from fires: registers heat sources (src/world/heat.ts) for the yard fire pits / kotas / grills (from
 *     src/world/placed.ts), the XC trail kota, the safari kota + laavu, forest laavus, open-yard hot tubs. Fire
 *     baskets (village square, bar doors, the open-yard fire circles) register themselves in src/world/props.ts.
 *     The effect is in the sim (src/things/sim.ts tickThings).
 *  2. Yard props: mailbox, outhouse, woodpile (a log for a fire), grill, shovel pile, leaning skis, kota.
 *  3. Trail maps open the trail map view (M) with "you are here"; info boards open a notice overlay (board.ts).
 *  4. The Rahaa ATM and Automaatti vending machines: placed deterministically (village square, hotel fronts, lift
 *     bases, a bus stop), solid, lit faces at night, on the choice wheel (src/ui/choiceWheel.ts).
 *
 * Everything registers through the public action API (src/player/actions.ts registerAction). Multiplayer:
 * placements are deterministic; fed fires / lit grills / jams / the ATM account are local to each player.
 */
import type * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim";
import type { MenuEntry } from "../sim/items";
import type { Choice, ChoiceWheel } from "../ui/choiceWheel";
import { counterChoices } from "../ui/counterChoices";
import { registerAction, PRIORITY, aimAt, currentViewYaw } from "../player/actions";
import { COUNTER_LEAN_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import { spawnTaken } from "../sim/crime";
import type { loadWorld } from "../world";
import { registerHeat, heatNear, burningAt, heatSources, type HeatSource } from "../world/heat";
import { onPlaced, placedNear, placedList, type PlacedProp } from "../world/placed";
import { propsRegistry } from "../world/props";
import { SEATS_DEBUG } from "../world/seats";
import { openYardStats } from "../world/openYards/dress";
import { FOREST_POIS } from "../npc/forestLife";
import { xcNet } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";
import { tourSites } from "../tours/sites";
import { TOURS_ENABLED } from "../flags";
import { SLEDHILL_ENABLED } from "../flags";
import { wxReport } from "../weather/report";
import { MachineView, type MachineSpot } from "./models";
import { BoardOverlay, type BoardNotice } from "./board";
import { FedFlame } from "./fedFlame";
import * as T from "./sim";
import { BOARD_REACH, FIRE_REACH } from "../player/reach";

type GameWorld = Awaited<ReturnType<typeof loadWorld>>;

export interface ThingsOptions {
  scene: THREE.Scene;
  world: GameWorld;
  hudRoot: HTMLElement;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad" | "drunk") => void;
  choice: ChoiceWheel;
  /** the trail map view (M) */
  openMap: () => void;
  /** today's happenings (src/events rules.around) */
  happenings?: (now: number) => { title: string; place: string; start: number; end: number; surprise?: boolean }[];
  /** cards: a pack from a mailbox (src/cards give) */
  givePack?: (reason: string) => boolean;
}

interface Board {
  kind: "map" | "xcmap" | "notice";
  x: number;
  z: number;
  name: string;
}

/** a machine is used from its front: this far out, and this much wider than its body each side (m) */
const MACHINE_REACH_M = 1.4;
const MACHINE_SIDE_M = 0.25;
/** metres from a fire's centre to its edge (a kota or laavu is fed through its opening, a basket over its rim) */
const FIRE_SIZE: Partial<Record<HeatSource["kind"], number>> = { kota: 1.6, laavu: 1.2, firepit: 0.6, basket: 0.4, grill: 0.4 };
const _fireAt = { x: 0, z: 0, r: 0 };
/** what a log can go on */
const FIRE_KINDS: HeatSource["kind"][] = ["basket", "firepit", "laavu", "kota", "grill"];
const hh = (m: number) =>
  `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(Math.floor(((m % 60) + 60) % 60)).padStart(2, "0")}`;

export class ThingsGlue {
  readonly machines: MachineSpot[] = [];
  readonly boards: Board[] = [];
  private view: MachineView;
  private overlay: BoardOverlay;
  private fedFlame: FedFlame;
  /** a menu we opened: which machine (closed when you walk off) */
  private menuAt: MachineSpot | null = null;
  private poiT = 0;
  /** last command tag handed out (see nextTag) */
  private tag = 0;
  /** an ATM choice on its way through the sim: show the menu again when it is done */
  private atmWait: { tag: number; show: () => void } | null = null;
  /** a mailbox peek on its way: hand out the card pack it may find */
  private mailWait = 0;
  private tubsDone = false;
  /** the machine ids placed in this world, and a jam already handed back (see update) */
  private readonly machineIds = new Set<string>();
  private unjamSent: string | null = null;

  constructor(private o: ThingsOptions) {
    this.registerWorldHeat();
    this.placeMachines();
    for (const m of this.machines) this.machineIds.add(m.id);
    this.findBoards();
    this.view = new MachineView(this.machines);
    o.scene.add(this.view.group);
    this.overlay = new BoardOverlay(o.hudRoot);
    this.fedFlame = new FedFlame((x, z) => o.world.heightAt(x, z));
    o.scene.add(this.fedFlame.mesh);
    this.registerActions();
    console.info(
      "[things] machines",
      this.machines.map((m) => `${m.name} @ ${m.x.toFixed(0)},${m.z.toFixed(0)}`),
      "boards",
      this.boards.length,
    );
  }

  // ================================================================ heat

  private registerWorldHeat(): void {
    const f = this.o.world.features;
    onPlaced((p) => {
      const id = `y:${p.id}`;
      if (p.name === "firePits") registerHeat({ id, kind: "firepit", x: p.x, z: p.z, r: 3.4, power: 0.9, flame: true, manual: p.variant !== 0 });
      else if (p.name === "kotas") registerHeat({ id, kind: "kota", x: p.x, z: p.z, r: 4.6, power: 0.9, hours: [15, 2] });
      else if (p.name === "grills") registerHeat({ id, kind: "grill", x: p.x, z: p.z, r: 2.6, power: 0.75, flame: true, manual: true });
    });
    if (XC_ENABLED) {
      const k = xcNet(f).kota;
      if (k) registerHeat({ id: `xc:kota:${Math.round(k.x)}:${Math.round(k.z)}`, kind: "kota", x: k.x, z: k.z, r: 6, power: 1.2 });
    }
    if (TOURS_ENABLED) {
      const t = tourSites(f);
      const [fx, fz] = t.safari.fire;
      registerHeat({ id: "tour:laavu", kind: "laavu", x: fx, z: fz, r: 4.5, power: 1, flame: true });
      const k = t.reindeer.kota;
      registerHeat({ id: "tour:kota", kind: "kota", x: k.x, z: k.z, r: 5, power: 1 });
    }
  }

  /** open-yard hot tubs: openYardStats.list (vignette names in order, one slot each; a car row adds "pile" without a slot) */
  private registerTubs(): void {
    this.tubsDone = true;
    for (const a of openYardStats.list) {
      const vig = a.vig[0]?.startsWith("cars") ? a.vig.slice(2) : a.vig;
      vig.forEach((v, i) => {
        const x = a.at[i * 2],
          z = a.at[i * 2 + 1];
        if (!Number.isFinite(x)) return;
        if (v === "tub") registerHeat({ id: `oy:tub:${x}:${z}`, kind: "tub", x, z, r: 3.0, power: 2.4 });
        else if (v === "board") this.boards.push({ kind: "notice", x, z, name: "Village notice board" });
      });
    }
  }

  // ================================================================ machines

  private placeMachines(): void {
    const w = this.o.world;
    const f = w.features;
    const P = w.placement;
    const used: MachineSpot[] = [];
    const ok = (x: number, z: number): boolean => {
      if (w.isOnRoad(x, z)) return false;
      if (P) {
        if (P.roadEdge(x, z) < 0.9) return false;
        if (P.obstacleNear(x, z, 0.9)) return false;
        if (P.occHit(x, z, 0.5)) return false;
        if (P.nearBuilding(x, z, 0.35)) return false;
      }
      if (w.pisteAt(x, z) && !w.isOnRoad(x, z) && P && P.roadEdge(x, z) > 30) return false;
      const h = (a: number, b: number) => w.heightAt(a, b);
      if (Math.abs(h(x + 0.6, z) - h(x - 0.6, z)) > 0.5 || Math.abs(h(x, z + 0.6) - h(x, z - 0.6)) > 0.5) return false;
      for (const u of used) if (Math.hypot(u.x - x, u.z - z) < 4) return false;
      return true;
    };
    const add = (kind: MachineSpot["kind"], name: string, x: number, z: number, yaw: number): boolean => {
      if (!ok(x, z)) return false;
      const m: MachineSpot = { id: `${kind}:${Math.round(x)}:${Math.round(z)}`, kind, name, x, y: w.heightAt(x, z), z, yaw };
      used.push(m);
      this.machines.push(m);
      return true;
    };
    /** a ring round a point, facing it */
    const ring = (kind: MachineSpot["kind"], name: string, x0: number, z0: number, radii: number[]): boolean => {
      for (const r of radii)
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          const x = x0 + Math.cos(a) * r,
            z = z0 + Math.sin(a) * r;
          if (add(kind, name, x, z, Math.atan2(x0 - x, z0 - z))) return true;
        }
      return false;
    };
    /** beside a door, off its path: sideways 2.8-5 m, a little out, facing out */
    const byDoor = (kind: MachineSpot["kind"], name: string, door: [number, number], cx: number, cz: number): boolean => {
      let ox = door[0] - cx,
        oz = door[1] - cz;
      const l = Math.hypot(ox, oz) || 1;
      ox /= l;
      oz /= l;
      const yaw = Math.atan2(ox, oz);
      for (const side of [3.0, -3.0, 3.8, -3.8, 4.8, -4.8, 6, -6, 7.5, -7.5])
        for (const out of [0.9, 1.4, 2.0, 2.8]) if (add(kind, name, door[0] + ox * out - oz * side, door[1] + oz * out + ox * side, yaw)) return true;
      return ring(kind, name, door[0] + ox * 2, door[1] + oz * 2, [6, 8, 10]); // the door opens onto a street: across the way, facing it
    };
    const village = f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
    const dv = (x: number, z: number) => Math.hypot(x - village.x, z - village.z);
    // ATMs: the village square (the "bank" side), the shop nearest the square, the hotel nearest the village spawn
    const sq = propsRegistry.current?.square ?? [village.x, village.z];
    ring("atm", "Rahaa ATM · Village square", sq[0], sq[1], [11.5, 13, 15]);
    const shop = f.venues.filter((v) => v.kind === "shop").sort((a, b) => Math.hypot(a.x - sq[0], a.z - sq[1]) - Math.hypot(b.x - sq[0], b.z - sq[1]))[0];
    if (shop) byDoor("atm", `Rahaa ATM · ${shop.name}`, shop.door, shop.x, shop.z);
    const hotels = f.venues.filter((v) => v.kind === "hotel").sort((a, b) => dv(a.x, a.z) - dv(b.x, b.z));
    if (hotels[0]) byDoor("atm", `Rahaa ATM · ${hotels[0].name}`, hotels[0].door, hotels[0].x, hotels[0].z);
    // vending: the hotel front, the two busiest lift bases, a bus stop near the village
    if (hotels[0]) byDoor("vend", `Automaatti · ${hotels[0].name}`, hotels[0].door, hotels[0].x, hotels[0].z);
    if (hotels[1]) byDoor("vend", `Automaatti · ${hotels[1].name}`, hotels[1].door, hotels[1].x, hotels[1].z);
    const bases: { x: number; z: number; n: number; name: string }[] = [];
    for (const l of f.lifts) {
      if ((l.type !== "gondola" && l.type !== "chair_lift") || l.points.length < 2) continue;
      const [x, z] = l.points[0];
      const b = bases.find((q) => Math.hypot(q.x - x, q.z - z) < 160);
      if (b) b.n++;
      else bases.push({ x, z, n: 1, name: l.name });
    }
    bases.sort((a, b) => b.n - a.n || dv(a.x, a.z) - dv(b.x, b.z));
    for (const b of bases.slice(0, 2)) ring("vend", `Automaatti · ${b.name} base`, b.x, b.z, [14, 17, 20, 24, 28]);
    const bus = SEATS_DEBUG.list.filter((q) => q.key.startsWith("bus:")).sort((a, b) => dv(a.x, a.z) - dv(b.x, b.z))[0];
    if (bus) {
      const yaw = bus.yaw - Math.PI,
        s = Math.sin(yaw),
        c = Math.cos(yaw);
      const cx = bus.x + 0.47 * s,
        cz = bus.z + 0.47 * c;
      let done = false;
      for (const lz of [-0.3, 0.6, -1.4]) {
        for (const lx of [2.7, -2.7, 3.4, -3.4, 4.2, -4.2])
          if ((done = add("vend", "Automaatti · bus stop", cx + lx * c + lz * s, cz - lx * s + lz * c, yaw))) break;
        if (done) break;
      }
    }
    for (const m of this.machines) {
      const hw = m.kind === "atm" ? 0.42 : 0.52,
        hd = m.kind === "atm" ? 0.33 : 0.42;
      P?.addBox(m.x, m.z, hw, hd, m.yaw, m.kind === "atm" ? 1.75 : 1.95);
      const fx = Math.sin(m.yaw),
        fz = Math.cos(m.yaw);
      const sp = interactionSpots.add(
        makeSpot({
          kind: "machine",
          ref: m.id,
          name: m.name,
          room: "",
          x: m.x + fx * hd,
          z: m.z + fz * hd,
          y: m.y,
          nx: fx,
          nz: fz,
          half: hw + MACHINE_SIDE_M,
          depth: MACHINE_REACH_M,
          back: COUNTER_LEAN_M,
          aim: ANY_FACING,
        }),
      );
      (m.kind === "atm" ? this.atmSpots : this.vendSpots).push(sp);
      this.machineBySpot.set(sp, m);
    }
  }

  /** the machine of this kind whose front the player stands at, or null */
  private machineNear(s: SimState, kind: MachineSpot["kind"]): MachineSpot | null {
    const p = s.player;
    const sp = (kind === "atm" ? this.atmReach : this.vendReach).pick(p.x, p.z, p.yaw, currentViewYaw());
    return sp ? (this.machineBySpot.get(sp) ?? null) : null;
  }
  private atmSpots: InteractionSpot[] = [];
  private vendSpots: InteractionSpot[] = [];
  private machineBySpot = new Map<InteractionSpot, MachineSpot>();
  private atmReach = new SpotReach(() => this.atmSpots);
  private vendReach = new SpotReach(() => this.vendSpots);

  /** (fight2) the machine a kick / shove at (x, z) hits, if any: then call kicked(m) */
  machineAt(x: number, z: number, r = 1.2): MachineSpot | null {
    let best: MachineSpot | null = null,
      bd = r;
    for (const m of this.machines) {
      const d = Math.hypot(m.x - x, m.z - z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  /** (fight2) the hook a kick lands on: same as the E thump (a vending machine holding a snack drops it 60 % of the time) */
  kicked(m: MachineSpot): void {
    this.o.commands.push({ type: "things", cmd: { a: "thump", machine: m.id } });
  }

  /** a tag for a command whose outcome update() waits for (unique against what the state last reported) */
  private nextTag(s: SimState): number {
    this.tag = Math.max(this.tag, T.thingsView(s).res?.tag ?? 0) + 1;
    return this.tag;
  }

  private openAtm(m: MachineSpot): void {
    const show = () => {
      const s = this.o.getState();
      const a = T.thingsView(s).atm;
      this.menuAt = m;
      this.o.choice.open({
        title: m.name,
        key: `machine:${m.id}`,
        idle: "Holiday account",
        line: `Account €${Math.round(a.bank)}${a.debt ? ` · owed €${a.debt}` : ""}. "Lapland's friendliest machine." (Machine's own words.)`,
        choices: T.atmMenu(s).map(atmChoice),
        wallet: true,
        stay: true,
        onPick: (c) => {
          const tag = this.nextTag(this.o.getState());
          this.o.commands.push({ type: "things", cmd: { a: "atm", id: c.id, tag } });
          // update() refreshes the wheel with the new balance once the sim has run it
          this.atmWait = { tag, show };
        },
        onLeave: () => (this.menuAt = null),
      });
    };
    show();
  }

  private openVend(m: MachineSpot): void {
    const s = this.o.getState();
    this.menuAt = m;
    this.o.choice.open({
      title: m.name,
      key: `machine:${m.id}`,
      idle: "Snacks · drinks · warmers",
      line: "A humming red box. Prices displayed proudly.",
      choices: counterChoices(T.vendMenu(s, m.id), s.stats.money, () => 0),
      wallet: true,
      onPick: (c) => {
        this.menuAt = null;
        this.o.commands.push({ type: "things", cmd: { a: "vend", machine: m.id, id: c.id } });
      },
      onLeave: () => (this.menuAt = null),
    });
  }

  private close(): void {
    const m = this.menuAt;
    if (!m) return;
    this.menuAt = null;
    if (this.o.choice.openKey === `machine:${m.id}`) this.o.choice.close();
  }

  // ================================================================ boards

  private findBoards(): void {
    const f = this.o.world.features;
    // a slope map's face looks along +z of its frame and stands 0.25 m out from its post; it is 3 m wide
    for (const b of propsRegistry.current?.slopeMaps ?? [])
      this.addBoard({ kind: "map", x: b.x, z: b.z, name: "Slope map" }, Math.sin(b.yaw), Math.cos(b.yaw), 0.25, 1.5);
    // a ski trail map's face looks along -z of its frame (world/xcTracks.ts); 1.84 m wide
    if (XC_ENABLED)
      for (const b of xcNet(f).boards) this.addBoard({ kind: "xcmap", x: b.x, z: b.z, name: "Ski trail map" }, -Math.sin(b.yaw), -Math.cos(b.yaw), 0.05, 0.92);
  }

  private addBoard(b: Board, nx: number, nz: number, out: number, half: number): void {
    this.boards.push(b);
    const sp = interactionSpots.add(
      makeSpot({
        kind: "board",
        ref: `${b.kind}:${Math.round(b.x)}:${Math.round(b.z)}`,
        name: b.name,
        room: "",
        x: b.x + nx * out,
        z: b.z + nz * out,
        nx,
        nz,
        half: half + MACHINE_SIDE_M,
        depth: BOARD_REACH,
        back: COUNTER_LEAN_M,
        aim: ANY_FACING,
      }),
    );
    this.boardSpots.push(sp);
    this.boardBySpot.set(sp, b);
  }
  private boardSpots: InteractionSpot[] = [];
  private boardBySpot = new Map<InteractionSpot, Board>();
  private boardReach = new SpotReach(() => this.boardSpots);

  /** the map board the player stands in front of, else a notice board close by */
  private boardNear(s: SimState): Board | null {
    const p = s.player;
    const sp = this.boardReach.pick(p.x, p.z, p.yaw, currentViewYaw());
    if (sp) return this.boardBySpot.get(sp) ?? null;
    let best: Board | null = null,
      bd = BOARD_REACH;
    for (const b of this.boards) {
      if (b.kind !== "notice") continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  /** the village notice: useful, dry */
  notice(s: SimState): BoardNotice {
    const lines: BoardNotice["lines"] = [];
    let wx: ReturnType<typeof wxReport> | null = null;
    try {
      wx = wxReport();
    } catch {
      wx = null;
    }
    lines.push({
      head: "LIFTS",
      text: wx?.upperLiftsClosed
        ? "Upper lifts CLOSED (blizzard). Lower lifts running. The gondola café is open and smug about it."
        : "Running. Day pass at any SkiBuddy hut or ticket booth. Lift pass checks are random. So is the ski patrol's mood.",
    });
    const now = s.time;
    const list = (this.o.happenings?.(now) ?? [])
      .filter((h) => !h.surprise && h.end > now)
      .sort((a, b) => a.start - b.start)
      .slice(0, 4);
    lines.push({
      head: "TODAY IN LEVI",
      text: list.length ? list.map((h) => `${hh(h.start)} ${h.title} (${h.place})`).join(" · ") : "Nothing scheduled. Make your own fun. Responsibly-ish.",
    });
    if (wx && Number.isFinite(wx.tempC))
      lines.push({
        head: "WEATHER",
        text: [`${wx.tempC} °C, wind ${wx.windMs} m/s`, wx.today, wx.tomorrow ? `Tomorrow: ${wx.tomorrow}` : ""].filter(Boolean).join(". ") + ".",
      });
    else lines.push({ head: "WEATHER", text: "Cold. Tomorrow: also cold." });
    const h = hourOfDay(s);
    lines.push(
      h >= 15 && h < 19
        ? {
            head: "⚠ TOURIST AVALANCHE WARNING",
            text: "Après-ski in progress. Large groups in matching jackets may descend on bars without warning. Keep to the side.",
          }
        : { head: "LOST & FOUND", text: "One mitten (left). One mitten (also left). A dignity, unclaimed since Friday." },
    );
    lines.push({ head: "WARM UP", text: "Fire baskets on the square and by the bar doors. Hand warmers at the Automaatti. Hot tubs: step in and thaw." });
    return { title: "LEVI · ILMOITUKSET / NOTICES", lines, foot: "Kylätoimikunta (the village committee)" };
  }

  // ================================================================ actions

  private registerActions(): void {
    const o = this.o;
    const walking = (s: SimState) => s.player.mode === "walk" && !s.player.bench;

    // ---- ATM / vending
    registerAction({
      id: "things:atm",
      priority: PRIORITY.door + 12,
      focus: "static",
      label: (s) => (walking(s) && this.machineNear(s, "atm") ? "Rahaa ATM" : null),
      aim: (s) => {
        const m = this.machineNear(s, "atm");
        return m ? aimAt(s.player.x, s.player.z, s.player.yaw, m.x, m.z) : 0;
      },
      at: (s) => this.machineNear(s, "atm"),
      run: (s) => {
        const m = this.machineNear(s, "atm");
        if (!m) return false;
        this.openAtm(m);
      },
    });
    registerAction({
      id: "things:vend",
      priority: PRIORITY.door + 11,
      focus: "static",
      label: (s) => {
        if (!walking(s)) return null;
        const m = this.machineNear(s, "vend");
        if (!m) return null;
        return s.things?.jam?.id === m.id ? "Thump it" : "Vending machine";
      },
      aim: (s) => {
        const m = this.machineNear(s, "vend");
        return m ? aimAt(s.player.x, s.player.z, s.player.yaw, m.x, m.z) : 0;
      },
      at: (s) => this.machineNear(s, "vend"),
      run: (s) => {
        const m = this.machineNear(s, "vend");
        if (!m) return false;
        if (s.things?.jam?.id === m.id) this.kicked(m);
        else this.openVend(m);
      },
    });

    // ---- boards
    registerAction({
      id: "things:board",
      priority: PRIORITY.door - 15,
      focus: "static",
      label: (s) => {
        if (!walking(s) || this.overlay.isOpen) return null;
        const b = this.boardNear(s);
        return b ? (b.kind === "notice" ? "Read the notice board" : b.kind === "xcmap" ? "Read the trail map" : "Read the slope map") : null;
      },
      at: (s) => this.boardNear(s),
      run: (s) => {
        const b = this.boardNear(s);
        if (!b) return false;
        if (b.kind === "notice") this.overlay.open(this.notice(s));
        else {
          o.openMap();
          o.toast(
            b.kind === "xcmap"
              ? "Ladut (ski trails): the blue lines. You are the arrow."
              : `Slope map: you are the arrow.${SLEDHILL_ENABLED ? " The sled hill is east of Lastenmaa." : ""}`,
            "info",
          );
        }
      },
    });

    // ---- yard props
    const near = (s: SimState, names: readonly string[], r = 1.2) => {
      const p = s.player;
      const q = placedNear(p.x, p.z, r + 1.3, names);
      return q;
    };
    const yard = (
      id: string,
      names: readonly string[],
      label: (s: SimState, q: PlacedProp) => string | null,
      run: (s: SimState, q: PlacedProp, c: Command[]) => void,
      r = 1.2,
      pri = PRIORITY.door - 20,
    ) =>
      registerAction({
        id,
        priority: pri,
        focus: "static",
        label: (s) => {
          if (!walking(s)) return null;
          const q = near(s, names, r);
          return q ? label(s, q) : null;
        },
        aim: (s) => {
          const q = near(s, names, r);
          return q ? aimAt(s.player.x, s.player.z, s.player.yaw, q.x, q.z) : 0;
        },
        at: (s) => near(s, names, r),
        run: (s, c) => {
          const q = near(s, names, r);
          if (!q) return false;
          run(s, q, c);
        },
      });
    const owner = (s: SimState, c: Command[], what: string, p: number) => {
      if (Math.random() < p) {
        c.push({ type: "crime", cmd: { a: "heat", amount: 2, reason: what } });
        o.toast(
          `"HEI! ${["Mitä sä teet?", "That's ours!", "Ei saa!"][Math.floor(Math.random() * 3)]}" A face in the window. Nothing serious, but they'll remember you.`,
          "bad",
        );
      }
    };

    yard(
      "things:mail",
      ["mailboxes", "mailboxRacks"],
      () => "Peek in the mailbox",
      (s, _q, c) => {
        const tag = this.nextTag(s);
        c.push({ type: "things", cmd: { a: "mail", cards: !!o.givePack, tag } });
        this.mailWait = tag;
      },
      0.4,
    );
    yard(
      "things:outhouse",
      ["outhouses"],
      (s, q) => ((s.stats.bladder ?? 0) > 30 ? "Use the outhouse" : "Outhouse"),
      (_s, q, c) => c.push({ type: "things", cmd: { a: "outhouse", id: q.id } }),
      1.0,
    );
    yard(
      "things:wood",
      ["woodpiles"],
      (s) => (T.thingsView(s).logs ? null : "Take a log"),
      (s, _q, c) => {
        c.push({ type: "things", cmd: { a: "log" } });
        owner(s, c, "taking firewood from a yard", 0.15);
      },
      1.25,
    );
    yard(
      "things:shovel",
      ["shovelPiles"],
      (s, q) => (spawnTaken(s, `things:shovel:${q.id}`) || s.crime?.weapon?.id === "shovel" ? null : "Take a snow shovel"),
      (s, q, c) => {
        c.push({
          type: "crime",
          cmd: {
            a: "take",
            w: "shovel",
            key: `things:shovel:${q.id}`,
            respawn: 240,
            text: 'You "borrow" a snow shovel. Driveways pay €14 a go, they say.',
          },
        });
        owner(s, c, "borrowing a neighbour's shovel", 0.25);
      },
      1.0,
    );
    yard(
      "things:skis",
      ["leaningSkis"],
      (s, q) => (s.drive?.taken.includes(skiId(q)) ? null : "Borrow the skis (they're someone's)"),
      (s, q, c) => {
        c.push({ type: "drive", cmd: { a: "stealSkis", itemId: skiId(q), board: false, x: q.x, z: q.z } });
      },
      0.6,
    );
    yard(
      "things:kota",
      ["kotas"],
      () => "Peek into the kota",
      (s, q) => {
        const h = heatNear(q.x, q.z, 1, ["kota"]);
        o.toast(
          h && burningAt(h, hourOfDay(s))
            ? "Inside: a fire, reindeer hides, three silent Finns and a kettle. Nobody looks up. You're welcome to stand close to the walls: they're warm."
            : "The kota is dark and smells of smoke and old sausages. The fire gets lit in the evening.",
          "info",
        );
      },
      2.5,
    );
    // grills: light / grill a makkara
    yard(
      "things:grill",
      ["grills"],
      (s, q) => {
        const t = s.things;
        const lit = (t?.lit[`y:${q.id}`] ?? 0) > s.time;
        if (!lit) return "Light the grill";
        return t?.grilled[`y:${q.id}`] ? null : "Grill a makkara";
      },
      (s, q, c) => {
        const h = heatNear(q.x, q.z, 0.5, ["grill"]);
        if (!h) return;
        c.push({ type: "things", cmd: { a: "grill", heat: h.id } });
        if ((T.thingsView(s).lit[h.id] ?? 0) <= s.time) owner(s, c, "using someone's grill", 0.2);
      },
      0.6,
    );
    // a log onto any fire (fire pits, baskets, laavus, kotas)
    registerAction({
      id: "things:feed",
      priority: PRIORITY.door - 10,
      focus: "static",
      label: (s) => (walking(s) && s.things?.logs && this.fireNear(s) ? "Throw the log on the fire" : null),
      at: (s) => this.fireAt(s),
      run: (s, c) => {
        const h = this.fireNear(s);
        if (!h) return false;
        c.push({ type: "things", cmd: { a: "feed", heat: h.id } });
      },
    });
  }

  /**
   * Where the fire you would feed stands, for the E arbitration. A heat source's r is how far its warmth reaches,
   * not its size: passed on as the target's radius it made every fire within reach count as touching you, so the
   * fire outranked a bench you were facing.
   */
  private fireAt(s: SimState): { x: number; z: number; r: number } | null {
    const h = this.fireNear(s);
    if (!h) return null;
    _fireAt.x = h.x;
    _fireAt.z = h.z;
    _fireAt.r = FIRE_SIZE[h.kind] ?? 0.4;
    return _fireAt;
  }

  private fireNear(s: SimState): HeatSource | null {
    const p = s.player;
    const h = heatNear(p.x, p.z, FIRE_REACH, FIRE_KINDS);
    return h;
  }

  // ================================================================ per frame

  update(dt: number, s: SimState, playing: boolean): void {
    // a save's snack stuck in a machine that stands somewhere else now (its id is its spot): give the money back
    const jam = s.things?.jam;
    if (jam && jam.id !== this.unjamSent && !this.machineIds.has(jam.id)) {
      this.unjamSent = jam.id;
      this.o.commands.push({ type: "things", cmd: { a: "unjam", machine: jam.id } });
    }
    if (!this.tubsDone && openYardStats.list.length) this.registerTubs();
    const h = hourOfDay(s);
    const dark = Math.min(1, Math.max(0, Math.abs(h - 12) / 2.5 - 0.3));
    this.view.setNight(dark);
    this.fedFlame.update(dt, s);
    // forest laavus: positions show up in FOREST_POIS while near (deterministic sites)
    if ((this.poiT -= dt) <= 0) {
      this.poiT = 2;
      for (const q of FOREST_POIS)
        registerHeat({ id: `laavu:${Math.round(q.x)}:${Math.round(q.z)}`, kind: "laavu", x: q.x, z: q.z, r: 4.2, power: 0.9, flame: true, hours: [7, 1] });
    }
    // outcomes of commands the sim has run since
    const res = s.things?.res;
    if (this.atmWait && res && res.tag >= this.atmWait.tag) {
      const show = this.atmWait.show;
      this.atmWait = null;
      if (this.menuAt && T.atmCardIn(s)) this.close();
      else if (this.menuAt) show();
    }
    if (this.mailWait && res && res.tag >= this.mailWait) {
      if (res.tag === this.mailWait && res.pack) this.o.givePack?.("mailbox");
      this.mailWait = 0;
    }
    // walked away from the machine: close its menu
    if (this.menuAt) {
      const p = s.player;
      if (this.o.choice.openKey !== `machine:${this.menuAt.id}`) this.menuAt = null;
      else if (!playing || Math.hypot(this.menuAt.x - p.x, this.menuAt.z - p.z) > 3.5 || s.interior) this.close();
    }
    if (this.overlay.isOpen) {
      const b = this.boardNear(s);
      if (!b || !playing) this.overlay.close();
    }
  }

  /** debug / tests */
  get boardOpen(): boolean {
    return this.overlay.isOpen;
  }
  closeBoard(): void {
    this.overlay.close();
  }
  get placed(): readonly PlacedProp[] {
    return placedList();
  }
  get heat(): readonly HeatSource[] {
    return heatSources();
  }
}

/** leaning skis: a stable synthetic item id for the stolen-skis path (sim/vehicle.ts stealSkis / skiLabel) */
function skiId(q: PlacedProp): number {
  let h = 2166136261;
  for (let i = 0; i < q.id.length; i++) h = Math.imul(h ^ q.id.charCodeAt(i), 16777619);
  return 700000 + ((h >>> 0) % 100000);
}

/** an ATM row on the wheel: a short label, the small print as its second line */
function atmChoice(e: MenuEntry): Choice {
  const aside = /\(([^)]*)\)/.exec(e.label)?.[1];
  switch (e.id) {
    case "atm:withdraw":
      return { id: e.id, label: e.label.replace(/\s*\(.*$/, ""), full: e.label, sub: aside };
    case "atm:limit":
      return { id: e.id, label: "Withdraw", full: e.label, sub: "limit used up", disabled: true };
    case "atm:parents":
      return { id: e.id, label: "Ask the parents", full: e.label, sub: aside };
    case "atm:overdraft":
      return { id: e.id, label: "Emergency overdraft", full: e.label, sub: e.label.split(": ")[1] };
    case "atm:eaten":
      return { id: e.id, label: "Stare at your card", full: e.label };
  }
  return { id: e.id, label: e.label, full: e.label };
}
