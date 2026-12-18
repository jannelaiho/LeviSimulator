import { doneEncounters } from "../events/done";
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { registerAction } from "../player/actions";
import { hash01 } from "../npc/rng";
import { POCKET_MAX, WALLET_OWNERS } from "../loot/defs";
import { pocketModel, sparkle } from "../loot/models";
import { power } from "../world/power";
import { blackoutLevel, seedT, type Happening } from "../events/schedule";

declare module "../features/context" {
  interface Handles {
    popups: PopupsGlue;
  }
}

const PICK_RANGE = 2.6;
const SCALE = 3;
const CLAIMED_KEY = "levi.wallet.claimed";

export const walletReward = (h: Happening): number => 30 + Math.floor(hash01(seedT(h), 91, 0x77a) * 7) * 10;
export const walletOwner = (h: Happening): number => Math.floor(hash01(seedT(h), 93, 0x77b) * WALLET_OWNERS.length);
export const WALLET_LINE = (eur: number) => `👛 A wallet on the street. You hand in the ID and keep the finder's fee: €${eur}.`;

export class PopupsGlue {
  readonly wallet = new THREE.Group();
  private readonly spark = sparkle();
  private live: Happening | null = null;
  forceCut: number | null = null;
  private forcedWallet: Happening | null = null;
  private claimed = ((): string => {
    try {
      return localStorage.getItem(CLAIMED_KEY) ?? "";
    } catch {
      return "";
    }
  })();

  constructor(
    private o: {
      world: import("../features/context").AppContext["world"];
      active: (now: number, kind: "blackout" | "wallet") => Happening | null;
    },
  ) {
    const m = pocketModel("wallet");
    m.scale.setScalar(SCALE);
    this.wallet.add(m, this.spark);
    this.wallet.visible = false;
    this.spark.position.y = 0.12;
    this.spark.scale.setScalar(0.5);
  }

  update(time: number, clock: number): void {
    const cut = this.o.active(time, "blackout");
    power.cut = this.forceCut ?? (cut ? blackoutLevel(cut, time) : 0);

    const h = this.forcedWallet ?? this.o.active(time, "wallet");
    this.live = h && h.id !== this.claimed ? h : null;
    this.wallet.visible = !!this.live;
    if (!this.live) return;
    const g = this.o.world.heightAt(this.live.x, this.live.z);
    this.wallet.position.set(this.live.x, Number.isFinite(g) ? g : 0, this.live.z);
    this.wallet.rotation.y = this.live.start * 0.37;
    (this.spark.material as THREE.SpriteMaterial).opacity = 0.35 + 0.35 * Math.sin(clock * 3);
  }

  spawnWallet(x: number, z: number): void {
    this.claimed = "";
    this.forcedWallet = {
      id: "debug:wallet",
      kind: "wallet",
      icon: "",
      title: "",
      place: "",
      blurb: "",
      x,
      z,
      start: 0,
      end: 1e9,
      announce: -1,
      surprise: true,
    };
  }

  canPick(px: number, pz: number): boolean {
    return !!this.live && Math.hypot(px - this.live.x, pz - this.live.z) < PICK_RANGE;
  }

  take(): { eur: number; owner: number } | null {
    const h = this.live;
    if (!h) return null;
    this.claimed = h.id;
    doneEncounters.add(h.id);
    this.forcedWallet = null;
    this.live = null;
    this.wallet.visible = false;
    try {
      localStorage.setItem(CLAIMED_KEY, h.id);
    } catch {}
    return { eur: walletReward(h), owner: walletOwner(h) };
  }
}

export default defineFeature("popups", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const popups = new PopupsGlue({ world: ctx.world, active: (now, kind) => events.rules.active(now, kind) });
    ctx.scene.add(popups.wallet);
    ctx.onFrame("afterNpcs", (f) => popups.update(f.state.time, f.clock));
    registerAction({
      id: "popups.wallet",
      key: "E",
      priority: 735,
      label: (s) => (!s.interior && s.player.mode !== "drive" && popups.canPick(s.player.x, s.player.z) ? "Pick up the wallet" : null),
      run: (s) => {
        if (!popups.canPick(s.player.x, s.player.z)) return false;
        const pocketsFull = (s.loot?.pocket.length ?? 0) >= POCKET_MAX;
        const found = popups.take();
        if (!found) return false;
        if (pocketsFull) ctx.push({ type: "crime", cmd: { a: "gain", amount: found.eur, text: WALLET_LINE(found.eur), kind: "good" } });
        else ctx.push({ type: "loot", cmd: { a: "pocket", id: "wallet", owner: found.owner } });
      },
      at: () => (popups.wallet.visible ? { x: popups.wallet.position.x, z: popups.wallet.position.z, y: popups.wallet.position.y } : null),
    });
    ctx.debug("popups", popups);
    ctx.onDispose(() => {
      power.cut = 0;
      ctx.scene.remove(popups.wallet);
    });
    return popups;
  },
});
