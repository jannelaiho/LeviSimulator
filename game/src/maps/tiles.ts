/**
 * The maps' static base, drawn once into tiles of 256 px per zoom band and kept in a small cache shared by the
 * minimap and the big map: a frame only copies tiles and draws what moves. Tiles are drawn lazily, a few per
 * call, with a coarser tile stretched in while a fine one is missing. Labels are not in tiles (they would be cut
 * at tile edges and could not keep clear of each other); the maps place them per view.
 */
import type { World } from "../types";
import { quality } from "../render/quality";
import { LOW_END } from "../ui/device";
import { buildMapData, type MapData } from "./mapData";
import { PAL, makeRelief, paintTile, setMapNight } from "./mapPaint";
import { pickBand } from "./mapMath";

/** metres per tile pixel of each band, finest first */
export const BANDS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8];
export const TILE_PX = 256;
/** tiles kept: 256 KB each, so 96 = 24 MB; on low graphics or a low-end device 40 = 10 MB */
const CAPACITY = 96;
const CAPACITY_LOW = 40;
const capFor = (): number => (LOW_END || quality.tier === "low" ? CAPACITY_LOW : CAPACITY);
/** what is kept while the big map is closed: the minimap needs at most 9 */
const IDLE_KEEP = 16;
const KEY_OFF = 500;

export class MapTiles {
  readonly data: MapData;
  /** pixel ratio the tiles' line widths are drawn for */
  readonly pr: number;
  private relief: HTMLCanvasElement | null = null;
  private forest: HTMLImageElement | null = null;
  private keys = new Int32Array(CAPACITY).fill(-1);
  private used = new Float64Array(CAPACITY);
  private tiles: (HTMLCanvasElement | null)[] = new Array(CAPACITY).fill(null);
  private clock = 0;
  /** slots in use: fewer on low graphics */
  private cap = capFor();
  /** tiles drawn so far (for the debug handle) */
  drawn = 0;
  /** the one band currently published to a view */
  private visibleBand = -1;
  private visibleComplete = false;

  constructor(private world: World) {
    this.data = buildMapData(world.features, world.meta.size);
    this.pr = Math.min(2, Math.max(1, typeof devicePixelRatio === "number" ? devicePixelRatio : 1));
    const img = new Image();
    img.onload = () => {
      this.forest = img;
      this.relief = null;
      this.keys.fill(-1);
    };
    img.onerror = () => console.warn("[maps] no forest mask; the map is drawn without the forest tint");
    img.src = `/world/${world.meta.forestMask}`;
    quality.onChange(() => this.setCap(capFor()));
  }

  /** Use this many slots; tiles in the slots given up are freed. */
  private setCap(n: number): void {
    for (let i = n; i < this.cap; i++) this.free(i);
    this.cap = n;
  }

  private free(i: number): void {
    const cv = this.tiles[i];
    if (cv) cv.width = cv.height = 0;
    this.tiles[i] = null;
    this.keys[i] = -1;
    this.used[i] = 0;
  }

  private key(band: number, ix: number, iz: number): number {
    return band * 1_000_000 + (ix + KEY_OFF) * 1000 + (iz + KEY_OFF);
  }

  private find(key: number): number {
    const k = this.keys;
    for (let i = 0; i < this.cap; i++) if (k[i] === key) return i;
    return -1;
  }

  /** A tile, drawn now if `render` and missing; null when missing and not drawn. */
  tile(band: number, ix: number, iz: number, render: boolean): HTMLCanvasElement | null {
    const key = this.key(band, ix, iz);
    let i = this.find(key);
    if (i >= 0) {
      this.used[i] = ++this.clock;
      return this.tiles[i];
    }
    if (!render) return null;
    // the least recently used slot (an empty one is never used)
    i = 0;
    for (let j = 1; j < this.cap; j++) if (this.used[j] < this.used[i]) i = j;
    let cv = this.tiles[i];
    if (!cv) {
      cv = document.createElement("canvas");
      cv.width = cv.height = TILE_PX;
      this.tiles[i] = cv;
    }
    if (!this.relief) this.relief = makeRelief((x, z) => this.world.heightAt(x, z), this.data.size, this.forest);
    const mpp = BANDS[band];
    const span = TILE_PX * mpp;
    paintTile(cv.getContext("2d")!, this.data, this.relief, -this.data.half + ix * span, -this.data.half + iz * span, mpp, TILE_PX, this.pr);
    this.keys[i] = key;
    this.used[i] = ++this.clock;
    this.drawn++;
    return cv;
  }

  /**
   * Draw the base of a north-up view into c: centre (cx, cz), devMpp metres per canvas pixel, W × H canvas
   * pixels. At most `budget` missing requested tiles are prepared while one complete coarser band stays visible.
   * True = every requested tile was ready and the view changed detail bands only once.
   */
  drawView(c: CanvasRenderingContext2D, cx: number, cz: number, devMpp: number, W: number, H: number, budget: number): boolean {
    const band = this.bandFor(devMpp, W, H);
    if (this.prepareBand(cx, cz, devMpp, W, H, band, budget)) {
      this.visibleComplete = this.drawBand(c, cx, cz, devMpp, W, H, band);
      this.visibleBand = band;
      return this.visibleComplete;
    }

    let fallback = -1;
    for (let b = band + 1; b < BANDS.length; b++) {
      if (this.prepareBand(cx, cz, devMpp, W, H, b, 0)) {
        fallback = b;
        break;
      }
    }
    if (fallback < 0) {
      fallback = Math.min(band + 1, BANDS.length - 1);
      // The finest available fallback is painted in one pass so a cold view never publishes a patchwork.
      this.prepareBand(cx, cz, devMpp, W, H, fallback, Number.POSITIVE_INFINITY);
    }
    this.visibleComplete = this.drawBand(c, cx, cz, devMpp, W, H, fallback);
    this.visibleBand = fallback;
    return false;
  }

  private prepareBand(cx: number, cz: number, devMpp: number, W: number, H: number, band: number, budget: number): boolean {
    const span = TILE_PX * BANDS[band];
    const o = -this.data.half;
    const n = Math.ceil(this.data.size / span);
    const wx0 = cx - (W / 2) * devMpp,
      wz0 = cz - (H / 2) * devMpp;
    const ix0 = Math.max(0, Math.floor((wx0 - o) / span)),
      iz0 = Math.max(0, Math.floor((wz0 - o) / span));
    const ix1 = Math.min(n - 1, Math.floor((wx0 + W * devMpp - o) / span)),
      iz1 = Math.min(n - 1, Math.floor((wz0 + H * devMpp - o) / span));
    let ready = true;
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const before = this.drawn;
        if (!this.tile(band, ix, iz, budget > 0)) ready = false;
        if (this.drawn !== before) budget--;
      }
    }
    return ready;
  }

  private drawBand(c: CanvasRenderingContext2D, cx: number, cz: number, devMpp: number, W: number, H: number, band: number): boolean {
    const span = TILE_PX * BANDS[band];
    const o = -this.data.half;
    const n = Math.ceil(this.data.size / span);
    const wx0 = cx - (W / 2) * devMpp,
      wz0 = cz - (H / 2) * devMpp;
    const ix0 = Math.max(0, Math.floor((wx0 - o) / span)),
      iz0 = Math.max(0, Math.floor((wz0 - o) / span));
    const ix1 = Math.min(n - 1, Math.floor((wx0 + W * devMpp - o) / span)),
      iz1 = Math.min(n - 1, Math.floor((wz0 + H * devMpp - o) / span));
    c.imageSmoothingEnabled = true;
    let complete = true;
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const tx = o + ix * span,
          tz = o + iz * span;
        const tile = this.tile(band, ix, iz, false);
        if (!tile) {
          complete = false;
          continue;
        }
        const dx0 = Math.floor((tx - wx0) / devMpp),
          dy0 = Math.floor((tz - wz0) / devMpp);
        const dx1 = Math.ceil((tx + span - wx0) / devMpp),
          dy1 = Math.ceil((tz + span - wz0) / devMpp);
        c.drawImage(tile, dx0, dy0, dx1 - dx0, dy1 - dy0);
      }
    }
    return complete;
  }

  private maxTileCount(devMpp: number, W: number, H: number, band: number): number {
    const span = TILE_PX * BANDS[band];
    const across = Math.ceil((W * devMpp) / span) + 1;
    const down = Math.ceil((H * devMpp) / span) + 1;
    return across * down;
  }

  /** Free tiles beyond the few the minimap needs (the big map closed). */
  trim(): void {
    const order: number[] = [];
    for (let i = 0; i < this.cap; i++) if (this.tiles[i]) order.push(i);
    order.sort((a, b) => this.used[b] - this.used[a]);
    for (let j = IDLE_KEEP; j < order.length; j++) this.free(order[j]);
  }

  /** the palette the tiles are drawn in */
  get night(): boolean {
    return PAL.night;
  }

  /**
   * Switch the palette. Every tile is dropped and redrawn on demand into the canvases it already has (no new memory;
   * the views borrow the coarsest band for the first frames), and the hill shading is redone in the new colours.
   */
  setNight(night: boolean): void {
    if (night === PAL.night) return;
    setMapNight(night);
    this.relief = null;
    this.keys.fill(-1);
    this.used.fill(0);
    this.epoch++;
  }

  /** bumped by every palette switch, so an open view knows to redraw its base */
  epoch = 0;

  /** tiles held right now */
  get held(): number {
    let n = 0;
    for (const t of this.tiles) if (t) n++;
    return n;
  }

  /** the one band used for the last published view */
  get visibleBandIndex(): number {
    return this.visibleBand;
  }

  /** whether the last published band covered every tile in its viewport */
  get visibleBandComplete(): boolean {
    return this.visibleComplete;
  }

  /** the sharpest useful band that can keep its complete fallback in the cache */
  bandFor(devMpp: number, W: number, H: number): number {
    const first = pickBand(BANDS, devMpp);
    for (let b = first; b < BANDS.length; b++) {
      const next = b + 1;
      const fallback = next < BANDS.length ? this.maxTileCount(devMpp, W, H, next) : 0;
      if (this.maxTileCount(devMpp, W, H, b) + fallback <= this.cap) return b;
    }
    return BANDS.length - 1;
  }
}

let shared: MapTiles | null = null;
/** The one tile cache of the page (the minimap and the big map share tiles at the zoom bands they both use). */
export function mapTiles(world: World): MapTiles {
  if (!shared) shared = new MapTiles(world);
  return shared;
}
