/**
 * (spawnsel) Where a session starts: "Where you left off" (the save / your hotel, the default) or "Near players".
 *
 *   Title screen  two radios beside "Play online" (Net's title box, so the character screen keeps them). Remembered
 *                 in prefs (spawnNear / spawnWho). "Near players" is disabled while Play online is off.
 *   After join    the room roster is only known once the socket is welcomed (there is no pre-join roster), so the
 *                 choice is applied as a relocation behind the loading plate: we send no state (net.holdSend) until
 *                 placed, so nobody sees us appear at the hotel and jump. Nobody there = start where you left off
 *                 (one toast). One player = next to them. Several = a short list on the plate: Anyone (the biggest
 *                 group) + names; 1-9 / arrows + Enter / tap; Esc = where you left off.
 *   Placement     freeSpotNear (src/social/freeSpot.ts, shared with the meet-up beam): outdoors, not in a building, level
 *                 with them, 4-8 m away and in front of them if possible, not on a drivable road / path, a lake or
 *                 within 8 m of a piste centreline. Inside / on a lift / in a vehicle / riding: their building's door
 *                 or the nearest safe spot within 30 m of where they are. The other player gets nothing (no popup).
 *
 * Skipped with ?meet (the meeting-room door start) and for respawns (blackout, arrest…): begin() is only called by
 * startTrip. No do-not-disturb setting exists on the wire, so nobody is filtered out of the list.
 */
import type { Command, SimState } from "../sim";
import type { World, PisteData } from "../types";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";
import type { Controls } from "../player/controls";
import { prefs, setPrefs } from "../ui/prefs";
import { lakeAt } from "../sim/iceField";
import { freeSpotNear } from "./freeSpot";

/** a cluster for "Anyone": players within this of each other (m), as the arrival taxi counts them */
const CLUSTER = 60;
/** wait this long for the room (s), then start where you left off */
const JOIN_WAIT = 8;
/** after the welcome, give remote positions this long to arrive (s) */
const ROSTER_WAIT = 1.5;
/** the list waits this long for a pick (s), then takes the highlighted one */
const PICK_WAIT = 25;
const LIST_MAX = 8;

export interface SpawnNearOptions {
  world: World;
  net: Net;
  interiors: InteriorSystem;
  controls: Controls;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** placed: turn the camera to this yaw */
  onPlaced: (yaw: number) => void;
}

type Phase = "off" | "join" | "roster" | "pick" | "place";

export class SpawnNear {
  private phase: Phase = "off";
  private t = 0;
  private plate: HTMLDivElement | null = null;
  private keyH: ((e: KeyboardEvent) => void) | null = null;
  private sel = 0;
  private choices: { id: number; label: string }[] = [];
  private target: { x: number; z: number } | null = null;
  private arrive = 0;

  constructor(private o: SpawnNearOptions) {}

  /** Title screen: the two radios, in Net's title box (it moves with the character screen). */
  mountTitle(): void {
    const box = this.o.hudRoot.querySelector<HTMLElement>(".net-title");
    if (!box) return;
    const online = box.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const wrap = document.createElement("div");
    wrap.className = "spawnsel";
    wrap.style.cssText = "display:inline-flex;gap:12px;align-items:center;flex-wrap:wrap;margin-left:14px";
    const radio = (near: boolean, text: string) => {
      const lab = document.createElement("label");
      lab.style.cssText = "display:inline-flex;align-items:center;gap:6px;cursor:pointer";
      const r = document.createElement("input");
      r.type = "radio";
      r.name = "spawnsel";
      r.style.cssText = "width:13px;height:13px;margin:0";
      r.checked = prefs.spawnNear === near;
      r.addEventListener("change", () => r.checked && setPrefs({ spawnNear: near }));
      const t = document.createElement("span");
      t.textContent = text;
      lab.append(r, t);
      return { lab, r, t };
    };
    const left = radio(false, "Start where you left off");
    const near = radio(true, "Near players");
    wrap.append(left.lab, near.lab);
    box.append(wrap);
    const sync = () => {
      const off = !!online && !online.checked;
      near.r.disabled = off;
      near.lab.style.opacity = off ? "0.45" : "";
      near.lab.style.cursor = off ? "default" : "pointer";
      near.t.textContent = off ? "Near players (play online first)" : "Near players";
      near.lab.title = off ? "Needs Play online" : "Start next to someone in the room (you pick once you're in)";
      left.r.checked = off || !prefs.spawnNear;
      near.r.checked = !off && prefs.spawnNear;
    };
    online?.addEventListener("change", sync);
    sync();
  }

  /** startTrip, right after net.start(): hold the plate up and wait for the room. */
  begin(): void {
    if (this.phase !== "off") return;
    if (!prefs.spawnNear || !this.o.net.id.online) return;
    if (new URLSearchParams(location.search).has("meet")) return; // (meetroom) its own start wins
    this.phase = "join";
    this.t = 0;
    this.o.net.holdSend = true;
    this.o.controls.enabled = false;
    this.showPlate("Finding your crew…");
  }

  /** Every frame (before main.ts's arrival taxi check). */
  update(dt: number): void {
    if (this.phase === "off") return;
    const net = this.o.net;
    if (net.arrivePending) {
      this.arrive = net.arrivePending; // the arrival taxi is ours to replace; back if we fall through
      net.arrivePending = 0;
    }
    this.t += dt;
    if (this.phase === "join") {
      if (net.client.isOnline && net.selfId) {
        this.phase = "roster";
        this.t = 0;
      } else if (this.t > JOIN_WAIT) return this.finish("Couldn't reach the room: starting where you left off.", true);
      return;
    }
    if (this.phase === "roster") {
      const all = [...net.remotes.map.values()];
      const ready = all.filter((r) => r.cur);
      if (!all.length && this.t > 0.3) return this.finish("Nobody else here yet: starting where you left off.", true);
      if (all.length && (ready.length === all.length || this.t > ROSTER_WAIT)) {
        if (!ready.length) return this.finish("Couldn't find the others yet: starting where you left off.", true);
        if (ready.length === 1) return this.place(ready[0].id);
        this.showList(ready.map((r) => ({ id: r.id, label: r.nick })));
      }
      return;
    }
    if (this.phase === "pick" && this.t > PICK_WAIT) return this.confirm();
    if (this.phase === "place") {
      const p = this.o.getState().player;
      if (!this.target || Math.hypot(p.x - this.target.x, p.z - this.target.z) < 0.5 || this.t > 1) this.finish("", false);
    }
  }

  // ------------------------------------------------------------------ internals

  private showPlate(msg: string): void {
    const o = document.createElement("div");
    o.className = "overlay loading show spawnsel-plate";
    o.style.zIndex = "60";
    o.innerHTML = `<div class="msg"></div><div class="plane"></div><div class="spawnsel-list"></div>`;
    o.querySelector(".msg")!.textContent = msg;
    for (const ev of ["click", "mousedown", "pointerdown"]) o.addEventListener(ev, (e) => e.stopPropagation());
    this.o.hudRoot.append(o);
    this.plate = o;
  }

  private showList(ready: { id: number; label: string }[]): void {
    this.phase = "pick";
    this.t = 0;
    const list = [{ id: 0, label: "Anyone (biggest group)" }, ...ready.sort((a, b) => a.label.localeCompare(b.label)).slice(0, LIST_MAX)];
    this.choices = list;
    const prev = list.findIndex((c) => c.id && c.label === prefs.spawnWho);
    this.sel = prev > 0 ? prev : 0;
    const plate = this.plate!;
    plate.querySelector(".msg")!.textContent = "Start next to";
    plate.querySelector<HTMLElement>(".plane")!.style.display = "none";
    const box = plate.querySelector<HTMLElement>(".spawnsel-list")!;
    box.style.cssText = "display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-top:18px";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;max-width:84vw";
    list.forEach((c, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.textContent = `${i + 1} · ${c.label}`;
      b.onclick = () => {
        this.sel = i;
        this.confirm();
      };
      row.append(b);
    });
    const foot = document.createElement("div");
    foot.className = "spawnsel-foot";
    foot.style.cssText = "font:600 12px/1.2 var(--f-display);letter-spacing:0.08em;text-transform:uppercase;color:var(--muted)";
    foot.append("1–9 or arrows + Enter · Esc: where you left off ");
    const esc = document.createElement("button");
    esc.type = "button";
    esc.className = "btn mini";
    esc.textContent = "Where you left off";
    esc.onclick = () => this.finish("", true);
    foot.append(esc);
    box.append(row, foot);
    this.paintSel();
    this.o.controls.unlock(); // mouse / touch can reach the buttons
    this.keyH = (e) => {
      if (this.phase !== "pick") return;
      const n = Number(e.key);
      if (n >= 1 && n <= this.choices.length) {
        this.sel = n - 1;
        this.confirm();
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) this.sel = (this.sel + 1) % this.choices.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "Tab") this.sel = (this.sel + this.choices.length - 1) % this.choices.length;
      else if (e.key === "Enter" || e.key === " ") this.confirm();
      else if (e.key === "Escape") this.finish("", true);
      else return;
      e.preventDefault();
      e.stopPropagation();
      this.paintSel();
    };
    addEventListener("keydown", this.keyH, true);
  }

  private paintSel(): void {
    const bs = this.plate?.querySelectorAll<HTMLButtonElement>(".spawnsel-list .btn:not(.mini)");
    bs?.forEach((b, i) => b.classList.toggle("primary", i === this.sel));
  }

  private confirm(): void {
    if (this.phase !== "pick") return;
    const c = this.choices[this.sel] ?? this.choices[0];
    setPrefs({ spawnWho: c.id ? c.label : "" });
    this.place(c.id);
  }

  /** id 0 = anyone: the player in the biggest group. */
  private place(id: number): void {
    const net = this.o.net;
    const ready = [...net.remotes.map.values()].filter((r) => r.cur);
    let r = id ? ready.find((q) => q.id === id) : undefined;
    if (!r) {
      let bestN = -1;
      for (const a of ready) {
        const pa = this.groundOf(a.cur!);
        const n = ready.filter((b) => {
          const pb = this.groundOf(b.cur!);
          return Math.hypot(pa.x - pb.x, pa.z - pb.z) < CLUSTER;
        }).length;
        if (n > bestN) (bestN = n), (r = a);
      }
    }
    if (!r) return this.finish("They left: starting where you left off.", true);
    const sp = this.spotNear(r.cur!);
    if (!sp) return this.finish(`No safe spot near ${r.nick}: starting where you left off.`, true);
    this.target = { x: sp.x, z: sp.z };
    this.o.commands.push({ type: "teleport", x: sp.x, z: sp.z, yaw: sp.yaw });
    this.o.onPlaced(sp.yaw);
    this.phase = "place";
    this.t = 0;
  }

  /** Where a remote really is on the map: indoors = their building's door (+ the way out). */
  private groundOf(c: { x: number; z: number; interior: string; mode: string }): { x: number; z: number; out: [number, number] | null } {
    const dw = c.interior ? this.o.interiors.interiorWorld(c.interior)?.door : null;
    if (dw) {
      const ox = -Math.sin(dw.yaw),
        oz = -Math.cos(dw.yaw);
      return { x: dw.x + ox * 2.5, z: dw.z + oz * 2.5, out: [ox, oz] };
    }
    if (c.mode === "inside") {
      const v = this.o.world.venueNear(c.x, c.z, 30); // a venue menu (no walkable room): its door
      if (v) return { x: v.door[0], z: v.door[1], out: null };
    }
    return { x: c.x, z: c.z, out: null };
  }

  private spotNear(c: { x: number; z: number; yaw: number; interior: string; mode: string; veh: number }): { x: number; z: number; yaw: number } | null {
    const w = this.o.world;
    const g = this.groundOf(c);
    const moving = c.mode === "lift" || c.mode === "drive" || c.mode === "ride" || c.veh > 0;
    const skip = (x: number, z: number) => w.isOnRoad(x, z) || !!lakeAt(w.features, x, z) || nearCentreline(w.pisteAt(x, z), x, z);
    let sp: [number, number] | null = null;
    if (g.out) sp = freeSpotNear(w, g.x, g.z, [0, 1.5, 3, 4.5, 6, 8, 10, 13, 16, 20, 25, 30], skip, Math.atan2(-g.out[0], -g.out[1]));
    else {
      if (!moving) sp = freeSpotNear(w, g.x, g.z, [4, 5, 6, 7, 8], skip, c.yaw); // in front of them first
      sp ??= freeSpotNear(w, g.x, g.z, moving ? [4, 6, 8, 10, 13, 16, 20, 25, 30] : [10, 13, 16, 20, 25, 30], skip);
    }
    if (!sp) return null;
    const fx = g.out ? g.x - g.out[0] * 2.5 : g.x,
      fz = g.out ? g.z - g.out[1] * 2.5 : g.z; // face them / the door
    return { x: sp[0], z: sp[1], yaw: Math.atan2(-(fx - sp[0]), -(fz - sp[1])) };
  }

  /** Done: drop the plate, send our state again. back = start where you left off (the arrival taxi as before). */
  private finish(msg: string, back: boolean): void {
    this.phase = "off";
    this.target = null;
    if (this.keyH) removeEventListener("keydown", this.keyH, true);
    this.keyH = null;
    this.plate?.remove();
    this.plate = null;
    this.o.net.holdSend = false;
    this.o.controls.enabled = true;
    this.o.controls.lock();
    if (back && this.arrive) this.o.net.arrivePending = this.arrive;
    this.arrive = 0;
    if (msg) this.o.toast(msg, "info");
  }
}

/** Within 8 m of a centreline piste's line (area pistes have none). */
function nearCentreline(p: PisteData | null, x: number, z: number): boolean {
  if (!p || p.area) return false;
  const q = p.points;
  for (let i = 1; i < q.length; i++) {
    const ax = q[i - 1][0],
      az = q[i - 1][1],
      dx = q[i][0] - ax,
      dz = q[i][1] - az;
    const l2 = dx * dx + dz * dz;
    const k = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    if (Math.hypot(ax + dx * k - x, az + dz * k - z) < 8) return true;
  }
  return false;
}
