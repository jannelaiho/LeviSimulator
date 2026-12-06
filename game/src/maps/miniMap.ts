/**
 * The HUD minimap (bottom right), north-up and a few hundred metres across: the base from the shared tiles, a
 * few names, the places you can use nearby, other players, the poliisi as far as the game shows them, you as an
 * arrow, and the tracked target, or an arrow on the rim with its distance when it is off the map.
 * North-up, so it agrees with the big map and its street names stay upright; the arrow shows which way you face.
 * Phones get a small one in the top row beside the clock that opens the big map when tapped. It steps aside in menus, the phone,
 * any wheel and while the big map is open. − / = zoom; a tap zooms on a tablet. At dusk and dawn it cross-fades
 * between the day and night palettes.
 */
import type { SimState } from "../sim";
import type { RemotePlayer } from "../net/remotes";
import type { World } from "../types";
import { eventMarkers } from "../events/markers";
import { markerCtx } from "../ui/markers";
import { POLICE_BLIPS } from "../npc/police";
import { BEAR_BLIPS } from "../npc/bear";
import { MOOSE_BLIPS } from "../npc/moose";
import { SKI_POIS } from "../ui/skiPois";
import { LOW_END, PHONE } from "../ui/device";
import { type EdgeOut, LabelBoxes, type MapView, distanceKey, distanceText, edgeArrow, screenX, screenY } from "./mapMath";
import type { Place } from "./mapData";
import { FONT, PAL, TARGET_COLOR, drawMe, drawPlaceIcon, drawPlayerDot, drawTarget, haloText } from "./mapPaint";
import { drawLabels, LabelFonts } from "./mapLabels";
import { mapTiles, type MapTiles } from "./tiles";
import { type DoorOf, type PlayerSpot, type RemotesLike, jacketCss, spotOf, venueDoors } from "./players";

/** CSS px, square: small on a phone, where the 3D view needs the room */
const SIZE = PHONE ? 88 : 168;
/** metres across the full-size minimap, by zoom step; the phone's shows the same scale over less ground */
const SPANS = [160, 320, 640];
const FULL = 168;
const DEFAULT_ZOOM = 1;
/** redraws per second (the base is tiles, so a redraw is a few image copies and the markers) */
const REDRAW = 1 / (LOW_END ? 8 : 12);
/** place icons only while metres per pixel is at most this */
const ICON_MPP = 2.4;
/** names on the minimap: a couple at most, it is a glance */
const MAX_LABELS = PHONE ? 1 : 3;
const STORE = "levisim.minimap2.v1";
const TAU = Math.PI * 2;

const CSS = `
.minimap.mm2{position:absolute;right:16px;bottom:76px;width:${SIZE}px;height:${SIZE}px;box-sizing:content-box;border:2px solid ${PAL.frame};box-shadow:0 0 0 1px rgba(244,241,232,.5),0 2px 10px rgba(0,0,0,.35);background:${PAL.snow};overflow:hidden;transition:opacity .3s;pointer-events:none}
.minimap.mm2 canvas{display:block;width:${SIZE}px;height:${SIZE}px}
.minimap.mm2.dim{opacity:.6}
.minimap.mm2 canvas.fade{position:absolute;left:0;top:0;opacity:0;pointer-events:none}
.minimap.mm2 canvas.fade.go{transition:opacity 1.6s ease-in-out}
html.touch .minimap.mm2{pointer-events:auto}
html.phone .minimap.mm2{display:block!important;zoom:1;left:88px;right:auto;bottom:auto;top:8px;border-width:1.5px}
.minimap.mm2.hid,html.phone .minimap.mm2.hid{display:none!important}
.mm2-zoom{position:absolute;right:16px;bottom:${76 + SIZE + 10}px;font:600 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--paper);background:var(--plate);padding:5px 8px 3px;opacity:0;transition:opacity .4s;pointer-events:none}
.mm2-zoom.show{opacity:1}
html.phone .mm2-zoom{display:none}
`;

/** the target the minimap points at (src/events ArrowTarget fits) */
export interface MapTarget {
  x: number;
  z: number;
  kind: string;
}

export class MiniMap {
  private root: HTMLDivElement;
  private zoomTag: HTMLDivElement;
  private ctx: CanvasRenderingContext2D;
  /** the old picture, fading out over the new one when the palette switches */
  private fade: HTMLCanvasElement;
  private pr: number;
  private tiles: MapTiles;
  private fonts: LabelFonts;
  private boxes = new LabelBoxes(48);
  private view: MapView = { cx: 0, cz: 0, mpp: 1, w: SIZE, h: SIZE };
  private on = true;
  private zoom = DEFAULT_ZOOM;
  private allowed = false;
  private t = REDRAW;
  /** phones: what is beside it may have moved (a resize, the touch layout or the clock plate changed) */
  private placeDirty = true;
  /** other players' name widths in CSS px */
  private nickW = new Map<string, number>();
  /** phones: watching the touch buttons and the clock plate, once they exist */
  private watching = false;
  private zoomT = 0;
  private me = { x: 0, z: 0, yaw: 0, inside: false };
  private copCar = { on: false, x: 0, z: 0 };
  private doorOf: DoorOf;
  private spot: PlayerSpot = { x: 0, z: 0, inside: false };
  private edge: EdgeOut = { inside: true, x: 0, y: 0, angle: 0 };
  private targetEdge: EdgeOut = { inside: true, x: 0, y: 0, angle: 0 };
  private hasTarget = false;
  private distKey = -1;
  private distText = "";
  private distW = 0;
  private flash = false;
  private scaleText: string[];
  private scaleM = [50, 100, 200];
  private fontSmall: string;
  private fontNick: string;
  /** the tracked target (set by maps.feature.ts from src/events) */
  target: () => MapTarget | null = () => null;
  /** more places with an icon, such as ATMs (set by maps.feature.ts) */
  extraPlaces: () => readonly Place[] = () => NO_PLACES;
  /** redraws so far (debug handle) */
  draws = 0;
  /** a tap on a phone: open the big map (maps.feature.ts) */
  onTap: () => void = () => {};

  constructor(
    parent: HTMLElement,
    private world: World,
    private net: RemotesLike,
    doorOf: DoorOf,
  ) {
    if (!document.getElementById("mm2-css")) {
      const st = document.createElement("style");
      st.id = "mm2-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.tiles = mapTiles(world);
    this.pr = this.tiles.pr;
    this.fonts = new LabelFonts(this.pr);
    this.fontSmall = `700 ${Math.round(11 * this.pr)}px ${FONT}`;
    this.fontNick = `600 ${Math.round(11 * this.pr)}px ${FONT}`;
    this.scaleText = this.scaleM.map((m) => `${m} m`);
    this.doorOf = venueDoors(world.features.venues, doorOf);
    this.root = document.createElement("div");
    this.root.className = "minimap mm2 hid";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.round(SIZE * this.pr);
    this.ctx = canvas.getContext("2d")!;
    this.fade = document.createElement("canvas");
    this.fade.className = "fade";
    this.fade.width = this.fade.height = canvas.width;
    this.root.append(canvas, this.fade);
    this.zoomTag = document.createElement("div");
    this.zoomTag.className = "mm2-zoom";
    parent.append(this.root, this.zoomTag);
    // a phone: a tap opens the big map; a tablet: a tap steps the zoom like − / =, from close to far and round again
    this.root.addEventListener("click", () => (PHONE ? this.onTap() : this.step((this.zoom + 1) % SPANS.length)));

    try {
      const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as { on?: boolean; zoom?: number } | null;
      if (s) {
        this.on = s.on !== false;
        if (typeof s.zoom === "number" && s.zoom >= 0 && s.zoom < SPANS.length) this.zoom = s.zoom | 0;
      }
    } catch {
      // storage blocked: the defaults stand
    }

    addEventListener("keydown", (e) => {
      if (!this.allowed || e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.isContentEditable)) return;
      // the typed character, so it works on Finnish and other Nordic layouts too
      if (e.key === "-" || e.code === "NumpadSubtract") this.step(this.zoom + 1);
      else if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") this.step(this.zoom - 1);
    });
  }

  get visible(): boolean {
    return this.on;
  }

  /** metres across at the current zoom (debug handle and tests) */
  get span(): number {
    return Math.round((SPANS[this.zoom] * SIZE) / FULL);
  }

  /** The palette is about to switch: keep the current picture on top and fade it out over the redrawn one. */
  crossFade(): void {
    const f = this.fade;
    const c = f.getContext("2d")!;
    c.clearRect(0, 0, f.width, f.height);
    c.drawImage(this.ctx.canvas, 0, 0);
    f.classList.remove("go");
    f.style.opacity = "1";
    // the next frame starts the fade, once the full-opacity copy is on screen
    requestAnimationFrame(() => {
      f.classList.add("go");
      f.style.opacity = "0";
    });
    this.t = REDRAW;
  }

  /** The settings-panel toggle. */
  setOn(on: boolean): void {
    this.on = on;
    this.t = REDRAW;
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify({ on: this.on, zoom: this.zoom }));
    } catch {
      // storage blocked: the choice lasts this session
    }
  }

  private step(z: number): void {
    if (!this.on) return;
    this.zoom = Math.max(0, Math.min(SPANS.length - 1, z));
    this.t = REDRAW;
    this.zoomTag.textContent = `Minimap ${this.span} m across`;
    this.zoomTag.classList.add("show");
    this.zoomT = 1.2;
    this.save();
  }

  /** Every frame; `allowed` = playing with no full-screen overlay (title, intro, the big map, Help). */
  update(dt: number, s: SimState, allowed: boolean): void {
    this.allowed = allowed;
    const show = allowed && this.on && !markerCtx.hide;
    if (this.root.classList.contains("hid") === show) this.root.classList.toggle("hid", !show);
    if (this.zoomT > 0 && (this.zoomT -= dt) <= 0) this.zoomTag.classList.remove("show");
    if (!show) {
      this.placeDirty = true;
      return;
    }
    if (PHONE && this.placeDirty) {
      this.placeDirty = false;
      this.placeOnPhone();
    }
    this.t += dt;
    if (this.t < REDRAW) return;
    this.t = 0;
    this.locate(s);
    this.root.classList.toggle("dim", this.me.inside);
    this.draw();
  }

  /**
   * Phones: in the top row, right of the clock plate and of the buttons under it (talk, radio), whichever reaches
   * further; the touch buttons, the money plate and the toasts are on the right and the chat starts lower down.
   */
  private placeOnPhone(): void {
    const ui = this.root.parentElement;
    if (!ui) return;
    if (!this.watching) this.watch(ui);
    // the touch layout is not built yet: look again next frame
    if (!this.watching) this.placeDirty = true;
    const o = ui.getBoundingClientRect();
    let right = 0;
    const tl = ui.querySelector<HTMLElement>(".hud-tl");
    if (tl?.offsetParent) right = tl.getBoundingClientRect().right - o.left;
    for (const b of document.querySelectorAll<HTMLElement>(".tc.on .b")) {
      if (!b.offsetParent) continue;
      const r = b.getBoundingClientRect();
      if (r.width > 0 && r.left - o.left < 120 && r.top - o.top < 140 && r.bottom - o.top > 0) right = Math.max(right, r.right - o.left);
    }
    const left = `${Math.round(Math.max(16, right + 8))}px`;
    if (this.root.style.left !== left) this.root.style.left = left;
  }

  /** Phones: place again only when something beside it changes, not every frame. */
  private watch(ui: HTMLElement): void {
    const tc = document.querySelector<HTMLElement>(".tc");
    const tl = ui.querySelector<HTMLElement>(".hud-tl");
    if (!tc || !tl) return;
    this.watching = true;
    const dirty = () => {
      this.placeDirty = true;
    };
    addEventListener("resize", dirty);
    addEventListener("orientationchange", dirty);
    new ResizeObserver(dirty).observe(tl);
    // the touch mode (data-m), the layout switching on and the mode buttons coming and going (talk, radio): not
    // every button press
    new MutationObserver((list) => {
      for (const m of list)
        if (m.attributeName === "data-m" || m.target === tc || (m.target as Element).classList?.contains("x3")) {
          this.placeDirty = true;
          return;
        }
    }).observe(tc, { attributes: true, subtree: true, attributeFilter: ["data-m", "class"] });
    // html.tc-cov hides the mode buttons while the phone, a menu or the pack is up, and brings them back after
    new MutationObserver(dirty).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }

  /** Where the local player is outdoors: the car they drive, the door of where they are inside, else on foot. */
  private locate(s: SimState): void {
    const p = s.player;
    const me = this.me;
    me.x = p.x;
    me.z = p.z;
    me.yaw = p.yaw;
    me.inside = p.mode === "inside";
    const d = s.drive;
    this.copCar.on = !!d?.police;
    if (d?.police) {
      this.copCar.x = d.police.x;
      this.copCar.z = d.police.z;
    }
    if (d && d.current >= 0) {
      for (const v of d.vehicles)
        if (v.id === d.current) {
          me.x = v.x;
          me.z = v.z;
          me.yaw = v.yaw;
          break;
        }
    }
    if (s.interior) {
      const door = this.doorOf(s.interior.id) ?? this.doorOf(s.interior.id.split(":")[0]);
      if (door) {
        me.x = door.x;
        me.z = door.z;
      }
      me.inside = true;
    }
  }

  private draw(): void {
    this.draws++;
    const c = this.ctx;
    const pr = this.pr;
    const S = SIZE * pr;
    const v = this.view;
    v.cx = this.me.x;
    v.cz = this.me.z;
    v.mpp = SPANS[this.zoom] / FULL;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = PAL.void;
    c.fillRect(0, 0, S, S);
    this.tiles.drawView(c, v.cx, v.cz, v.mpp / pr, S, S, 2);

    // names, keeping clear of you in the middle
    const boxes = this.boxes;
    boxes.reset();
    boxes.block(SIZE / 2 - 14, SIZE / 2 - 14, SIZE / 2 + 14, SIZE / 2 + 14);
    // the north mark and the scale stay readable
    boxes.block(SIZE / 2 - 9, 0, SIZE / 2 + 9, 15);
    boxes.block(0, SIZE - 22, 52, SIZE);
    drawLabels(c, this.tiles.data, v, this.fonts, boxes, MAX_LABELS);

    // places you can use, when close enough to tell apart
    const r = 5.5 * pr;
    const data = this.tiles.data;
    if (data.home) this.place(data.home, r);
    if (v.mpp <= ICON_MPP) {
      for (const p of data.places) this.place(p, r);
      for (const p of SKI_POIS) this.icon("rental", p.x, p.z, r);
      const extra = this.extraPlaces();
      for (const p of extra) this.place(p, r);
    }

    // happenings, pings and hotspots (the tracked one is drawn last, on top)
    const tg = this.target();
    for (const m of eventMarkers) {
      if (tg && m.x === tg.x && m.z === tg.z) continue;
      const x = screenX(v, m.x) * pr,
        y = screenY(v, m.z) * pr;
      if (x < 0 || y < 0 || x > S || y > S) continue;
      c.beginPath();
      c.arc(x, y, 4 * pr, 0, TAU);
      c.fillStyle = TARGET_COLOR[m.kind] ?? "#fff";
      c.fill();
      c.lineWidth = 1.2 * pr;
      c.strokeStyle = PAL.ink;
      c.stroke();
    }

    // wildlife close by, as the game already shows it
    c.lineWidth = pr;
    c.strokeStyle = "#fff";
    for (let i = 0; i < BEAR_BLIPS.length + MOOSE_BLIPS.length; i++) {
      const b = i < BEAR_BLIPS.length ? BEAR_BLIPS[i] : MOOSE_BLIPS[i - BEAR_BLIPS.length];
      c.beginPath();
      c.arc(screenX(v, b.x) * pr, screenY(v, b.z) * pr, 3.2 * pr, 0, TAU);
      c.fillStyle = i < BEAR_BLIPS.length ? "#6b4a2e" : "#3a2a1c";
      c.fill();
      c.stroke();
    }

    // other players
    const rim = SIZE / 2 - 6;
    c.font = this.fontNick;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    this.net.remotes.map.forEach(this.drawRemote);

    // the poliisi: flashing blue and red, pinned to the rim when far, as before
    this.flash = Math.floor(performance.now() / 250) % 2 === 0;
    for (const b of POLICE_BLIPS) this.cop(b.x, b.z, b.car, rim);
    if (this.copCar.on) this.cop(this.copCar.x, this.copCar.z, true, rim);

    drawMe(c, (SIZE / 2) * pr, (SIZE / 2) * pr, this.me.yaw, 8 * pr);
    this.hasTarget = !!tg;
    if (tg) this.drawTargetOrArrow(tg);

    // north and the scale, small, in the corners
    c.fillStyle = PAL.frame;
    c.fillRect(S / 2 - 8 * pr, 0, 16 * pr, 14 * pr);
    c.font = this.fontSmall;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ffc400";
    c.fillText("N", S / 2, 7.5 * pr);
    const sm = this.scaleM[this.zoom];
    const sl = (sm / v.mpp) * pr;
    const sx = 6 * pr,
      sy = S - 6 * pr;
    c.strokeStyle = PAL.text;
    c.lineWidth = 2 * pr;
    c.beginPath();
    c.moveTo(sx, sy - 4 * pr);
    c.lineTo(sx, sy);
    c.lineTo(sx + sl, sy);
    c.lineTo(sx + sl, sy - 4 * pr);
    c.stroke();
    c.textAlign = "left";
    c.textBaseline = "bottom";
    haloText(c, this.scaleText[this.zoom], sx + 3 * pr, sy - 3 * pr, PAL.text, 3 * pr);
  }

  /** one other player: a dot with the name, or a smaller dot on the rim pointing where they are */
  private drawRemote = (rp: RemotePlayer): void => {
    if (!spotOf(rp, this.doorOf, this.spot)) return;
    const v = this.view;
    const c = this.ctx;
    const pr = this.pr;
    const e = edgeArrow((this.spot.x - v.cx) / v.mpp, (this.spot.z - v.cz) / v.mpp, SIZE / 2, SIZE / 2, 6, this.edge);
    const x = (e.x + SIZE / 2) * pr,
      y = (e.y + SIZE / 2) * pr;
    drawPlayerDot(c, x, y, jacketCss(rp), (e.inside ? 4 : 3) * pr, !e.inside || this.spot.inside);
    // names only where they fit clear of the rest; the phone's small map shows the dots alone
    if (!e.inside || PHONE) return;
    let w = this.nickW.get(rp.nick);
    if (w === undefined) {
      w = c.measureText(rp.nick).width / pr;
      this.nickW.set(rp.nick, w);
    }
    const sx = x / pr,
      sy = y / pr - 7;
    if (this.boxes.place(sx - w / 2, sy - 10, sx + w / 2, sy + 2)) haloText(c, rp.nick, x, y - 7 * pr, PAL.text, 3 * pr);
  };

  private place(p: Place, r: number): void {
    this.icon(p.kind, p.x, p.z, r);
  }

  private icon(kind: Place["kind"], wx: number, wz: number, r: number): void {
    const v = this.view;
    const sx = screenX(v, wx),
      sy = screenY(v, wz);
    if (sx < -4 || sy < -4 || sx > SIZE + 4 || sy > SIZE + 4) return;
    const rr = r / this.pr + 1;
    if (!this.boxes.place(sx - rr, sy - rr, sx + rr, sy + rr)) return;
    drawPlaceIcon(this.ctx, kind, sx * this.pr, sy * this.pr, kind === "home" ? r * 1.15 : r);
  }

  private cop(wx: number, wz: number, car: boolean, rim: number): void {
    const v = this.view;
    let x = (wx - v.cx) / v.mpp,
      y = (wz - v.cz) / v.mpp;
    const d = Math.hypot(x, y);
    if (d > rim) {
      x *= rim / d;
      y *= rim / d;
    }
    const c = this.ctx;
    const pr = this.pr;
    c.beginPath();
    c.arc((x + SIZE / 2) * pr, (y + SIZE / 2) * pr, (car ? 4 : 2.8) * pr, 0, TAU);
    c.fillStyle = car === this.flash ? "#2a5cff" : "#ff2b2b";
    c.fill();
    c.lineWidth = pr;
    c.strokeStyle = "#fff";
    c.stroke();
  }

  /** On the map: the pin. Off it: an arrow on the rim pointing at it, with how far it is. */
  private drawTargetOrArrow(tg: MapTarget): void {
    const c = this.ctx;
    const pr = this.pr;
    const v = this.view;
    const col = TARGET_COLOR[tg.kind] ?? TARGET_COLOR.quest;
    const e = edgeArrow((tg.x - v.cx) / v.mpp, (tg.z - v.cz) / v.mpp, SIZE / 2, SIZE / 2, 14, this.targetEdge);
    const x = (e.x + SIZE / 2) * pr,
      y = (e.y + SIZE / 2) * pr;
    if (e.inside) {
      drawTarget(c, x, y, col, 5 * pr, performance.now() / 1000);
      return;
    }
    c.save();
    c.translate(x, y);
    c.rotate(e.angle);
    c.beginPath();
    c.moveTo(0, -10 * pr);
    c.lineTo(8 * pr, 6 * pr);
    c.lineTo(0, 2 * pr);
    c.lineTo(-8 * pr, 6 * pr);
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.lineWidth = 2 * pr;
    c.lineJoin = "round";
    c.strokeStyle = PAL.ink;
    c.stroke();
    c.restore();
    const dist = Math.hypot(tg.x - this.me.x, tg.z - this.me.z);
    const key = distanceKey(dist);
    c.font = this.fontSmall;
    if (key !== this.distKey) {
      this.distKey = key;
      this.distText = distanceText(dist);
      this.distW = c.measureText(this.distText).width + 8 * pr;
    }
    // the distance sits on the map side of the arrow, never cut by the frame
    const tx = Math.max(24 * pr, Math.min((SIZE - 24) * pr, x - Math.sin(e.angle) * 30 * pr));
    const ty = Math.max(14 * pr, Math.min((SIZE - 10) * pr, y + Math.cos(e.angle) * 24 * pr));
    c.textAlign = "center";
    c.textBaseline = "middle";
    const w = this.distW;
    c.fillStyle = PAL.frame;
    c.fillRect(tx - w / 2, ty - 7 * pr, w, 14 * pr);
    c.fillStyle = col;
    c.fillText(this.distText, tx, ty + 0.5 * pr);
  }

  /** debug handle: what the minimap shows now */
  debugState(): {
    span: number;
    on: boolean;
    shown: boolean;
    /** on screen: shown, and not hidden under a menu, the phone or a wheel */
    visible: boolean;
    /** CSS px on screen */
    box: { x: number; y: number; w: number; h: number };
    night: boolean;
    /** the old palette's picture is still fading out */
    fading: boolean;
    draws: number;
    tiles: number;
    arrow: { target: boolean; inside: boolean; angle: number; text: string };
  } {
    return {
      span: this.span,
      on: this.on,
      shown: !this.root.classList.contains("hid"),
      visible: !this.root.classList.contains("hid") && getComputedStyle(this.root).visibility !== "hidden" && this.root.getBoundingClientRect().width > 0,
      box: (({ x, y, width, height }) => ({ x, y, w: width, h: height }))(this.root.getBoundingClientRect()),
      night: this.tiles.night,
      fading: Number.parseFloat(getComputedStyle(this.fade).opacity) > 0.01,
      draws: this.draws,
      tiles: this.tiles.held,
      arrow: { target: this.hasTarget, inside: this.targetEdge.inside, angle: this.targetEdge.angle, text: this.distText },
    };
  }
}

const NO_PLACES: readonly Place[] = [];
