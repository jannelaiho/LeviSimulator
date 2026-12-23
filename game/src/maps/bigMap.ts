import { keyText, withKeyLayout } from "../ui/keyLayout";
import type { World } from "../types";
import type { RemotePlayer } from "../net/remotes";
import { type EvMarker, eventMarkers } from "../events/markers";
import { SKI_POIS } from "../ui/skiPois";
import { PHONE, TOUCH } from "../ui/device";
import {
  type EdgeOut,
  LabelBoxes,
  type MapView,
  NEWS_H,
  clampView,
  distanceKey,
  distanceText,
  edgeArrow,
  FLICK_WAIT_MS,
  fitMpp,
  flickSpeed,
  glide,
  newsSpot,
  panBy,
  screenX,
  screenY,
  shortCredits,
  zoomAt,
} from "./mapMath";
import type { Place, PlaceKind } from "./mapData";
import {
  FONT,
  LOOK,
  PAL,
  PLACE_COLOR,
  PLACE_NAME,
  TARGET_COLOR,
  drawMe,
  drawPlaceIcon,
  drawPlayerDot,
  drawRunKey,
  drawTarget,
  haloText,
  traceMark,
} from "./mapPaint";
import { drawLabels, LabelFonts } from "./mapLabels";
import { mapTiles, type MapTiles } from "./tiles";
import { type DoorOf, type PlayerSpot, type RemotesLike, jacketCss, spotOf, venueDoors } from "./players";
import type { MapTarget } from "./miniMap";
import { type Hotspot, hotspotNear } from "../sim/hopSpots";
import { calmMotion } from "../comfort/motion";
import { insetOf, setShown } from "../ui/shown";

const OPEN_MPP = 0.9;
const MIN_MPP = 0.18;
const MAP_DPR_MAX = 1.5;
const DYN_HZ = TOUCH ? 15 : 30;
/** How soon a step settles, and how long a flick runs on, as the time constant of the glide. */
const STEP_S = 0.055;
const FLICK_S = 0.2;
const FLICK_MIN = 0.25;
const NOTCH = 50;
const BASE_HZ = TOUCH ? 15 : 30;
const TILE_BUDGET = 6;
const ICON_MPP = 2.6;
const NAME_MPP = 1;
const KEY_PAN = 120;
const ZOOM_STEP = 1.6;
const RUN_KEY_W = 30;
const RUN_KEY_H = 12;
const PICK_PX = TOUCH ? 24 : 14;
const MAX_HITS = 320;
const TAU = Math.PI * 2;
const NEWS_ROOM_M = 80;
const SCALES = [10, 20, 50, 100, 200, 500, 1000, 2000];
const LEGEND_STORE = "levisim.mapLegend.v1";

const CSS = `
.overlay.map2{align-items:stretch;justify-content:stretch;gap:12px;padding:16px;box-sizing:border-box;background:rgba(8,11,16,.6)}
.map2-stage{position:relative;flex:1;min-width:0;background:${PAL.snow};overflow:hidden;user-select:none;-webkit-user-select:none}
.map2-stage>canvas{position:absolute;left:0;top:0;width:100%;height:100%;touch-action:none;cursor:grab;will-change:transform}
.map2-stage>canvas.drag{cursor:grabbing}
.map2-stage>canvas.dyn{pointer-events:none}
.map2-ctl{position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:6px}
.map2 .map2-ctl button,.map2-keybtn{min-width:40px;height:40px;padding:0 8px;border:0;border-radius:var(--r);background:var(--ink);color:var(--paper);font:600 22px/1 var(--f-display);cursor:pointer;display:grid;place-items:center}
.map2 .map2-ctl button:hover,.map2-keybtn:hover{background:var(--sign);color:var(--ink)}
.map2 .map2-ctl svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.2}
.map2 .map2-ctl .wide{font-size:14px;}
html.touch .map2 .map2-ctl button,html.touch .map2-keybtn{min-width:48px;height:48px}
.map2-bl{position:absolute;left:10px;bottom:10px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;pointer-events:none}
.map2-bl>*{pointer-events:auto}
.map2-keybtn{font-size:14px;}
.map2-scale{background:var(--plate);color:var(--paper);border-radius:var(--r-sm);font:600 var(--t-small)/1 var(--f-display);padding:4px 8px;display:flex;flex-direction:column;gap:3px}
.map2-scale i{display:block;height:4px;border:2px solid var(--paper);border-top:0}
.map2-legend{display:none;grid-template-columns:1fr 1fr;gap:5px 14px;background:var(--plate-solid);color:var(--paper);padding:8px 10px;border-radius:var(--r);font:600 var(--t-small)/1.2 var(--f-display);max-width:330px}
.map2-legend.show{display:grid}
.map2-legend span,.map2-legend button{display:flex;align-items:center;gap:6px;white-space:nowrap}
.map2-legend button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;white-space:nowrap;border-radius:4px;margin:-3px -4px;padding:3px 4px;min-height:32px;cursor:pointer}
.map2-legend button.on{background:rgba(255,255,255,.2);box-shadow:inset 0 0 0 1px rgba(255,255,255,.7)}
.map2-legend button:focus-visible{outline:2px solid var(--paper);outline-offset:1px}
.map2-legend .sw{width:16px;height:6px;flex:none;box-shadow:0 0 0 1px rgba(255,255,255,.55)}
.map2-legend canvas{width:18px;height:18px;flex:none}
.map2-legend canvas.run{display:none;width:30px;height:12px}
html.shapes .map2-legend canvas.run{display:block}
html.shapes .map2-legend .sw.run{display:none}
.map2-legend .full{grid-column:1 / -1;color:var(--muted)}
.map2-hint{position:absolute;right:10px;bottom:10px;background:var(--plate);color:var(--paper);border-radius:var(--r-sm);font:600 var(--t-small)/1 var(--f-display);padding:5px 8px;pointer-events:none}
.map2-hint kbd{display:inline-block;min-width:12px;padding:2px 4px 0;margin:0 2px;background:var(--paper);color:var(--ink);font:600 12px/1 var(--f-display);text-align:center;border-radius:2px}
html.touch .map2-hint{display:none}
.map2-credit{position:absolute;right:0;bottom:0;background:var(--plate);color:var(--paper);font:500 var(--t-note)/1 var(--f-body);padding:3px 6px;pointer-events:none}
html.phone .map2-bl{top:10px;justify-content:flex-end}
html.phone .map2-legend{position:absolute;left:calc(100% + 8px);bottom:0;width:max-content;max-height:100%;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}
html.phone .map2-legend button{min-height:40px}
.map2-card{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);width:max-content;display:none;align-items:center;gap:10px;background:var(--plate-solid);color:var(--paper);padding:10px 12px;border-radius:var(--r);max-width:calc(100% - 24px);box-sizing:border-box}
.map2-card.show{display:flex}
.map2-card canvas{width:28px;height:28px;flex:none}
.map2-card .tx{display:flex;flex-direction:column;gap:3px;min-width:0}
.map2-card b{padding-bottom:.15em;margin-bottom:-.15em;font:600 18px/1.05 var(--f-display);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.map2-card small{font:500 13px/1.2 var(--f-body);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.map2-card small.hop{color:#b9adff}
.map2-card small.hop.no{color:var(--sign)}
.map2-card small.hop:empty{display:none}
.map2-card button:disabled{opacity:.45;cursor:default}
.map2-card button{flex:none;min-height:40px}
.map2-card .x{background:none;border:0;color:var(--paper);font:600 22px/1 var(--f-display);min-width:40px;cursor:pointer}
html.touch .map2-card button{min-height:44px}
.map2 .map-side{width:290px;flex:none;display:flex;flex-direction:column;gap:4px;overflow:auto;background:var(--plate-solid);padding:10px;box-sizing:border-box}
html.phone .overlay.map2{padding:6px}
html.phone .map2 .map-side{display:none;position:absolute;right:6px;top:6px;bottom:6px;z-index:3;width:min(320px,60vw)}
html.phone .map2.side .map-side{display:flex}
.map-tabs{display:flex;gap:14px;border-bottom:1px solid var(--rule);margin:4px 0 2px}
.map-tab{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 0 7px;font:600 14px/1 var(--f-display);color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px}
.map-tab[aria-pressed=true]{color:var(--paper);border-bottom-color:var(--sign)}
.map-tab:focus-visible{outline:2px solid var(--sign);outline-offset:2px}
html.touch .map-tab{min-height:44px;display:inline-flex;align-items:center;padding:0}
.map-side:not([data-tab=events]) .ev-mirror,.map-side:not([data-tab=quests]) .map-todo:not(.map-avail),.map-side:not([data-tab=avail]) .map-avail{display:none}
.map-todo{font:400 12.5px/1.35 var(--f-body);color:var(--muted)}
.map-todo h4{margin:12px 0 2px;font:600 12px/1 var(--f-display);color:var(--sign)}
.map-todo .q{display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:8px 0 9px;border-top:1px solid var(--rule)}
.map-todo .q .h{display:flex;justify-content:space-between;align-items:baseline;gap:8px;align-self:stretch}
.map-todo .q b{font:600 14px/1.2 var(--f-display);color:var(--paper)}
.map-todo .q small{font-size:12px;color:var(--muted)}
.map-todo .q .p{font:600 12px/1.3 var(--f-display);font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--paper)}
.map-todo .q button{all:unset;box-sizing:border-box;cursor:pointer;margin-top:3px;padding:5px 9px;min-height:30px;border-radius:var(--r-sm);font:600 var(--t-small)/1.2 var(--f-display);color:var(--paper);background:rgba(255,255,255,.1)}
.map-todo .q button:hover,.map-todo .q button:focus-visible{background:var(--sign);color:var(--ink)}
.map-todo .q button.on{box-shadow:inset 0 0 0 1px var(--sign)}
html.touch .map-todo .q button{min-height:44px;min-width:44px}
.map-todo .g{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:12px 0 0;padding-top:9px;border-top:1px solid var(--rule)}
.map-todo .g small{font-size:12px;color:var(--muted)}
.map-todo .g .new{font:600 11px/1 var(--f-display);color:var(--sign)}
.map-todo .q.o{border-top:0;padding:4px 0 3px}
.map-todo .q.o button{margin-top:0}
.map-todo .none{padding:8px 0;color:var(--muted)}
`;

const CENTRE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>`;

interface Picked {
  kind: PlaceKind;
  name: string;
  what: string;
  x: number;
  z: number;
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
  debugTeleport = false;
  onTeleport: (x: number, z: number, name: string) => void = () => {};
  onAction: (a: "taxi" | "ping" | "arrow") => void = () => {};
  others: () => { nick: string; x: number; z: number; color: string; inside: boolean }[] = () => [];
  readonly schedule: HTMLDivElement;
  readonly todo: HTMLDivElement;
  readonly avail: HTMLDivElement;
  guidePois: () => GuidePoi[] = () => [];
  onWaypoint: (p: { x: number; z: number; label: string } | null) => void = () => {};
  waypoint: () => { x: number; z: number } | null = () => null;
  target: () => MapTarget | null = () => null;
  extraPlaces: () => readonly Place[] = () => [];
  private dashZone: number[] = [];
  private fontZone = "";
  private fontZoneLabel = "";
  zones: () => readonly { x: number; z: number; r: number; a: number }[] = () => [];
  hotspots: () => readonly Hotspot[] = () => [];
  unread: () => boolean = () => false;
  onOpen: () => void = () => {};
  hopWhy: () => string | null = () => null;
  hopBusy: () => string | null = () => null;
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
  private nameW = new Map<string, number>();
  private eventW = new Map<string, number>();
  private newsW = new Map<string, number>();
  private newsAt = { x: 0, y: 0 };
  private legendTop = 0;
  private legendRight = 0;
  private wpBtn: HTMLButtonElement;
  private tpBtn: HTMLButtonElement;
  private scaleEl: HTMLDivElement;
  private scaleText: HTMLSpanElement;
  private legend: HTMLDivElement;
  private lit: PlaceKind | null = null;
  private litList: { x: number; z: number }[] = [];
  private legendRows = new Map<PlaceKind, HTMLButtonElement>();
  private tiles: MapTiles;
  private fonts: LabelFonts;
  private pr: number;
  private boxes = new LabelBoxes(400);
  private dynBoxes = new LabelBoxes(480);
  private view: MapView = { cx: 0, cz: 0, mpp: OPEN_MPP, w: 600, h: 400 };
  private maxMpp = 8;
  private aim: MapView = { cx: 0, cz: 0, mpp: OPEN_MPP, w: 600, h: 400 };
  private raf = 0;
  /** The game tells it where the player is only ten times a second, too seldom to draw a moving map by. */
  private run = (): void => {
    this.raf = requestAnimationFrame(this.run);
    this.frame();
  };
  private gliding = false;
  private glideAt = 0;
  private settleS = STEP_S;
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
  private ptrId = [-1, -1];
  private ptrX = [0, 0];
  private ptrY = [0, 0];
  private moved = 0;
  private pinchD = 0;
  private dragAt = 0;
  private flickX = 0;
  private flickY = 0;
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
    this.dashZone = [];
    this.fontZone = "";
    this.fontZoneLabel = "";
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
    btn("+", "Zoom in (+)", () => this.step(1 / ZOOM_STEP)).dataset.a = "in";
    btn("−", "Zoom out (−)", () => this.step(ZOOM_STEP)).dataset.a = "out";
    btn(CENTRE_SVG, "Centre on me (C)", () => this.centre()).dataset.a = "me";
    if (PHONE) btn("Today", "Today, taxi and ping", () => this.overlay.classList.toggle("side"), "wide").dataset.a = "side";

    const bl = document.createElement("div");
    bl.className = "map2-bl";
    this.legend = this.makeLegend();
    // open until the player closes it (players missed the button), except on phones where the map needs the room
    let legendOn = !PHONE;
    try {
      const saved = localStorage.getItem(LEGEND_STORE);
      if (saved) legendOn = saved === "1";
    } catch {}
    this.legend.classList.toggle("show", legendOn);
    const keyBtn = document.createElement("button");
    keyBtn.className = "map2-keybtn";
    keyBtn.textContent = "Legend";
    keyBtn.title = "What the colours and icons mean";
    keyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const on = this.legend.classList.toggle("show");
      this.measureLegend();
      try {
        localStorage.setItem(LEGEND_STORE, on ? "1" : "0");
      } catch {}
    });
    this.scaleEl = document.createElement("div");
    this.scaleEl.className = "map2-scale";
    this.scaleText = document.createElement("span");
    this.scaleEl.append(this.scaleText, document.createElement("i"));
    bl.append(this.legend, keyBtn, this.scaleEl);

    const hint = document.createElement("div");
    hint.className = "map2-hint";
    withKeyLayout(() => (hint.innerHTML = keyText("Drag · <kbd>+</kbd><kbd>−</kbd> zoom · <kbd>M</kbd> close")));

    const credit = PHONE ? document.createElement("div") : null;
    if (credit) {
      credit.className = "map2-credit";
      credit.textContent = shortCredits(world.meta.attribution);
    }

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

    this.stage.append(this.base, this.dyn, ctl, bl, hint, ...(credit ? [credit] : []), this.card);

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
    // the panel opens on the player's open quests (filled by src/openquests); the event schedule is the other tab
    const tabs = document.createElement("div");
    tabs.className = "map-tabs";
    this.todo = document.createElement("div");
    this.todo.className = "map-todo";
    this.avail = document.createElement("div");
    this.avail.className = "map-todo map-avail";
    this.schedule = document.createElement("div");
    this.schedule.className = "ev-panel ev-mirror";
    const pick = (t: "quests" | "avail" | "events") => {
      side.dataset.tab = t;
      for (const b of tabs.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.t === t));
    };
    for (const [t, label] of [
      ["quests", "Open quests"],
      ["avail", "Available"],
      ["events", "Events today"],
    ] as const) {
      const b = document.createElement("button");
      b.textContent = label;
      b.dataset.t = t;
      b.className = "map-tab";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        pick(t);
      });
      tabs.append(b);
    }
    pick("quests");
    side.append(tabs, this.todo, this.avail, this.schedule);
    this.overlay.append(this.stage, side);
    parent.append(this.overlay);

    this.listen();
  }

  connect(net: RemotesLike, doorOf: DoorOf): void {
    this.net = net;
    this.doorOf = venueDoors(this.world.features.venues, doorOf);
  }

  open(px: number, pz: number, yaw: number): void {
    if (this.lit) this.lightKind(this.lit);
    this.isOpen = true;
    this.openFrom();
    setShown(this.overlay, true);
    this.overlay.classList.remove("side");
    this.stage.style.background = PAL.snow;
    this.resize();
    this.measureLegend();
    this.px = px;
    this.pz = pz;
    this.pyaw = yaw;
    this.view.cx = px;
    this.view.cz = pz;
    this.view.mpp = Math.min(this.maxMpp, this.view.mpp);
    this.gliding = false;
    this.frameNews();
    clampView(this.view, this.tiles.data.half);
    this.pick(null);
    this.drawnCx = this.drawnCz = this.drawnMpp = NaN;
    this.baseAt = 0;
    this.dirty = true;
    this.frame();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.run);
    this.onOpen();
  }

  private openFrom(): void {
    const r = document.querySelector(".minimap.mm2")?.getBoundingClientRect();
    if (r?.width) this.overlay.style.setProperty("--map-from", insetOf(r, innerWidth, innerHeight));
    else this.overlay.style.removeProperty("--map-from");
  }

  private measureLegend(): void {
    const r = this.legend.getBoundingClientRect();
    const s = this.stage.getBoundingClientRect();
    this.legendTop = r.width ? r.top - s.top : 0;
    this.legendRight = r.width ? r.right - s.left : 0;
  }

  private frameNews(): void {
    const v = this.view;
    // on a small view the legend leaves too little beside it to frame anything in
    const left = this.legendRight < v.w / 2 ? this.legendRight : 0;
    let x0 = this.px,
      x1 = this.px,
      z0 = this.pz,
      z1 = this.pz;
    let any = false;
    for (const zn of this.zones()) {
      if (zn.a < 0.2) continue;
      any = true;
      x0 = Math.min(x0, zn.x - zn.r);
      x1 = Math.max(x1, zn.x + zn.r);
      z0 = Math.min(z0, zn.z - zn.r);
      z1 = Math.max(z1, zn.z + zn.r);
    }
    const half = this.tiles.data.half;
    if (this.unread())
      for (const m of eventMarkers) {
        if (!m.news || Math.abs(m.x) > half || Math.abs(m.z) > half) continue;
        any = true;
        x0 = Math.min(x0, m.x - NEWS_ROOM_M);
        x1 = Math.max(x1, m.x + NEWS_ROOM_M);
        z0 = Math.min(z0, m.z - NEWS_ROOM_M);
        z1 = Math.max(z1, m.z + NEWS_ROOM_M);
      }
    if (!any) return;
    // the margin keeps the circle clear of the map's own buttons and its label
    const need = Math.max(((x1 - x0) * 1.5) / (v.w - left), ((z1 - z0) * 1.6) / v.h);
    v.mpp = Math.min(this.maxMpp, Math.max(v.mpp, need));
    v.cx = (x0 + x1 - left * v.mpp) / 2;
    v.cz = (z0 + z1) / 2;
  }

  close(): void {
    this.isOpen = false;
    cancelAnimationFrame(this.raf);
    setShown(this.overlay, false);
    this.drop(-1);
    this.tiles.trim();
    this.eventW.clear();
    this.newsW.clear();
  }

  setPlayer(px: number, pz: number, yaw: number): void {
    this.px = px;
    this.pz = pz;
    this.pyaw = yaw;
  }

  zoomBy(f: number, sx = this.view.w / 2, sy = this.view.h / 2, settleS = 0): void {
    this.move((v) => zoomAt(v, f, sx, sy, MIN_MPP, this.maxMpp), settleS);
  }

  pan(dx: number, dy: number, settleS = 0): void {
    this.move((v) => panBy(v, dx, dy), settleS);
  }

  private step(f: number): void {
    this.zoomBy(f, this.view.w / 2, this.view.h / 2, STEP_S);
  }

  /** A finger moves the map itself; what jumps (a button, a key) moves its aim, and the map glides there in about three times `settleS`. */
  private move(change: (v: MapView) => void, settleS: number): void {
    const soft = settleS > 0 && !calmMotion();
    if (soft && !this.gliding) {
      Object.assign(this.aim, this.view);
      this.glideAt = performance.now();
    }
    const v = soft ? this.aim : this.view;
    change(v);
    clampView(v, this.tiles.data.half);
    this.gliding = soft;
    this.settleS = settleS;
    if (soft) return;
    this.dirty = true;
    this.preview();
  }

  private placesOfKind(kind: PlaceKind): { x: number; z: number }[] {
    const data = this.tiles.data;
    const out: { x: number; z: number }[] = [];
    if (data.home?.kind === kind) out.push(data.home);
    if (kind === "hop") out.push(...this.hotspots());
    for (const p of this.extraPlaces()) if (p.kind === kind) out.push(p);
    for (const p of data.places) if (p.kind === kind) out.push(p);
    if (kind === "rental") out.push(...SKI_POIS);
    if (kind === "activity") out.push(...this.guidePois());
    return out;
  }

  private lightKind(kind: PlaceKind): void {
    this.lit = this.lit === kind ? null : kind;
    this.litList = this.lit ? this.placesOfKind(kind) : [];
    for (const [k, b] of this.legendRows) b.classList.toggle("on", k === this.lit);
    if (this.lit) {
      let best: { x: number; z: number } | null = null;
      let bd = Infinity;
      for (const p of this.litList) {
        const d = Math.hypot(p.x - this.px, p.z - this.pz);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      if (best) {
        const { x, z } = best;
        this.move((v) => {
          v.cx = x;
          v.cz = z;
          v.mpp = Math.min(v.mpp, 1.2);
        }, STEP_S);
      }
    }
    this.dirty = true;
  }

  centre(): void {
    this.move((v) => {
      v.cx = this.px;
      v.cz = this.pz;
    }, STEP_S);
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
    baseDraws: number;
    tileBand: number;
    wantedBand: number;
    tilesComplete: boolean;
    tiles: number;
    night: boolean;
    hop: string | null;
    teleport: "none" | "on" | "off";
    hopText: string;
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
      settled: !this.dirty && !this.gliding,
    };
  }

  tapAt(sx: number, sy: number): string | null {
    this.tap(sx, sy);
    return this.picked?.name ?? null;
  }

  placeOnScreen(name: string): { x: number; y: number } | null {
    for (let i = 0; i < this.hits; i++) if (this.hitName[i] === name) return { x: this.hitX[i], y: this.hitY[i] };
    return null;
  }

  placesOnScreen(): { name: string; x: number; y: number; wx: number; wz: number }[] {
    const out: { name: string; x: number; y: number; wx: number; wz: number }[] = [];
    for (let i = 0; i < this.hits; i++) out.push({ name: this.hitName[i], x: this.hitX[i], y: this.hitY[i], wx: this.hitWX[i], wz: this.hitWZ[i] });
    return out;
  }

  private resize(): void {
    const r = this.stage.getBoundingClientRect();
    const w = Math.max(200, Math.round(r.width));
    const h = Math.max(160, Math.round(r.height));
    const v = this.view;
    if (w === v.w && h === v.h && this.base.width === Math.round(w * this.pr)) return;
    this.gliding = false;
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
    if (this.gliding) {
      const t = performance.now();
      this.gliding = glide(this.view, this.aim, Math.min(0.05, (t - this.glideAt) / 1000), this.settleS);
      this.glideAt = t;
      this.dirty = true;
      this.preview();
    }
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
    if (!this.tiles.drawView(c, v.cx, v.cz, v.mpp / pr, this.base.width, this.base.height, TILE_BUDGET)) this.dirty = true;

    const boxes = this.boxes;
    boxes.reset();
    const mx = screenX(v, this.px),
      my = screenY(v, this.pz);
    boxes.block(mx - 16, my - 16, mx + 16, my + 16);
    this.hits = 0;
    const data = this.tiles.data;
    const r = (v.mpp <= 0.6 ? 8 : 7) * pr;
    if (data.home) this.placeIcon(data.home.kind, data.home.x, data.home.z, data.home.name, data.home.what, r * 1.15);
    for (const h of this.hotspots()) this.placeIcon("hop", h.x, h.z, h.name, h.what, r);
    // cash machines come before the venues and at every zoom: players could not find them in the crowded village
    for (const p of this.extraPlaces()) this.placeIcon(p.kind, p.x, p.z, p.name, p.what, r);
    if (v.mpp <= ICON_MPP) {
      for (const p of data.places) if (p.kind !== "bus" && p.kind !== "taxi") this.placeIcon(p.kind, p.x, p.z, p.name, p.what, r);
      for (const p of SKI_POIS) this.placeIcon("rental", p.x, p.z, p.name, "Skis and lift passes", r);
      for (const p of this.guidePois()) this.placeIcon("activity", p.x, p.z, p.name, "Things to do", r);
      if (v.mpp <= 1.6) for (const p of data.places) if (p.kind === "bus" || p.kind === "taxi") this.placeIcon(p.kind, p.x, p.z, p.name, p.what, r * 0.85);
    }
    const iconHits = this.hits;
    drawLabels(c, data, v, this.fonts, boxes, 160);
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
    const dim = this.lit !== null && kind !== this.lit;
    if (dim) this.bctx.globalAlpha = 0.3;
    drawPlaceIcon(this.bctx, kind, sx * this.pr, sy * this.pr, r);
    if (dim) this.bctx.globalAlpha = 1;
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
    if (this.legendRight) this.dynBoxes.block(0, this.legendTop, this.legendRight, v.h);

    const zs = this.zones();
    if (zs.length && !this.dashZone.length) this.dashZone = [6 * pr, 6 * pr];
    if (zs.length && !this.fontZone) {
      this.fontZone = `bold ${Math.round(34 * pr)}px sans-serif`;
      this.fontZoneLabel = `bold ${Math.round(13 * pr)}px sans-serif`;
    }
    for (const zn of zs) {
      const zx = screenX(v, zn.x) * pr,
        zy = screenY(v, zn.z) * pr,
        zr = (zn.r / v.mpp) * pr;
      if (zx + zr < 0 || zy + zr < 0 || zx - zr > this.dyn.width || zy - zr > this.dyn.height) continue;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 450);
      c.globalAlpha = (0.38 + 0.12 * pulse) * zn.a;
      c.fillStyle = LOOK.marks.hop;
      c.beginPath();
      c.arc(zx, zy, zr, 0, TAU);
      c.fill();
      c.globalAlpha = 0.95 * zn.a;
      c.strokeStyle = "#fff";
      c.lineWidth = 3 * pr;
      c.setLineDash(this.dashZone);
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = zn.a;
      c.fillStyle = "#fff";
      c.strokeStyle = LOOK.marks.hopInk;
      c.lineWidth = 4 * pr;
      c.font = this.fontZone;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.strokeText("?", zx, zy);
      c.fillText("?", zx, zy);
      c.font = this.fontZoneLabel;
      haloText(c, "Search area", zx, zy + zr + 14 * pr, LOOK.marks.hopInk, 3 * pr);
      c.globalAlpha = 1;
    }
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.font = this.fontEvent;
    for (const m of eventMarkers) if (m.news) this.drawNews(m, t, tg !== null && m.x === tg.x && m.z === tg.z);
    c.textAlign = "left";
    c.font = this.fontEvent;
    for (const m of eventMarkers) {
      if (m.news) continue;
      if (tg && m.x === tg.x && m.z === tg.z) continue;
      const x = screenX(v, m.x) * pr,
        y = screenY(v, m.z) * pr;
      if (x < -20 || y < -20 || x > this.dyn.width + 20 || y > this.dyn.height + 20) continue;
      traceMark(c, m.kind, x, y, 5.5 * pr);
      c.fillStyle = TARGET_COLOR[m.kind] ?? "#fff";
      c.fill();
      c.lineWidth = 1.5 * pr;
      c.strokeStyle = PAL.ink;
      c.stroke();
      // zoomed out the label is dropped, so a live event keeps its icon and stays findable
      if (v.mpp > 1.4) {
        if (m.active && m.kind === "event") c.fillText(m.icon, x + 8 * pr, y);
        continue;
      }
      const sx = x / pr,
        sy = y / pr;
      let w = this.eventW.get(m.label);
      if (w === undefined) {
        w = c.measureText(m.label).width / pr;
        this.eventW.set(m.label, w);
      }
      if (this.dynBoxes.place(sx + 8, sy - 8, sx + 10 + w, sy + 8)) haloText(c, m.label, x + 9 * pr, y, PAL.text, 3 * pr);
    }

    if (this.net) {
      c.font = this.fontNick;
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      this.net.remotes.map.forEach(this.drawRemote);
    }

    if (this.lit) {
      const ph = (t * 1.2) % 1;
      c.strokeStyle = PLACE_COLOR[this.lit];
      c.lineWidth = 3 * pr;
      for (const p of this.litList) {
        const x = screenX(v, p.x) * pr,
          y = screenY(v, p.z) * pr;
        if (x < -40 || y < -40 || x > this.dyn.width + 40 || y > this.dyn.height + 40) continue;
        c.globalAlpha = 1 - ph;
        c.beginPath();
        c.arc(x, y, (11 + 16 * ph) * pr, 0, TAU);
        c.stroke();
        c.globalAlpha = 0.9;
        c.beginPath();
        c.arc(x, y, 11 * pr, 0, TAU);
        c.stroke();
      }
      c.globalAlpha = 1;
    }

    if (tg) {
      const col = TARGET_COLOR[tg.kind] ?? TARGET_COLOR.quest;
      const e = edgeArrow((tg.x - v.cx) / v.mpp, (tg.z - v.cz) / v.mpp, v.w / 2, v.h / 2, 40, this.edge);
      if (e.inside) drawTarget(c, screenX(v, tg.x) * pr, screenY(v, tg.z) * pr, col, 7 * pr, t, tg.kind);
      else this.edgeTarget(e, col, Math.hypot(tg.x - this.px, tg.z - this.pz));
    }
    const p = this.picked;
    if (p) {
      c.beginPath();
      c.arc(screenX(v, p.x) * pr, screenY(v, p.z) * pr, 13 * pr, 0, TAU);
      c.lineWidth = 3 * pr;
      c.strokeStyle = PAL.text;
      c.stroke();
      if (p.hop && this.dynAt - this.hopAt > 500) this.syncHop();
    }
    drawMe(c, screenX(v, this.px) * pr, screenY(v, this.pz) * pr, this.pyaw, 11 * pr);
  }

  private drawNews(m: EvMarker, t: number, pinned: boolean): void {
    const c = this.dctx;
    const v = this.view;
    const pr = this.pr;
    const sx = screenX(v, m.x),
      sy = screenY(v, m.z);
    if (sx < -10 || sy < -10 || sx > v.w + 10 || sy > v.h + 10) return;
    const x = sx * pr,
      y = sy * pr;
    if (!pinned) {
      const color = TARGET_COLOR[m.kind] ?? "#fff";
      const ph = (t * 0.8) % 1;
      c.globalAlpha = 1 - ph;
      c.strokeStyle = color;
      c.lineWidth = 3 * pr;
      c.beginPath();
      c.arc(x, y, (9 + 14 * ph) * pr, 0, TAU);
      c.stroke();
      c.globalAlpha = 1;
      traceMark(c, m.kind, x, y, 8.5 * pr);
      c.fillStyle = color;
      c.fill();
      c.lineWidth = 2 * pr;
      c.strokeStyle = PAL.ink;
      c.stroke();
    }
    c.font = this.fontName;
    let w = this.newsW.get(m.label);
    if (w === undefined) {
      w = c.measureText(m.label).width / pr + 14;
      this.newsW.set(m.label, w);
    }
    const at = newsSpot(this.dynBoxes, sx, sy, w, v.w, this.newsAt);
    c.fillStyle = PAL.text;
    c.beginPath();
    c.roundRect(at.x * pr, at.y * pr, w * pr, NEWS_H * pr, 5 * pr);
    c.fill();
    c.fillStyle = PAL.void;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(m.label, (at.x + w / 2) * pr, (at.y + NEWS_H / 2 + 0.5) * pr);
  }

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
    if (!rp.muted) haloText(this.dctx, rp.nick, x, y - 11 * pr, PAL.text, 3 * pr);
  };

  private updateScale(): void {
    const v = this.view;
    let m = SCALES[0];
    for (const s of SCALES) if (s / v.mpp <= 110) m = s;
    if (m !== this.lastScale) {
      this.lastScale = m;
      this.scaleText.textContent = m >= 1000 ? `${m / 1000} km` : `${m} m`;
    }
    (this.scaleEl.lastElementChild as HTMLElement).style.width = `${Math.round(m / v.mpp)}px`;
  }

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
    if (p) this.wpBtn.textContent = this.isWaypoint(p) ? "Remove marker" : "Set marker";
  }

  private toggleWaypoint(): void {
    const p = this.picked;
    if (!p) return;
    this.onWaypoint(this.isWaypoint(p) ? null : { x: p.x, z: p.z, label: p.name });
    this.syncWaypoint();
    this.drawDyn();
  }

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
      this.gliding = false;
      this.flickX = this.flickY = 0;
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
        const d = Math.hypot(this.ptrX[1] - this.ptrX[0], this.ptrY[1] - this.ptrY[0]);
        const mx = (this.ptrX[0] + this.ptrX[1]) / 2,
          my = (this.ptrY[0] + this.ptrY[1]) / 2;
        if (this.pinchD > 0 && d > 0) this.zoomBy(this.pinchD / d, mx, my);
        this.pinchD = d;
        this.pan(dx / 2, dy / 2);
        this.flickX = this.flickY = 0;
        return;
      }
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.moved > 6) this.pan(dx, dy);
      const ms = e.timeStamp - this.dragAt;
      this.dragAt = e.timeStamp;
      this.flickX = flickSpeed(this.flickX, dx, ms);
      this.flickY = flickSpeed(this.flickY, dy, ms);
    });
    const up = (e: PointerEvent) => {
      const i = this.ptrId[0] === e.pointerId ? 0 : this.ptrId[1] === e.pointerId ? 1 : -1;
      if (i < 0) return;
      if (e.type === "pointerup" && this.moved <= 6 && i === 0 && this.ptrId[1] < 0) this.tap(this.ptrX[0], this.ptrY[0]);
      this.drop(i);
      if (e.type !== "pointerup" || calmMotion() || this.moved <= 6 || this.ptrId[0] >= 0 || e.timeStamp - this.dragAt > FLICK_WAIT_MS) return;
      if (Math.hypot(this.flickX, this.flickY) > FLICK_MIN) this.pan(this.flickX * FLICK_S * 1000, this.flickY * FLICK_S * 1000, FLICK_S);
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
        // a wheel turns in notches, a trackpad follows the fingers by itself
        const notch = e.deltaMode === 1 || Math.abs(e.deltaY) >= NOTCH;
        this.zoomBy(f, e.clientX - r.left, e.clientY - r.top, notch || this.gliding ? STEP_S : 0);
      },
      { passive: false },
    );
    addEventListener("resize", () => {
      if (!this.isOpen) return;
      this.resize();
      this.measureLegend();
    });
    addEventListener("keydown", (e) => {
      if (!this.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.isContentEditable)) return;
      if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") this.step(1 / ZOOM_STEP);
      else if (e.key === "-" || e.code === "NumpadSubtract") this.step(ZOOM_STEP);
      else if (e.code === "KeyC") this.centre();
      else if (e.code === "ArrowLeft" || e.code === "KeyA") this.pan(KEY_PAN, 0, STEP_S);
      else if (e.code === "ArrowRight" || e.code === "KeyD") this.pan(-KEY_PAN, 0, STEP_S);
      else if (e.code === "ArrowUp" || e.code === "KeyW") this.pan(0, KEY_PAN, STEP_S);
      else if (e.code === "ArrowDown" || e.code === "KeyS") this.pan(0, -KEY_PAN, STEP_S);
      else return;
      e.preventDefault();
    });
  }

  private drop(i: number): void {
    if (i < 0) {
      this.ptrId[0] = this.ptrId[1] = -1;
    } else {
      this.ptrId[i] = -1;
      if (i === 0 && this.ptrId[1] >= 0) {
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
    const row = (content: Node | string, text: string, kind?: PlaceKind) => {
      const s = document.createElement(kind ? "button" : "span");
      if (kind) {
        s.setAttribute("type", "button");
        s.title = "Show these on the map";
        s.addEventListener("click", (e) => {
          e.stopPropagation();
          this.lightKind(kind);
        });
        this.legendRows.set(kind, s as HTMLButtonElement);
      }
      if (typeof content === "string") {
        const sw = document.createElement("i");
        sw.className = "sw";
        sw.style.background = content;
        s.append(sw);
      } else s.append(content);
      s.append(text);
      el.append(s);
    };
    for (const [difficulty, name] of [
      ["novice", "Novice run"],
      ["easy", "Easy run"],
      ["intermediate", "Intermediate"],
      ["advanced", "Advanced"],
    ] as const) {
      const colour = document.createElement("i");
      colour.className = "sw run";
      colour.style.background = LOOK.runs[difficulty].swatch;
      const shaped = document.createElement("canvas");
      shaped.className = "run";
      shaped.width = Math.round(RUN_KEY_W * this.pr);
      shaped.height = Math.round(RUN_KEY_H * this.pr);
      drawRunKey(shaped.getContext("2d")!, difficulty, shaped.width, shaped.height);
      const both = document.createDocumentFragment();
      both.append(colour, shaped);
      row(both, name);
    }
    row(LOOK.liftSwatch || PAL.lift, "Lift");
    const latu = document.createElement("i");
    latu.className = "sw track";
    latu.style.background = LOOK.trackSwatch || `repeating-linear-gradient(90deg,${PAL.latu} 0 4px,transparent 4px 7px)`;
    row(latu, "Ski track");
    for (const k of ["home", "hop", "bar", "food", "shop", "rental", "hotel", "sauna", "atm", "cabin", "bus", "taxi", "heli", "activity"] as const) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = Math.round(18 * this.pr);
      drawPlaceIcon(cv.getContext("2d")!, k, cv.width / 2, cv.height / 2, cv.width * (k === "home" ? 0.32 : 0.4));
      row(cv, PLACE_NAME[k], k);
    }
    const you = document.createElement("canvas");
    you.width = you.height = Math.round(18 * this.pr);
    drawMe(you.getContext("2d")!, you.width / 2, you.height / 2, 0, you.width * 0.36);
    row(you, "You");
    const tgt = document.createElement("canvas");
    tgt.width = tgt.height = Math.round(18 * this.pr);
    drawTarget(tgt.getContext("2d")!, tgt.width / 2, tgt.height * 0.95, TARGET_COLOR.quest, tgt.width * 0.33, 0.83);
    row(tgt, "Your target");
    return el;
  }
}
