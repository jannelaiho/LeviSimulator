import { clockString, day, type SimInput } from "../sim";
import { IOS } from "../ui/device";
import { escapeHtml as esc } from "../ui/escapeHtml.ts";
import { keyText, withKeyLayout } from "../ui/keyLayout";
import { EMOTES } from "./emotes";
import { feedJpeg, FrostaFeed } from "./frostafeed";
import type { PhoneHost, PhoneOptions } from "./phoneTypes";
import { downloadPhoto, keepPhoto } from "./photoFile";
import { drawPostcard, FILTERS, placeOf } from "./postcard";
import { turnWithBody } from "./selfieTurn";

const KEEP_IOS = "Tap the small postcard to keep it";
/** Long enough for a browser to have saved the photo. */
const DOWNLOAD_MS = 60_000;
const ZOOM_STEPS = [2, 4];

function selfieMode(interior: unknown, mode: string): boolean {
  return !!interior || mode === "walk" || mode === "ski" || mode === "lift" || mode === "drive";
}

export class PhoneCamera {
  private sf: HTMLDivElement;
  private sfShot: HTMLImageElement;
  private sfFilter: HTMLSpanElement;
  private sfLens!: HTMLSpanElement;
  private flash: HTMLDivElement;
  private saved: { pitch: number; dist: number; follow: boolean } | null = null;
  private look = 0;
  private lens: "front" | "back" = "front";
  private lensOff = Math.PI;
  private bodyYaw = 0;
  private zoomK = 1;
  private sideWas = 1;
  camBlocked: (() => string | null) | null = null;
  moveYaw: number | null = null;
  private filter = 0;
  private wantShot = false;
  private sceneCap: string | null = null;
  lastShot: string | null = null;
  private photo: Blob | null = null;
  private shots = 0;
  inFrame?: () => string | null;
  momentsInFrame?: () => readonly string[];
  /** What the message after a snap says about it, or null for the usual one. */
  aboutShot?: (gl: HTMLCanvasElement) => string | null;
  private shotLine: string | null = null;
  private opening = false;
  lastFeedShot: string | null = null;
  readonly feed: FrostaFeed;
  private o: PhoneOptions;

  constructor(private host: PhoneHost) {
    const o = host.o;
    this.o = o;
    this.sf = document.createElement("div");
    this.sf.className = "ph-sf";
    const emo = EMOTES.map((d, i) => `<button class="emo" data-emo="${d.id}" title="${esc(d.name)} (${i + 1})">${d.icon}</button>`).join("");
    this.sf.innerHTML =
      `<div class="vf"></div><div class="rec">● FROSTAGRAM · <span class="ln"></span></div>` +
      `<div class="hint"></div>` +
      `<div class="bar"><button data-a="back" title="Back (Esc)">✕</button><span class="sep"></span>${emo}<span class="sep"></span>` +
      `<button data-a="lens" class="lens" title="Flip the camera (V)">⟲ Flip</button>` +
      `<button data-a="zoom" class="zm" title="Zoom (Z or the mouse wheel)">1×</button>` +
      `<button data-a="filter" title="Filter (F)">🎨 <span class="fl"></span></button><span class="sep"></span>` +
      `<button data-a="feed" title="Frostagram feed (G)">Feed</button>` +
      `<button data-a="snap" class="snap" title="Snap (Space)">Snap</button><img alt=""></div><div class="flash"></div>`;
    const hint = this.sf.querySelector(".hint")!;
    const keys = `WASD walk · mouse turn · V flip · Z zoom · 1–${EMOTES.length} emote · F filter · Space snap`;
    const titled = [...this.sf.querySelectorAll<HTMLElement>(".bar [data-a]")].map((b) => [b, b.title] as const);
    withKeyLayout(() => {
      hint.textContent = keyText(keys);
      for (const [b, title] of titled) b.title = keyText(title);
    });
    this.sfShot = this.sf.querySelector("img")!;
    if (IOS) this.sfShot.addEventListener("click", () => this.photo && void keepPhoto(this.photo, this.sfShot.src));
    this.sfFilter = this.sf.querySelector(".fl")!;
    this.sfLens = this.sf.querySelector(".ln")!;
    this.flash = this.sf.querySelector(".flash")!;
    this.sfFilter.textContent = FILTERS[0].name;
    this.sf.addEventListener("mousedown", (e) => e.stopPropagation());
    this.sf.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      if (b.dataset.emo) this.o.wheels().start(Number(b.dataset.emo));
      else this.act(b.dataset.a ?? "");
      b.blur();
    });
    // the camera's frame lets the mouse through and a locked pointer sends the wheel to the canvas, so the frame itself never gets it
    addEventListener("wheel", (e) => this.zoom(Math.sign(e.deltaY)), { passive: true });
    o.hudRoot.parentElement?.append(this.sf);
    this.feed = new FrostaFeed({
      net: o.net,
      toast: o.toast,
      overlay: this.sf,
      onSheetClosed: () => {
        const told = this.shotLine;
        if (told) this.o.toast(`📸 ${told}`, "good");
        this.shotLine = null;
        if (!this.sf.classList.contains("sheetonly")) return !!told;
        this.sf.classList.remove("sheetonly");
        if (!this.host.showing("selfie")) {
          this.sf.classList.remove("show");
          if (!this.opening) this.o.controls.lock();
        }
        return !!told;
      },
    });
  }

  get back(): boolean {
    return this.lens === "back";
  }

  get sheetOverGame(): boolean {
    return this.sf.classList.contains("sheetonly");
  }

  /** A photo's sheet over the game is dropped when the phone opens, so it never turns up inside the camera. */
  dropSheet(): void {
    if (!this.sheetOverGame) return;
    this.opening = true;
    this.feed.closeSheet(true);
    this.opening = false;
  }

  showFrame(on: boolean): void {
    this.sf.classList.toggle("show", on);
  }

  stillFilming(dt: number): boolean {
    const s = this.o.getState();
    if (!selfieMode(s.interior, s.player.mode)) {
      this.o.toast("Selfie over. Both hands needed.", "info");
      return false;
    }
    const why = this.camBlocked?.();
    if (why) {
      this.o.toast(why, "bad");
      return false;
    }
    this.driveCamera(dt);
    return true;
  }

  enter(): boolean {
    const s = this.o.getState();
    const m = s.player.mode;
    if (!selfieMode(s.interior, m)) {
      this.o.toast("Not now. Hands are busy.", "bad");
      return false;
    }
    const why = this.camBlocked?.();
    if (why) {
      this.o.toast(why, "bad");
      return false;
    }
    const r = this.o.rig;
    if (!this.saved) this.saved = { pitch: r.pitch, dist: r.dist, follow: r.autoFollow };
    this.look = s.interior ? s.interior.yaw : s.player.yaw;
    this.bodyYaw = s.player.yaw;
    r.autoFollow = false;
    this.setLens(this.lens);
    this.lastShot = null;
    this.photo = null;
    this.sfShot.style.display = "none";
    return true;
  }

  leave(): void {
    const s = this.o.getState();
    const r = this.o.rig;
    r.yaw = s.interior ? s.interior.yaw : s.player.yaw;
    this.leaveBack();
    if (this.saved) {
      r.pitch = this.saved.pitch;
      r.dist = this.saved.dist;
      r.autoFollow = this.saved.follow;
    }
    this.saved = null;
    this.moveYaw = null;
    const c = this.o.controls;
    c.arrowLook = false;
    c.enabled = false;
    c.unlock();
    this.wantShot = false;
  }

  private setLens(lens: "front" | "back"): void {
    const r = this.o.rig;
    if (lens === "front") this.leaveBack();
    this.lens = lens;
    this.lensOff = lens === "front" ? Math.PI : 0;
    r.yaw = this.look + this.lensOff;
    if (lens === "front") {
      r.pitch = 0.08;
      r.dist = 2.6;
    } else r.pitch = 0;
    this.sfLens.textContent = lens === "front" ? "front camera" : "back camera";
    this.sf.dataset.lens = lens;
  }

  private leaveBack(): void {
    if (this.lens !== "back") return;
    const r = this.o.rig;
    r.aim = r.scope = 0;
    r.side = this.sideWas;
  }

  private driveCamera(dt: number): void {
    const s = this.o.getState();
    const r = this.o.rig;
    const c = this.o.controls;
    this.look = r.yaw - this.lensOff + turnWithBody(s.player.mode, !!s.interior, this.bodyYaw, s.player.yaw);
    this.bodyYaw = s.player.yaw;
    c.arrowLook = true;
    if (!this.o.wheels().isOpen) c.enabled = true;
    if (c.enabled) {
      this.look += ((c.held("ArrowLeft") ? 1 : 0) - (c.held("ArrowRight") ? 1 : 0)) * 1.9 * dt;
      const tilt = ((c.held("ArrowUp") ? 1 : 0) - (c.held("ArrowDown") ? 1 : 0)) * 0.9 * dt;
      r.pitch += this.lens === "back" ? -tilt : tilt;
    }
    r.pitch = Math.max(this.lens === "back" ? -0.7 : -0.2, Math.min(this.lens === "back" ? 1.2 : 0.9, r.pitch));
    r.yaw = this.look + this.lensOff;
    r.selfie = this.lens === "front";
    if (this.lens === "back") {
      r.aim = 1;
      r.scope = 1;
      r.scopeMag = this.zoomK;
      r.aimFov = 1;
      if (r.side !== 0) (this.sideWas = r.side), (r.side = 0);
    }
    this.moveYaw = this.look;
    if (!s.interior && s.player.mode === "walk") {
      const p = s.player;
      p.yaw += Math.atan2(Math.sin(this.look - p.yaw), Math.cos(this.look - p.yaw)) * (1 - Math.exp(-dt / 0.1));
    }
  }

  key(code: string): boolean {
    const m = /^(Digit|Numpad)([1-9])$/.exec(code);
    if (m) {
      const e = EMOTES[Number(m[2]) - 1];
      if (e) this.o.wheels().start(e.id);
      return true;
    }
    if (code === "KeyY" || code === "Tab") return false;
    if (code === "KeyV") this.act("lens");
    else if (code === "KeyZ") this.act("zoom");
    else if (code === "KeyF") this.act("filter");
    else if (code === "KeyG") this.act("feed");
    else if (code === "Space" || code === "Enter" || code === "NumpadEnter" || code === "KeyP") this.act("snap");
    return true;
  }

  private act(a: string): void {
    if (a === "back") this.host.show(this.o.net.client.isOnline ? "feed" : "home");
    else if (a === "lens") this.setLens(this.lens === "front" ? "back" : "front");
    else if (a === "zoom") {
      if (this.lens === "back") this.setZoom(ZOOM_STEPS.find((z) => z > this.zoomK + 0.05) ?? 1);
    } else if (a === "filter") {
      this.filter = (this.filter + 1) % FILTERS.length;
      this.sfFilter.textContent = FILTERS[this.filter].name;
    } else if (a === "snap") {
      if (this.lens === "front" && !this.o.getState().interior && this.o.rig.overHead)
        return this.o.toast("Too close to the wall for a selfie. Take a step out.", "bad");
      this.wantShot = !this.feed.sheetOpen;
      this.o.controls.cancelJump();
    } else if (a === "feed") this.host.show("feed");
  }

  private zoom(dir: number): void {
    if (!this.host.showing("selfie") || this.feed.sheetOpen) return;
    if (this.lens === "back") this.setZoom(Math.max(1, Math.min(4, this.zoomK * (1 - dir * 0.12))));
  }

  private setZoom(k: number): void {
    this.zoomK = k;
    this.sf.querySelector(".zm")!.textContent = `${k < 1.05 ? 1 : +k.toFixed(1)}×`;
  }

  afterRender(gl: HTMLCanvasElement): void {
    if (this.sceneCap !== null) {
      const cap = this.sceneCap;
      this.sceneCap = null;
      if (this.feed.prompts && this.o.net.client.isOnline) {
        const F = FILTERS[0];
        const s = this.o.getState();
        const shown = this.feed.offer(
          feedJpeg(gl, F.css, F.tint),
          {
            nick: this.o.net.id.nick,
            col: this.o.net.id.look[0],
            filter: F.name,
            place: placeOf(this.o.world, this.o.getState()),
            gtime: `Day ${day(s)} · ${clockString(s)}`,
          },
          null,
          [],
          cap,
          this.host.showing("selfie"),
        );
        if (shown) this.revealSheet();
      }
    }
    if (!this.wantShot || !this.host.showing("selfie")) return;
    this.wantShot = false;
    const shot = `photo ${++this.shots}`;
    this.lastShot = shot;
    this.photo = null;
    this.postcard(gl).toBlob((photo) => {
      if (photo) this.developed(shot, photo);
    }, "image/png");
    this.flash.style.transition = "none";
    this.flash.style.opacity = "0.85";
    requestAnimationFrame(() => {
      this.flash.style.transition = "opacity .45s";
      this.flash.style.opacity = "0";
    });
    const F = FILTERS[this.filter];
    const jpeg = this.feed.prompts && this.o.net.client.isOnline ? feedJpeg(gl, F.css, F.tint) : null;
    this.lastFeedShot = jpeg;
    if (jpeg) {
      const s = this.o.getState();
      let subject: string | null = null;
      try {
        subject = this.inFrame?.() ?? null;
      } catch {
        subject = null;
      }
      this.feed.offer(
        jpeg,
        {
          nick: this.o.net.id.nick,
          col: this.o.net.id.look[0],
          filter: F.name,
          place: placeOf(this.o.world, this.o.getState()),
          gtime: `Day ${day(s)} · ${clockString(s)}`,
        },
        subject,
        this.momentsInFrame?.() ?? [],
      );
    }
    const worth = this.aboutShot?.(gl);
    const about = worth && IOS ? `${worth} ${KEEP_IOS}.` : worth;
    // the post sheet covers the message line, so what the picture is worth waits until it closes
    if (about && this.feed.sheetOpen) this.shotLine = about;
    else {
      const keep = IOS ? KEEP_IOS : "Saved as a postcard";
      this.o.toast(`📸 ${about ?? `${keep}. 47 photos of a snowman and now this.`}`, "good");
    }
  }

  private developed(shot: string, photo: Blob): void {
    const newest = this.lastShot === shot;
    if (IOS && !newest) return;
    const url = URL.createObjectURL(photo);
    if (newest) {
      URL.revokeObjectURL(this.sfShot.src);
      this.photo = photo;
      this.sfShot.src = url;
      this.sfShot.style.display = "block";
    } else setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_MS);
    if (!IOS) downloadPhoto(url);
  }

  steer(inp: SimInput): void {
    if (this.host.showing("selfie") && this.moveYaw !== null && !this.o.getState().interior) inp.aim = true;
  }

  /** Shows the offered post sheet over the game: it lives in the camera overlay, which may be closed. */
  revealSheet(): void {
    if (this.host.showing("selfie")) return;
    this.sf.classList.add("show", "sheetonly");
    this.o.controls.unlock();
  }

  sceneShot(cap: string): void {
    this.sceneCap = cap;
  }

  private postcard(gl: HTMLCanvasElement): HTMLCanvasElement {
    const s = this.o.getState();
    return drawPostcard(gl, FILTERS[this.filter], s, this.o.net.id.nick, placeOf(this.o.world, s));
  }
}
