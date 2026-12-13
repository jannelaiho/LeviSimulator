import { deserialize, newState, TICK } from "../sim";
import { hotelStartBlock } from "../sim/hotelStart";
import { MEET_ID } from "../interiors/meetroom";
import { TOUCH } from "../ui/device";
import type { Game } from "./game";
import { spawnYaw as facingDoor } from "./spawnFacing";

export const MEET_START = new URLSearchParams(location.search).has("meet");

/** Facing the nearest door within 15 m of the spawn, so a new trip starts looking at a building. */
export const spawnYaw = (g: Game): number => facingDoor(g.f.venues, g.spawn);

type IntroModule = Promise<typeof import("../intro") | null>;

let introLoad: IntroModule | null = null;
/**
 * Loads the intro chunk once, on first use or when the title is up for a player with no saved trip, so it is not
 * part of the first download. Failing to load it only skips the intro.
 */
export const loadIntro = (): IntroModule => (introLoad ??= import("../intro").catch((e) => (console.warn("[intro] failed to load", e), null)));

export const startTrip = async (g: Game, fresh: boolean, atHotel = false): Promise<void> => {
  const { run, hud, world, title, profiles, commands, rig, controls, net, renderer, scene, camera, spawn, avatar, npcs, gfx } = g;
  if (run.playing || run.introPlaying || !profiles.ensure()) return;
  const saved = profiles.activeSave();
  if (!saved || !deserialize(saved)) fresh = true;
  if (fresh && !MEET_START) {
    title.hide();
    hud.root.style.display = "none";
    run.introPlaying = true;
    const intro = await loadIntro();
    if (intro) await intro.playIntro({ renderer, scene, world, container: document.body, gfx, hide: [avatar.root, npcs.root] });
    run.introPlaying = false;
    hud.root.style.display = "";
    run.last = performance.now();
  }
  const loaded = !fresh && saved ? deserialize(saved) : null;
  const state = (run.state = loaded ?? newState(spawn.x, spawn.z));
  if (!loaded) state.player.yaw = spawnYaw(g);
  state.player.y = world.heightAt(state.player.x, state.player.z);
  profiles.begin(state, !loaded);
  const meetAt = MEET_START && !state.interior ? g.host.get("interiors").interiorWorld(MEET_ID)?.door : null;
  if (meetAt) {
    state.player.x = meetAt.x - Math.sin(meetAt.yaw) * 1.0;
    state.player.z = meetAt.z - Math.cos(meetAt.yaw) * 1.0;
    state.player.y = world.heightAt(state.player.x, state.player.z);
    state.player.yaw = meetAt.yaw + Math.PI;
    hud.toast({ text: "Kokoustila Poro is right in front of you: E to go in. Stand-up at the screen.", kind: "good" });
  }
  run.hotelStart = atHotel && !!loaded && !MEET_START && !hotelStartBlock(state);
  if (run.hotelStart) {
    commands.push({ type: "teleport", x: spawn.x, z: spawn.z, yaw: spawnYaw(g) });
    run.acc = TICK;
  }
  rig.yaw = run.hotelStart ? spawnYaw(g) : state.player.yaw;
  rig.snap();
  title.hide();
  run.playing = true;
  // Eagerly compiling the entire world can spike GPU memory on iOS during the
  // menu-to-game transition. Let WebGL compile materials as they are first used there.
  if (!TOUCH) setTimeout(() => void renderer.compileAsync?.(scene, camera).catch(() => {}), 1500);
  controls.lock();
  net.start();
  // a brand-new trip, or a saved one flying in from the title, starts at Kittilä airport, which welcomes the player to Levi on leaving
  const atAirport = !MEET_START && !!g.host.maybe("airport")?.arrive(state, !loaded);
  if (!run.hotelStart && !atAirport) g.host.get("spawnNear").begin();
  if (atAirport) hud.toast({ text: "Flight landed. Kittilä airport, 15 km from Levi.", kind: "info" });
  else if (!loaded) {
    hud.toast({ text: "Welcome to Levi. −22 °C, no sun until January.", kind: "info" });
    hud.toast({
      text: "Skis + lift pass: Ski Rental north of your hotel, a SkiBuddy hut at every lift base, or phone (P) → SkiBuddy delivers.",
      kind: "good",
      after: true,
    });
  } else if (run.hotelStart) hud.toast({ text: "Trip resumed at your hotel's door. Your liver remembers everything.", kind: "info" });
  else hud.toast({ text: "Trip resumed. Your liver remembers everything.", kind: "info" });
  const gh = atAirport ? null : run.guideFirst?.();
  if (gh) hud.toast({ text: gh, kind: "info", after: true });
};

export const replayIntro = async (g: Game): Promise<void> => {
  const { run, hud, title } = g;
  if (run.playing || run.introPlaying) return;
  run.introPlaying = true;
  const intro = await loadIntro();
  if (intro) {
    title.hide();
    hud.root.style.display = "none";
    await intro.playIntro({
      renderer: g.renderer,
      scene: g.scene,
      world: g.world,
      container: document.body,
      gfx: g.gfx,
      hide: [g.avatar.root, g.npcs.root],
      replay: true,
    });
    hud.root.style.display = "";
    title.show();
  }
  run.introPlaying = false;
  run.last = performance.now();
};
