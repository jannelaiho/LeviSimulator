/**
 * Unannounced pop-ups in the village, seeded by the game day (events/schedule.ts: kinds "blackout" and "wallet"),
 * so every client agrees without network traffic. A power cut darkens the village's windows, signs and lamp glow
 * for a while; a lost wallet lies on a street and pays the first finder on each client. Local rendering only.
 */
import { doneEncounters } from "../events/done";
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { registerAction } from "../player/actions";
import { hash01 } from "../npc/rng";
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
export const WALLET_LINE = (eur: number) => `👛 A wallet on the street. You hand in the ID and keep the finder's fee: €${eur}.`;

export class PopupsGlue {
  readonly wallet = new THREE.Group();
  private readonly spark = sparkle();
  private live: Happening | null = null;
  /** Debug, `__levi.popups.forceCut = 1`: hold the power cut at this level whatever the day brings. */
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

  /** Debug, `__levi.popups.spawnWallet(x, z)`: lay a wallet there until it is taken. */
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

  /** Marks the wallet as handed in; returns the finder's fee, or 0 if there is none to take. */
  take(): number {
    const h = this.live;
    if (!h) return 0;
    this.claimed = h.id;
    doneEncounters.add(h.id);
    this.forcedWallet = null;
    this.live = null;
    this.wallet.visible = false;
    try {
      localStorage.setItem(CLAIMED_KEY, h.id);
    } catch {}
    return walletReward(h);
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
        const eur = popups.take();
        if (!eur) return false;
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: WALLET_LINE(eur), kind: "good" } });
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
