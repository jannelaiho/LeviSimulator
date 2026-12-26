// Skippable cinematic intro: a holiday on the real Levi / Sirkka map that starts sensibly and does not stay so.
import { smooth01 } from "../../../../game/src/math.ts";
import type * as THREE from "three";
import type { World } from "../../../../game/src/types";
import { weather } from "../../../../game/src/render/weather";
import { capFog, distanceCull, restoreCull } from "../../../../game/src/render/budget";
import { FrameCap, QUIET_FPS, frameCap } from "../../../../game/src/render/frameCap";
import { LOW_END, TOUCH, heldUpright } from "../../../../game/src/ui/device";
import { skyNight } from "../../../../game/src/drive/vehicleLook";
import { HoldSkip, RELEASE } from "../../../../game/src/cutscene/holdSkip";
import { IntroAudio } from "./audio";
import { disposeParticleTextures } from "./particles";
import { disposePropTextures } from "./props";
import { Overlay } from "./overlay";
import { Stage, type Shot } from "./shots";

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
  gfx?: IntroGfx;
  hide?: THREE.Object3D[];
  startAt?: number;
  clock?: () => number;
  mute?: boolean;
  replay?: boolean;
}

export const INTRO_SEEN_KEY = "introSeen";

type WxKey = "snow" | "cloud" | "activity" | "windX" | "windZ" | "visibility" | "aurora";
const WX_KEYS: WxKey[] = ["snow", "cloud", "activity", "windX", "windZ", "visibility", "aurora"];

const HIDE_NAMES =
  /^(npcs?|vehicles|reindeer|characters|avatar|player|event-beacons|event-props|quests|iceFishing|molkky|tours-(dogs|dog-legs|lines|deer|dogsled|sleigh|reki))$/i;

function hideSceneForIntro(scene: THREE.Scene, root: THREE.Object3D, extra?: THREE.Object3D[]) {
  const toHide = new Set<THREE.Object3D>(extra ?? []);
  scene.traverse((o) => {
    if (HIDE_NAMES.test(o.name) && o !== root) toHide.add(o);
  });
  const hidden = [...toHide].map((o) => [o, o.visible] as const);
  for (const [o] of hidden) o.visible = false;
  const chrome = [...document.querySelectorAll<HTMLElement>(".snd-btn, .snd-panel")].map((el) => [el, el.style.visibility] as const);
  for (const [el] of chrome) el.style.visibility = "hidden";
  return { hidden, chrome };
}

function startIntroAudio(stage: Stage): IntroAudio | null {
  try {
    const audio = new IntroAudio(stage.cues, stage.music, undefined, stage.score ?? undefined);
    audio.warm();
    return audio;
  } catch (e) {
    console.warn("[intro] audio unavailable", e);
    return null;
  }
}

function exposeIntroDebug(stage: Stage, introAudioLog: [number, number, number][]): void {
  const cues = stage.cues.map((c) => ({ ...c })),
    segs = stage.music.slice(),
    list = stage.shots.map((s) => ({ name: s.name, start: s.start!, dur: s.dur })),
    total = stage.total;
  Object.assign(window, {
    __introAudioLog: introAudioLog,
    __introLevels: () => import("./levels").then((m) => m.measure(cues, segs, list, total, stage.score)),
  });
}

class DrunkFx {
  private ghost = document.createElement("canvas");
  private gctx: CanvasRenderingContext2D | null;
  private savedFilter: string;
  private lastFilter = "";

  constructor(
    private gl: HTMLCanvasElement,
    container: HTMLElement,
  ) {
    this.savedFilter = gl.style.filter;
    this.ghost.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none;z-index:8999";
    this.gctx = LOW_END ? null : this.ghost.getContext("2d");
    if (this.gctx) container.appendChild(this.ghost);
  }

  apply(d: number, time: number): void {
    const { gl, ghost, gctx } = this;
    const blur = Math.max(0, d - 0.35) * 4,
      sat = 1 + d * 0.7,
      hue = d > 0.6 ? Math.sin(time * 0.5) * (d - 0.6) * 40 : 0;
    const f = d > 0.02 ? `blur(${blur.toFixed(1)}px) saturate(${sat.toFixed(2)}) hue-rotate(${Math.round(hue)}deg)` : "";
    if (f !== this.lastFilter) gl.style.filter = this.lastFilter = f;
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
  }

  dispose(): void {
    this.gl.style.filter = this.savedFilter;
    this.ghost.remove();
  }
}

function bindSkipInput(root: HTMLElement, skip: () => void): { hold: HoldSkip; unbind(): void } {
  // skipping takes a press and hold (src/cutscene/holdSkip.ts), so a stray tap does not end the film
  const hold = new HoldSkip(root, skip);
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Space" || e.code === "Escape" || e.code === "Enter" || e.code === "NumpadEnter") {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) hold.down();
    }
  };
  const onPointer = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    hold.down();
  };
  const onRelease = () => hold.up();
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onPointer, true);
  for (const t of RELEASE) window.addEventListener(t, onRelease, true);
  return {
    hold,
    unbind() {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
      for (const t of RELEASE) window.removeEventListener(t, onRelease, true);
    },
  };
}

function renderShot(opts: PlayIntroOptions, stage: Stage, s: Shot, t: number, dt: number) {
  const { renderer, scene, world, gfx } = opts;
  const cam = stage.cam;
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
    gfx.update(dt, focus, false);
    capFog(scene);
    distanceCull(scene, cam);
    gfx.render(scene, cam, true);
    restoreCull();
  } else renderer.render(scene, cam);
  return fx;
}

/** Leaves the game as it found it, also when the film throws. */
export async function playIntro(opts: PlayIntroOptions): Promise<void> {
  const putBack: (() => void)[] = [];
  try {
    await runIntro(opts, putBack);
  } finally {
    for (const undo of putBack) {
      try {
        undo();
      } catch (e) {
        console.error("[intro] could not clean up", e);
      }
    }
  }
}

function runIntro(opts: PlayIntroOptions, putBack: (() => void)[]): Promise<void> {
  const { renderer, scene, world, container, gfx } = opts;
  const t0ms = performance.now();
  const stage = new Stage(world, LOW_END, innerWidth / innerHeight);
  const cam = stage.cam;
  putBack.push(() => stage.dispose(), disposeParticleTextures, disposePropTextures);
  scene.add(stage.root);
  const shots = stage.shots;
  const total = stage.total;

  const { hidden, chrome } = hideSceneForIntro(scene, stage.root, opts.hide);
  const savedWx = Object.fromEntries(WX_KEYS.map((k) => [k, weather[k]])) as Record<WxKey, number>;
  const savedExposure = renderer.toneMappingExposure;
  putBack.push(() => {
    for (const [o, v] of hidden) o.visible = v;
    for (const [el, v] of chrome) el.style.visibility = v;
    Object.assign(weather, savedWx);
    renderer.toneMappingExposure = savedExposure;
    world.setTimeOfDay(11);
  });

  const overlay = new Overlay(container, stage.cards, stage.titleAt, TOUCH);
  putBack.push(() => overlay.dispose());
  const audio = opts.mute ? null : startIntroAudio(stage);
  putBack.push(() => audio?.stop(0.3));
  const dbg = location.search.includes("debug") || import.meta.env.DEV;
  const introAudioLog: [number, number, number][] = [];
  const W = window as { __introT?: number; __introSeek?: number };
  if (dbg) exposeIntroDebug(stage, introAudioLog);
  const gl = renderer.domElement;
  const drunk = new DrunkFx(gl, container);
  putBack.push(() => drunk.dispose());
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

  return new Promise<void>((resolve, reject) => {
    let raf = 0;
    let T = Math.max(0, opts.startAt ?? 0);
    let last = -1;
    let endAt = -1;
    let done = false;
    let shot: Shot | null = null;
    let lastTod = NaN;

    const skip = () => {
      if (endAt < 0) endAt = T;
    };
    const { hold, unbind } = bindSkipInput(overlay.root, skip);
    putBack.push(unbind, () => hold.dispose());

    const finish = () => {
      done = true;
      cancelAnimationFrame(raf);
      W.__introT = undefined;
    };
    putBack.push(finish);

    const shotAt = (t: number): Shot => {
      for (const s of shots) if (t < s.start! + s.dur) return s;
      return shots[shots.length - 1];
    };

    // its own schedule at the player's frame-rate choice: the main loop's runs alongside and returns early
    const cap = new FrameCap();
    const frame = (now: number) => {
      if (done) return;
      raf = requestAnimationFrame(frame);
      try {
        step(now);
      } catch (e) {
        reject(e);
      }
    };
    const step = (now: number) => {
      if (!cap.due(now, heldUpright() ? QUIET_FPS : frameCap.fps)) return;
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (opts.clock) T = opts.clock();
      else if (dbg && typeof W.__introSeek === "number") T = W.__introSeek;
      else {
        T += dt;
        const h = audio?.heardT();
        if (h != null && Math.abs(h - T) < 0.25 && endAt < 0) T += Math.max(-0.5 * dt, Math.min(0.5 * dt, (h - T) * 0.15)); // never backwards
      }
      W.__introT = T;
      hold.frame(dt);
      if (T >= total + 0.05 || (endAt >= 0 && T - endAt > 0.4)) {
        if (!opts.replay) {
          try {
            localStorage.setItem(INTRO_SEEN_KEY, "1");
          } catch {}
        }
        resolve();
        return;
      }
      const s = shotAt(Math.min(T, total - 1e-3));
      const t = Math.min(s.dur, Math.max(0, T - s.start!));
      if (s !== shot) {
        shot = s;
        Object.assign(weather, s.wx);
        lastTod = NaN;
      }
      if (s.tod !== lastTod) {
        world.setTimeOfDay(s.tod);
        gfx?.setHour(s.tod);
        lastTod = s.tod;
      }
      const fx = renderShot(opts, stage, s, t, dt);
      drunk.apply(endAt >= 0 ? 0 : (fx?.drunk ?? 0), T);
      const fadeIn = 1 - smooth01(T / 0.3);
      const fadeOut = smooth01((T - (total - 1.1)) / 1.0);
      const exitFade = endAt >= 0 ? smooth01((T - endAt) / 0.35) : 0;
      overlay.update(T, Math.max(fadeIn, fadeOut, exitFade), fx);
      audio?.update(T);
      if (dbg && audio) {
        const L = introAudioLog;
        L.push([Math.round(T * 1000) / 1000, Math.round(audio.drift * 1000) / 1000, audio.anchors]);
      }
    };

    // Pre-compile the intro's materials against the scene lights so the cuts don't hitch (capped wait).
    stage.root.traverse((o) => (o.visible = true));
    cam.position.set(0, 1000, 0);
    cam.updateMatrixWorld();
    const compiled = renderer.compileAsync ? renderer.compileAsync(stage.root, cam, scene) : Promise.resolve();
    // wait at most 300 ms: the first shots' few programs are in by then (the fade-in covers the rest),
    Promise.race([compiled, new Promise((r) => setTimeout(r, 300))])
      .catch(() => undefined)
      .then(() => {
        stage.hideAll();
        if (dbg) console.info("[intro] start after", Math.round(performance.now() - t0ms), "ms; sound", audio ? (audio.running ? "on" : "suspended") : "off");
        raf = requestAnimationFrame(frame);
      })
      .catch(reject);
  });
}
