/**
 * Watching Levi through its slope webcams instead of playing: from the title screen, the picture switches to one
 * fixed camera after another while the village goes on living (NPCs walk, ski and drive) and the players online
 * pass through it. The page joins the room as a watcher (Net.watch), so it sees everyone and nobody sees it.
 *
 * Nothing here plays: the title's sim state stays paused. Only its player position moves to the camera, because
 * the NPCs fill the world around the player, and the avatar is hidden while it stands there.
 */
import { markerCtx } from "../ui/markers";
import type * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim";
import { tempC } from "../sim/pee";
import { TIME_SCALE } from "../sim/state";
import type { Net } from "../net";
import type { WorldClock } from "../net/worldClock";
import type { Avatar } from "../player/avatar";
import type { CameraRig } from "../player/cameraRig";
import { prefs } from "../ui/prefs";
import { TOUCH } from "../ui/device";
import { keyIndex, slotKey } from "../ui/wheelKeys";
import { insideView, panAngle, type Webcam } from "./cams";
import type { InteriorLayout } from "../interiors/layout";
import { camFromPath, camPath } from "./names";
import "./webcams.css";

/** seconds on one camera before Auto moves on */
export const AUTO_SECONDS = 20;
/** a player this close to what a camera looks at (m) counts as on that camera */
const NEAR_M = 260;

export interface WebcamDeps {
  cams: readonly Webcam[];
  camera: THREE.PerspectiveCamera;
  parent: HTMLElement;
  net: Net;
  worldClock: WorldClock;
  avatar: Avatar;
  rig: CameraRig;
  heightAt: (x: number, z: number) => number;
  /** the rooms of the cameras inside a venue: their layout, and the hook that places the camera once the room's own camera has */
  interiors: { layout: (id: string) => InteriorLayout | null; watchCam: ((camera: THREE.PerspectiveCamera) => void) | null };
  state: () => SimState;
  /** the sim's command queue: nothing the NPCs do to the hidden player may wait in it for the next trip */
  commands: Command[];
  /** hide / bring back the title screen */
  leaveTitle: () => void;
  backToTitle: () => void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const two = (n: number) => String(n).padStart(2, "0");
/** the number key that picks camera i: 1–9, then 0 for the tenth */
/** the keys past ten cameras: letters the webcams use for nothing else */
const CAM_LETTERS = "BDFGH";
export const camKey = (i: number): string => slotKey(i, CAM_LETTERS);

const IDLE_SECONDS = 4;
const INPUTS = ["pointermove", "pointerdown", "touchstart", "wheel", "keydown"];

export class Webcams {
  active = false;
  index = 0;
  auto = true;
  /** seconds on the current camera */
  private onCam = 0;
  private clock = 0;
  private uiT = 0;
  private saved: { x: number; y: number; z: number; yaw: number; rigYaw: number } | null = null;
  private readonly root: HTMLDivElement;
  private readonly place: HTMLElement;
  private readonly stamp: HTMLElement;
  private readonly name: HTMLElement;
  private readonly who: HTMLElement;
  private readonly list: HTMLElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly chatBtn: HTMLButtonElement;
  private readonly counts: number[];
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
  /** seconds without input before the controls, chat and speech bubbles step aside */
  private quiet = 0;
  private readonly onInput = () => this.wake();
  /** the last link copied (tests read it: the clipboard is not readable there) */
  shared = "";
  private shareT = 0;

  constructor(readonly d: WebcamDeps) {
    this.counts = d.cams.map(() => 0);
    const r = document.createElement("div");
    r.className = "webcam";
    r.setAttribute("role", "dialog");
    r.setAttribute("aria-label", "Slope webcams");
    r.innerHTML = `
      <div class="wc-osd" aria-live="polite"><div class="wc-place"></div><div class="wc-stamp"></div></div>
      <div class="wc-live"><i></i>Live</div>
      <div class="wc-list" role="menu">${d.cams
        .map(
          (c, i) =>
            `${i === 0 || d.cams[i - 1].group !== c.group ? `<h3>${c.group === "village" ? "In the village" : "On the fell"}</h3>` : ""}<button role="menuitem" data-cam="${i}">${camKey(i) ? `<kbd>${camKey(i)}</kbd>` : "<kbd></kbd>"}<span><b>${esc(c.name)}</b><small>${esc(c.what)}</small></span><i class="wc-eyes"></i><em></em></button>`,
        )
        .join("")}</div>
      <div class="wc-bar">
        <button class="wc-step" data-w="prev" aria-label="Previous camera"><kbd>←</kbd></button>
        <div class="wc-name"><b></b><small></small></div>
        <button class="wc-step" data-w="next" aria-label="Next camera"><kbd>→</kbd></button>
        <button data-w="list" aria-expanded="false">Cameras <kbd>C</kbd></button>
        <button data-w="auto" aria-pressed="true" title="Switch to the next camera by itself every 20 seconds">Auto: <b class="wc-state">on</b> <kbd>A</kbd></button>
        <button data-w="chat">Chat <kbd>Enter</kbd></button>
        <button data-w="share">Share link <kbd>L</kbd></button>
        <button data-w="back">Back <kbd>Esc</kbd></button>
      </div>`;
    d.parent.append(r);
    this.root = r;
    this.place = r.querySelector(".wc-place")!;
    this.stamp = r.querySelector(".wc-stamp")!;
    this.name = r.querySelector(".wc-name b")!;
    this.who = r.querySelector(".wc-name small")!;
    this.list = r.querySelector(".wc-list")!;
    this.autoBtn = r.querySelector("[data-w=auto]")!;
    this.chatBtn = r.querySelector("[data-w=chat]")!;
    r.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      if (b.dataset.cam) return this.choose(Number(b.dataset.cam));
      const w = b.dataset.w;
      if (w === "prev") this.choose(this.index - 1);
      else if (w === "next") this.choose(this.index + 1);
      else if (w === "list") this.toggleList();
      else if (w === "auto") this.setAuto(!this.auto);
      else if (w === "chat") this.d.net.openChat();
      else if (w === "share") void this.share();
      else if (w === "back") this.close();
    });
    // the page's own keys and the game's must not see clicks and keys meant for this screen
    for (const t of ["pointerdown", "mousedown", "touchstart", "wheel"]) r.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  }

  /** `held`: start on that camera with Auto off (a camera's link) */
  open(at = 0, held = false): void {
    if (this.active || !this.d.cams.length) return;
    const p = this.d.state().player;
    this.saved = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, rigYaw: this.d.rig.yaw };
    this.active = true;
    this.d.leaveTitle();
    this.d.net.watch(true);
    this.root.classList.add("show");
    addEventListener("keydown", this.onKey, true);
    for (const t of INPUTS) addEventListener(t, this.onInput, true);
    markerCtx.tv = true;
    this.wake();
    this.setAuto(!held);
    this.pick(at);
  }

  close(): void {
    if (!this.active) return;
    this.active = false;
    removeEventListener("keydown", this.onKey, true);
    for (const t of INPUTS) removeEventListener(t, this.onInput, true);
    markerCtx.tv = false;
    document.documentElement.classList.remove("wc-idle");
    this.d.commands.length = 0; // a hit from this very frame's NPCs, after tick() emptied the queue
    this.toggleList(false);
    this.root.classList.remove("show");
    this.d.net.watch(false);
    const s = this.saved;
    if (s) {
      const p = this.d.state().player;
      p.x = s.x;
      p.y = s.y;
      p.z = s.z;
      p.yaw = s.yaw;
      this.d.rig.yaw = s.rigYaw;
    }
    this.leaveRoom();
    this.saved = null;
    this.d.camera.fov = prefs.fov;
    this.d.camera.updateProjectionMatrix();
    this.d.rig.snap();
    this.d.avatar.root.visible = true;
    if (camFromPath(location.pathname)) history.replaceState(null, "", `/${location.search}${location.hash}`);
    this.d.backToTitle();
  }

  pick(i: number): void {
    const n = this.d.cams.length;
    this.index = ((i % n) + n) % n;
    this.onCam = 0;
    this.uiT = 1;
    const c = this.d.cams[this.index];
    // the NPCs fill the world around the player: stand the (hidden) player under the camera
    const st = this.d.state();
    const p = st.player;
    const lay = c.inside ? this.d.interiors.layout(c.inside) : null;
    const view = lay ? insideView(lay) : null;
    if (c.inside && lay && view) {
      // inside: the hidden player stands at the room's door, where nothing there can reach them, and the room's own
      // camera is replaced by the webcam's after it has been placed
      this.view = view;
      this.d.interiors.watchCam = (cam) => this.aimInside(cam);
      st.interior = { id: c.inside, x: lay.spawn.x, y: 0, z: lay.spawn.z, yaw: lay.spawn.yaw, seat: -1 };
    } else {
      this.leaveRoom();
      p.x = c.eye[0];
      p.z = c.eye[2];
      p.y = this.d.heightAt(p.x, p.z);
      p.yaw = Math.atan2(-(c.at[0] - c.eye[0]), -(c.at[2] - c.eye[2]));
      this.d.rig.yaw = p.yaw;
      this.d.rig.snap();
    }
    this.place.textContent = `Levi, ${c.name}`;
    this.name.textContent = c.name;
    this.list.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-current", String(k === this.index)));
    // the address names the camera, so copying it from the address bar shares this camera too
    history.replaceState(null, "", `${camPath(c.id)}${location.search}${location.hash}`);
    this.d.net.sendCam(c.id);
  }

  /** this camera's link: the phone's share sheet, or the clipboard (the button says it was copied) */
  async share(): Promise<void> {
    const c = this.d.cams[this.index];
    const url = `${location.origin}${camPath(c.id)}`;
    const btn = this.root.querySelector<HTMLButtonElement>("[data-w=share]")!;
    try {
      if (TOUCH && navigator.share) return void (await navigator.share({ title: `Levi webcam: ${c.name}`, url }));
      await navigator.clipboard.writeText(url);
      this.shared = url;
      btn.firstChild!.textContent = "Link copied ";
      clearTimeout(this.shareT);
      this.shareT = window.setTimeout(() => (btn.firstChild!.textContent = "Share link "), 2500);
    } catch (e) {
      // the share sheet was closed: nothing to say
      if ((e as Error)?.name === "AbortError") return;
      // no clipboard (an insecure page, a refused permission): the address bar holds the same link
      btn.firstChild!.textContent = "Copy the address ";
      clearTimeout(this.shareT);
      this.shareT = window.setTimeout(() => (btn.firstChild!.textContent = "Share link "), 4000);
    }
  }

  /** a camera the viewer picked: it stays until they pick another or turn Auto back on */
  choose(i: number): void {
    this.setAuto(false);
    this.pick(i);
    this.toggleList(false);
  }

  setAuto(on: boolean): void {
    this.auto = on;
    this.onCam = 0;
    this.autoBtn.setAttribute("aria-pressed", String(on));
    this.autoBtn.querySelector(".wc-state")!.textContent = on ? "on" : "off";
  }

  /** any input brings the controls and chat back */
  private wake(): void {
    this.quiet = 0;
    document.documentElement.classList.remove("wc-idle");
  }

  toggleList(on = !this.root.classList.contains("listing")): void {
    this.root.classList.toggle("listing", on);
    this.root.querySelector("[data-w=list]")!.setAttribute("aria-expanded", String(on));
  }

  /** the next camera for Auto: the next one with players at it, or simply the next one when nobody is about */
  nextAuto(): number {
    const n = this.d.cams.length;
    for (let k = 1; k < n; k++) if (this.counts[(this.index + k) % n] > 0) return (this.index + k) % n;
    return this.index + 1;
  }

  /** "afterVehicles": the world clock runs (online it is the room's), and Auto moves on */
  tick(dt: number): void {
    if (!this.active) return;
    // a bear, a moose or a patrol may still "hit" the hidden player under the pole: the paused sim never applies
    // it, and the next trip must not start with it
    if (this.d.commands.length) this.d.commands.length = 0;
    const s = this.d.state();
    const net = this.d.net;
    if (net.client.isOnline) this.d.worldClock.sync(s, net.remotes.serverNow(), true);
    else s.time += dt * TIME_SCALE;
    this.clock += dt;
    this.onCam += dt;
    this.quiet += dt;
    const idle = this.quiet >= IDLE_SECONDS && !this.d.net.chat.isOpen && !this.root.classList.contains("listing");
    document.documentElement.classList.toggle("wc-idle", idle);
    if (this.auto && this.onCam >= AUTO_SECONDS && !this.root.classList.contains("listing")) this.pick(this.nextAuto());
    this.uiT += dt;
    if (this.uiT >= 0.5) {
      this.uiT = 0;
      this.countPlayers();
      this.paint(s);
    }
  }

  private view: { eye: [number, number, number]; at: [number, number, number] } | null = null;

  /** back to the village: the room's picture and the hidden player's place in it go */
  private leaveRoom(): void {
    this.view = null;
    this.d.interiors.watchCam = null;
    this.d.state().interior = null;
  }

  private aimInside(cam: THREE.PerspectiveCamera): void {
    const v = this.view;
    if (!this.active || !v) return;
    cam.position.set(v.eye[0], v.eye[1], v.eye[2]);
    cam.lookAt(v.at[0], v.at[1], v.at[2]);
    const fov = this.d.cams[this.index].fov;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  /** "player": the avatar stands under the camera and must not be seen there */
  hideAvatar(): void {
    if (this.active) this.d.avatar.root.visible = false;
  }

  /** "sky": after the follow camera has moved, put the picture back on the pole */
  aim(): void {
    if (!this.active || this.view) return;
    const c = this.d.cams[this.index];
    const cam = this.d.camera;
    cam.position.set(c.eye[0], c.eye[1], c.eye[2]);
    const a = panAngle(c, this.clock);
    const dx = c.at[0] - c.eye[0],
      dz = c.at[2] - c.eye[2];
    const cs = Math.cos(a),
      sn = Math.sin(a);
    cam.lookAt(c.eye[0] + dx * cs - dz * sn, c.at[1], c.eye[2] + dx * sn + dz * cs);
    if (cam.fov !== c.fov) {
      cam.fov = c.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  private countPlayers(): void {
    const cams = this.d.cams;
    for (let i = 0; i < cams.length; i++) this.counts[i] = 0;
    for (const r of this.d.net.remotes.map.values()) {
      const c = r.cur;
      if (!c || (c.mode === "inside" && !c.interior)) continue;
      if (c.interior) {
        for (let i = 0; i < cams.length; i++) if (cams[i].inside && c.interior === cams[i].inside) this.counts[i]++;
        continue;
      }
      for (let i = 0; i < cams.length; i++) if (!cams[i].inside && Math.hypot(c.x - cams[i].at[0], c.z - cams[i].at[2]) < NEAR_M) this.counts[i]++;
    }
  }

  private paint(s: SimState): void {
    const now = new Date();
    const m = Math.floor(s.time % 60);
    const t = tempC(s);
    this.stamp.textContent = `${two(now.getDate())}.${two(now.getMonth() + 1)}.${now.getFullYear()}  ${two(Math.floor(hourOfDay(s)))}:${two(m)}  ${t < 0 ? "−" : ""}${Math.abs(t)} °C`;
    const n = this.counts[this.index];
    const online = this.d.net.client.isOnline;
    this.chatBtn.hidden = !this.d.net.canChat;
    const v = this.d.net.viewers;
    const eyes = online ? (v[this.d.cams[this.index].id] ?? 1) : 0;
    const here = n ? `${n} ${n === 1 ? "player" : "players"} here now` : "No players here right now";
    this.who.textContent = !online ? this.d.cams[this.index].what : `${here}, ${eyes} watching`;
    this.list.querySelectorAll("em").forEach((e, i) => (e.textContent = online && this.counts[i] ? String(this.counts[i]) : ""));
    this.list.querySelectorAll(".wc-eyes").forEach((e, i) => {
      const k = online ? (v[this.d.cams[i].id] ?? 0) : 0;
      e.textContent = k ? `${k} watching` : "";
    });
  }

  private key(e: KeyboardEvent): void {
    // the chat input takes its own keys (Enter sends, Esc cancels)
    if (!this.active || this.d.net.chat.isOpen) return;
    const c = e.code;
    let used = true;
    if (c === "ArrowLeft") this.choose(this.index - 1);
    else if (c === "ArrowRight") this.choose(this.index + 1);
    else if (c === "KeyC" && !e.repeat) this.toggleList();
    else if (c === "KeyA" && !e.repeat) this.setAuto(!this.auto);
    else if ((c === "Enter" || c === "NumpadEnter" || c === "KeyT") && !e.repeat) this.d.net.openChat();
    else if (c === "KeyL" && !e.repeat) void this.share();
    else if (c === "Escape" || c === "Backspace") {
      if (this.root.classList.contains("listing")) this.toggleList(false);
      else this.close();
    } else {
      const k = e.repeat ? -1 : keyIndex(c, CAM_LETTERS);
      if (k >= 0 && k < this.d.cams.length) this.choose(k);
      else used = false;
    }
    // while watching, no key reaches the title or the game behind the picture
    e.stopPropagation();
    if (used) e.preventDefault();
  }
}
