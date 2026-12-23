import { openTrip } from "../events/done";
import { deserialize, leaveUnknownRoom, newState, TICK } from "../sim";
import { hotelStartBlock } from "../sim/hotelStart";
import { leaveNewFurniture } from "../sim/roomSpot";
import { MEET_ID } from "../interiors/meetroom";
import { TOUCH } from "../ui/device";
import { allBeastsHere, loadOtherBeasts } from "../npc/beast/data";
import { LoadingScreen } from "../ui/screens";
import type { Game } from "./game";
import { spawnYaw as facingDoor } from "./spawnFacing";
import { season } from "../season";
import { welcomeLine } from "../season/greeting";

export const MEET_START = new URLSearchParams(location.search).has("meet");

export const staysPut = (run: Game["run"]): boolean => MEET_START || run.resumed;

export const spawnYaw = (g: Game): number => facingDoor(g.f.venues, g.spawn);

type IntroModule = Promise<typeof import("../../../places/levi/content/intro") | null>;

const FILM_WAIT_MS = 15_000;
let introLoad: IntroModule | null = null;
export const loadIntro = (): IntroModule =>
  (introLoad ??= import("../../../places/levi/content/intro").catch((e) => (console.warn("[intro] failed to load", e), null)));

/** Nobody sets out before every animal has its body: usually they are here long before, on a slow line it shows. */
const waitForAnimals = async (g: Game): Promise<boolean> => {
  const { run } = g;
  g.title.hide(); // its keys could pick another character for this trip, or start a second try under the error
  run.introPlaying = true;
  try {
    for (;;) {
      const screen = new LoadingScreen("Waking the animals…");
      try {
        await loadOtherBeasts();
        return true;
      } catch (e) {
        console.error("[beasts] not loaded", e);
        const text = e instanceof Error ? e.message : String(e);
        const again = await new Promise<boolean>((choose) => screen.error(text, { again: () => choose(true), title: () => choose(false) }));
        if (!again) return false;
      } finally {
        screen.hide();
      }
    }
  } finally {
    run.introPlaying = false;
    run.last = performance.now();
  }
};

/** A film that breaks is logged and left out: nothing after it may wait for it. */
const showFilm = async (g: Game, replay = false): Promise<void> => {
  const { run, hud, title } = g;
  run.introPlaying = true;
  try {
    const intro = await Promise.race([loadIntro(), new Promise<null>((r) => setTimeout(r, FILM_WAIT_MS, null))]);
    if (!intro) return;
    title.hide();
    hud.root.style.display = "none";
    await intro.playIntro({
      renderer: g.renderer,
      scene: g.scene,
      world: g.world,
      container: document.body,
      gfx: g.gfx,
      hide: [g.avatar.root, g.npcs.root],
      replay,
    });
  } catch (e) {
    console.error("[intro] the film broke off", e);
  } finally {
    run.introPlaying = false;
    hud.root.style.display = "";
    run.last = performance.now();
  }
};

const backToTitle = (g: Game): void => {
  g.cover.drop();
  g.run.keepPlace = false;
  g.profiles.toTitle();
  g.title.show();
};

export const startTrip = async (g: Game, fresh: boolean, atHotel = false): Promise<void> => {
  const { run, hud, world, title, profiles, commands, rig, controls, net, scene, camera, spawn, gfx } = g;
  if (run.playing || run.introPlaying || !profiles.ensure()) return;
  const chosen = profiles.store.active;
  const saved = profiles.activeSave();
  if (!saved || !deserialize(saved)) fresh = true;
  if (fresh && !MEET_START) {
    g.cover.drop();
    title.hide();
    hud.root.style.display = "none";
    await showFilm(g);
  }
  if (!allBeastsHere() && !(await waitForAnimals(g))) return backToTitle(g);
  if (profiles.store.active !== chosen || profiles.activeSave() !== saved) {
    // an import that was still loading came in meanwhile: this trip would be written over its save
    return backToTitle(g);
  }
  const loaded = !fresh && saved ? deserialize(saved) : null;
  const state = (run.state = loaded ?? newState(spawn.x, spawn.z));
  const rooms = g.host.get("interiors");
  leaveUnknownRoom(state, (id) => !!rooms.layout(id));
  leaveNewFurniture(state, state.interior ? rooms.interiorWorld(state.interior.id) : null);
  openTrip(state);
  run.resumed = !!loaded;
  run.keepPlace &&= run.resumed;
  if (!loaded) state.player.yaw = spawnYaw(g);
  state.player.y = world.heightAt(state.player.x, state.player.z);
  profiles.begin(state, !loaded);
  const meetAt = MEET_START && !run.keepPlace && !state.interior ? rooms.interiorWorld(MEET_ID)?.door : null;
  if (meetAt) {
    state.player.x = meetAt.x - Math.sin(meetAt.yaw) * 1.0;
    state.player.z = meetAt.z - Math.cos(meetAt.yaw) * 1.0;
    state.player.y = world.heightAt(state.player.x, state.player.z);
    state.player.yaw = meetAt.yaw + Math.PI;
    hud.toast({ text: "Kokoustila Poro is right in front of you. Go in: the stand-up is at the screen.", kind: "good" });
  }
  run.hotelStart = atHotel && !!loaded && !MEET_START && !hotelStartBlock(state);
  if (run.hotelStart) {
    commands.push({ type: "teleport", x: spawn.x, z: spawn.z, yaw: spawnYaw(g), apart: true });
    run.acc = TICK;
  }
  rig.yaw = run.hotelStart ? spawnYaw(g) : state.player.yaw;
  rig.snap();
  title.hide();
  run.playing = true;
  if (!TOUCH && !run.keepPlace) setTimeout(() => void gfx.warm(scene, camera).catch(() => {}), 1500);
  controls.lock();
  net.start();
  const atAirport = !MEET_START && !run.keepPlace && !!g.host.maybe("airport")?.arrive(state, !loaded);
  if (!run.hotelStart && !run.keepPlace && !atAirport) g.host.get("spawnNear").begin();
  if (atAirport) hud.toast({ text: "Flight landed. Kittilä airport, 15 km from Levi.", kind: "info" });
  else if (!loaded) {
    hud.toast({ text: welcomeLine(season()), kind: "info" });
  } else if (run.hotelStart) hud.toast({ text: "Trip resumed at your hotel's door. Your liver remembers everything.", kind: "info" });
  else hud.toast({ text: "Trip resumed. Your liver remembers everything.", kind: "info" });
  const gh = atAirport ? null : run.guideFirst?.();
  if (gh) hud.toast({ text: gh, kind: "info", after: true });
};

export const replayIntro = async (g: Game): Promise<void> => {
  if (g.run.playing || g.run.introPlaying) return;
  await showFilm(g, true);
  g.title.show();
};
