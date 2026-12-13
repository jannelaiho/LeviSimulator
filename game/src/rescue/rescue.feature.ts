/**
 * Injured skier (a seeded "injured" happening, events/schedule.ts): somebody lies on the Front Slope. Every client shows
 * the same skier at the same time; what a player does with them (call ski patrol, or tow them down on a sled to the
 * base) is local, like the lost wallet, and is remembered per skier so it is not paid twice.
 * Debug: window.__levi.rescue (force(x, z) lays a skier there, state, claimed).
 */
import { doneEncounters } from "../events/done";
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { addHelp } from "../legend/state";
import { CALL_LINE, DROP_LINE, LOAD_LINE, PATROL_FEE, PATROL_LINE, TOW_FEE, TOW_LINE, canReach, delivered, trail, type Casualty, PATROL_WAIT_S } from "./rules";

declare module "../features/context" {
  interface Handles {
    rescue: Rescue;
  }
}

const CLAIMED_KEY = "levi.rescue.claimed";
const LIE_Y = 0.16;

const mats = {
  jacket: new THREE.MeshLambertMaterial({ color: "#c8372d" }),
  pants: new THREE.MeshLambertMaterial({ color: "#26303a" }),
  skin: new THREE.MeshLambertMaterial({ color: "#d9a384" }),
  helmet: new THREE.MeshLambertMaterial({ color: "#e8c53a" }),
  ski: new THREE.MeshLambertMaterial({ color: "#2f6f8f" }),
};

/** a skier lying face-up, head toward -z of the group, with a pair of skis crossed upright by the feet as the patrol marks a casualty */
function buildSkier(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    g.add(o);
    return o;
  };
  add(new THREE.BoxGeometry(0.5, 0.22, 0.62), mats.jacket, 0, 0.11, -0.3);
  add(new THREE.BoxGeometry(0.4, 0.2, 0.8), mats.pants, 0, 0.1, 0.4);
  add(new THREE.SphereGeometry(0.15, 10, 8), mats.skin, 0, 0.14, -0.78);
  const hel = add(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mats.helmet, 0, 0.18, -0.8);
  hel.rotation.x = -0.25;
  const ski = new THREE.BoxGeometry(0.1, 0.9, 0.02);
  for (const s of [-1, 1]) {
    const o = add(ski, mats.ski, s * 0.07, 0.55, 1.15);
    o.rotation.z = s * 0.38;
    o.rotation.x = 0.1;
  }
  return g;
}

export class Rescue {
  readonly group = buildSkier();
  /** the skier now on the slope, or null */
  cas: Casualty | null = null;
  id = "";
  /** a skier laid by force() stays whatever the day brings */
  private forced = false;
  private claimed = ((): string => {
    try {
      return localStorage.getItem(CLAIMED_KEY) ?? "";
    } catch {
      return "";
    }
  })();

  constructor(
    private o: {
      heightAt: (x: number, z: number) => number;
      base: () => { x: number; z: number };
      pay: (eur: number, text: string) => void;
      addStanding: () => boolean;
    },
  ) {
    this.group.visible = false;
  }

  /** the happening's skier appears while it runs; a skier already being helped stays until done */
  sync(h: { id: string; x: number; z: number } | null): void {
    if (this.forced || (this.cas && this.cas.phase !== "down")) return;
    if (!h || h.id === this.claimed) {
      this.cas = null;
      this.id = "";
      this.group.visible = false;
      return;
    }
    if (this.id !== h.id) {
      this.id = h.id;
      this.cas = { x: h.x, z: h.z, yaw: 0, phase: "down", wait: 0 };
      this.group.rotation.y = 0;
    }
  }

  update(dt: number, px: number, pz: number, vx: number, vz: number, sledding: boolean): { line: string } | null {
    const c = this.cas;
    if (!c) return null;
    let out: { line: string } | null = null;
    if (c.phase === "patrol") {
      c.wait -= dt;
      if (c.wait <= 0) {
        this.finish(c);
        this.o.pay(PATROL_FEE, PATROL_LINE(PATROL_FEE));
      }
    } else if (c.phase === "loaded") {
      if (!sledding) {
        c.phase = "down";
        out = { line: DROP_LINE };
      } else {
        trail(c, px, pz, vx, vz, dt);
        const b = this.o.base();
        if (delivered(c, b.x, b.z)) {
          this.finish(c);
          this.o.pay(TOW_FEE, TOW_LINE(TOW_FEE, this.o.addStanding()));
        }
      }
    }
    const live = this.cas;
    this.group.visible = !!live;
    if (live) {
      const g = this.o.heightAt(live.x, live.z);
      this.group.position.set(live.x, (Number.isFinite(g) ? g : 0) + LIE_Y, live.z);
      this.group.rotation.y = live.phase === "loaded" ? live.yaw : this.group.rotation.y;
    }
    return out;
  }

  private finish(c: Casualty): void {
    c.phase = "gone";
    this.claimed = this.id;
    doneEncounters.add(this.id);
    this.cas = null;
    try {
      localStorage.setItem(CLAIMED_KEY, this.id);
    } catch {}
  }

  canCall(px: number, pz: number): boolean {
    return !!this.cas && this.cas.phase === "down" && canReach(this.cas, px, pz);
  }
  call(): string {
    if (!this.cas) return "";
    this.cas.phase = "patrol";
    this.cas.wait = PATROL_WAIT_S;
    return CALL_LINE;
  }
  load(): string {
    if (!this.cas) return "";
    this.cas.phase = "loaded";
    return LOAD_LINE;
  }
  /** debug */
  force(x: number, z: number): void {
    this.claimed = "";
    this.cas = null;
    this.id = "";
    this.forced = false;
    this.sync({ id: `debug:${x}:${z}`, x, z });
    this.forced = true;
  }
}

export default defineFeature("rescue", {
  after: ["events", "sledHill"],
  mount(ctx) {
    const events = ctx.get("events");
    const sled = ctx.get("sledHill");
    const r = new Rescue({
      heightAt: (x, z) => ctx.world.heightAt(x, z),
      base: () => ({ x: events.places.torch.base[0], z: events.places.torch.base[1] }),
      pay: (eur, text) => ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } }),
      addStanding: () => addHelp(ctx.state()),
    });
    ctx.scene.add(r.group);
    ctx.onFrame("afterNpcs", (f) => {
      if (!r.cas || r.cas.phase === "down") r.sync(events.rules.active(f.state.time, "injured"));
      const p = f.state.player;
      const line = r.update(f.paused ? 0 : f.dt, p.x, p.z, p.vx, p.vz, sled.towable);
      if (line) ctx.toast(line.line, "good");
    });
    const near = (s: { player: { x: number; z: number }; interior?: unknown }) => !s.interior && r.canCall(s.player.x, s.player.z);
    registerAction({
      id: "rescue.load",
      key: "E",
      priority: PRIORITY.seat + 12,
      label: (s) => (sled.towable && near(s) ? "Load the skier onto your sled" : null),
      run: (s) => {
        if (!sled.towable || !near(s)) return false;
        ctx.toast(r.load(), "good");
      },
      at: () => (r.cas ? { x: r.cas.x, z: r.cas.z, y: r.group.position.y } : null),
    });
    registerAction({
      id: "rescue.call",
      key: "E",
      priority: 736,
      // not while carrying a sled: E there sits down on it, which is how a tow starts
      label: (s) => (!sled.carry && near(s) ? "Call ski patrol" : null),
      run: (s) => {
        if (sled.carry || !near(s)) return false;
        ctx.toast(r.call(), "good");
      },
      at: () => (r.cas ? { x: r.cas.x, z: r.cas.z, y: r.group.position.y } : null),
    });
    ctx.debug("rescue", r);
    ctx.onDispose(() => {
      ctx.scene.remove(r.group);
    });
    return r;
  },
});
