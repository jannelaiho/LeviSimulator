import * as THREE from "three";
import { loadWorld } from "../world";
import type { PisteData } from "../types";
import { deserialize, newState, serialize, type Command, type SimInput } from "../sim";
import { HOTEL_BLOCK_TEXT, hotelStartBlock } from "../sim/hotelStart";
import { makeSimWorld } from "../player/worldAdapter";
import { Controls } from "../player/controls";
import { Avatar } from "../player/avatar";
import { NpcSystem } from "../npc";
import { DriveSystem } from "../drive";
import { BrawlGlue } from "../player/brawl";
import { PoliceGlue } from "../player/police";
import { CameraRig } from "../player/cameraRig";
import { ScreenEffects } from "../player/effects";
import { Hud } from "../ui/hud";
import { ChoiceWheel } from "../ui/choiceWheel";
import { BigMap } from "../maps/bigMap";
import { MiniMap } from "../maps/miniMap";
import { EventSystem } from "../events";
import { QuestSystem } from "../quests";
import { HelpScreen, LoadingScreen, TitleScreen } from "../ui/screens";
import { Net } from "../net";
import { WorldClock } from "../net/worldClock";
import { radioAvailable } from "../radio/api";
import { mountAudioSettings } from "../ui/audioSettings";
import { onPrefs, prefs } from "../ui/prefs";
import { InteriorSystem } from "../interiors";
import { CrimeGlue } from "../player/crime";
import { ActionKeys } from "../player/actions";
import { PromptFade } from "../player/promptFade";
import { registerBuiltinActions } from "../player/builtinActions";
import { Wheels } from "../player/wheels";
import { Phone } from "../player/phone";
import { SocialSystem } from "../social";
import { SpawnNear } from "../social/spawnNear";
import { installSocialExtras } from "../social/extras";
import { coatLook } from "../player/coatCheck";
import { Graphics, mountQualitySetting } from "../render";
import { installStaticGroups } from "../render/staticGroups";
import { flagSimGroup } from "../render/flagSim";
import { TOUCH } from "../ui/device";
import { Profiles } from "../profiles";
import { initPwa } from "../ui/pwa";
import { watchContextLoss } from "../render/contextLoss";
import { mountJoin } from "../events/join";
import { FeatureHost } from "../features/host";
import { FEATURES } from "../features/registry";
import { DEBUG, type Game } from "./game";
import { counterRows, openBooth, openCounter, overlayOpen, toggleMap } from "./overlays";
import { mountPlaySettings } from "./settings";
import { mountTouch } from "./touch";
import { loadIntro, replayIntro, startTrip } from "./trip";

/** Writes the current trip to the active save slot; does nothing before the trip has started. */
export const saveGame = (g: Game): void => {
  if (g.run.playing) g.profiles.save(g.run.state, serialize(g.run.state));
};

/** Renderer, world, the HUD shell, the player's body, the feature host and the save hooks. */
export async function bootCore(g: Game): Promise<void> {
  const app = document.getElementById("app")!;
  installStaticGroups();
  // Mobile WebKit is sensitive to GPU memory/bandwidth spikes when gameplay starts.
  // Avoid the multisampled main framebuffer and render at native resolution on touch devices.
  const renderer = new THREE.WebGLRenderer({ antialias: !TOUCH });
  renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1 : 1.5));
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

  const loading = new LoadingScreen(app);
  let world: Awaited<ReturnType<typeof loadWorld>>;
  try {
    world = await loadWorld(scene, renderer, (message) => loading.progress(message));
  } catch (e) {
    loading.error(e instanceof Error ? e.message : String(e));
    throw e;
  }
  loading.hide();
  g.world = world;
  g.gfx = new Graphics(renderer, scene);

  const f = world.features;
  g.f = f;
  g.spawn = f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  g.simWorld = makeSimWorld(world);
  g.pisteById = new Map<string, PisteData>(f.pistes.map((p) => [p.id, p]));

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
  mountQualitySetting();
  g.controls = new Controls(renderer.domElement);
  g.avatar = new Avatar(f);
  g.avatar.heightAt = (x, z) => world.heightAt(x, z);
  scene.add(g.avatar.root);
  scene.add(flagSimGroup);
  g.npcs = new NpcSystem(scene, world, app);
  g.rig = new CameraRig(camera);
  g.drive = new DriveSystem({ scene, world, npcs: g.npcs, hudRoot: g.hud.root, camera, rig: g.rig });

  g.run = {
    state: newState(g.spawn.x, g.spawn.z),
    playing: false,
    introPlaying: false,
    last: performance.now(),
    acc: 0,
    hotelStart: false,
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
    toast: (text, kind = "info") => g.hud.toast({ text, kind }),
    ui: {
      overlayOpen: () => overlayOpen(g),
      choice: g.choice,
      toggleMap: (on) => toggleMap(g, on),
      openCounter: (title, idle, line, rows, keep) => openCounter(g, title, idle, line, rows, { keep }),
    },
  });
  g.host.start();
  g.brawl = new BrawlGlue(g.npcs, world, g.commands, () => g.run.state);
  g.host.provide("brawl", g.brawl);
  g.police = new PoliceGlue(g.npcs, world, () => g.run.state, g.hud.root);

  addEventListener("beforeunload", () => saveGame(g));
  document.addEventListener("visibilitychange", () => document.hidden && saveGame(g));
  watchContextLoss(renderer.domElement, () => saveGame(g));
}

/** The title screen, the network, the interiors and the glue between crime, brawls and driving. */
export function bootSystems(g: Game): void {
  const { f, world, hud, scene, host, commands, npcs, controls, avatar, brawl, drive, rig, camera, map, simWorld } = g;
  const introMod = loadIntro();
  g.run.guideFirst = null;
  const hotelName = f.venues.find((v) => /your hotel/i.test(v.name))?.name.replace(/\s*\(your hotel\)/i, "") ?? "your hotel";
  g.title = new TitleScreen(hud.root, true, world.meta.attribution, (fresh) => void startTrip(g, introMod, fresh));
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
    start: (fresh) => void startTrip(g, introMod, fresh),
    controls,
    watchIntro: () => void replayIntro(g, introMod),
    hotel: {
      name: hotelName,
      block: (save) => {
        const st = deserialize(save);
        const why = st ? hotelStartBlock(st) : null;
        return why ? HOTEL_BLOCK_TEXT[why] : null;
      },
      start: () => void startTrip(g, introMod, false, true),
    },
  });
  host.provide("net", net);
  host.provide("worldClock", g.worldClock);
  host.provide("profiles", g.profiles);

  g.interiors = new InteriorSystem({
    world,
    outdoor: scene,
    parent: g.app,
    outdoorBubbles: npcs.bubbles,
    playerLook: () => coatLook(avatar.look),
    hooks: {
      push: (c) => commands.push(c),
      toast: (text, kind = "info") => hud.toast({ text, kind }),
      openCounter: (title, sub, entries, line) => {
        const room = g.run.state.interior?.id;
        openCounter(g, title, sub.charAt(0).toUpperCase() + sub.slice(1), line, () => counterRows(g, sub, entries), {
          keep: () => g.run.state.player.mode === "inside" && g.run.state.interior?.id === room,
        });
      },
    },
  });
  const interiors = g.interiors;
  simWorld.interior = (id) => interiors.interiorWorld(id);
  interiors.connectNet(
    () => net.remotes.map.values(),
    (id) => net.remotes.map.get(id),
    () => net.selfId,
  );
  net.interiorFlags = () => interiors.wireFlags();
  host.provide("interiors", interiors);
  brawl.connectNet(net);
  g.crime = new CrimeGlue({
    scene,
    world,
    npcs,
    avatar,
    commands,
    getState: () => g.run.state,
    hudRoot: hud.root,
    hooks: {
      choice: g.choice,
      menuOpen: () => g.choice.isOpen,
      toast: (text, kind = "info") => hud.toast({ text, kind }),
    },
  });
  const crime = g.crime;
  brawl.hooks = crime;
  brawl.indoor = interiors.fight;
  brawl.toast = (text) => hud.toast({ text, kind: "bad" });
  brawl.gunDrawn = () => !!crime.guns.drawn();
  brawl.rig = rig;
  crime.connectNet(net);
  crime.connectInteriors(interiors);
  host.provide("crime", crime);
  crime.guns.attach(rig, camera);
  crime.guns.keysTaken = () => g.wheels.isOpen;
  drive.connectNet(net, commands);
  net.chatHook = (id, nick, text, self) => interiors.chatBubble(id, nick, text, self);
  const doorOf = (id: string) => interiors.interiorWorld(id)?.door ?? null;
  g.minimap = new MiniMap(hud.root, world, net, doorOf);
  host.provide("maps", { big: map, mini: g.minimap });
  g.spawnSel = new SpawnNear({
    world,
    net,
    interiors,
    controls,
    commands,
    getState: () => g.run.state,
    hudRoot: hud.root,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    onPlaced: (yaw) => ((rig.yaw = yaw), rig.snap()),
  });
  g.spawnSel.mountTitle();
  map.others = () => {
    const out: { nick: string; x: number; z: number; color: string; inside: boolean }[] = [];
    for (const rp of net.remotes.map.values()) {
      const cur = rp.cur;
      if (!cur) continue;
      const door = cur.interior ? interiors.interiorWorld(cur.interior)?.door : null;
      if (cur.interior && !door) continue;
      out.push({
        nick: rp.nick,
        x: door ? door.x : cur.x,
        z: door ? door.z : cur.z,
        color: `#${rp.look.jacket.getHexString()}`,
        inside: !!cur.interior || cur.mode === "inside",
      });
    }
    return out;
  };
}

/** Settings, quests, the map and phone, the wheels, social features, touch controls and the way back to the title. */
export function bootUi(g: Game): void {
  const { scene, world, npcs, hud, net, commands, choice, map, help, controls, renderer, interiors, host, drive, rig, avatar, brawl, police } = g;
  mountPlaySettings(g);
  g.events = new EventSystem({ scene, world, npcs, hudRoot: hud.root, net });
  const events = g.events;
  host.provide("events", events);
  g.quests = new QuestSystem({
    scene,
    world,
    npcs,
    events,
    net,
    hudRoot: hud.root,
    mokkiDoor: () => interiors.interiorWorld("mokki")?.door ?? null,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    choice,
  });
  host.provide("quests", g.quests);

  renderer.domElement.addEventListener("click", () => {
    if (g.run.playing && !choice.isOpen && !map.isOpen && !g.phone.isOpen) controls.lock();
  });

  g.keys = new ActionKeys(commands);
  const applyHoldToggle = () => {
    g.keys.latchHolds = prefs.holdToggle;
  };
  applyHoldToggle();
  onPrefs(applyHoldToggle);
  g.promptFade = new PromptFade();
  registerBuiltinActions({ world, npcs, drive, events, interiors, openBooth: (liftName: string) => openBooth(g, liftName) });
  host.provide("keys", g.keys);

  map.onAction = (a) => {
    const state = g.run.state;
    if (a === "taxi") {
      toggleMap(g, false);
      g.phone.openApp("taxi");
    } else {
      events.onKey(a === "ping" ? "KeyL" : "KeyJ", { shiftKey: a === "arrow" } as KeyboardEvent, state, commands);
      for (const t of state.events) hud.toast(t);
      state.events.length = 0;
    }
  };
  map.onTeleport = (x, z, name) => {
    commands.push({ type: "teleport", x, z });
    toggleMap(g, false);
    rig.snap();
    hud.toast({ text: `Teleported to ${name}. (Dev magic. Don't tell the taxi drivers.)`, kind: "info" });
  };

  g.wheels = new Wheels({
    hudRoot: hud.root,
    controls,
    avatar,
    npcs,
    interiors,
    net,
    rig,
    brawl,
    commands,
    getState: () => g.run.state,
    toggleMap: (on) => toggleMap(g, on),
    toast: (text) => hud.toast({ text, kind: "info" }),
    openPhone: () => g.phone.open(),
  });
  host.provide("wheels", g.wheels);
  host.require("pee");
  police.attach({ commands, avatar, net, drive }); // cuffed pose + wire bit (after wheels / pee: chains their emote hooks), out-of-sight removals
  host.provide("police", police);
  bootPhoneAndSocial(g);
  g.touch = mountTouch(g);
  g.phone.extraApp = g.profiles.phoneApp(() => g.run.state);
  bootJoin(g);
  g.run.guideFirst = () => host.get("guide").firstHint(TOUCH);
  g.profiles.onQuit = () => {
    if (!g.run.playing) return;
    saveGame(g);
    g.phone.close();
    choice.close();
    if (map.isOpen) toggleMap(g, false);
    if (help.isOpen) help.toggle(false);
    g.run.playing = false;
    controls.unlock();
    controls.enabled = true;
    brawl.resetSequence();
    hud.root.classList.add("pregame");
    g.profiles.toTitle();
    g.title.show();
  };
}

function bootPhoneAndSocial(g: Game): void {
  const { hud, world, net, events, interiors, commands, host, drive, npcs, choice } = g;
  g.phone = new Phone({
    hudRoot: hud.root,
    controls: g.controls,
    rig: g.rig,
    world,
    net,
    events,
    interiors,
    wheels: () => g.wheels,
    commands,
    getState: () => g.run.state,
    toggleMap: (on) => toggleMap(g, on),
    toast: (text, kind = "info") => hud.toast({ text, kind }),
  });
  const phone = g.phone;
  host.provide("phone", phone);
  g.social = new SocialSystem({
    hudRoot: hud.root,
    world,
    net,
    events,
    interiors,
    commands,
    getState: () => g.run.state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    spots: () => {
      const out: { act: string; x: number; z: number; r: number; label: string; title: string }[] = [];
      const m = host.get("minigames").molkky.spot,
        i = host.get("minigames").ice.spot;
      if (m) out.push({ act: "molkky", x: m.x, z: m.z, r: 16, label: "at the mölkky court", title: "Mölkky at the village green" });
      if (i) out.push({ act: "icefish", x: i.x, z: i.z, r: 14, label: "at the ice-fishing hut", title: "Ice fishing at the hut" });
      return out;
    },
    busy: () => !!host.get("minigames").current,
    keyBusy: (code) => (code === "KeyB" && drive.usesB(g.run.state)) || (code === "KeyK" && radioAvailable(g.run.state)),
    closePhone: () => phone.close(),
    activity: (s) => {
      const r = s.shotski?.run;
      return r ? { act: "shotski", open: r.phase === "gather" && r.who.some((w) => w === -1) } : null;
    },
  });
  phone.together = (el) => g.social.fillPhone(el);
  host.provide("social", g.social);
  phone.inFrame = () => npcs.forest.animalInFrame(30);
  g.socialX = installSocialExtras({
    world,
    npcs,
    events,
    interiors,
    net,
    commands,
    bum: host.get("bum"),
    getState: () => g.run.state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    choice,
  });
}

function bootJoin(g: Game): void {
  const { scene, world, npcs, net, avatar, camera, hud, events, host, map } = g;
  g.join = mountJoin({
    scene,
    world,
    npcs,
    net,
    avatar,
    getState: () => g.run.state,
    camera,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    rules: events.rules,
    tour: events.tour,
    lastShot: () => g.phone.lastShot,
    seasonStars: () => host.get("season").stats.stars,
  });
  const join = g.join;
  host.provide("join", join);
  map.hopBusy = () =>
    host.get("minigames").current || host.get("conga").active || host.get("snowball").fight.joined
      ? "finish the game first"
      : host.get("ride").riding || host.get("tours").riding || host.get("sledHill").riding || join.bus.riding
        ? "hop off first"
        : null;
}
