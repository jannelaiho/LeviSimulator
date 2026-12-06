/**
 * (clubs) Runtime bits of the per-concept nightclubs (src/sim/clubs.ts, interiors/clubs.ts):
 *  - strobeLevel(): the techno strobe pattern on the real music bar / beat (props + the "strobe" light agree)
 *  - the signature spots: dance-off ring, photo booth (Frostagram toast), the round bell, the ice luge,
 *    hugging the bass bin, bottle service past the velvet rope
 *  - the "last song" ritual at closing (03:00–03:30): a line, then the house lights come up
 * Wired from interiors/index.ts (interact + frame); everything here is client-side flavour on top of sim commands.
 */
import * as THREE from "three";
import { audio } from "../audio";
import type { Command, SimState } from "../sim/types";
import { LAST_SONG, LAST_SONG_H, type ClubConcept } from "../sim/clubs";
import type { InteriorLayout, Point } from "./layout";
import type { BuiltInterior } from "./build";

/**
 * 0..1 strobe on the music: sparse hits most of the time, every kick in the 4-bar build-up of each 16, and
 * full-on for the first bar after it (the drop).
 */
export function strobeLevel(bar: number, beat: number): number {
  const b = ((bar % 16) + 16) % 16;
  if (b >= 12) return beat > 0.72 ? 1 : 0;
  if (b < 1) return beat > 0.45 ? 1 : 0.2;
  const q = Math.floor(bar * 4) % 8;
  return beat > 0.9 && q === 0 ? 0.65 : 0;
}

export interface ClubFxHooks {
  push(cmd: Command): void;
  toast(text: string, kind?: "info" | "good" | "bad"): void;
  startAnim(kind: string, dur: number): void;
  sfx(kind: "bell" | "knock"): void;
  parent: HTMLElement;
}

const DANCEOFF_WIN = [
  "DANCE-OFF: you do the running man, the worm and something with your elbows nobody can name. The ring goes wild. You win!",
  "DANCE-OFF: your opponent pulls the splits. You answer with the Finnish tango in ski socks. The judges (drunk students) give it to you.",
  "DANCE-OFF: one perfect moonwalk on a sticky floor. Physically impossible. You did it. Champion!",
];
const DANCEOFF_LOSE = [
  "DANCE-OFF: a girl in yellow overalls dances you off the floor with a broom. You bow. Respect.",
  "DANCE-OFF: you go for the worm. The floor wins. The crowd chants your name anyway.",
  "DANCE-OFF: a 60-year-old in a 1994 tracksuit destroys you. He's done this every Friday since 1994.",
];
const PHOTO = [
  ["Four flashes. Four faces: confident, confused, cross-eyed, gone.", "photo booth vibes #hulluporsas #1994forever"],
  ["Someone in pink overalls photobombs every frame. You are friends now.", "new bestie?? #haalaribombed"],
  ["The booth prints your strip. In all four you're mid-blink. Art.", "eyes closed, heart open #disco"],
];
const BASSBIN = [
  "You hug the bass bin. Your ribs become a subwoofer. A man in black nods: you are one of them now.",
  "You lean on the bass bin. Your fillings hum along. Your soul gets a deep-tissue massage.",
];

export class ClubFx {
  private lastSongDay = -1;
  private houseK = 0;
  private flashEl: HTMLDivElement;
  private dancing = 0;

  constructor(private h: ClubFxHooks) {
    this.flashEl = document.createElement("div");
    this.flashEl.style.cssText = "position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .35s ease-out;z-index:41";
    h.parent.append(this.flashEl);
  }

  /** E on a club signature point. Returns true when handled. */
  interact(p: Point, lay: InteriorLayout, s: SimState): boolean {
    const H = this.h;
    switch (p.kind) {
      case "danceoff": {
        if (this.dancing > 0) return true;
        H.startAnim("dance", 6);
        H.push({ type: "act", action: "dance" });
        audio.play("cheer", null, { gain: 0.6 });
        H.toast("DANCE-OFF! The ring clears. A challenger steps up. The DJ drops the beat...", "info");
        this.dancing = 6;
        const intox = s.stats.intox;
        // the sweet spot (tipsy, not wrecked) wins more often
        const win = Math.random() < (intox > 25 && intox < 75 ? 0.65 : 0.35);
        window.setTimeout(() => {
          const lines = win ? DANCEOFF_WIN : DANCEOFF_LOSE;
          H.toast(lines[Math.floor(Math.random() * lines.length)], win ? "good" : "info");
          audio.play(win ? "cheer" : "laugh", null, { gain: 0.8 });
        }, 5200);
        return true;
      }
      case "photo": {
        audio.play("click", null, { gain: 0.8 });
        let n = 0;
        const flash = () => {
          this.flashEl.style.transition = "none";
          this.flashEl.style.opacity = "0.85";
          requestAnimationFrame(() => {
            this.flashEl.style.transition = "opacity .35s ease-out";
            this.flashEl.style.opacity = "0";
          });
          if (++n < 4) window.setTimeout(flash, 520);
        };
        flash();
        const [line, cap] = PHOTO[Math.floor(Math.random() * PHOTO.length)];
        const likes = 12 + Math.floor(Math.random() * 180);
        window.setTimeout(() => H.toast(`${line} Frostagram: "${cap}" (${likes} likes, one is your mum)`, "good"), 2200);
        return true;
      }
      case "roundbell": {
        H.sfx("bell");
        window.setTimeout(() => H.sfx("bell"), 260);
        audio.play("kippis", null, { gain: 0.9, delay: 0.5 });
        audio.play("cheer", null, { delay: 0.9, gain: 0.9 });
        H.push({ type: "act", action: "kippis" });
        return true;
      }
      case "luge": {
        audio.play("glass", null, { gain: 0.6 });
        audio.play("gulp", null, { gain: 0.7, delay: 0.7 });
        H.push({ type: "buy", item: "jaalasi" });
        H.toast(
          "The ice bartender pours kossu into the top of the luge. It slides down the ice, round a curve, into your mouth. Your teeth file a complaint.",
          "info",
        );
        return true;
      }
      case "bassbin":
        audio.play("thump", null, { gain: 0.9 });
        H.startAnim("dance", 3);
        H.toast(BASSBIN[Math.floor(Math.random() * BASSBIN.length)], "info");
        return true;
      case "bottle": {
        // VIP gallery: €120 bottle service and the rope opens (techno club)
        const g = lay.points.find((q) => q.kind === "lift");
        if (s.stats.money < 120) {
          H.toast('The VIP bouncer looks at your wallet. Then at you. "Bottle service is €120. The dance floor is free."', "bad");
          return true;
        }
        if (s.stats.intox > 70) {
          H.toast('"Not in that state. VIP means Very Important Posture."', "bad");
          return true;
        }
        H.push({ type: "buy", item: "magnum" });
        audio.play("cheer", null, { gain: 0.7, delay: 0.4 });
        if (g) {
          const plat = lay.platforms.reduce<(typeof lay.platforms)[number] | null>((a, q) => (!a || q.h > a.h ? q : a), null); // the gallery deck (highest)
          const x = plat ? (plat.x0 + plat.x1) / 2 - 0.6 : g.x,
            z = plat ? (plat.z0 + plat.z1) / 2 + 0.8 : g.z - 2;
          window.setTimeout(() => H.push({ type: "interiorWarp", x, z, yaw: -Math.PI / 2 }), 400);
        }
        H.toast(
          "The rope opens. A waitress marches a magnum with sparklers up to the VIP gallery. Everyone looks. You are a VIP now (Very Indebted Person).",
          "good",
        );
        return true;
      }
    }
    return false;
  }

  /** Per frame while inside a club: the last-song ritual + house lights. */
  frame(dt: number, lay: InteriorLayout, built: BuiltInterior, hour: number, day: number): void {
    if (this.dancing > 0) this.dancing -= dt;
    const c = lay.concept as ClubConcept | undefined;
    if (!c) return;
    const h = ((hour % 24) + 24) % 24;
    const last = h >= LAST_SONG_H && h < LAST_SONG_H + 0.5;
    if (last && this.lastSongDay !== day) {
      this.lastSongDay = day;
      this.h.toast(LAST_SONG[c], "info");
      audio.play("cheer", null, { gain: 0.7 });
    }
    // house lights: up over the last 20 game minutes and while closed (03:30–06)
    const want = last ? Math.max(0, (h - LAST_SONG_H - 0.15) / 0.35) : h >= LAST_SONG_H + 0.5 && h < 6 ? 1 : 0;
    this.houseK += (want - this.houseK) * Math.min(1, dt * 0.8);
    const hemi = this.hemi(built);
    if (hemi) {
      const ud = hemi.userData as { i0?: number; s0?: THREE.Color };
      ud.i0 ??= hemi.intensity;
      ud.s0 ??= hemi.color.clone();
      hemi.intensity = ud.i0 + this.houseK * 1.4;
      hemi.color.copy(ud.s0).lerp(WHITE, this.houseK * 0.8);
    }
  }

  /** 0..1 house lights (index.ts dims the light show with it). */
  get house(): number {
    return this.houseK;
  }

  private hemiCache = new WeakMap<BuiltInterior, THREE.HemisphereLight | null>();
  private hemi(b: BuiltInterior): THREE.HemisphereLight | null {
    let h = this.hemiCache.get(b);
    if (h === undefined) {
      h = (b.root.children.find((o) => o instanceof THREE.HemisphereLight) as THREE.HemisphereLight | undefined) ?? null;
      this.hemiCache.set(b, h);
    }
    return h;
  }
}
const WHITE = new THREE.Color("#ffffff");
