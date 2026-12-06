/**
 * Dev tool (not imported by the game): renders audio scenarios through the real GameAudio code with an
 * OfflineAudioContext, stepping `update()` at 30 Hz via ctx.suspend(). Returns 16-bit WAV files (base64).
 * Usage from the dev server page (?debug):  const m = await import("/src/audio/offline.ts");
 *   const wav = await m.renderScenario("ski_fast", window.__levi.world, window.__levi.state);
 */
import type { SimState } from "../sim/types";
import type { World } from "../types";
import { GameAudio, type AudioFrameInfo } from "./index";
import { stridePhase } from "../npc/anim";
import { Engine } from "./engine";
import { Bank } from "./bank";
import { genreName, makeSong, musicStats, SongPlayer, type GenreId } from "./songs";

type Step = (t: number, s: SimState, ga: GameAudio, info: AudioFrameInfo) => void;
interface Scenario {
  seconds: number;
  setup(s: SimState, w: World, ga: GameAudio, info: AudioFrameInfo): void;
  step?: Step;
}

const venueOf = (w: World, kind: string) => w.features.venues.find((v) => v.kind === kind)!;
const priv = (ga: GameAudio) => ga as unknown as Record<string, number>;

function place(s: SimState, w: World, x: number, z: number): void {
  s.player.x = x;
  s.player.z = z;
  s.player.y = w.heightAt(x, z);
}

const SFX_SEQ = [
  "cash",
  "glass",
  "gulp",
  "beep",
  "jingle",
  "toast",
  "door",
  "horn",
  "punch",
  "steal",
  "kippis",
  "laugh",
  "cheer",
  "raven",
  "treeCrack",
  "hiss",
  "splash",
  "groan",
  "clack",
  "clunk",
  "gondolaDoor",
  "creak",
  "engine",
  "brake",
  "snore",
  "whoosh",
  "land",
  "pole",
];

export const SCENARIOS: Record<string, Scenario> = {
  // (audio polish) walk up to the après bar at night from 95 m and go in: muffled thump -> door -> full mix
  bar_leak_night: {
    seconds: 28,
    setup(s, w) {
      const v = venueOf(w, "bar");
      place(s, w, v.door[0] + 95, v.door[1]);
      s.time = 22 * 60;
      s.player.mode = "walk";
      s.player.onRoad = true;
    },
    step(t, s, _ga, _info) {
      if (t < 24) {
        s.player.x -= 3.9 / 30;
        s.player.speed = 3.9;
        s.player.walkPhase += stridePhase(3.9 / 30, 3.9);
      } else if (s.player.mode !== "inside") {
        s.player.speed = 0;
        s.player.mode = "inside";
        s.player.venueId = venueOfId;
      }
    },
  },
  // (audio polish) footsteps: road stroll, road run, piste, deep snow (6 s each), far from the village
  footsteps: {
    seconds: 24,
    setup(s, w) {
      place(s, w, 1500, -1500);
      s.time = 12 * 60;
      s.player.mode = "walk";
    },
    step(t, s, _ga) {
      const seg = Math.floor(t / 6);
      const p = s.player;
      p.onRoad = seg <= 1;
      p.pisteId = seg === 2 ? pisteOf : null;
      p.speed = seg === 1 ? 5.5 : 1.5;
      p.walkPhase += stridePhase(p.speed / 30, p.speed);
      p.x += p.speed / 30;
    },
  },
  // (audio polish) the arena gig from inside (count-in, intro, verse)
  gig_inside: {
    seconds: 28,
    setup(s, w, ga) {
      const v = w.features.venues.find((q) => /areena|arena/i.test(q.name))!;
      place(s, w, v.door[0], v.door[1]);
      s.time = 22 * 60;
      s.player.mode = "inside";
      s.player.venueId = v.id;
      priv(ga).wallBase = 172 * 10000 - 0.4; // just before a song starts (band.ts: 150 s songs + 22 s breaks)
    },
  },
  // (audio polish) outside the arena door at a song's end: the big ending, the crowd, then the break
  gig_door_end: {
    seconds: 20,
    setup(s, w, ga) {
      const v = w.features.venues.find((q) => /areena|arena/i.test(q.name))!;
      place(s, w, v.door[0] + 10, v.door[1] + 4);
      s.time = 22 * 60;
      s.player.mode = "walk";
      priv(ga).wallBase = 172 * 10000 + 138;
    },
  },
  walk_road_night: {
    seconds: 8,
    setup(s, w) {
      const v = venueOf(w, "hotel");
      place(s, w, v.door[0] + 20, v.door[1] + 20);
      s.time = 21 * 60 + 30;
      s.player.mode = "walk";
      s.player.onRoad = true;
    },
    step(t, s) {
      s.player.speed = t > 4 ? 5.5 : 1.6;
      s.player.walkPhase += stridePhase(s.player.speed / 30, s.player.speed); // same cadence as the game (src/sim/physics.ts)
      s.player.x += s.player.speed / 30;
    },
  },
  walk_deep_snow: {
    seconds: 6,
    setup(s, w) {
      place(s, w, 1500, -1500);
      s.player.mode = "walk";
      s.player.onRoad = false;
      s.player.pisteId = null;
    },
    step(t, s) {
      s.player.speed = 1.4;
      s.player.walkPhase += stridePhase(s.player.speed / 30, s.player.speed); // same cadence as the game (src/sim/physics.ts)
    },
  },
  ski_fast: {
    seconds: 12,
    setup(s, w) {
      const pi = w.features.pistes.find((q) => q.difficulty === "advanced") ?? w.features.pistes[0];
      place(s, w, pi.points[0][0], pi.points[0][1]);
      s.player.mode = "ski";
      s.player.pisteId = pi.id;
      s.player.grounded = true;
    },
    step(t, s) {
      const p = s.player;
      p.speed = Math.min(26, 3 + t * 3);
      p.steer = Math.sin(t * 1.6) * (t > 3 ? 0.9 : 0.2);
      p.plough = t > 10.5;
      if (p.plough) p.speed = 8;
      p.grounded = !(t > 7 && t < 7.9);
    },
  },
  ski_powder: {
    seconds: 6,
    setup(s, w) {
      place(s, w, 1500, -1500);
      s.player.mode = "ski";
      s.player.pisteId = null;
      s.player.onRoad = false;
      s.player.grounded = true;
    },
    step(t, s) {
      s.player.speed = 8 + t * 2;
      s.player.steer = Math.sin(t * 2);
    },
  },
  crash: {
    seconds: 4,
    setup(s, w) {
      place(s, w, 0, 0);
      s.player.mode = "ski";
      s.player.grounded = true;
    },
    step(t, s) {
      s.player.speed = t < 0.5 ? 18 : 0;
      if (t >= 0.5) s.player.mode = "crashed";
    },
  },
  bar_door_night: {
    seconds: 14,
    setup(s, w) {
      const v = venueOf(w, "bar");
      place(s, w, v.door[0] + 70, v.door[1]);
      s.time = 21 * 60;
      s.player.mode = "walk";
      s.player.onRoad = true;
    },
    step(t, s) {
      s.player.x -= 5 / 30;
      s.player.speed = 5;
      s.player.walkPhase += stridePhase(5 / 30, 5);
    },
  },
  club_inside: {
    seconds: 10,
    setup(s, w) {
      const v = venueOf(w, "club");
      place(s, w, v.door[0], v.door[1]);
      s.time = 23 * 60;
      s.player.mode = "inside";
      s.player.venueId = v.id;
    },
  },
  bar_inside_drunk: {
    seconds: 10,
    setup(s, w) {
      const v = venueOf(w, "bar");
      place(s, w, v.door[0], v.door[1]);
      s.time = 17 * 60;
      s.player.mode = "inside";
      s.player.venueId = v.id;
      s.stats.intox = 82;
    },
  },
  cafe_inside: {
    seconds: 12,
    setup(s, w) {
      const v = venueOf(w, "cafe");
      place(s, w, v.door[0], v.door[1]);
      s.time = 13 * 60;
      s.player.mode = "inside";
      s.player.venueId = v.id;
    },
  },
  restaurant_inside: {
    seconds: 12,
    setup(s, w) {
      const v = venueOf(w, "restaurant");
      place(s, w, v.door[0], v.door[1]);
      s.time = 19 * 60;
      s.player.mode = "inside";
      s.player.venueId = v.id;
    },
  },
  sauna: {
    seconds: 8,
    setup(s, w, ga) {
      const v = venueOf(w, "sauna") ?? venueOf(w, "hotel");
      place(s, w, v.door[0], v.door[1]);
      s.player.mode = "inside";
      s.player.venueId = v.id;
      priv(ga).loylyT = 1;
    },
  },
  chairlift: {
    seconds: 14,
    setup(s, w) {
      const l = w.features.lifts.find((q) => q.type === "chair_lift")!;
      place(s, w, l.points[0][0], l.points[0][1]);
      s.player.y += 120;
      s.player.mode = "lift";
      s.player.liftId = l.id;
      s.player.liftS = 0;
    },
    step(t, s) {
      s.player.liftS += 20 / 30; // fast-forward so towers come every 3 s
    },
  },
  lift_station: {
    seconds: 8,
    setup(s, w) {
      const l = w.features.lifts.find((q) => q.type === "gondola") ?? w.features.lifts[0];
      place(s, w, l.points[0][0] + 12, l.points[0][1]);
      s.player.mode = "walk";
    },
  },
  car_passby: {
    seconds: 8,
    setup(s, w, _ga, info) {
      place(s, w, 900, 900);
      s.player.mode = "walk";
      const car = { active: true, type: 0, x: 900 - 100, y: s.player.y, z: 905, v: 16, honkT: 0 };
      info.npcs = { vehicles: { list: [car], police: null } };
    },
    step(t, s, _ga, info) {
      const car = (info.npcs as { vehicles: { list: { x: number; honkT: number }[] } }).vehicles.list[0];
      car.x += 16 / 30;
      if (t > 5 && car.honkT === 0) car.honkT = 12;
    },
  },
  snowmobile_passby: {
    seconds: 7,
    setup(s, w, _ga, info) {
      place(s, w, 900, 900);
      s.player.mode = "walk";
      info.npcs = { vehicles: { list: [{ active: true, type: 3, x: 800, y: s.player.y, z: 908, v: 18 }], police: null } };
    },
    step(t, s, _ga, info) {
      (info.npcs as { vehicles: { list: { x: number }[] } }).vehicles.list[0].x += 18 / 30;
    },
  },
  forest_night: {
    seconds: 16,
    setup(s, w, ga) {
      place(s, w, 1500, -1500);
      s.time = 22 * 60;
      s.player.mode = "walk";
      priv(ga).forestT = 1;
      priv(ga).dogT = 5;
    },
  },
  fell_top_wind: {
    seconds: 10,
    setup(s, w) {
      // highest terrain sample near the centre
      let bx = 0,
        bz = 0,
        by = -1;
      for (let x = -1500; x <= 1500; x += 50)
        for (let z = -1500; z <= 1500; z += 50) {
          const y = w.heightAt(x, z);
          if (y > by) {
            by = y;
            bx = x;
            bz = z;
          }
        }
      place(s, w, bx, bz);
      s.player.mode = "walk";
    },
  },
  blackout: {
    seconds: 6,
    setup(s, w) {
      place(s, w, 0, 0);
      s.player.mode = "walk";
      s.stats.intox = 88;
      s.blackout = { t: 0, applied: false };
    },
    step(t, s) {
      if (s.blackout) s.blackout.t = t;
      if (t > 4.5) s.blackout = null;
    },
  },
  sfx_showcase: {
    seconds: SFX_SEQ.length * 1.6 + 1,
    setup(s, w) {
      place(s, w, 1500, -1500);
      s.player.mode = "walk";
      s.time = 12 * 60;
    },
  },
};

let venueOfId = "";
let pisteOf: string | null = null;

export async function renderScenario(name: string, world: World, base: SimState, sampleRate = 44100): Promise<string> {
  const sc = SCENARIOS[name];
  if (!sc) throw new Error("unknown scenario " + name);
  venueOfId = venueOf(world, "bar").id;
  pisteOf = world.features.pistes[0]?.id ?? null;
  const s = JSON.parse(JSON.stringify(base)) as SimState;
  s.events = [];
  s.blackout = null;
  s.interior = null;
  s.stats.intox = 0;
  s.stats.hangover = 0;
  const ctx = new OfflineAudioContext(2, Math.ceil(sampleRate * sc.seconds), sampleRate);
  const ga = new GameAudio();
  await ga.attach(ctx);
  ga.e!.setDuck(1, 0.01);
  const info: AudioFrameInfo = { playing: true };
  sc.setup(s, world, ga, info);
  const cam = { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } } as unknown as import("three").Camera;
  const dt = 1 / 30;
  const tick = (t: number) => {
    sc.step?.(t, s, ga, info);
    const m = (cam as unknown as { matrixWorld: { elements: number[] } }).matrixWorld.elements;
    // camera 4 m behind (south of) and 2 m above the player, looking north
    m[12] = s.player.x;
    m[13] = s.player.y + 2;
    m[14] = s.player.z + 4;
    ga.update(dt, s, cam, world, info);
    if (name === "sfx_showcase") {
      const i = Math.round(t / dt);
      const k = Math.round(1.6 / dt);
      if (i % k === Math.round(0.3 / dt) && i / k < SFX_SEQ.length)
        ga.play(SFX_SEQ[Math.floor(i / k)], null, { variant: SFX_SEQ[Math.floor(i / k)] === "toast" ? 1 : 0 });
    }
  };
  tick(0);
  for (let i = 1; i * dt < sc.seconds - dt; i++) {
    const t = i * dt;
    void ctx.suspend(t).then(() => {
      tick(t);
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  return wavBase64(buf);
}

function wavBase64(b: AudioBuffer): string {
  const ch = b.numberOfChannels;
  const n = b.length;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o: number, str: string) => {
    for (let i = 0; i < str.length; i++) data.setUint8(o + i, str.charCodeAt(i));
  };
  w(0, "RIFF");
  data.setUint32(4, 36 + n * ch * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, ch, true);
  data.setUint32(24, b.sampleRate, true);
  data.setUint32(28, b.sampleRate * ch * 2, true);
  data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true);
  w(36, "data");
  data.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => b.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]));
      data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  const bytes = new Uint8Array(data.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * (audio polish) Render one procedural song to WAV (base64) through the real master chain (music bus, room
 * reverb, limiter, soft clipper). `from` = seconds into the song. Returns the song's facts for logging.
 */
export async function renderSong(
  genre: GenreId,
  seed: number,
  seconds = 25,
  from = 20,
  live = false,
  sampleRate = 44100,
): Promise<{ wav: string; info: Record<string, unknown> }> {
  const ctx = new OfflineAudioContext(2, Math.ceil(sampleRate * seconds), sampleRate);
  const e = new Engine(ctx);
  e.setDuck(1, 0.01);
  e.setSpace("room");
  e.musicSend.gain.value = 0.16;
  const bank = new Bank(ctx);
  const pl = new SongPlayer(ctx, bank);
  const lvl = ctx.createGain();
  lvl.gain.value = 0.8; // a typical "inside the venue" level
  pl.out.connect(lvl).connect(e.music);
  const song = live ? makeSong(genre, seed, { live: true, target: 148 }) : makeSong(genre, seed);
  pl.start(song, -from);
  pl.tick(0);
  for (let t = 0.1; t < seconds - 0.1; t += 0.1) {
    const tt = t;
    void ctx.suspend(tt).then(() => {
      pl.tick(ctx.currentTime);
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  return {
    wav: wavBase64(buf),
    info: {
      id: song.id,
      genre: genreName(genre),
      title: song.title,
      bpm: song.bpm,
      key: NAMES[song.key] + (song.minor ? "m" : ""),
      bars: song.bars,
      dur: Math.round(song.dur),
      lead: song.lead,
      chord: song.chord,
      bass: song.bass,
      v: song.v,
      sections: song.sections.map((q) => q.kind[0] + q.bars).join(" "),
      peakSources: musicStats.peak,
    },
  };
}
