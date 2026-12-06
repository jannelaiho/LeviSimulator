/**
 * (guide) "Visit Sirkka": the things-to-do brochure for people who never found the husky safari.
 *
 *   phoneApp()        the phone app (src/player/phone.ts guideApp): groups, open now, price, a done tick, and
 *                     "Show on map" (the waypoint: src/events guideTarget = beacon + map marker + edge arrow),
 *                     "Taxi there" (Ruber's callTaxi to the start point) and the feature's own app
 *   mapPois()         activity start points for the big map (M), drawn by src/ui/map.ts (name on hover / tap)
 *   update()          clears the waypoint on arrival; at most one suggestion per 10 min of play and three per
 *                     session, never in the first 2 min, only for things never done, through src/ui/notif.ts
 *   brochure racks    by the hotel door and the square (E opens the app), an Erä-Pöllö sign by the Ski Rental
 *
 * All of it comes from one table (./catalogue.ts); entries whose feature flag is off hide themselves.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim/state";
import { driveOf, taxiFee } from "../sim/vehicle";
import type { loadWorld } from "../world";
type World = Awaited<ReturnType<typeof loadWorld>>;
import type { Places } from "../events/places";
import { crimeSpots, type CrimeSpots } from "../player/crimeSpots";
import { registerAction, PRIORITY, aimAt, currentViewYaw } from "../player/actions";
import { COUNTER_LEAN_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import { notify } from "../ui/notif";
import type { PhoneScoresApp } from "../scores/app";
import type { TourId } from "../tours/defs";
import { activeEntries, GROUPS, type GuideApp, type GuideCtx, type GuideEntry, type Pos } from "./catalogue";

export interface GuideOptions {
  scene: THREE.Scene;
  world: World;
  getState: () => SimState;
  commands: Command[];
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  places: Places | null;
  /** the waypoint slot (src/events guideTarget) */
  target: (t: { x: number; z: number; label: string; icon: string } | null) => void;
  /** open the phone at this guide entry (undefined = the list) */
  openGuide: (id?: string) => void;
  closePhone: () => void;
  openApp: (app: GuideApp) => void;
  online: () => boolean;
  tourStart: ((id: TourId) => Pos | null) | null;
  tourDesk: () => Pos | null;
  ice: () => Pos | null;
  molkky: () => Pos | null;
  fightSpot: () => Pos | null;
  fireworks: () => Pos | null;
  meet: () => Pos | null; // (guide) meeting room door
  ach: (id: string) => boolean;
  pb: (board: string) => boolean;
  live: (kind: string) => boolean;
}

export interface MapPoi {
  x: number;
  z: number;
  icon: string;
  name: string;
}

/** a brochure rack or a sign is used from this far in front of it (m) */
const RACK_REACH_M = 1.8;
const STORE = "levi.guide.v1";
const HINT_KEY = "levi.guide.hint";
const FIRST_S = 120;
const GAP_S = 600;
const MAX_TIPS = 3;
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

const CSS = `
.gd-hero{padding:8px 10px;background:#1c2418;color:#c6cfb0;display:flex;flex-direction:column;gap:2px}
.gd-hero b{font:700 18px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase}
.gd-hero small{font-size:11px;opacity:.8}
.gd-tk{flex:none;width:12px;height:12px;box-sizing:border-box;border:2px solid currentColor;opacity:.55;position:relative}
.gd-tk.on{opacity:1;background:currentColor}
.gd-tk.on::after{content:"";position:absolute;left:2px;top:-1px;width:3px;height:6px;border:solid #c6cfb0;border-width:0 2px 2px 0;transform:rotate(45deg)}
.ph-row:hover .gd-tk.on::after,.ph-row:focus-visible .gd-tk.on::after{border-color:#1c2418}
.gd-tk.na{border-style:dotted}
.gd-open{font:700 10px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;padding:2px 4px 1px;border:1.5px solid currentColor;white-space:nowrap}
.gd-open.no{opacity:.5}
.gd-dl{display:grid;grid-template-columns:auto 1fr;gap:4px 8px;font-size:12.5px}
.gd-dl dt{font:700 11px/1.5 var(--f-display);letter-spacing:.06em;text-transform:uppercase;opacity:.65}
.gd-dl dd{margin:0}
.gd-acts{display:flex;flex-direction:column;gap:5px;margin-top:4px}
`;

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export class Guide {
  private sel: string | null = null;
  private body: HTMLElement | null = null;
  private crime: CrimeSpots | null = null;
  private pois: MapPoi[] | null = null;
  private wp: { id: string; x: number; z: number; name: string } | null = null;
  private playT = 0;
  private lastTip = -1e9;
  private tips = 0;
  private checkT = 0;
  private d: { tipped: string[] } = { tipped: [] };
  /** tests: suggestion lines sent */
  readonly log: string[] = [];
  private racks: { x: number; z: number; kind: "rack" | "hunt" }[] = [];

  constructor(private o: GuideOptions) {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? "{}") as { tipped?: unknown };
      if (Array.isArray(v.tipped)) this.d.tipped = v.tipped.filter((x): x is string => typeof x === "string");
    } catch {
      /* fresh */
    }
    if (!document.getElementById("guide-css")) {
      const st = document.createElement("style");
      st.id = "guide-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    try {
      this.crime = crimeSpots(o.world);
    } catch {
      this.crime = null;
    }
    this.placeProps();
    this.registerActions();
    (globalThis as { __leviGuide?: Guide }).__leviGuide = this; // debug / tests
  }

  // ------------------------------------------------------------------ context

  private seenPrompts: Set<string> | null = null;
  ctx(): GuideCtx {
    const s = this.o.getState();
    if (!this.seenPrompts) {
      try {
        const a = JSON.parse(localStorage.getItem("levi.prompt.seen") ?? "[]") as unknown;
        this.seenPrompts = new Set(Array.isArray(a) ? (a as string[]) : []);
      } catch {
        this.seenPrompts = new Set();
      }
    }
    const seen = this.seenPrompts;
    const o = this.o;
    return {
      s,
      world: o.world,
      hour: hourOfDay(s),
      places: o.places,
      tourSpot: (id) => o.tourStart?.(id) ?? null,
      tourDesk: o.tourDesk(),
      ice: o.ice(),
      molkky: o.molkky(),
      fightSpot: o.fightSpot(),
      fireworks: o.fireworks(),
      meet: o.meet(),
      crime: this.crime,
      online: o.online(),
      ach: (id) => {
        try {
          return o.ach(id);
        } catch {
          return false;
        }
      },
      pb: (b) => {
        try {
          return o.pb(b);
        } catch {
          return false;
        }
      },
      seen: (id) => seen.has(id),
      live: (k) => {
        try {
          return o.live(k);
        } catch {
          return false;
        }
      },
      ls: (k) => {
        try {
          return !!localStorage.getItem(k);
        } catch {
          return false;
        }
      },
    };
  }

  private posOf(e: GuideEntry, c: GuideCtx): Pos | null {
    try {
      const p = e.at?.(c) ?? null;
      return p && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
    } catch {
      return null;
    }
  }

  private doneOf(e: GuideEntry, c: GuideCtx): boolean | null {
    if (!e.done) return null;
    try {
      return e.done(c);
    } catch {
      return false;
    }
  }

  private openOf(e: GuideEntry, c: GuideCtx): boolean | null {
    if (!e.open) return null;
    try {
      return e.open(c);
    } catch {
      return null;
    }
  }

  private distText(p: Pos, s: SimState): string {
    const dx = p.x - s.player.x,
      dz = p.z - s.player.z;
    const d = Math.hypot(dx, dz);
    const brg = Math.atan2(dx, -dz);
    const dir = COMPASS[((Math.round(brg / (Math.PI / 4)) % 8) + 8) % 8];
    const m = d < 1000 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(1)} km`;
    return `${m} ${dir}`;
  }

  // ------------------------------------------------------------------ phone app

  /** open at an entry next time the app renders */
  focus(id?: string | number): void {
    this.sel = typeof id === "string" && activeEntries().some((e) => e.id === id) ? id : null;
  }

  phoneApp(): PhoneScoresApp & { focus: (id?: string | number) => void } {
    return {
      name: "Visit Sirkka",
      sub: "things to do",
      color: "#8a3b2a",
      title: "Visit Sirkka",
      foot: "Matkailuinfo · tourist information · Esc back",
      render: (body) => {
        this.body = body;
        this.draw();
      },
      back: () => {
        if (!this.sel) return false;
        this.sel = null;
        this.draw();
        return true;
      },
      key: () => false,
      focus: (id) => this.focus(id),
    };
  }

  private draw(): void {
    const body = this.body;
    if (!body || !body.isConnected) return;
    const c = this.ctx();
    const e = this.sel ? activeEntries().find((q) => q.id === this.sel) : null;
    if (e) return this.drawEntry(body, e, c);
    this.sel = null;
    const list = activeEntries();
    let done = 0,
      known = 0;
    let html = "";
    for (const g of GROUPS) {
      const es = list.filter((q) => q.group === g.id);
      if (!es.length) continue;
      html += `<div class="ph-sec">${esc(g.name)}</div>`;
      for (const q of es) {
        const dn = this.doneOf(q, c);
        if (dn !== null) known++;
        if (dn) done++;
        const op = this.openOf(q, c);
        const p = this.posOf(q, c);
        const m =
          op === false
            ? `<span class="gd-open no">closed</span>`
            : op === true
              ? `<span class="gd-open">open</span>`
              : p
                ? `<span class="m">${this.distText(p, c.s).replace(/ (\S+)$/, "")}</span>`
                : "";
        html += `<button class="ph-row" data-g="${q.id}" title="${esc(q.pitch)}"><span class="gd-tk${dn ? " on" : dn === null ? " na" : ""}"></span><span class="n">${esc(q.name)}</span>${m}</button>`;
      }
    }
    body.innerHTML =
      `<div class="gd-hero"><b>Welcome to Sirkka</b><small>${list.length} things to do. You have done ${done} of the ${known} we can count. The tourist office believes in you. Mostly.</small></div>` +
      html;
    body.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => {
      b.onclick = () => {
        this.sel = b.dataset.g ?? null;
        this.draw();
        body.scrollTop = 0;
      };
    });
  }

  private drawEntry(body: HTMLElement, e: GuideEntry, c: GuideCtx): void {
    const s = c.s;
    const p = this.posOf(e, c);
    const op = this.openOf(e, c);
    const dn = this.doneOf(e, c);
    const marked = this.wp?.id === e.id;
    const canRide = (s.player.mode === "walk" || s.player.mode === "ski") && !s.interior && !driveOf(s).taxi;
    const far = p ? Math.hypot(p.x - s.player.x, p.z - s.player.z) > 120 : false;
    const group = GROUPS.find((g) => g.id === e.group);
    const when = `${esc(e.when)}${op === true ? ` · <b>open now</b>` : op === false ? ` · <b>not now</b>` : ""}`;
    const rows: [string, string][] = [
      ["Where", esc(e.where) + (p ? ` <span class="m">(${this.distText(p, s)})</span>` : "")],
      ["When", when],
      ["Price", esc(e.price)],
      ["How", esc(e.how)],
      ["Done", dn === null ? "Nobody's counting" : dn ? "Yes. Respect." : "Not yet"],
    ];
    let acts = "";
    if (p) acts += `<button class="ph-btn" data-a="map">${marked ? "Remove the map marker" : "Show on map"}</button>`;
    if (p && far)
      acts += `<button class="ph-btn alt" data-a="taxi" ${canRide ? "" : "disabled"}>Taxi there · €${taxiFee(s, s.player.x, s.player.z, p.x, p.z)}</button>`;
    if (p && far && !canRide)
      acts += `<div class="ph-foot" style="padding:0">${s.interior ? "Taxi: go outside first." : driveOf(s).taxi ? "Taxi: one at a time." : "Taxi: get out / off first."}</div>`;
    if (e.app) acts += `<button class="ph-btn alt" data-a="app">${esc(e.app.label)}</button>`;
    body.innerHTML =
      `<div class="gd-hero"><small>${esc(group?.name ?? "")}</small><b>${esc(e.name)}</b></div>` +
      `<div class="ph-card">${esc(e.pitch)}</div>` +
      `<dl class="gd-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` +
      `<div class="gd-acts">${acts}</div>`;
    const btn = (a: string) => body.querySelector<HTMLButtonElement>(`[data-a="${a}"]`);
    const bm = btn("map");
    if (bm && p) bm.onclick = () => (marked ? this.clearWaypoint() : this.setWaypoint(e, p));
    const bt = btn("taxi");
    if (bt && p) bt.onclick = () => this.taxi(e, p);
    const ba = btn("app");
    if (ba && e.app) ba.onclick = () => this.o.openApp(e.app!.id);
    body.querySelector<HTMLButtonElement>(".gd-acts button:not([disabled])")?.focus();
  }

  // ------------------------------------------------------------------ actions

  private setWaypoint(e: GuideEntry, p: Pos): void {
    this.wp = { id: e.id, x: p.x, z: p.z, name: e.name };
    this.o.target({ x: p.x, z: p.z, label: e.name, icon: e.icon });
    this.o.closePhone();
    this.o.toast(`${e.name}: marked on your map. Follow the arrow.`, "info");
  }

  clearWaypoint(): void {
    this.wp = null;
    this.o.target(null);
    this.draw();
  }

  private taxi(e: GuideEntry, p: Pos): void {
    const s = this.o.getState();
    if (s.interior || driveOf(s).taxi || (s.player.mode !== "walk" && s.player.mode !== "ski")) return;
    this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name: e.name, x: p.x, z: p.z } });
    this.wp = { id: e.id, x: p.x, z: p.z, name: e.name };
    this.o.target({ x: p.x, z: p.z, label: e.name, icon: e.icon });
    window.setTimeout(() => this.o.openApp("taxi"), 150);
  }

  // ------------------------------------------------------------------ map

  /** start points for the big map (merged where several share a spot) */
  mapPois(): MapPoi[] {
    if (this.pois) return this.pois;
    const c = this.ctx();
    const out: MapPoi[] = [];
    for (const e of activeEntries()) {
      const p = this.posOf(e, c);
      if (!p) continue;
      const near = out.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 12);
      if (near) near.name += ` · ${e.name}`;
      else out.push({ x: p.x, z: p.z, icon: e.icon, name: e.name });
    }
    if (out.length) this.pois = out; // positions are fixed once the world is built
    return out;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, playing: boolean, paused: boolean): void {
    if (!playing) return;
    const s = this.o.getState();
    if (this.wp && Math.hypot(this.wp.x - s.player.x, this.wp.z - s.player.z) < 14) {
      const e = activeEntries().find((q) => q.id === this.wp!.id);
      this.wp = null;
      this.o.target(null);
      if (e) this.o.toast(`${e.name}: you're here. ${e.how}`, "good");
    }
    if (paused) return;
    this.playT += dt;
    if ((this.checkT -= dt) > 0) return;
    this.checkT = 5;
    if (this.playT < FIRST_S || this.tips >= MAX_TIPS || this.playT - this.lastTip < GAP_S || this.wp) return;
    if (s.blackout || s.player.mode === "drive") return;
    const c = this.ctx();
    let best: { e: GuideEntry; text: string; d: number } | null = null;
    for (const e of activeEntries()) {
      if (!e.tip || this.d.tipped.includes(e.id) || this.doneOf(e, c) !== false || this.openOf(e, c) === false) continue;
      const p = this.posOf(e, c);
      if (!p) continue;
      const d = Math.hypot(p.x - s.player.x, p.z - s.player.z);
      if (d > 2500 || d < 40) continue;
      let text: string | null = null;
      try {
        text = e.tip(c, this.distText(p, s));
      } catch {
        text = null;
      }
      if (text && (!best || d < best.d)) best = { e, text, d };
    }
    if (!best) return;
    if (!notify({ app: "guide", key: "guide.tip", text: best.text, item: best.e.id, icon: "guide" })) return;
    this.lastTip = this.playT;
    this.tips++;
    this.log.push(best.text);
    this.d.tipped.push(best.e.id);
    try {
      localStorage.setItem(STORE, JSON.stringify(this.d));
    } catch {
      /* private mode */
    }
  }

  /** the one-time line after the first arrival; true = shown */
  firstHint(touch: boolean): string | null {
    try {
      if (localStorage.getItem(HINT_KEY)) return null;
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      return null;
    }
    return touch ? "New here? Phone → Visit Sirkka lists everything there is to do." : "New here? Phone (O) → Visit Sirkka lists everything there is to do.";
  }

  // ------------------------------------------------------------------ brochure racks + signs

  private freeSpot(cx: number, cz: number, r0: number, r1: number): { x: number; z: number } | null {
    const w = this.o.world;
    const pl = w.placement;
    const V = new THREE.Vector3();
    for (const loose of [false, true, null]) {
      // a busy doorstep: second pass only keeps it off roads and out of solids; last pass (null): only out of solids // (guide)
      for (let r = r0; r <= r1; r += 1.5) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2 + r * 0.7;
          const x = cx + Math.cos(a) * r,
            z = cz + Math.sin(a) * r;
          if (loose === false && pl && (pl.nearBuilding(x, z, 1.2) || pl.roadEdge(x, z) < 1.5 || pl.occHit(x, z, 1) || pl.obstacleNear(x, z, 1))) continue;
          if (loose && pl && (pl.roadEdge(x, z) < 0.8 || pl.occHit(x, z, 0.6))) continue;
          if (loose !== null && (w.isOnRoad(x, z) || w.pisteAt(x, z))) continue;
          V.set(x, 0, z);
          if (w.collide(V, 0.8)) continue;
          pl?.addBox(x, z, 0.5, 0.5, 0);
          return { x, z };
        }
      }
    }
    return null;
  }

  private placeProps(): void {
    const w = this.o.world;
    const P = this.o.places;
    const spots: { x: number; z: number; kind: "rack" | "hunt"; fx: number; fz: number }[] = [];
    const add = (base: Pos | null, kind: "rack" | "hunt", r0: number, r1: number) => {
      if (!base) return;
      const q = this.freeSpot(base.x, base.z, r0, r1);
      if (q) spots.push({ ...q, kind, fx: base.x, fz: base.z });
    };
    const home = w.features.spawns.find((q) => q.id === "village"); // a new trip starts here, at your hotel's door
    if (home) add({ x: home.x, z: home.z }, "rack", 3, 9);
    else if (P?.hotels[0]) add({ x: P.hotels[0][0], z: P.hotels[0][1] }, "rack", 2, 8);
    const [sx, sz] = w.stats.square;
    add({ x: sx, z: sz }, "rack", 6, 22);
    const rent = w.features.venues.find((v) => v.kind === "rental");
    if (rent) add({ x: rent.door[0], z: rent.door[1] }, "hunt", 2.5, 7);
    if (!spots.length) return;
    const g = new THREE.Group();
    g.name = "guide-racks";
    const wood = new THREE.MeshLambertMaterial({ color: "#6b4a2e" });
    const mat = (lines: [string, string, string, string]) => {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 160;
      const x = c.getContext("2d")!;
      x.fillStyle = lines[2];
      x.fillRect(0, 0, 256, 160);
      x.fillStyle = lines[3];
      x.textAlign = "center";
      x.font = "bold 40px sans-serif";
      x.fillText(lines[0], 128, 62);
      x.font = "22px sans-serif";
      x.fillText(lines[1], 128, 104);
      x.font = "bold 20px sans-serif";
      x.fillText("E", 128, 140);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 });
    };
    const rackM = mat(["VISIT SIRKKA", "things to do · brochures", "#8a3b2a", "#fff4e0"]);
    const huntM = mat(["ERÄ-PÖLLÖ", "hunting licences · back counter", "#2f4a2a", "#f2e6c0"]);
    const leaflet = new THREE.MeshLambertMaterial({ color: "#f2e6c0" });
    for (const sp of spots) {
      const s = new THREE.Group();
      s.position.set(sp.x, w.heightAt(sp.x, sp.z), sp.z);
      s.rotation.y = Math.atan2(sp.x - sp.fx, sp.z - sp.fz); // the board faces away from what it stands next to
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.7, 0.1), wood);
      post.position.y = 0.85;
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.62, 0.05), sp.kind === "rack" ? rackM : huntM);
      b.position.set(0, 1.6, 0.06);
      s.add(post, b);
      if (sp.kind === "rack") {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.18), wood);
        box.position.set(0, 0.95, 0.12);
        const lf = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.12), leaflet);
        lf.position.set(0, 1.17, 0.12);
        s.add(box, lf);
      }
      g.add(s);
      const rack = { x: sp.x, z: sp.z, kind: sp.kind };
      this.racks.push(rack);
      // the board faces away from what it stands next to; the brochure box is 0.2 m out from the post, 1 m wide
      const fx = Math.sin(s.rotation.y),
        fz = Math.cos(s.rotation.y);
      const spot = interactionSpots.add(
        makeSpot({
          kind: "board",
          ref: `${sp.kind}:${Math.round(sp.x)}:${Math.round(sp.z)}`,
          name: sp.kind === "rack" ? "Visit Sirkka" : "Erä-Pöllö",
          room: "",
          x: sp.x + fx * 0.2,
          z: sp.z + fz * 0.2,
          nx: fx,
          nz: fz,
          half: 0.75,
          depth: RACK_REACH_M,
          back: COUNTER_LEAN_M,
          aim: ANY_FACING,
        }),
      );
      this.rackSpots.push(spot);
      this.rackBySpot.set(spot, rack);
    }
    this.o.scene.add(g);
  }

  /** the rack or sign the player stands in front of */
  private rackNear(s: SimState): { x: number; z: number; kind: "rack" | "hunt" } | null {
    const p = s.player;
    const sp = this.rackReach.pick(p.x, p.z, p.yaw, currentViewYaw());
    return sp ? (this.rackBySpot.get(sp) ?? null) : null;
  }
  private rackSpots: InteractionSpot[] = [];
  private rackBySpot = new Map<InteractionSpot, { x: number; z: number; kind: "rack" | "hunt" }>();
  private rackReach = new SpotReach(() => this.rackSpots);

  private registerActions(): void {
    registerAction({
      id: "guide:rack",
      priority: PRIORITY.door - 14,
      focus: "static",
      label: (s) => {
        if (s.player.mode !== "walk" || s.player.bench) return null;
        const r = this.rackNear(s);
        return r ? (r.kind === "rack" ? "Take a Visit Sirkka brochure" : "Read the Erä-Pöllö sign") : null;
      },
      aim: (s) => {
        const r = this.rackNear(s);
        return r ? aimAt(s.player.x, s.player.z, s.player.yaw, r.x, r.z) : 0;
      },
      at: (s) => this.rackNear(s),
      run: (s) => {
        const r = this.rackNear(s);
        if (!r) return false;
        this.o.openGuide(r.kind === "hunt" ? "hunt" : undefined);
      },
    });
  }
}
