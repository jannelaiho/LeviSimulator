import { sceneTaken } from "../cutscene/holdSkip";
import { installOpaqueSort } from "../render/opaqueSort";
import { installSight } from "../render/sight";
import * as THREE from "three";
import { findTagged } from "../place/venues";
import { loadBeasts } from "../npc/beast/data";
import { TITLE_BEASTS } from "../npc/beast/list";
import { loadWorld } from "../world";
import type { PisteData } from "../types";
import { deserialize, newState, serialize, TICK, type Command, type SimInput } from "../sim";
import { HOTEL_BLOCK_TEXT, hotelStartBlock } from "../sim/hotelStart";
import { makeSimWorld } from "../player/worldAdapter";
import { Controls } from "../player/controls";
import { Avatar } from "../player/avatar";
import { NpcSystem } from "../npc";
import { DriveSystem } from "../drive";
import { PoliceGlue } from "../player/police";
import { CameraRig } from "../player/cameraRig";
import { ScreenEffects } from "../player/effects";
import { Hud } from "../ui/hud";
import { ChoiceWheel } from "../ui/choiceWheel";
import { BigMap } from "../maps/bigMap";
import { HelpScreen, LoadingScreen, styleMessage, TitleScreen } from "../ui/screens";
import { Net } from "../net";
import { WorldClock } from "../net/worldClock";
import { closeAudioSettings, mountAudioSettings } from "../ui/audioSettings";
import { onPrefs, prefs } from "../ui/prefs";
import { ActionKeys } from "../player/actions";
import { PromptFade } from "../player/promptFade";
import { registerBuiltinActions } from "../player/builtinActions";
import { Graphics, mountQualitySetting } from "../render";
import { installStaticGroups } from "../render/staticGroups";
import { flagSimGroup } from "../render/flagSim";
import { TOUCH } from "../ui/device";
import { Profiles } from "../profiles";
import { initPwa } from "../ui/pwa";
import { watchContextLoss } from "../render/contextLoss";
import { quality } from "../render/quality";
import { artOwnsScreen } from "../art/hooks";
import { switchedStyle } from "../art/styles";
import { smoothEdgesAtBoot, watchSmoothRun } from "../render/smoothEdges";
import { FeatureHost } from "../features/host";
import { LateFeatures } from "../features/loadLate";
import { FEATURES } from "../features/registry";
import { DEBUG, type Game } from "./game";
import { openBooth, openCounter, overlayOpen, toggleMap } from "./overlays";
import { Cover } from "./cover";
import { mountArtSetting, mountCredits, mountPlaySettings } from "./settings";
import { mountTouch } from "./touch";
import { needsNewPage, openNewPage, playedSave } from "./newPage";
import { replayIntro, startTrip } from "./trip";

export const saveGame = (g: Game): boolean => !g.run.playing || g.profiles.save(g.run.state, serialize(g.run.state));

const leaveTrip = (g: Game): void => {
  const { host, choice, map, help, controls, hud } = g;
  g.run.left = playedSave(g.profiles);
  host.get("phone").close();
  closeAudioSettings();
  choice.close();
  if (map.isOpen) toggleMap(g, false);
  if (help.isOpen) help.toggle(false);
  g.run.playing = g.run.keepPlace = false;
  controls.unlock();
  controls.enabled = true;
  host.get("brawl").resetSequence();
  hud.root.classList.add("pregame");
  g.profiles.toTitle();
  g.title.show();
};

/** The other tab has the newer trip by now, so both ways on load the page again. */
const playedElsewhere = (g: Game, id: string, name: string, saved: boolean): void => {
  leaveTrip(g);
  g.net.client.stop();
  new LoadingScreen("").playedElsewhere(name, saved, {
    again: async () => {
      new LoadingScreen();
      await g.profiles.store.askOtherTabs(id);
      if (!openNewPage("play", id)) location.reload();
    },
    title: () => location.reload(),
  });
};

export async function bootCore(g: Game): Promise<void> {
  const app = document.getElementById("app")!;
  installStaticGroups();
  const antialias = !artOwnsScreen() && smoothEdgesAtBoot(TOUCH, quality.tier);
  if (TOUCH && antialias) watchSmoothRun();
  // Mobile WebKit is sensitive to GPU memory spikes at game start: pixel ratio 1 on touch.
  const renderer = new THREE.WebGLRenderer({ antialias });
  renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1 : 1.5));
  installOpaqueSort(renderer);
  installSight();
  renderer.debug.checkShaderErrors = import.meta.env.DEV || location.search.includes("shadercheck");
  renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.className = "gl";
  app.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(prefs.fov, innerWidth / innerHeight, 0.3, 8000);
  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });
  g.app = app;
  g.renderer = renderer;
  g.scene = scene;
  g.camera = camera;

  const switched = switchedStyle();
  const loading = (g.loading = new LoadingScreen(switched ? styleMessage(switched) : undefined));
  const beasts = loadBeasts(TITLE_BEASTS);
  const world = await loadWorld(scene, renderer, (message, amount) => loading.progress(message, amount));
  await beasts;
  g.world = world;
  g.gfx = new Graphics(renderer, scene);

  const f = world.features;
  g.f = f;
  g.spawn = f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  g.simWorld = makeSimWorld(world);
  g.pisteById = new Map<string, PisteData>(f.pistes.map((p) => [p.id, p]));

  g.cover = new Cover({
    show: (message) => {
      const screen = new LoadingScreen(message);
      return () => screen.hide();
    },
    covered: (on) => g.hud.holdToasts(on),
    stepNow: () => {
      g.run.acc = TICK;
    },
    playing: () => g.run.playing,
    held: () => g.run.introPlaying,
    // Phones keep their memory for what is drawn: the first picture builds just that, behind the loading screen.
    warm: () => (TOUCH ? Promise.resolve() : g.gfx.warm(scene, camera)),
  });
  g.effects = new ScreenEffects(renderer.domElement, app);
  g.hud = new Hud(app);
  g.choice = new ChoiceWheel(g.hud.root, {
    shown: (spec) => {
      if (spec.line !== undefined) g.run.state.venueLine = spec.line;
    },
    opened: () => {
      g.controls.unlock();
      g.controls.enabled = false;
    },
    closed: () => {
      g.controls.enabled = true;
      g.controls.lock();
    },
  });
  g.map = new BigMap(g.hud.root, world);
  g.help = new HelpScreen(g.hud.root);
  mountAudioSettings();
  mountArtSetting(
    () => g.run.playing,
    () => saveGame(g),
  );
  mountQualitySetting();
  g.controls = new Controls(renderer.domElement);
  g.avatar = new Avatar(f);
  g.avatar.heightAt = (x, z) => world.heightAt(x, z);
  scene.add(g.avatar.root);
  scene.add(flagSimGroup);
  g.npcs = new NpcSystem(scene, world, app);
  g.rig = new CameraRig(camera);
  g.drive = new DriveSystem({ scene, world, npcs: g.npcs, hudRoot: g.hud.root, camera, rig: g.rig, avatar: g.avatar });

  g.run = {
    state: newState(g.spawn.x, g.spawn.z),
    playing: false,
    introPlaying: false,
    last: performance.now(),
    acc: 0,
    resumed: false,
    hotelStart: false,
    keepPlace: false,
    left: null,
    filmSeen: false,
    timeScale: 1,
    virtMs: 0,
    guideFirst: null,
  };
  g.commands = [] as Command[];
  g.input = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 } as SimInput;
  g.host = new FeatureHost(FEATURES, {
    app,
    renderer,
    scene,
    camera,
    gfx: g.gfx,
    world,
    simWorld: g.simWorld,
    hud: g.hud,
    controls: g.controls,
    avatar: g.avatar,
    npcs: g.npcs,
    rig: g.rig,
    drive: g.drive,
    commands: g.commands,
    debugOn: DEBUG,
    state: () => g.run.state,
    playing: () => g.run.playing,
    active: () => g.run.playing && !g.run.introPlaying,
    push: (c) => g.commands.push(c),
    toast: (text, kind = "info", life) => g.hud.toast({ text, kind, life }),
    ui: {
      overlayOpen: () => overlayOpen(g),
      choice: g.choice,
      map: g.map,
      toggleMap: (on) => toggleMap(g, on),
      jump: (message, go) => g.cover.jump(message, go),
      openCounter: (title, idle, line, rows, keep) => openCounter(g, title, idle, line, rows, { keep }),
    },
  });
  g.late = new LateFeatures(g.host);
  g.host.start();
  g.police = new PoliceGlue(g.npcs, world, () => g.run.state, g.hud.root);

  addEventListener("beforeunload", () => saveGame(g));
  document.addEventListener("visibilitychange", () => document.hidden && saveGame(g));
  watchContextLoss(renderer.domElement, () => saveGame(g));
}

export function bootSystems(g: Game): void {
  const { f, world, hud, scene, host, commands, npcs, controls, avatar, drive, map } = g;
  g.run.guideFirst = null;
  const hotelName = findTagged(f.venues, "playerHotel")?.name.replace(/\s*\(your hotel\)/i, "") ?? "your hotel";
  g.title = new TitleScreen(hud.root, true, world.meta.attribution, (fresh) => g.profiles.playActive(fresh ? "fresh" : "play"));
  initPwa(g.title.slot.parentElement);
  host.provide("title", g.title);

  g.net = new Net({ scene, world, hudRoot: hud.root, bubbles: npcs.bubbles, controls, toast: (t) => hud.toast(t), titleSlot: g.title.slot, avatar });
  const net = g.net;
  g.worldClock = new WorldClock();
  g.profiles = new Profiles({
    titleSlot: g.title.slot,
    hudRoot: hud.root,
    avatar,
    net,
    start: (fresh) => void startTrip(g, fresh),
    unsaved: () =>
      hud.toast({
        text: "This browser won't save your trip: its storage is full or blocked. Free some space and saving goes on by itself.",
        kind: "bad",
      }),
    lastSave: () => saveGame(g),
    taken: (id, name, saved) => playedElsewhere(g, id, name, saved),
    needsNewPage: (how) => needsNewPage(g.run, g.profiles.activeSave(), how),
    openNewPage,
    controls,
    watchIntro: () => void replayIntro(g),
    hotel: {
      name: hotelName,
      block: (save) => {
        const st = deserialize(save);
        const why = st ? hotelStartBlock(st) : null;
        return why ? HOTEL_BLOCK_TEXT[why] : null;
      },
      start: () => void startTrip(g, false, true),
    },
  });
  host.provide("net", net);
  host.provide("worldClock", g.worldClock);
  host.provide("profiles", g.profiles);

  drive.connectNet(net, commands);
  host.provide("maps", { big: map });
}

export function bootUi(g: Game): void {
  const { world, npcs, hud, net, commands, choice, map, controls, renderer, host, drive, rig, avatar, police } = g;
  mountPlaySettings(g);
  mountCredits(world.meta.attribution);
  const events = host.get("events");

  renderer.domElement.addEventListener("click", () => {
    const phone = host.get("phone");
    if (g.run.playing && (!phone.isOpen || phone.selfie)) controls.lock();
  });
  // a photo still waiting to be posted needs the mouse
  controls.mouseNeeded = () => choice.isOpen || map.isOpen || (host.get("phone").feed.sheetOpen && !sceneTaken());

  g.keys = new ActionKeys(commands);
  const applyHoldToggle = () => {
    g.keys.latchHolds = prefs.holdToggle;
  };
  applyHoldToggle();
  onPrefs(applyHoldToggle);
  g.promptFade = new PromptFade();
  registerBuiltinActions({ world, npcs, drive, events, interiors: host.get("interiors"), openBooth: (liftName: string) => openBooth(g, liftName) });
  host.provide("keys", g.keys);

  map.onAction = (a) => {
    const state = g.run.state;
    if (a === "taxi") {
      toggleMap(g, false);
      host.get("phone").openApp("taxi");
    } else {
      if (a === "ping") events.dropPing(state);
      else events.onKey("KeyJ", { shiftKey: a === "arrow" } as KeyboardEvent, state, commands);
      for (const t of state.events) hud.toast(t);
      state.events.length = 0;
    }
  };
  map.onTeleport = (x, z, name) => {
    g.cover.jump(`Teleporting to ${name}…`, () => {
      commands.push({ type: "teleport", x, z });
      rig.snap();
    });
    toggleMap(g, false);
    hud.toast({ text: `Teleported to ${name}. Don't tell the taxi drivers.`, kind: "info" });
  };

  host.require("pee");
  police.attach({ commands, avatar, net, drive }); // cuffed pose + wire bit (after wheels / pee: chains their emote hooks), out-of-sight removals
  host.provide("police", police);
  g.touch = mountTouch(g);
  g.run.guideFirst = () => host.get("guide").firstHint(TOUCH);
  g.profiles.onQuit = () => {
    if (!g.run.playing) return;
    saveGame(g);
    if (g.profiles.playing) g.profiles.cloud?.leave(g.profiles.playing);
    leaveTrip(g);
  };
}
