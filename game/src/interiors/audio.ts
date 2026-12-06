/**
 * Indoor music controls (jukebox, DJ, cabin stereo, the arena band) and a few indoor one-shots.
 *
 * (audio polish) This used to be a second, separate AudioContext with its own tiny sequencer, which ignored
 * the volume settings and the master limiter. It is now a thin facade over the game's audio engine
 * (src/audio): play(style) asks the procedural song generator (src/audio/songs.ts) for songs of that genre
 * instead of the venue's house playlist; in the arena during a gig, the band styles play the live band song
 * synced to interiors/band.ts. Same public API as before.
 */
import { audio } from "../audio";

export interface Style {
  name: string;
}

export const STYLES: Record<string, Style> = {
  schlager: { name: "Après-Ski Hits (Remastered in a Garage)" },
  humppa: { name: "Humppa Classics Vol. 7" },
  techno: { name: "Polar Night Techno (Extended Darkness Mix)" },
  eurodance: { name: "Eurodance 1997 (Reindeer Edition)" },
  tango: { name: "Finnish Tango Hour (Sad but Danceable)" },
  jazz: { name: "Cinnamon Bun Jazz Trio" },
  lounge: { name: "Hotel Lobby Muzak No. 9" },
  muzak: { name: "Supermarket Bossa (Aisle 4 Version)" },
  metal: { name: "Lapland Metal: Hallelujah for Hard Snow" },
  bandrock: { name: "Live: Lapland Schlager-Rock" },
  boogie: { name: "Live: Reindeer Boogie-Woogie" },
  // (audio polish) new jukebox genres
  polka: { name: "Accordion Polka Party (Side B)" },
  reggae: { name: "Reggae on the Fell (Dub Mix)" },
  latin: { name: "Salsa Sirkka (Hot Sauce Edition)" },
  house: { name: "Deep House, Deeper Snow" },
};
export const JUKEBOX = ["schlager", "humppa", "eurodance", "tango", "metal", "polka", "reggae", "latin", "jazz", "techno"];

export class InteriorAudio {
  private styleId = "";
  enabled = true;

  get currentName(): string {
    return this.styleId && this.styleId !== "sauna" ? (STYLES[this.styleId]?.name ?? "") : "";
  }
  get currentId(): string {
    return this.styleId;
  }

  /** 0..1, 1 right on a kick. */
  beat(): number {
    return audio.musicBeat();
  }
  get bar(): number {
    return audio.musicBar();
  }

  play(styleId: string, volume = 1): void {
    if (!this.enabled) return;
    this.styleId = styleId;
    if (styleId === "sauna") {
      // the sauna's stove crackle is part of the main ambience (src/audio/index.ts)
      audio.setInteriorMusic(null);
      return;
    }
    audio.setInteriorMusic(STYLES[styleId] ? styleId : "schlager", volume);
  }

  stop(): void {
    this.styleId = "";
    audio.setInteriorMusic(null);
  }

  /** One-shot effects (through the main engine, so they follow the sfx volume). */
  sfx(kind: "hiss" | "splash" | "flush" | "bell" | "knock" | "lift" | "door" | "scratch" | "crunch"): void {
    switch (kind) {
      case "hiss":
      case "splash":
      case "door":
        audio.play(kind, null, { gain: 0.8 });
        break;
      case "flush":
        audio.play("flush", null, { gain: 0.8 });
        break;
      case "bell":
        audio.play("deskBell", null, { gain: 0.8 });
        break;
      case "knock":
        audio.play("knock", null, { gain: 0.8 });
        break;
      case "lift":
        audio.play("ding", null, { gain: 0.7 });
        break;
      case "scratch":
        audio.play("scratch", null, { gain: 0.7, bus: "music" });
        break;
      case "crunch":
        audio.play("step", null, { variant: 4, gain: 0.7 });
        audio.play("step", null, { variant: 4, gain: 0.6, delay: 0.15 });
        break;
    }
  }
}
