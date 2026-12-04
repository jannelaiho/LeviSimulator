// Skippable cinematic intro: comic-panel montage of the trip, with a procedural soundtrack.
// Usage: await playIntro({ renderer, scene, world, container }); it owns the render loop until it resolves.
import * as THREE from "three";
import type { World } from "../types";
import { IntroAudio } from "./audio";
import { Compositor, type PanelDraw } from "./compositor";
import { disposeParticleTextures } from "./particles";
import { Overlay } from "./overlay";
import { LightRig, buildScenes, type IntroScene } from "./scenes";
import { ARRANGEMENT, buildTimeline, tiltPoly, type Shot } from "./timeline";
import { easeOut, smooth } from "./camera";

export interface PlayIntroOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  world: World;
  container: HTMLElement;
  /** Objects to hide while the intro plays (e.g. the player avatar); restored afterwards. */
  hide?: THREE.Object3D[];
  /** Debug: start at this many seconds. */
  startAt?: number;
  /** Debug: external clock in seconds (overrides real time; used for deterministic screenshots). */
  clock?: () => number;
  /** Debug: disable audio. */
  mute?: boolean;
}

export const INTRO_SEEN_KEY = "introSeen";

export function playIntro(opts: PlayIntroOptions): Promise<void> {
  const { renderer, scene, world, container } = opts;
  const tl = buildTimeline();
  const root = new THREE.Group();
  root.name = "intro";
  const rig = new LightRig();
  root.add(rig.group);
  const scenes = buildScenes(world);
  const sceneList: IntroScene[] = Object.values(scenes);
  for (const s of sceneList) root.add(s.group);
  scene.add(root);

  // hide what the caller asked for, plus anything that looks like NPCs/traffic (they'd wander into shots)
  const toHide = new Set<THREE.Object3D>(opts.hide ?? []);
  for (const c of scene.children) if (/^(npcs?|vehicles|reindeer|characters|avatar|player)$/i.test(c.name)) toHide.add(c);
  const hidden = [...toHide].map((o) => [o, o.visible] as const);
  for (const [o] of hidden) o.visible = false;

  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 9000);
  const compositor = new Compositor(renderer);
  const overlay = new Overlay(container);
  for (const it of tl.items) overlay.add(it);
  let audio: IntroAudio | null = null;
  if (!opts.mute) {
    try {
      audio = new IntroAudio(tl.cues, ARRANGEMENT);
      audio.resume();
    } catch (e) {
      console.warn("[intro] audio unavailable", e);
    }
  }
  overlay.setHint(!!audio && !audio.running);

  const saved = {
    autoClear: renderer.autoClear,
    target: renderer.getRenderTarget(),
    scissorTest: renderer.getScissorTest(),
  };

  let lastTod = NaN;
  const setTod = (h: number) => {
    if (h !== lastTod) {
      world.setTimeOfDay(h);
      lastTod = h;
    }
  };

  return new Promise<void>((resolve) => {
    let raf = 0;
    let t0 = 0;
    let lastT = 0;
    let endAt = -1; // intro time when the exit fade started
    let done = false;
    let shotIdx = 0;
    const startAt = opts.startAt ?? 0;
    const now = () => (opts.clock ? opts.clock() : (performance.now() - t0) / 1000 + startAt);

    const skip = () => {
      if (endAt < 0) endAt = lastT;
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
      if (audio && !audio.running) {
        // first click only unlocks the sound
        audio.resume();
        overlay.setHint(false);
        return;
      }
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
      scene.remove(root);
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
        for (const mat of mats) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          const u = (mat as THREE.ShaderMaterial).uniforms;
          if (u) for (const k in u) if (u[k].value instanceof THREE.Texture && k !== "uMap") u[k].value.dispose();
          mat.dispose();
        }
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
      disposeParticleTextures();
      compositor.dispose();
      overlay.dispose();
      for (const [o, v] of hidden) o.visible = v;
      renderer.setRenderTarget(saved.target);
      renderer.autoClear = saved.autoClear;
      renderer.setScissorTest(saved.scissorTest);
      const size = renderer.getSize(new THREE.Vector2());
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.setScissor(0, 0, size.x, size.y);
      world.setTimeOfDay(11);
      try {
        localStorage.setItem(INTRO_SEEN_KEY, "1");
      } catch {
        /* storage unavailable */
      }
      const a = audio;
      audio = null;
      if (a) void a.stop(0.25);
      resolve();
    };

    const shotAt = (T: number): Shot => {
      while (shotIdx < tl.shots.length - 1 && T >= tl.shots[shotIdx].end) shotIdx++;
      while (shotIdx > 0 && T < tl.shots[shotIdx].start) shotIdx--;
      return tl.shots[shotIdx];
    };

    const draws: PanelDraw[] = [];
    const frame = () => {
      if (done) return;
      raf = requestAnimationFrame(frame);
      const T = Math.max(0, now());
      const dt = Math.min(0.1, Math.max(0, T - lastT));
      lastT = T;
      const exitFade = endAt >= 0 ? smooth((T - endAt) / 0.35) : 0;
      if (T >= tl.total + 0.1 || (endAt >= 0 && T - endAt > 0.4)) {
        finish();
        return;
      }
      const shot = shotAt(Math.min(T, tl.total - 1e-3));
      const st = T - shot.start;

      compositor.begin();
      const aspect = compositor.W / compositor.H;
      const polys = shot.layout.map((p) => tiltPoly(p, shot.tilt ?? 0, aspect));
      let shake = 0;
      for (const k of tl.shakes) if (T >= k && T < k + 0.18) shake = Math.max(shake, 1 - (T - k) / 0.18);
      let flash = 0;
      for (const f of tl.flashes) if (T >= f && T < f + 0.3) flash = Math.max(flash, 1 - (T - f) / 0.3);

      draws.length = 0;
      shot.panels.forEach((pd, i) => {
        const sc = scenes[pd.scene];
        for (const s of sceneList) s.group.visible = s === sc;
        const t = pd.time ? pd.time(st) : st + (pd.offset ?? 0);
        setTod(sc.tod);
        sc.update(t);
        cam.aspect = compositor.layoutPanel(i, polys[i]);
        sc.views[pd.view](t, cam);
        const drunk = typeof shot.drunk === "function" ? shot.drunk(st) : (shot.drunk ?? 0);
        const ht = pd.halftone ? pd.halftone(st) : 0;
        if (drunk > 0 && ht < 0.01) {
          // wobbly drunk camera (in camera space, after the view placed it)
          cam.rotateZ(Math.sin(T * 1.3 + i) * 0.07 * drunk);
          cam.rotateX(Math.sin(T * 0.9 + i * 2) * 0.035 * drunk);
          cam.rotateY(Math.sin(T * 0.7) * 0.04 * drunk);
        }
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        rig.reset();
        sc.light(rig, t, cam);
        const scale = compositor.panelHeight(i) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
        for (const p of sc.particles) p.setScale(scale);
        world.update(i === 0 ? dt : 0, cam);
        compositor.renderPanel(i, scene, cam);

        // panel slam-in: slide from alternating sides, staggered
        let offset: [number, number] = [0, 0];
        let pscale = 1;
        if (shot.slamIn) {
          const k = easeOut((st - i * 0.07) / 0.22);
          const dir = [
            [-1, 0.15],
            [1, -0.1],
            [0.2, 1],
            [-0.2, -1],
          ][i % 4];
          offset = [dir[0] * (1 - k) * 1.1, dir[1] * (1 - k) * 1.1];
          pscale = 1 + (1 - k) * 0.15;
        }
        if (shake > 0) {
          const a = shake * 0.012;
          offset = [offset[0] + Math.sin(T * 91 + i) * a, offset[1] + Math.cos(T * 77 + i * 2) * a];
        }
        draws.push({
          poly: polys[i],
          offset,
          scale: pscale,
          grade: sc.grade,
          halftone: ht,
          bright: 1 + flash * 1.5,
          frame: pd.frame,
          drunk: ht > 0.01 ? 0 : drunk,
          bloom: shot.bloom ?? 0,
        });
      });
      compositor.composite(draws, T);

      const fadeIn = T < 0.6 ? 1 : 1 - smooth((T - 0.6) / 1.4);
      const fadeOutEnd = smooth((T - (tl.total - 1.6)) / 1.5);
      overlay.update(T, fadeIn, Math.max(exitFade, fadeOutEnd), flash * 0.85);
      audio?.update(T);
    };

    const begin = () => {
      t0 = performance.now();
      raf = requestAnimationFrame(frame);
    };
    // Pre-compile every intro material against the current lights so cuts don't hitch.
    for (const s of sceneList) s.group.visible = true;
    cam.position.set(0, 1000, 0);
    cam.updateMatrixWorld();
    const compiled = renderer.compileAsync ? renderer.compileAsync(scene, cam) : Promise.resolve();
    Promise.race([compiled, new Promise((r) => setTimeout(r, 4000))])
      .catch(() => undefined)
      .then(() => {
        for (const s of sceneList) s.group.visible = false;
        begin();
      });
  });
}
