/**
 * The big map (M): the whole stage is a north-up map you drag, pinch, scroll and key around, with names that come
 * in as you zoom, a button and key to centre on yourself, and a card for a tapped place that can set it as your
 * waypoint (the "Show on map" waypoint of src/events: beacon, map pin and edge arrow). A few hotspots, drawn as
 * diamonds, also offer a teleport (src/sim/hopSpots.ts, src/sim/hop.ts); the card says why when it is refused. The side panel keeps the
 * taxi, the meet-up ping, the arrow target and "Today in Levi". It keeps TrailMap's interface, so main.ts uses
 * either. The static base comes from the shared tiles; only the moving layer is redrawn while it is open.
 */
import type { World } from "../types";
import type { RemotePlayer } from "../net/remotes";
import { eventMarkers } from "../events/markers";
import { SKI_POIS } from "../ui/skiPois";
import { PHONE, TOUCH } from "../ui/device";
import { DIFFICULTY_COLOR } from "../types";
import { type EdgeOut, LabelBoxes, type MapView, clampView, distanceKey, distanceText, edgeArrow, fitMpp, panBy, screenX, screenY, zoomAt } from "./mapMath";
import type { Place, PlaceKind } from "./mapData";
import { FONT, PAL, PLACE_NAME, TARGET_COLOR, drawMe, drawPlaceIcon, drawPlayerDot, drawTarget, haloText } from "./mapPaint";
import { drawLabels, LabelFonts } from "./mapLabels";
import { mapTiles, type MapTiles } from "./tiles";
import { type DoorOf, type PlayerSpot, type RemotesLike, jacketCss, spotOf, venueDoors } from "./players";
import type { MapTarget } from "./miniMap";
import { type Hotspot, hotspotNear } from "../sim/hopSpots";

/** metres per CSS pixel when the map first opens (about a kilometre across a laptop screen) */
const OPEN_MPP = 0.9;
const MIN_MPP = 0.18;
const MAP_DPR_MAX = 1.5;
/** the moving layer's redraws per second while open (the sim is paused; players and pulses still move) */
const DYN_HZ = 15;
/** during a pan / zoom the compositor moves the old image; full canvas uploads are capped to this rate */
const BASE_HZ = 30;
/** tiles drawn per frame while the view settles: the rest borrow a coarser tile until the next frame */
const TILE_BUDGET = 6;
/** place icons up to this many metres per pixel; their names up to NAME_MPP */
const ICON_MPP = 2.6;
const NAME_MPP = 1;
/** key pan step, CSS px */
const KEY_PAN = 120;
const ZOOM_STEP = 1.6;
/** a tap within this many CSS px of an icon picks it */
const PICK_PX = TOUCH ? 24 : 14;
const MAX_HITS = 320;
const TAU = Math.PI * 2;
/** scale bar lengths, metres */
const SCALES = [10, 20, 50, 100, 200, 500, 1000, 2000];

const CSS = `
.overlay.map2{align-items:stretch;justify-content:stretch;gap:12px;padding:16px;box-sizing:border-box;background:rgba(8,11,15,.6)}
.map2-stage{position:relative;flex:1;min-width:0;background:${PAL.snow};border-top:6px solid var(--sign);overflow:hidden;user-select:none;-webkit-user-select:none}
.map2-stage>canvas{position:absolute;left:0;top:0;width:100%;height:100%;touch-action:none;cursor:grab;will-change:transform}
.map2-stage>canvas.drag{cursor:grabbing}
.map2-stage>canvas.dyn{pointer-events:none}
.map2-ctl{position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:6px}
.map2 .map2-ctl button,.map2-keybtn{min-width:40px;height:40px;padding:0 8px;border:0;border-radius:0;background:var(--ink);color:var(--paper);font:700 22px/1 var(--f-display);cursor:pointer;display:grid;place-items:center}
.map2 .map2-ctl button:hover,.map2-keybtn:hover{background:var(--sign);color:var(--ink)}
.map2 .map2-ctl svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.2}
.map2 .map2-ctl .wide{font-size:14px;letter-spacing:.06em}
html.touch .map2 .map2-ctl button,html.touch .map2-keybtn{min-width:48px;height:48px}
.map2-bl{position:absolute;left:10px;bottom:10px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;pointer-events:none}
.map2-bl>*{pointer-events:auto}
.map2-keybtn{font-size:14px;letter-spacing:.08em;text-transform:uppercase}
.map2-scale{background:var(--plate);color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;padding:4px 8px 3px;display:flex;flex-direction:column;gap:3px}
.map2-scale i{display:block;height:4px;border:2px solid var(--paper);border-top:0}
.map2-legend{display:none;background:var(--plate-solid);color:var(--paper);padding:8px 10px;font:600 12px/1.2 var(--f-display);letter-spacing:.04em;text-transform:uppercase;max-width:330px}
.map2-legend.show{display:grid;grid-template-columns:1fr 1fr;gap:5px 14px}
.map2-legend span{display:flex;align-items:center;gap:6px;white-space:nowrap}
.map2-legend .sw{width:16px;height:6px;flex:none;box-shadow:0 0 0 1px rgba(244,241,232,.55)}
.map2-legend canvas{width:18px;height:18px;flex:none}
.map2-legend .full{grid-column:1 / -1;color:var(--muted)}
.map2-hint{position:absolute;right:10px;bottom:10px;background:var(--plate);color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;padding:5px 8px 3px;pointer-events:none}
.map2-hint kbd{display:inline-block;min-width:12px;padding:2px 4px 0;margin:0 2px;background:var(--paper);color:var(--ink);font:700 12px/1 var(--f-display);text-align:center;border-radius:2px}
html.touch .map2-hint{display:none}
.map2-card{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);width:max-content;display:none;align-items:center;gap:10px;background:var(--plate-solid);color:var(--paper);padding:10px 12px;border-left:5px solid var(--sign);max-width:calc(100% - 24px);box-sizing:border-box}
.map2-card.show{display:flex}
.map2-card canvas{width:28px;height:28px;flex:none}
.map2-card .tx{display:flex;flex-direction:column;gap:3px;min-width:0}
.map2-card b{font:700 18px/1.05 var(--f-display);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.map2-card small{font:500 13px/1.2 var(--f-body);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.map2-card small.hop{color:#b9adff}
.map2-card small.hop.no{color:var(--sign)}
.map2-card small.hop:empty{display:none}
.map2-card button:disabled{opacity:.45;cursor:default}
.map2-card button{flex:none;min-height:40px}
.map2-card .x{background:none;border:0;color:var(--paper);font:700 22px/1 var(--f-display);min-width:40px;cursor:pointer}
html.touch .map2-card button{min-height:44px}
.map2 .map-side{width:290px;flex:none;display:flex;flex-direction:column;gap:4px;overflow:auto;background:var(--plate-solid);padding:10px;box-sizing:border-box}
html.phone .overlay.map2{padding:6px}
html.phone .map2 .map-side{display:none;position:absolute;right:6px;top:6px;bottom:6px;z-index:3;width:min(320px,60vw)}
html.phone .map2.side .map-side{display:flex}
`;

const CENTRE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>`;

/** a place the player tapped */
interface Picked {
  kind: PlaceKind;
  name: string;
  what: string;
  x: number;
  z: number;
  /** the teleport hotspot at or beside it */
  hop: Hotspot | null;
}

interface GuidePoi {
  x: number;
  z: number;
  icon: string;
  name: string;
}

export class BigMap {
  isOpen = false;
  /** dev builds and ?debug: the card offers a teleport, as clicking a place on the old map did */
  debugTeleport = false;
  onTeleport: (x: number, z: number, name: string) => void = () => {};
  onAction: (a: "taxi" | "ping" | "arrow") => void = () => {};
  /** kept for TrailMap's interface; the big map reads the players itself once connect() has run */
  others: () => { nick: string; x: number; z: number; color: string; inside: boolean }[] = () => [];
  readonly schedule: HTMLDivElement;
  guidePois: () => GuidePoi[] = () => [];
  /** the waypoint slot (maps.feature.ts: src/events guideTarget); null clears it */
  onWaypoint: (p: { x: number; z: number; label: string } | null) => void = () => {};
  /** where the waypoint is now, if any */
  waypoint: () => { x: number; z: number } | null = () => null;
  /** the target the arrow follows (src/events), drawn as a pin */
  target: () => MapTarget | null = () => null;
  /** more places with an icon, such as ATMs */
  extraPlaces: () => readonly Place[] = () => [];
  /** the teleport hotspots (maps.feature.ts: the sim's list) */
  hotspots: () => readonly Hotspot[] = () => [];
  /** why a teleport is refused now (null = it may go) */
  hopWhy: () => string | null = () => null;
  /** what stops a teleport that only this page knows (a minigame, a ride; the sim cannot see them): set in main.ts */
  hopBusy: () => string | null = () => null;
  /** the card's Teleport on a hotspot, when not refused */
  onHop: (h: Hotspot) => void = () => {};

  private overlay: HTMLDivElement;
  private stage: HTMLDivElement;
  private base: HTMLCanvasElement;
  private dyn: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private dctx: CanvasRenderingContext2D;
  private card: HTMLDivElement;
  private cardIcon: CanvasRenderingContext2D;
  private cardName: HTMLElement;
  private cardWhat: HTMLElement;
  private cardHop: HTMLElement;
  private hopText = "";
  private hopAt = 0;
  /** place-name widths in CSS px (the font never changes), so a drag or a pinch measures nothing */
  private nameW = new Map<string, number>();
  /** the same for the happenings' names, in their own font */
  private eventW = new Map<string, number>();
  private wpBtn: HTMLButtonElement;
  private tpBtn: HTMLButtonElement;
  private scaleEl: HTMLDivElement;
  private scaleText: HTMLSpanElement;
  private legend: HTMLDivElement;
  private tiles: MapTiles;
  private fonts: LabelFonts;
  private pr: number;
  private boxes = new LabelBoxes(400);
  /** the base's boxes plus the moving layer's names, rebuilt with every moving-layer draw */
  private dynBoxes = new LabelBoxes(480);
  private view: MapView = { cx: 0, cz: 0, mpp: OPEN_MPP, w: 600, h: 400 };
  private maxMpp = 8;
  private dirty = true;
  private dynAt = 0;
  private baseAt = 0;
  private drawnCx = NaN;
  private drawnCz = NaN;
  private drawnMpp = NaN;
  private baseDraws = 0;
  private px = 0;
  private pz = 0;
  private pyaw = 0;
  private picked: Picked | null = null;
  private net: RemotesLike | null = null;
  private doorOf: DoorOf;
  private spot: PlayerSpot = { x: 0, z: 0, inside: false };
  private hitX = new Float32Array(MAX_HITS);
  private hitY = new Float32Array(MAX_HITS);
  private hitKind: PlaceKind[] = new Array(MAX_HITS).fill("food");
  private hitName: string[] = new Array(MAX_HITS).fill("");
  private hitWhat: string[] = new Array(MAX_HITS).fill("");
  private hitWX = new Float32Array(MAX_HITS);
  private hitWZ = new Float32Array(MAX_HITS);
  private hits = 0;
  /** pointers down on the map: up to two (drag, pinch) */
  private ptrId = [-1, -1];
  private ptrX = [0, 0];
  private ptrY = [0, 0];
  private moved = 0;
  private pinchD = 0;
  private fontName: string;
  private fontEvent: string;
  private fontNick: string;
  private lastScale = -1;
  private edge: EdgeOut = { inside: true, x: 0, y: 0, angle: 0 };
  private distKey = -1;
  private distText = "";
  private distW = 0;

  constructor(
    parent: HTMLElement,
    private world: World,
  ) {
    if (!document.getElementById("map2-css")) {
      const st = document.createElement("style");
      st.id = "map2-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.tiles = mapTiles(world);
    this.pr = Math.min(this.tiles.pr, MAP_DPR_MAX);
    this.fonts = new LabelFonts(this.pr);
    this.fontName = `700 ${Math.round(13 * this.pr)}px ${FONT}`;
    this.fontEvent = `600 ${Math.round(12 * this.pr)}px ${FONT}`;
    this.fontNick = `700 ${Math.round(13 * this.pr)}px ${FONT}`;
    this.doorOf = venueDoors(world.features.venues, () => null);

    this.overlay = document.createElement("div");
    this.overlay.className = "overlay map2";
    this.stage = document.createElement("div");
    this.stage.className = "map2-stage";
    this.base = document.createElement("canvas");
    this.dyn = document.createElement("canvas");
    this.dyn.className = "dyn";
    this.bctx = this.base.getContext("2d")!;
    this.dctx = this.dyn.getContext("2d")!;

    const ctl = document.createElement("div");
    ctl.className = "map2-ctl";
    const btn = (html: string, title: string, fn: () => void, cls = "") => {
      const b = document.createElement("button");
      b.innerHTML = html;
      b.title = title;
      b.setAttribute("aria-label", title);
      if (cls) b.className = cls;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        fn();
      });
      ctl.append(b);
      return b;
    };
    btn("+", "Zoom in (+)", () => this.zoomBy(1 / ZOOM_STEP)).dataset.a = "in";
    btn("−", "Zoom out (−)", () => this.zoomBy(ZOOM_STEP)).dataset.a = "out";
    btn(CENTRE_SVG, "Centre on me (C)", () => this.centre()).dataset.a = "me";
    if (PHONE) btn("Today", "Today, taxi and ping", () => this.overlay.classList.toggle("side"), "wide").dataset.a = "side";

    const bl = document.createElement("div");
    bl.className = "map2-bl";
    this.legend = this.makeLegend();
    const keyBtn = document.createElement("button");
    keyBtn.className = "map2-keybtn";
    keyBtn.textContent = "Key";
    keyBtn.title = "What the colours and icons mean";
    keyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.legend.classList.toggle("show");
    });
    this.scaleEl = document.createElement("div");
    this.scaleEl.className = "map2-scale";
    this.scaleText = document.createElement("span");
    this.scaleEl.append(this.scaleText, document.createElement("i"));
    bl.append(this.legend, keyBtn, this.scaleEl);

    const hint = document.createElement("div");
    hint.className = "map2-hint";
    hint.innerHTML = "Drag · <kbd>+</kbd><kbd>−</kbd> zoom · <kbd>C</kbd> centre · <kbd>M</kbd> close";

    this.card = document.createElement("div");
    this.card.className = "map2-card";
    const icon = document.createElement("canvas");
    icon.width = icon.height = Math.round(28 * this.pr);
    this.cardIcon = icon.getContext("2d")!;
    const tx = document.createElement("div");
    tx.className = "tx";
    this.cardName = document.createElement("b");
    this.cardWhat = document.createElement("small");
    this.cardHop = document.createElement("small");
    this.cardHop.className = "hop";
    tx.append(this.cardName, this.cardWhat, this.cardHop);
    this.wpBtn = document.createElement("button");
    this.wpBtn.className = "map-btn";
    this.wpBtn.dataset.a = "waypoint";
    this.wpBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleWaypoint();
    });
    this.tpBtn = document.createElement("button");
    this.tpBtn.className = "map-btn";
    this.tpBtn.textContent = "Teleport";
    this.tpBtn.dataset.a = "teleport";
    this.tpBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const p = this.picked;
      if (!p) return;
      if (p.hop) {
        if (!this.hopWhy()) this.onHop(p.hop);
      } else if (this.debugTeleport) this.onTeleport(p.x, p.z, p.name);
    });
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "×";
    x.title = "Close";
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      this.pick(null);
    });
    this.card.append(icon, tx, this.wpBtn, this.tpBtn, x);

    this.stage.append(this.base, this.dyn, ctl, bl, hint, this.card);

    const side = document.createElement("div");
    side.className = "map-side";
    for (const [a, label] of [
      ["taxi", "Call a taxi"],
      ["ping", '"Meet me here" ping'],
      ["arrow", "Point the arrow at the next happening"],
    ] as const) {
      const b = document.createElement("button");
      b.textContent = label;
      b.dataset.a = a;
      b.className = "map-btn";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onAction(a);
      });
      side.append(b);
    }
    this.schedule = document.createElement("div");
    this.schedule.className = "ev-panel ev-mirror";
    side.append(this.schedule);
    this.overlay.append(this.stage, side);
    parent.append(this.overlay);

    this.listen();
  }

  /** Read other players straight from the net (maps.feature.ts), so drawing them builds no lists. */
  connect(net: RemotesLike, doorOf: DoorOf): void {
    this.net = net;
    this.doorOf = venueDoors(this.world.features.venues, doorOf);
  }

  // ------------------------------------------------------------------ TrailMap's interface

  open(px: number, pz: number, yaw: number): void {
    this.isOpen = true;
    this.overlay.classList.add("show");
    this.overlay.classList.remove("side");
    this.stage.style.background = PAL.snow;
    this.resize();
    this.px = px;
    this.pz = pz;
    this.pyaw = yaw;
    this.view.cx = px;
    this.view.cz = pz;
    this.view.mpp = Math.min(this.maxMpp, this.view.mpp);
    clampView(this.view, this.tiles.data.half);
    this.pick(null);
    this.drawnCx = this.drawnCz = this.drawnMpp = NaN;
    this.baseAt = 0;
    this.dirty = true;
    this.frame();
  }

  close(): void {
    this.isOpen = false;
    this.overlay.classList.remove("show");
    this.drop(-1);
    this.tiles.trim();
    // happenings and pings come and go: their widths are kept only while the map is open
    this.eventW.clear();
  }

  /** Called every frame while open: draws what changed. */
  setPlayer(px: number, pz: number, yaw: number): void {
    this.px = px;
    this.pz = pz;
    this.pyaw = yaw;
    this.frame();
  }

  // ------------------------------------------------------------------ view control (also the debug handle)

  zoomBy(f: number, sx = this.view.w / 2, sy = this.view.h / 2): void {
    zoomAt(this.view, f, sx, sy, MIN_MPP, this.maxMpp);
    clampView(this.view, this.tiles.data.half);
    this.dirty = true;
    this.preview();
  }

  pan(dx: number, dy: number): void {
    panBy(this.view, dx, dy);
    clampView(this.view, this.tiles.data.half);
    this.dirty = true;
    this.preview();
  }

  centre(): void {
    this.view.cx = this.px;
    this.view.cz = this.pz;
    clampView(this.view, this.tiles.data.half);
    this.dirty = true;
    this.preview();
  }

  debugState(): {
    open: boolean;
    cx: number;
    cz: number;
    mpp: number;
    w: number;
    h: number;
    picked: string | null;
    hits: number;
    /** full base-canvas rasterizations since this page opened */
    baseDraws: number;
    /** the complete tile band currently on screen, and the sharp band it is settling towards */
    tileBand: number;
    wantedBand: number;
    tilesComplete: boolean;
    tiles: number;
    night: boolean;
    hop: string | null;
    teleport: "none" | "on" | "off";
    hopText: string;
    /** the base is drawn for the current view, every tile sharp */
    settled: boolean;
  } {
    const v = this.view;
    const p = this.picked;
    const tp = !p || this.tpBtn.style.display === "none" ? "none" : this.tpBtn.disabled ? "off" : "on";
    return {
      open: this.isOpen,
      cx: v.cx,
      cz: v.cz,
      mpp: v.mpp,
      w: v.w,
      h: v.h,
      picked: p?.name ?? null,
      hits: this.hits,
      baseDraws: this.baseDraws,
      tileBand: this.tiles.visibleBandIndex,
      wantedBand: this.tiles.bandFor(v.mpp / this.pr, this.base.width, this.base.height),
      tilesComplete: this.tiles.visibleBandComplete,
      tiles: this.tiles.held,
      night: this.tiles.night,
      hop: p?.hop?.id ?? null,
      teleport: tp,
      hopText: this.cardHop.textContent ?? "",
      settled: !this.dirty,
    };
  }

  /** Pick the place nearest a stage point (CSS px), as a tap would; returns its name. */
  tapAt(sx: number, sy: number): string | null {
    this.tap(sx, sy);
    return this.picked?.name ?? null;
  }

  /** Where a named place is drawn now (CSS px in the stage), for tests. */
  placeOnScreen(name: string): { x: number; y: number } | null {
    for (let i = 0; i < this.hits; i++) if (this.hitName[i] === name) return { x: this.hitX[i], y: this.hitY[i] };
    return null;
  }

  /** Every place with an icon on screen now: name, stage CSS px and world position (debug handle, tests). */
  placesOnScreen(): { name: string; x: number; y: number; wx: number; wz: number }[] {
    const out: { name: string; x: number; y: number; wx: number; wz: number }[] = [];
    for (let i = 0; i < this.hits; i++) out.push({ name: this.hitName[i], x: this.hitX[i], y: this.hitY[i], wx: this.hitWX[i], wz: this.hitWZ[i] });
    return out;
  }

  // ------------------------------------------------------------------ drawing

  private resize(): void {
    const r = this.stage.getBoundingClientRect();
    const w = Math.max(200, Math.round(r.width));
    const h = Math.max(160, Math.round(r.height));
    const v = this.view;
    if (w === v.w && h === v.h && this.base.width === Math.round(w * this.pr)) return;
    v.w = w;
    v.h = h;
    for (const cv of [this.base, this.dyn]) {
      cv.width = Math.round(w * this.pr);
      cv.height = Math.round(h * this.pr);
    }
    this.drawnCx = this.drawnCz = this.drawnMpp = NaN;
    this.baseAt = 0;
    this.maxMpp = fitMpp(this.tiles.data.size, w, h) * 1.15;
    this.dirty = true;
  }

  private frame(): void {
    if (!this.isOpen) return;
    if (this.dirty) {
      const now = performance.now();
      if (Number.isFinite(this.drawnMpp) && now - this.baseAt < 1000 / BASE_HZ) return;
      this.dirty = false;
      this.drawBase();
      this.drawDyn();
      return;
    }
    const now = performance.now();
    if (now - this.dynAt >= 1000 / DYN_HZ) this.drawDyn();
  }

  private drawBase(): void {
    this.baseDraws++;
    const c = this.bctx;
    const v = this.view;
    const pr = this.pr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = PAL.void;
    c.fillRect(0, 0, this.base.width, this.base.height);
    // keep drawing next frame until every tile is sharp
    if (!this.tiles.drawView(c, v.cx, v.cz, v.mpp / pr, this.base.width, this.base.height, TILE_BUDGET)) this.dirty = true;

    const boxes = this.boxes;
    boxes.reset();
    // nothing is named over you
    const mx = screenX(v, this.px),
      my = screenY(v, this.pz);
    boxes.block(mx - 16, my - 16, mx + 16, my + 16);
    this.hits = 0;
    const data = this.tiles.data;
    const r = (v.mpp <= 0.6 ? 8 : 7) * pr;
    if (data.home) this.placeIcon(data.home.kind, data.home.x, data.home.z, data.home.name, data.home.what, r * 1.15);
    // the teleport spots at every zoom, so they can be found from the overview
    for (const h of this.hotspots()) this.placeIcon("hop", h.x, h.z, h.name, h.what, r);
    if (v.mpp <= ICON_MPP) {
      for (const p of data.places) if (p.kind !== "bus" && p.kind !== "taxi") this.placeIcon(p.kind, p.x, p.z, p.name, p.what, r);
      for (const p of SKI_POIS) this.placeIcon("rental", p.x, p.z, p.name, "Skis and lift passes", r);
      for (const p of this.extraPlaces()) this.placeIcon(p.kind, p.x, p.z, p.name, p.what, r);
      for (const p of this.guidePois()) this.placeIcon("activity", p.x, p.z, p.name, "Things to do", r);
      if (v.mpp <= 1.6) for (const p of data.places) if (p.kind === "bus" || p.kind === "taxi") this.placeIcon(p.kind, p.x, p.z, p.name, p.what, r * 0.85);
    }
    const iconHits = this.hits;
    drawLabels(c, data, v, this.fonts, boxes, 160);
    // place names last, beside their icons, where there is room
    if (v.mpp <= NAME_MPP || iconHits) {
      c.font = this.fontName;
      c.textBaseline = "middle";
      for (let i = 0; i < iconHits; i++) {
        const kind = this.hitKind[i];
        if (kind !== "home" && kind !== "hop" && v.mpp > NAME_MPP) continue;
        const name = this.hitName[i];
        let w = this.nameW.get(name);
        if (w === undefined) {
          w = c.measureText(name).width / pr;
          this.nameW.set(name, w);
        }
        const x = this.hitX[i],
          y = this.hitY[i];
        const off = r / pr + 3;
        if (boxes.place(x + off, y - 8, x + off + w, y + 8)) {
          c.textAlign = "left";
          haloText(c, name, (x + off) * pr, y * pr, PAL.text, 3 * pr);
        } else if (boxes.place(x - off - w, y - 8, x - off, y + 8)) {
          c.textAlign = "right";
          haloText(c, name, (x - off) * pr, y * pr, PAL.text, 3 * pr);
        }
      }
    }
    this.updateScale();
    this.drawnCx = v.cx;
    this.drawnCz = v.cz;
    this.drawnMpp = v.mpp;
    this.baseAt = performance.now();
    this.base.style.transform = this.dyn.style.transform = "";
  }

  /** Keep pointer and wheel input smooth with compositor transforms until the next bounded canvas upload. */
  private preview(): void {
    if (!Number.isFinite(this.drawnMpp) || this.drawnMpp <= 0) return;
    const v = this.view;
    const scale = this.drawnMpp / v.mpp;
    const tx = (this.drawnCx - v.cx) / v.mpp;
    const ty = (this.drawnCz - v.cz) / v.mpp;
    const transform = `translate(${tx.toFixed(3)}px,${ty.toFixed(3)}px) scale(${scale.toFixed(5)})`;
    this.base.style.transform = this.dyn.style.transform = transform;
  }

  private placeIcon(kind: PlaceKind, wx: number, wz: number, name: string, what: string, r: number): void {
    const v = this.view;
    const sx = screenX(v, wx),
      sy = screenY(v, wz);
    if (sx < -10 || sy < -10 || sx > v.w + 10 || sy > v.h + 10 || this.hits >= MAX_HITS) return;
    const rr = r / this.pr + 1.5;
    if (!this.boxes.place(sx - rr, sy - rr, sx + rr, sy + rr)) return;
    drawPlaceIcon(this.bctx, kind, sx * this.pr, sy * this.pr, r);
    const i = this.hits++;
    this.hitX[i] = sx;
    this.hitY[i] = sy;
    this.hitWX[i] = wx;
    this.hitWZ[i] = wz;
    this.hitKind[i] = kind;
    this.hitName[i] = name;
    this.hitWhat[i] = what;
  }

  private drawDyn(): void {
    this.dynAt = performance.now();
    const c = this.dctx;
    const v = this.view;
    const pr = this.pr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.dyn.width, this.dyn.height);
    const t = this.dynAt / 1000;
    const tg = this.target();
    this.dynBoxes.copyFrom(this.boxes);

    // happenings, pings and hotspots, named when zoomed in
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.font = this.fontEvent;
    for (const m of eventMarkers) {
      if (tg && m.x === tg.x && m.z === tg.z) continue;
      const x = screenX(v, m.x) * pr,
        y = screenY(v, m.z) * pr;
      if (x < -20 || y < -20 || x > this.dyn.width + 20 || y > this.dyn.height + 20) continue;
      c.beginPath();
      c.arc(x, y, 5.5 * pr, 0, TAU);
      c.fillStyle = TARGET_COLOR[m.kind] ?? "#fff";
      c.fill();
      c.lineWidth = 1.5 * pr;
      c.strokeStyle = PAL.ink;
      c.stroke();
      if (v.mpp > 1.4) continue;
      const sx = x / pr,
        sy = y / pr;
      let w = this.eventW.get(m.label);
      if (w === undefined) {
        w = c.measureText(m.label).width / pr;
        this.eventW.set(m.label, w);
      }
      if (this.dynBoxes.place(sx + 8, sy - 8, sx + 10 + w, sy + 8)) haloText(c, m.label, x + 9 * pr, y, PAL.text, 3 * pr);
    }

    // other players with their names
    if (this.net) {
      c.font = this.fontNick;
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      this.net.remotes.map.forEach(this.drawRemote);
    }

    if (tg) {
      const col = TARGET_COLOR[tg.kind] ?? TARGET_COLOR.quest;
      const e = edgeArrow((tg.x - v.cx) / v.mpp, (tg.z - v.cz) / v.mpp, v.w / 2, v.h / 2, 40, this.edge);
      if (e.inside) drawTarget(c, screenX(v, tg.x) * pr, screenY(v, tg.z) * pr, col, 7 * pr, t);
      else this.edgeTarget(e, col, Math.hypot(tg.x - this.px, tg.z - this.pz));
    }
    const p = this.picked;
    if (p) {
      c.beginPath();
      c.arc(screenX(v, p.x) * pr, screenY(v, p.z) * pr, 13 * pr, 0, TAU);
      c.lineWidth = 3 * pr;
      c.strokeStyle = PAL.text;
      c.stroke();
      // the refusal can change while the card is up (the recharge counts down): a look twice a second
      if (p.hop && this.dynAt - this.hopAt > 500) this.syncHop();
    }
    drawMe(c, screenX(v, this.px) * pr, screenY(v, this.pz) * pr, this.pyaw, 11 * pr);
  }

  /** an off-screen target: an arrow at the stage's edge pointing at it, and how far it is from you */
  private edgeTarget(e: EdgeOut, col: string, dist: number): void {
    const c = this.dctx;
    const pr = this.pr;
    const x = (e.x + this.view.w / 2) * pr,
      y = (e.y + this.view.h / 2) * pr;
    c.save();
    c.translate(x, y);
    c.rotate(e.angle);
    c.beginPath();
    c.moveTo(0, -16 * pr);
    c.lineTo(12 * pr, 9 * pr);
    c.lineTo(0, 3 * pr);
    c.lineTo(-12 * pr, 9 * pr);
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.lineJoin = "round";
    c.lineWidth = 2.5 * pr;
    c.strokeStyle = PAL.ink;
    c.stroke();
    c.restore();
    const key = distanceKey(dist);
    c.font = this.fontName;
    if (key !== this.distKey) {
      this.distKey = key;
      this.distText = distanceText(dist);
      this.distW = c.measureText(this.distText).width + 10 * pr;
    }
    const tx = x - Math.sin(e.angle) * 34 * pr,
      ty = y + Math.cos(e.angle) * 30 * pr;
    c.fillStyle = PAL.frame;
    c.fillRect(tx - this.distW / 2, ty - 10 * pr, this.distW, 20 * pr);
    c.fillStyle = col;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(this.distText, tx, ty + pr);
  }

  private drawRemote = (rp: RemotePlayer): void => {
    if (!spotOf(rp, this.doorOf, this.spot)) return;
    const v = this.view;
    const pr = this.pr;
    const x = screenX(v, this.spot.x) * pr,
      y = screenY(v, this.spot.z) * pr;
    if (x < -30 || y < -30 || x > this.dyn.width + 30 || y > this.dyn.height + 30) return;
    drawPlayerDot(this.dctx, x, y, jacketCss(rp), 6 * pr, this.spot.inside);
    haloText(this.dctx, rp.nick, x, y - 11 * pr, PAL.text, 3 * pr);
  };

  private updateScale(): void {
    // the longest round distance that fits in 110 px
    const v = this.view;
    let m = SCALES[0];
    for (const s of SCALES) if (s / v.mpp <= 110) m = s;
    if (m !== this.lastScale) {
      this.lastScale = m;
      this.scaleText.textContent = m >= 1000 ? `${m / 1000} km` : `${m} m`;
    }
    (this.scaleEl.lastElementChild as HTMLElement).style.width = `${Math.round(m / v.mpp)}px`;
  }

  // ------------------------------------------------------------------ picking and the card

  private tap(sx: number, sy: number): void {
    if (Number.isFinite(this.drawnMpp) && this.drawnMpp > 0) {
      const scale = this.drawnMpp / this.view.mpp;
      const tx = (this.drawnCx - this.view.cx) / this.view.mpp;
      const ty = (this.drawnCz - this.view.cz) / this.view.mpp;
      sx = this.view.w / 2 + (sx - this.view.w / 2 - tx) / scale;
      sy = this.view.h / 2 + (sy - this.view.h / 2 - ty) / scale;
    }
    let best = -1;
    let bd = PICK_PX;
    for (let i = 0; i < this.hits; i++) {
      const d = Math.hypot(this.hitX[i] - sx, this.hitY[i] - sy);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) return this.pick(null);
    const x = this.hitWX[best],
      z = this.hitWZ[best];
    this.pick({ kind: this.hitKind[best], name: this.hitName[best], what: this.hitWhat[best], x, z, hop: hotspotNear(this.hotspots(), x, z) });
  }

  private pick(p: Picked | null): void {
    this.picked = p;
    this.card.classList.toggle("show", !!p);
    if (p) {
      this.cardName.textContent = p.name;
      const d = Math.hypot(p.x - this.px, p.z - this.pz);
      this.cardWhat.textContent = `${p.what || PLACE_NAME[p.kind]} · ${distanceText(d)} away`;
      const s = this.cardIcon.canvas.width;
      this.cardIcon.clearRect(0, 0, s, s);
      drawPlaceIcon(this.cardIcon, p.kind, s / 2, s / 2, s * 0.36);
      this.tpBtn.style.display = p.hop || this.debugTeleport ? "" : "none";
      this.tpBtn.disabled = false;
      this.hopText = "";
      this.cardHop.textContent = "";
      this.cardHop.classList.remove("no");
      if (p.hop) this.syncHop();
      this.syncWaypoint();
    }
    if (this.isOpen) this.drawDyn();
  }

  /** the card's teleport line: what it costs, or why it is refused now (the DOM is touched only when it changes) */
  private syncHop(): void {
    this.hopAt = this.dynAt;
    const why = this.hopWhy();
    const text = why ? `Teleport: ${why}` : "Teleport spot · free, then it recharges";
    if (text === this.hopText) return;
    this.hopText = text;
    this.cardHop.textContent = text;
    this.cardHop.classList.toggle("no", !!why);
    this.tpBtn.disabled = !!why;
  }

  private isWaypoint(p: Picked): boolean {
    const w = this.waypoint();
    return !!w && Math.hypot(w.x - p.x, w.z - p.z) < 1;
  }

  private syncWaypoint(): void {
    const p = this.picked;
    if (p) this.wpBtn.textContent = this.isWaypoint(p) ? "Clear waypoint" : "Set waypoint";
  }

  private toggleWaypoint(): void {
    const p = this.picked;
    if (!p) return;
    this.onWaypoint(this.isWaypoint(p) ? null : { x: p.x, z: p.z, label: p.name });
    this.syncWaypoint();
    this.drawDyn();
  }

  // ------------------------------------------------------------------ input

  private listen(): void {
    const cv = this.base;
    const local = (e: { clientX: number; clientY: number }, i: number) => {
      const r = this.stage.getBoundingClientRect();
      this.ptrX[i] = e.clientX - r.left;
      this.ptrY[i] = e.clientY - r.top;
    };
    cv.addEventListener("pointerdown", (e) => {
      if (!this.isOpen) return;
      const i = this.ptrId[0] < 0 ? 0 : this.ptrId[1] < 0 ? 1 : -1;
      if (i < 0) return;
      cv.setPointerCapture(e.pointerId);
      this.ptrId[i] = e.pointerId;
      local(e, i);
      if (i === 0) this.moved = 0;
      else {
        this.moved = 99; // a second finger: a pinch, never a tap
        this.pinchD = Math.hypot(this.ptrX[1] - this.ptrX[0], this.ptrY[1] - this.ptrY[0]);
      }
      cv.classList.add("drag");
    });
    cv.addEventListener("pointermove", (e) => {
      const i = this.ptrId[0] === e.pointerId ? 0 : this.ptrId[1] === e.pointerId ? 1 : -1;
      if (i < 0) return;
      const ox = this.ptrX[i],
        oy = this.ptrY[i];
      local(e, i);
      const dx = this.ptrX[i] - ox,
        dy = this.ptrY[i] - oy;
      if (this.ptrId[0] >= 0 && this.ptrId[1] >= 0) {
        // pinch: zoom about the middle of the two fingers, and follow the middle as it moves
        const d = Math.hypot(this.ptrX[1] - this.ptrX[0], this.ptrY[1] - this.ptrY[0]);
        const mx = (this.ptrX[0] + this.ptrX[1]) / 2,
          my = (this.ptrY[0] + this.ptrY[1]) / 2;
        if (this.pinchD > 0 && d > 0) this.zoomBy(this.pinchD / d, mx, my);
        this.pinchD = d;
        this.pan(dx / 2, dy / 2);
        return;
      }
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.moved > 6) this.pan(dx, dy);
    });
    const up = (e: PointerEvent) => {
      const i = this.ptrId[0] === e.pointerId ? 0 : this.ptrId[1] === e.pointerId ? 1 : -1;
      if (i < 0) return;
      if (e.type === "pointerup" && this.moved <= 6 && i === 0 && this.ptrId[1] < 0) this.tap(this.ptrX[0], this.ptrY[0]);
      this.drop(i);
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    this.stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (!this.isOpen || !e.deltaY) return;
        const r = this.stage.getBoundingClientRect();
        const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025))));
        this.zoomBy(f, e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false },
    );
    addEventListener("resize", () => {
      if (this.isOpen) this.resize();
    });
    addEventListener("keydown", (e) => {
      if (!this.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.isContentEditable)) return;
      // the typed character for + and −, so Nordic layouts work too
      if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") this.zoomBy(1 / ZOOM_STEP);
      else if (e.key === "-" || e.code === "NumpadSubtract") this.zoomBy(ZOOM_STEP);
      else if (e.code === "KeyC") this.centre();
      else if (e.code === "ArrowLeft" || e.code === "KeyA") this.pan(KEY_PAN, 0);
      else if (e.code === "ArrowRight" || e.code === "KeyD") this.pan(-KEY_PAN, 0);
      else if (e.code === "ArrowUp" || e.code === "KeyW") this.pan(0, KEY_PAN);
      else if (e.code === "ArrowDown" || e.code === "KeyS") this.pan(0, -KEY_PAN);
      else return;
      e.preventDefault();
    });
  }

  /** Let go of pointer i (-1 = all). */
  private drop(i: number): void {
    if (i < 0) {
      this.ptrId[0] = this.ptrId[1] = -1;
    } else {
      this.ptrId[i] = -1;
      if (i === 0 && this.ptrId[1] >= 0) {
        // the second finger carries on as a drag
        this.ptrId[0] = this.ptrId[1];
        this.ptrX[0] = this.ptrX[1];
        this.ptrY[0] = this.ptrY[1];
        this.ptrId[1] = -1;
      }
    }
    this.pinchD = 0;
    if (this.ptrId[0] < 0) this.base.classList.remove("drag");
  }

  private makeLegend(): HTMLDivElement {
    const el = document.createElement("div");
    el.className = "map2-legend";
    const row = (content: HTMLElement | string, text: string) => {
      const s = document.createElement("span");
      if (typeof content === "string") {
        const sw = document.createElement("i");
        sw.className = "sw";
        sw.style.background = content;
        s.append(sw);
      } else s.append(content);
      s.append(text);
      el.append(s);
    };
    row(DIFFICULTY_COLOR.novice, "Novice run");
    row(DIFFICULTY_COLOR.easy, "Easy run");
    row(DIFFICULTY_COLOR.intermediate, "Intermediate");
    row(DIFFICULTY_COLOR.advanced, "Advanced");
    row(PAL.lift, "Lift");
    const latu = document.createElement("i");
    latu.className = "sw";
    latu.style.background = `repeating-linear-gradient(90deg,${PAL.latu} 0 4px,transparent 4px 7px)`;
    row(latu, "Ski track");
    for (const k of ["home", "hop", "bar", "food", "shop", "rental", "hotel", "sauna", "atm", "bus", "activity"] as const) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = Math.round(18 * this.pr);
      drawPlaceIcon(cv.getContext("2d")!, k, cv.width / 2, cv.height / 2, cv.width * (k === "home" ? 0.32 : 0.4));
      row(cv, PLACE_NAME[k]);
    }
    const you = document.createElement("canvas");
    you.width = you.height = Math.round(18 * this.pr);
    drawMe(you.getContext("2d")!, you.width / 2, you.height / 2, 0, you.width * 0.36);
    row(you, "You");
    const tgt = document.createElement("canvas");
    tgt.width = tgt.height = Math.round(18 * this.pr);
    drawTarget(tgt.getContext("2d")!, tgt.width / 2, tgt.height * 0.92, TARGET_COLOR.quest, tgt.width * 0.22, 0.99);
    row(tgt, "Your target");
    return el;
  }
}
