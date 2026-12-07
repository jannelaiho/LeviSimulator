// (intro2) Skippable cinematic intro: a holiday on the real Levi / Sirkka map that starts sensibly and goes off the
// rails, filmed with the game's own renderer (post, grade, shadows), people, vehicles, reindeer, sky and music.
// Usage: await playIntro({ renderer, scene, world, container, gfx }); it owns the render loop until it resolves.
// Skip: Space / Esc / Enter or any tap / click, at any moment.
// (intro3) Faster and louder: ~43 s cut on a 145 bpm beat grid (src/intro/score.ts), in by plane, then drinking,
// shooting and fighting (src/intro/mayhem.ts); shots can carry screen effects (drunk blur, black-out, a flash).
import type * as THREE from "three";
import type { World } from "../types";
import { weather } from "../render/weather";
import { capFog, distanceCull, restoreCull } from "../render/budget";
import { LOW_END, TOUCH } from "../ui/device";
import { skyNight } from "../drive/vehicleLook";
import { IntroAudio } from "./audio";
import { disposeParticleTextures } from "./particles";
import { disposePropTextures } from "./props";
import { Overlay } from "./overlay";
import { Stage, type Shot } from "./shots";
import { smooth } from "./camera";

/** The bits of src/render Graphics the intro uses (optional: the debug page has none). */
export interface IntroGfx {
  render(scene: THREE.Scene, camera: THREE.Camera, outdoor: boolean): void;
  setHour(h: number): void;
  update(dt: number, focus: THREE.Vector3, probeQuality?: boolean): void;
}

export interface PlayIntroOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  world: World;
  container: HTMLElement;
  /** the game's frame pipeline; without it the intro renders straight to the canvas */
  gfx?: IntroGfx;
  /** Objects to hide while the intro plays (e.g. the player avatar); restored afterwards. */
  hide?: THREE.Object3D[];
  /** Debug: start at this many seconds. */
  startAt?: number;
  /** Debug: external clock in seconds (overrides the frame clock; deterministic screenshots). */
  clock?: () => number;
  /** Debug: no sound. */
  mute?: boolean;
  /** Watched again from the title: the seen flag stays as it was, so nothing in storage changes. */
  replay?: boolean;
}

export const INTRO_SEEN_KEY = "introSeen";

type WxKey = "snow" | "cloud" | "activity" | "windX" | "windZ" | "visibility" | "aurora";
const WX_KEYS: WxKey[] = ["snow", "cloud", "activity", "windX", "windZ", "visibility", "aurora"];

export function playIntro(opts: PlayIntroOptions): Promise<void> {
  const { renderer, scene, world, container, gfx } = opts;
  const t0ms = performance.now();
  const stage = new Stage(world, LOW_END, innerWidth / innerHeight);
  const cam = stage.cam;
  scene.add(stage.root);
  const shots = stage.shots;
  const total = stage.total;

  // hide what the caller asked for, plus anything that looks like NPCs / traffic (they'd wander into shots)
  const toHide = new Set<THREE.Object3D>(opts.hide ?? []);
  // (event beacons, event props, quest props and minigame figures are part of the live game, not the film)
  // (intro2) also the live tours' moving parts (src/tours/view.ts) and the floating card packs (the film draws its own)
  const HIDE =
    /^(npcs?|vehicles|reindeer|characters|avatar|player|event-beacons|event-props|quests|iceFishing|molkky|cards-pickup|tours-(dogs|dog-legs|lines|deer|deer-head|deer-legs|dogsled|sleigh|reki))$/i;
  scene.traverse((o) => {
    if (HIDE.test(o.name) && o !== stage.root) toHide.add(o);
  });
  const hidden = [...toHide].map((o) => [o, o.visible] as const);
  for (const [o] of hidden) o.visible = false;
  // (intro2) the game's speaker button / panel: not usable mid-intro (a tap skips; N still mutes), so out of the shot
  const chrome = [...document.querySelectorAll<HTMLElement>(".snd-btn, .snd-panel")].map((el) => [el, el.style.visibility] as const);
  for (const [el] of chrome) el.style.visibility = "hidden";
  // the shared weather (render/weather.ts) is set per shot and put back at the end (main sets it every frame anyway)
  const savedWx = Object.fromEntries(WX_KEYS.map((k) => [k, weather[k]])) as Record<WxKey, number>;
  const savedExposure = renderer.toneMappingExposure;

  const overlay = new Overlay(container, stage.cards, stage.titleAt, TOUCH);
  overlay.cardBeat = stage.cardBeat;
  let audio: IntroAudio | null = null;
  if (!opts.mute) {
    try {
      audio = new IntroAudio(stage.cues, stage.music, undefined, stage.score ?? undefined);
      audio.warm();
    } catch (e) {
      console.warn("[intro] audio unavailable", e);
      audio = null;
    }
  }
  const dbg = location.search.includes("debug") || import.meta.env.DEV;
  const W = window as unknown as { __introT?: number; __introSeek?: number };
  if (dbg) {
    // (intro2) offline level check of the intro's sound (src/intro/levels.ts; a separate chunk, debug only)
    const cues = stage.cues.map((c) => ({ ...c })),
      segs = stage.music.slice(),
      list = shots.map((s) => ({ name: s.name, start: s.start!, dur: s.dur }));
    (window as unknown as Record<string, unknown>).__introLevels = () => import("./levels").then((m) => m.measure(cues, segs, list, total, stage.score));
  }
  // (intro3) the drunk screen (the look of src/player/effects.ts: a CSS filter on the canvas + a double-vision ghost)
  const gl = renderer.domElement;
  const savedFilter = gl.style.filter;
  let lastFilter = "";
  const ghost = document.createElement("canvas");
  ghost.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none;z-index:8999";
  const gctx = LOW_END ? null : ghost.getContext("2d");
  if (gctx) container.appendChild(ghost);
  const drunkFx = (d: number, time: number) => {
    const blur = Math.max(0, d - 0.35) * 4,
      sat = 1 + d * 0.7,
      hue = d > 0.6 ? Math.sin(time * 0.5) * (d - 0.6) * 40 : 0;
    const f = d > 0.02 ? `blur(${blur.toFixed(1)}px) saturate(${sat.toFixed(2)}) hue-rotate(${Math.round(hue)}deg)` : "";
    if (f !== lastFilter) gl.style.filter = lastFilter = f;
    const ga = Math.min(0.45, Math.max(0, (d - 0.45) * 1.1));
    if (gctx && ga > 0.01) {
      const w = gl.width >> 1,
        h = gl.height >> 1;
      if (ghost.width !== w || ghost.height !== h) {
        ghost.width = w;
        ghost.height = h;
      }
      gctx.drawImage(gl, 0, 0, w, h);
      const off = 6 + 18 * d;
      ghost.style.opacity = ga.toFixed(2);
      ghost.style.transform = `translate(${(Math.sin(time * 0.8) * off).toFixed(1)}px, ${(Math.cos(time * 0.55) * off * 0.4).toFixed(1)}px)`;
      ghost.style.display = "block";
    } else if (ghost.style.display !== "none") ghost.style.display = "none";
  };
  if (dbg && stage.info.length) console.info("[intro] " + stage.info.join("; "));
  if (dbg)
    console.info(
      "[intro] built in",
      Math.round(performance.now() - t0ms),
      "ms;",
      shots.map((s) => `${s.name}@${s.start!.toFixed(1)}`).join(" "),
      "total",
      total.toFixed(1),
    );

  return new Promise<void>((resolve) => {
    let raf = 0;
    let T = Math.max(0, opts.startAt ?? 0);
    let last = -1;
    let endAt = -1; // intro time when the exit fade started
    let done = false;
    let shot: Shot | null = null;
    let lastTod = NaN;

    const skip = () => {
      if (endAt < 0) endAt = T;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "Escape" || e.code === "Enter" || e.code === "NumpadEnter") {
        e.preventDefault();
        e.stopPropagation();
        skip();
      }
    };
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      skip();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);

    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
      stage.dispose();
      disposeParticleTextures();
      disposePropTextures();
      gl.style.filter = savedFilter;
      ghost.remove();
      overlay.dispose();
      for (const [o, v] of hidden) o.visible = v;
      for (const [el, v] of chrome) el.style.visibility = v;
      Object.assign(weather, savedWx);
      renderer.toneMappingExposure = savedExposure;
      world.setTimeOfDay(11);
      W.__introT = undefined;
      if (!opts.replay) {
        try {
          localStorage.setItem(INTRO_SEEN_KEY, "1");
        } catch {
          /* storage unavailable */
        }
      }
      const a = audio;
      audio = null;
      a?.stop(0.3);
      resolve();
    };

    const shotAt = (t: number): Shot => {
      for (const s of shots) if (t < s.start! + s.dur) return s;
      return shots[shots.length - 1];
    };

    const frame = (now: number) => {
      if (done) return;
      raf = requestAnimationFrame(frame);
      // the frame clock: real time, but a long gap (hidden tab, a hitch) counts as one frame, not a skipped shot
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (opts.clock) T = opts.clock();
      else if (dbg && typeof W.__introSeek === "number") T = W.__introSeek;
      else {
        T += dt;
        // (intro2) slave the picture to the sound: ease towards the audio clock (re-anchors above 0.25 s)
        const h = audio?.heardT();
        if (h != null && Math.abs(h - T) < 0.25 && endAt < 0) T += Math.max(-0.5 * dt, Math.min(0.5 * dt, (h - T) * 0.15)); // never backwards
      }
      W.__introT = T;
      if (T >= total + 0.05 || (endAt >= 0 && T - endAt > 0.4)) {
        finish();
        return;
      }
      const s = shotAt(Math.min(T, total - 1e-3));
      const t = Math.min(s.dur, Math.max(0, T - s.start!));
      if (s !== shot) {
        shot = s;
        Object.assign(weather, s.wx);
        lastTod = NaN; // the sky reads the weather in setTimeOfDay
      }
      if (s.tod !== lastTod) {
        world.setTimeOfDay(s.tod);
        gfx?.setHour(s.tod);
        lastTod = s.tod;
      }
      weather.aurora = weather.activity * (1 - weather.cloud) * skyNight(s.tod);
      cam.aspect = innerWidth / innerHeight;
      stage.hideAll();
      stage.cast.begin(skyNight(s.tod));
      const focus = s.run(t);
      const fx = s.fx?.(t);
      stage.cast.end();
      cam.updateMatrixWorld();
      stage.setPointScale(renderer.domElement.height);
      world.update(dt, cam);
      if (gfx) {
        gfx.update(dt, focus, false); // shadow cadence follows real frames without letting the intro select a quality tier
        capFog(scene); // (mobile) phone budget, no-ops on desktop
        distanceCull(scene, cam);
        gfx.render(scene, cam, true);
        restoreCull();
      } else renderer.render(scene, cam);
      drunkFx(endAt >= 0 ? 0 : (fx?.drunk ?? 0), T); // right after the render: the canvas is still valid to copy
      const fadeIn = 1 - smooth(T / 0.3);
      const fadeOut = smooth((T - (total - 1.1)) / 1.0);
      const exitFade = endAt >= 0 ? smooth((T - endAt) / 0.35) : 0;
      overlay.update(T, Math.max(fadeIn, fadeOut, exitFade), fx);
      audio?.update(T);
      if (dbg && audio) {
        const L = ((window as unknown as Record<string, unknown>).__introAudioLog ??= []) as [number, number, number][];
        L.push([Math.round(T * 1000) / 1000, Math.round(audio.drift * 1000) / 1000, audio.anchors]);
      }
    };

    // Pre-compile the intro's materials against the scene lights so the cuts don't hitch (capped wait).
    stage.root.traverse((o) => (o.visible = true));
    cam.position.set(0, 1000, 0);
    cam.updateMatrixWorld();
    const compiled = renderer.compileAsync ? renderer.compileAsync(stage.root, cam, scene) : Promise.resolve();
    // (intro2) wait at most 300 ms: the first shots' few programs are in by then (the fade-in covers the rest),
    // and the later shots' keep compiling in the background
    Promise.race([compiled, new Promise((r) => setTimeout(r, 300))])
      .catch(() => undefined)
      .then(() => {
        stage.hideAll();
        // (intro2) the card beat's frame + one card image: fetched in the background once the film is running
        if (stage.cardBeat) setTimeout(() => void loadCard(overlay, () => done, dbg), 400);
        if (dbg) console.info("[intro] start after", Math.round(performance.now() - t0ms), "ms; sound", audio ? (audio.running ? "on" : "suspended") : "off");
        raf = requestAnimationFrame(frame);
      });
  });
}

/** (intro2) The card shown in the pack beat: a legendary Fell & Frost card in a golden finish. */
const CARD_ID = "bufo-skiing";
const CARD_FINISH = 2; // golden (src/cards/odds.ts FINISHES)

/**
 * Load the album chunk (its CSS is the real card frame), find the card in the catalogue and preload its image.
 * Anything missing or late: the overlay never gets the card and the beat stays in the world.
 */
async function loadCard(overlay: Overlay, gone: () => boolean, dbg: boolean): Promise<void> {
  try {
    const [album, cat] = await Promise.all([import("../cards/album"), import("../cards/catalogue.json")]);
    if (gone()) return;
    // createAlbum only injects the card CSS (once, by id) until something is rendered into it
    album.createAlbum({ data: () => null, touch: () => {}, save: () => {}, gameDay: () => 0, report: () => {}, maxPacks: 0 });
    const C = (cat.default ?? cat) as unknown as { cards: [string, number, number, number][]; names: Record<string, string> };
    let i = C.cards.findIndex((c) => c[0] === CARD_ID);
    if (i < 0) i = C.cards.findIndex((c) => c[2] === 4 && !(c[3] & 2));
    if (i < 0) return;
    const [id, , rar, flags] = C.cards[i];
    const name =
      C.names[id] ??
      id
        .split("-")
        .filter(Boolean)
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join(" ");
    const url = `${import.meta.env.BASE_URL ?? "/"}cards/i/${id}.${flags & 2 ? "gif" : "webp"}`;
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (gone()) return;
    const RN = ["Common", "Uncommon", "Rare", "Epic", "Legendary"];
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    // the markup of src/cards/album.ts cardHtml (big card, owned, golden finish)
    const html =
      `<div class="bc r${rar} f${CARD_FINISH}"><div class="bc-top"><span class="bc-name${name.length <= 22 ? "" : name.length <= 34 ? " n1" : " n2"}">${esc(name)}</span><span class="bc-gem"></span></div>` +
      `<div class="bc-art"><img src="${url}" alt="" draggable="false"></div>` +
      `<div class="bc-foot"><span>№ ${String(i + 1).padStart(4, "0")}</span><i>Golden · ${RN[rar]}</i></div><i class="bc-fx"></i><i class="bc-sig"><b>B. Bufo</b></i></div>`;
    overlay.card = { html, rarity: rar, tag: `${RN[rar]} · Golden` };
    if (dbg) console.info("[intro] card ready", id);
  } catch (e) {
    if (dbg) console.warn("[intro] card beat without its card", e);
  }
}
