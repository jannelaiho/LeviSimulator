/**
 * (coat) Narikka glue: the client side of sim/coat.ts.
 *  - E at a coat check counter (interiors "coat" point): hand in / collect the jacket.
 *  - Jacket off: the avatar and the indoor figure wear the under-layer (src/npc/shirt.ts shirtLook), and the
 *    look on the wire carries SHIRT_BIT so other players see it too (net/identity.ts toLook).
 *  - Your jacket (and other jacketless players' in the same room) hangs on the coat rack, with a ticket.
 *  - HUD: a ticket line ("Narikka #47 · Hullu Poro") and a "Freezing" bar when you're out without it.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim/types";
import { jacketOff, COAT_FEE } from "../sim/coat";
import type { Look } from "../npc/rig";
import { FEAT } from "../npc/rig";
import { playerShirt, shirtLook, shirtSource, SHIRT_BIT } from "../npc/shirt";
import type { InteriorSystem } from "../interiors";
import type { Net } from "../net";
import type { WireLook } from "../net/protocol";
import { LOOK_MIN_MS } from "../net/protocol";

/** The local player's look as the indoor figure should draw it (main.ts InteriorSystem playerLook). */
export function coatLook(l: Look | undefined): Look | undefined {
  return l && playerShirt.on ? shirtLook(l) : l;
}

/** Outgoing wire look with the jacket-off bit (7-number looks get default extras so the bit fits). */
export function wireWithShirt(w: WireLook): WireLook {
  const x = w.slice() as WireLook;
  if (x.length < 12) x.push(0x4a3426, FEAT.HAIR | FEAT.POCKETS | FEAT.MITTEN | FEAT.SMILE | FEAT.LACES, 128, 111, x[0]);
  x[8] = ((x[8] ?? 0) | SHIRT_BIT) & 0xffffff;
  return x;
}

export interface CoatOptions {
  interiors: InteriorSystem;
  net: Net;
  hudRoot: HTMLElement;
  getState(): SimState;
  push(c: Command): void;
  avatarLook(): Look | undefined;
}

interface Hung {
  key: string;
  g: THREE.Group;
}

export class CoatGlue {
  private wasOff = false;
  private sentAt = 0;
  private resend = 0;
  private line: HTMLDivElement;
  private chillBar: HTMLDivElement;
  private chillFill: HTMLDivElement;
  private chillLabel: HTMLDivElement;
  private rack = new THREE.Group();
  private hung = new Map<string, Hung>();
  private room: string | null = null;

  constructor(private o: CoatOptions) {
    this.rack.name = "coat-rack-jackets";
    o.interiors.scene.add(this.rack);
    o.net.lookWire = (w) => (jacketOff(o.getState()) ? wireWithShirt(w) : w);
    o.interiors.coatHook = {
      label: (s) => {
        const c = s.coat;
        if (!c?.at) return `Hand in your jacket (narikka €${COAT_FEE})`;
        if (c.at === s.interior?.id) return `Collect jacket (ticket #${c.ticket})`;
        return `Narikka (your jacket is at ${c.name})`;
      },
      use: (s) => o.push({ type: "coat", cmd: s.coat?.at === s.interior?.id ? "collect" : "check" }),
    };
    // HUD: inside the top-left panel (under the clock / intoxication bar)
    const tl = (o.hudRoot.querySelector(".hud-tl") as HTMLElement | null) ?? o.hudRoot;
    this.line = document.createElement("div");
    this.line.className = "hud-coat";
    this.line.style.cssText = "font-size:12px;opacity:.9;margin-top:4px;display:none;white-space:nowrap";
    tl.append(this.line);
    this.chillBar = document.createElement("div");
    this.chillBar.className = "bar hud-chill";
    this.chillLabel = document.createElement("div");
    const tr = document.createElement("div");
    tr.className = "track";
    this.chillFill = document.createElement("div");
    this.chillFill.className = "fill";
    this.chillFill.style.background = "linear-gradient(90deg,#9fd8ff,#e8f6ff)";
    tr.append(this.chillFill);
    this.chillBar.append(this.chillLabel, tr);
    this.chillBar.style.display = "none";
    tl.append(this.chillBar);
  }

  update(_dt: number): void {
    const s = this.o.getState();
    const off = jacketOff(s);
    playerShirt.on = off;
    // live outfit for the others (the server drops "o" faster than LOOK_MIN_MS: resend once it's allowed)
    const now = performance.now();
    if (off !== this.wasOff) {
      this.wasOff = off;
      if (now - this.sentAt > LOOK_MIN_MS + 100) this.send(now);
      else this.resend = this.sentAt + LOOK_MIN_MS + 150;
    }
    if (this.resend && now >= this.resend) this.send(now);
    this.hud(s);
    this.racks(s);
  }

  private send(now: number): void {
    this.sentAt = now;
    this.resend = 0;
    this.o.net.sendLook();
  }

  private hud(s: SimState): void {
    const c = s.coat;
    if (c?.at) {
      const txt = `🧥 Narikka #${c.ticket} · ${c.name}`;
      if (this.line.textContent !== txt) this.line.textContent = txt;
      this.line.style.display = "";
    } else if (this.line.style.display !== "none") this.line.style.display = "none";
    const chill = c?.chill ?? 0;
    if (chill > 1) {
      this.chillBar.style.display = "";
      this.chillFill.style.width = `${Math.round(chill)}%`;
      const t = `Freezing ${Math.round(chill)}${chill >= 95 ? " · popsicle" : chill >= 45 ? " · get your jacket" : ""}`;
      if (this.chillLabel.textContent !== t) this.chillLabel.textContent = t;
    } else if (this.chillBar.style.display !== "none") this.chillBar.style.display = "none";
  }

  // ------------------------------------------------------------------ jackets on the rack
  private racks(s: SimState): void {
    const id = s.interior?.id ?? null;
    if (id !== this.room) {
      this.room = id;
      this.clear();
    }
    if (!id) return;
    const lay = this.o.interiors.layout(id);
    const pt = lay?.points.find((p) => p.kind === "coat");
    if (!lay || !pt) return;
    const want = new Map<string, { look: Look; ticket: number }>();
    const c = s.coat;
    const mine = this.o.avatarLook();
    if (c?.at === id && mine) want.set("me", { look: mine, ticket: c.ticket });
    // other players here without their jackets (we don't know where theirs hang: this narikka is a good guess)
    for (const r of this.o.net.remotes.map.values()) {
      if (r.cur?.interior !== id) continue;
      const src = shirtSource(r.look);
      if (src) want.set(`r${r.id}:${src.jacket.getHexString()}`, { look: src, ticket: 100 + ((r.id * 37) % 200) });
    }
    for (const [k, h] of this.hung) {
      if (want.has(k)) continue;
      h.g.removeFromParent();
      disposeGroup(h.g);
      this.hung.delete(k);
    }
    // rack frame: the jackets hang behind the counter, in a row along the wall, facing the customer
    const rack = lay.props.find((p) => p.t === "coatRack" && Math.hypot(p.x - pt.x, p.z - pt.z) < 4);
    const bx = rack ? rack.x : pt.x - 1.2,
      bz = rack ? rack.z : pt.z;
    // facing: from the rack toward the coat point (the customer)
    const fx = pt.x - bx,
      fz = pt.z - bz;
    const yaw = Math.atan2(fx, fz);
    const ax = Math.cos(yaw),
      az = -Math.sin(yaw); // along the wall
    const depth = 0.24; // just in front of the rack's own coats
    // hang them on the side of the rack away from the attendant (who'd otherwise stand in front of them)
    const att = lay.spots.find((q) => q.role === "coat check" && Math.hypot(q.x - bx, q.z - bz) < 3);
    const side = att && (att.x - bx) * ax + (att.z - bz) * az > 0 ? -1 : 1;
    let i = 0;
    for (const [k, v] of want) {
      let h = this.hung.get(k);
      if (!h) {
        h = { key: k, g: hangingJacket(v.look, v.ticket) };
        this.hung.set(k, h);
        this.rack.add(h.g);
      }
      const off = side * (0.7 + i * 0.34);
      h.g.position.set(bx + Math.sin(yaw) * depth + ax * off, 0, bz + Math.cos(yaw) * depth + az * off);
      h.g.rotation.y = yaw;
      i++;
    }
  }

  private clear(): void {
    for (const h of this.hung.values()) {
      h.g.removeFromParent();
      disposeGroup(h.g);
    }
    this.hung.clear();
  }
}

function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) {
      (mat as THREE.MeshStandardMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

/** A puffer jacket on a wooden hanger (front = +z of the group), hat stuffed in the sleeve, ticket on the hook. */
export function hangingJacket(look: Look, ticket: number): THREE.Group {
  const g = new THREE.Group();
  g.name = "hung-jacket";
  // a touch of emissive: clubs are dark and the jacket should read from the counter
  const mat = (c: THREE.ColorRepresentation, r = 0.85) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0, emissive: new THREE.Color(c).multiplyScalar(0.22) });
  const jm = mat(look.jacket);
  const acc = (look.feat ?? 0) & FEAT.TWO_TONE && look.accent ? mat(look.accent) : jm;
  const top = 1.6;
  // hook + hanger
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 5, 10, Math.PI * 1.4), mat("#9a9a9a", 0.4));
  hook.position.set(0, top + 0.03, 0);
  hook.rotation.z = Math.PI * 0.8;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.025, 0.03), mat("#8a5a32", 0.6));
  bar.position.set(0, top - 0.02, 0);
  // body: a quilted puffer (stacked, slightly bulging baffles) with a yoke
  const body = new THREE.Group();
  const n = 5;
  for (let k = 0; k < n; k++) {
    const y = top - 0.12 - k * 0.12;
    const w = 0.46 - k * 0.005;
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, w - 0.15, 3, 10), k === 0 ? acc : jm);
    seg.rotation.z = Math.PI / 2;
    seg.scale.set(0.85, 1, 1);
    seg.position.set(0, y, 0);
    body.add(seg);
  }
  // shoulders slope from the hanger
  for (const sx of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), acc);
    sh.position.set(sx * 0.19, top - 0.08, 0);
    sh.scale.set(1, 0.8, 0.9);
    body.add(sh);
    // sleeve hanging down along the side
    const sl = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.42, 3, 8), acc);
    sl.position.set(sx * 0.255, top - 0.36, 0.01);
    sl.rotation.z = sx * 0.08;
    body.add(sl);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), mat("#1a1a1a", 0.9));
    cuff.position.set(sx * 0.272, top - 0.62, 0.01);
    body.add(cuff);
  }
  // hat in the sleeve (hattu hihaan): a bit of beanie poking out of the right cuff
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mat(look.hatType === 1 ? "#d8d8d8" : look.hat, 0.95));
  hat.position.set(0.272, top - 0.67, 0.01);
  hat.scale.set(1, 0.9, 1);
  body.add(hat);
  // collar, zip, hem
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.07, 12, 1, true), acc);
  collar.position.set(0, top - 0.035, 0);
  (collar.material as THREE.Material).side = THREE.DoubleSide;
  const zip = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.6, 0.01), mat("#222", 0.5));
  zip.position.set(0, top - 0.37, 0.07);
  const hem = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.13), mat("#1d1d1f", 0.9));
  hem.position.set(0, top - 0.68, 0);
  // the paper ticket on the hook
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.06), new THREE.MeshBasicMaterial({ map: ticketTex(ticket), side: THREE.DoubleSide }));
  tag.position.set(0.05, top - 0.05, 0.075);
  tag.rotation.z = -0.25;
  g.add(hook, bar, body, collar, zip, hem, tag);
  return g;
}

function ticketTex(n: number): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 96;
  cv.height = 64;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#f3e7b8";
  c.fillRect(0, 0, 96, 64);
  c.fillStyle = "#a02020";
  c.font = "bold 34px system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(n), 48, 34);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
