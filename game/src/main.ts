import * as THREE from "three";
import "./ui/style.css";
import { loadWorld } from "./world";
import type { PisteData } from "./types";
import {
  deserialize,
  hourOfDay,
  newState,
  serialize,
  step,
  TICK,
  venueMenu,
  type Command,
  type ItemId,
  type ActionId,
  type SimInput,
  type SimState,
} from "./sim";
import { HOTEL_BLOCK_TEXT, hotelStartBlock } from "./sim/hotelStart";
import type { MenuEntry } from "./sim/items";
import { makeSimWorld } from "./player/worldAdapter";
import { Controls } from "./player/controls";
import { Avatar } from "./player/avatar";
import { NpcSystem } from "./npc";
import { DriveSystem } from "./drive";
import { Impacts } from "./drive/impacts";
import { BrawlGlue } from "./player/brawl";
import { PoliceGlue } from "./player/police";
import { CameraRig } from "./player/cameraRig";
import { ScreenEffects } from "./player/effects";
import { Hud, escapeHtml } from "./ui/hud";
import { stripEmoji } from "./ui/theme";
import { ChoiceWheel } from "./ui/choiceWheel";
import { COUNTER_GROUPS, COUNTER_REST, counterChoices, leavesCounter, type CounterChoice } from "./ui/counterChoices";
import { priceOf } from "./sim/party";
import { TrailMap } from "./ui/map";
import { Minimap } from "./ui/minimap";
import { BigMap } from "./maps/bigMap";
import { MiniMap } from "./maps/miniMap";
import { MAPREWORK_ENABLED } from "./flags";
import { CONTEXT_HINTS_ENABLED } from "./flags";
import { EventSystem } from "./events";
import { QuestSystem } from "./quests";
import { HelpScreen, LoadingScreen, TitleScreen } from "./ui/screens";
import { Net } from "./net";
import { WorldClock } from "./net/worldClock";
import { audio } from "./audio";
import { radioAvailable } from "./radio/api";
import { addSettingSlider, addSettingToggle, closeAudioSettings, mountAudioSettings } from "./ui/audioSettings";
import { onPrefs, prefs, setPrefs } from "./ui/prefs";
import { InteriorSystem } from "./interiors";
import { CarryView } from "./player/carry";
import { CrimeGlue } from "./player/crime";
import { ThrowGlue } from "./player/throwables";
import { ActionKeys, promptFor, setViewYaw, touchTagsE, preferE } from "./player/actions";
import { focusE, current as currentAction, debugTargets, focusEAction, isIdleOption } from "./player/actions";
import { PromptFade, isStandingE, isAmbientE } from "./player/promptFade";
import { buttSlide, registerBuiltinActions } from "./player/builtinActions";
import { Wheels } from "./player/wheels";
import { CongaGlue } from "./player/conga";
import { XC_ENABLED } from "./flags";
import { startBackgroundTicker } from "./ui/bgTicker";
import { Phone } from "./player/phone";
import { Notifier } from "./ui/notif";
import { SkiHire } from "./player/skiHire";
import { skiHireMenu } from "./sim/skiHire";
import { skisAway } from "./sim/skiStash";
import { SocialSystem } from "./social";
import { Meetup } from "./social/meetup";
import { MEET_ID } from "./interiors/meetroom";
import { MEETUP_ENABLED } from "./flags";
import { SpawnNear } from "./social/spawnNear";
import { installSocialExtras } from "./social/extras";
import { coatLook } from "./player/coatCheck";
import { Graphics, mountQualitySetting } from "./render";
import { weatherFrame } from "./render/weather";
import { flagSimGroup, updateFlagSims } from "./render/flagSim";
import { SinkSmoother, skiSinkAt, snowSinkAt } from "./fx/snowDepth";
import { HuntGlue } from "./player/hunting";
import { markerCtx, mountMarkerSetting } from "./ui/markers";
import { TOUCH } from "./ui/device";
import { Minigames } from "./minigames";
import { Profiles } from "./profiles";
import { ShotSkiGlue } from "./player/shotski";
import { TouchControls } from "./ui/touch";
import { initPwa } from "./ui/pwa";
import { capFog, distanceCull, restoreCull } from "./render/budget";
import { watchContextLoss } from "./render/contextLoss";
import { SnowballGlue } from "./snowball";
import { SNOWBALL_ENABLED } from "./flags";
import { FootKnock } from "./props/footKnock";
import { Scores } from "./scores";
import { SCORES_ENABLED } from "./flags";
import { ACHIEVEMENTS_ENABLED } from "./flags";
import { DAILY_ENABLED } from "./flags";
import { ToursGlue } from "./tours";
import { TOURS_ENABLED } from "./flags";
import { GUIDE_ENABLED } from "./flags";
import { Guide } from "./guide";
import { ReindeerRide } from "./player/reindeerRide";
import { RIDE_ENABLED } from "./flags";
import { SledHill } from "./sledhill";
import { SLEDHILL_ENABLED } from "./flags";
import { mountJoin } from "./events/join";
import { JOIN_ENABLED } from "./flags";
import { CLIMB_ENABLED } from "./flags";
import { climbBusy, ladderClimbing } from "./sim/climb";
import { THINGS_ENABLED } from "./flags";
import { LOOT_ENABLED } from "./flags";
import { EQUIP_ENABLED } from "./flags";
import { LootGlue } from "./loot";
import { FeatureHost } from "./features/host";
import { FEATURES } from "./features/registry";
import type { FrameInfo, TickInfo } from "./features/context";

async function main(): Promise<void> {
  const app = document.getElementById("app")!;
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

  const loading = new LoadingScreen(app);
  let world: Awaited<ReturnType<typeof loadWorld>>;
  try {
    world = await loadWorld(scene, renderer, (message) => loading.progress(message));
  } catch (e) {
    loading.error(e instanceof Error ? e.message : String(e));
    throw e;
  }
  loading.hide();
  const gfx = new Graphics(renderer, scene);

  const f = world.features;
  const spawn = f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  const simWorld = makeSimWorld(world);
  const pisteById = new Map<string, PisteData>(f.pistes.map((p) => [p.id, p]));

  const effects = new ScreenEffects(renderer.domElement, app);
  const hud = new Hud(app);
  const choice = new ChoiceWheel(hud.root, {
    shown: (spec) => {
      if (spec.line !== undefined) state.venueLine = spec.line;
    },
    opened: () => {
      controls.unlock();
      controls.enabled = false;
    },
    closed: () => {
      controls.enabled = true;
      controls.lock();
    },
  });
  const bigMap = MAPREWORK_ENABLED ? new BigMap(hud.root, world) : null;
  const map = bigMap ?? new TrailMap(hud.root, f, world.meta);
  const help = new HelpScreen(hud.root);
  mountAudioSettings();
  mountQualitySetting();
  const controls = new Controls(renderer.domElement);
  const avatar = new Avatar(f);
  avatar.heightAt = (x, z) => world.heightAt(x, z);
  scene.add(avatar.root);
  scene.add(flagSimGroup);
  const npcs = new NpcSystem(scene, world, document.body);
  const rig = new CameraRig(camera);
  const drive = new DriveSystem({ scene, world, npcs, hudRoot: hud.root, camera, rig });
  const impacts = new Impacts({ scene, world, simWorld, npcs, drive, avatar, getState: () => state });
  const carry = new CarryView(scene, world, avatar);

  let state: SimState = newState(spawn.x, spawn.z);
  const commands: Command[] = [];
  const input: SimInput = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  let playing = false;
  let introPlaying = false;
  const prev = { x: 0, y: 0, z: 0 };
  const overlayOpen = (): boolean => choice.isOpen || map.isOpen || help.isOpen || !!host.maybe("phone")?.isOpen || !!host.maybe("things")?.boardOpen;
  const host = new FeatureHost(FEATURES, {
    app,
    renderer,
    scene,
    camera,
    gfx,
    world,
    simWorld,
    hud,
    controls,
    avatar,
    npcs,
    rig,
    drive,
    commands,
    debugOn: import.meta.env.DEV || location.search.includes("debug"),
    state: () => state,
    playing: () => playing,
    active: () => playing && !introPlaying,
    push: (c) => commands.push(c),
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    ui: {
      overlayOpen: () => overlayOpen(),
      choice,
      toggleMap: (on) => toggleMap(on),
    },
  });
  host.start();
  const brawl = new BrawlGlue(npcs, world, commands, () => state);
  host.provide("brawl", brawl);
  const police = new PoliceGlue(npcs, world, () => state, hud.root);

  const save = () => {
    if (playing) profiles.save(state, serialize(state));
  };
  addEventListener("beforeunload", save);
  document.addEventListener("visibilitychange", () => document.hidden && save());
  watchContextLoss(renderer.domElement, save);

  const spawnYaw = (): number => {
    let best = null as (typeof f.venues)[number] | null;
    let bd = 15;
    for (const v of f.venues) {
      const d = Math.hypot(v.door[0] - spawn.x, v.door[1] - spawn.z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    if (!best) return 0;
    const dx = best.door[0] - best.x;
    const dz = best.door[1] - best.z;
    return Math.atan2(-dx, -dz);
  };

  const MEET_START = new URLSearchParams(location.search).has("meet");
  const introMod = import("./intro").catch((e) => (console.warn("[intro] failed to load", e), null));
  let guideFirst: (() => string | null) | null = null;
  let hotelStart = false;
  const startTrip = async (fresh: boolean, atHotel = false): Promise<void> => {
    if (playing || introPlaying || !profiles.ensure()) return;
    const saved = profiles.activeSave();
    if (!saved || !deserialize(saved)) fresh = true;
    if (fresh && !MEET_START) {
      title.hide();
      hud.root.style.display = "none";
      introPlaying = true;
      const intro = await introMod;
      if (intro) await intro.playIntro({ renderer, scene, world, container: document.body, gfx, hide: [avatar.root, npcs.root] });
      introPlaying = false;
      hud.root.style.display = "";
      last = performance.now();
    }
    const loaded = !fresh && saved ? deserialize(saved) : null;
    state = loaded ?? newState(spawn.x, spawn.z);
    if (!loaded) state.player.yaw = spawnYaw();
    state.player.y = world.heightAt(state.player.x, state.player.z);
    profiles.begin(state, !loaded);
    const meetAt = MEET_START && !state.interior ? interiors.interiorWorld(MEET_ID)?.door : null;
    if (meetAt) {
      state.player.x = meetAt.x - Math.sin(meetAt.yaw) * 1.0;
      state.player.z = meetAt.z - Math.cos(meetAt.yaw) * 1.0;
      state.player.y = world.heightAt(state.player.x, state.player.z);
      state.player.yaw = meetAt.yaw + Math.PI;
      hud.toast({ text: "Kokoustila Poro is right in front of you: E to go in. Stand-up at the screen.", kind: "good" });
    }
    hotelStart = atHotel && !!loaded && !MEET_START && !hotelStartBlock(state);
    if (hotelStart) {
      commands.push({ type: "teleport", x: spawn.x, z: spawn.z, yaw: spawnYaw() });
      acc = TICK;
    }
    rig.yaw = hotelStart ? spawnYaw() : state.player.yaw;
    rig.snap();
    title.hide();
    playing = true;
    // Eagerly compiling the entire world can spike GPU memory on iOS during the
    // menu-to-game transition. Let WebGL compile materials as they are first used there.
    if (!TOUCH) setTimeout(() => void renderer.compileAsync?.(scene, camera).catch(() => {}), 1500);
    controls.lock();
    net.start();
    if (!hotelStart) spawnSel.begin();
    if (!loaded) {
      hud.toast({ text: "Welcome to Levi. −22 °C, no sun until January.", kind: "info" });
      hud.toast({
        text: "Skis + lift pass: Ski Rental north of your hotel, a SkiBuddy hut at every lift base, or phone (P) → SkiBuddy delivers.",
        kind: "good",
        after: true,
      });
    } else if (hotelStart) hud.toast({ text: "Trip resumed at your hotel's door. Your liver remembers everything.", kind: "info" });
    else hud.toast({ text: "Trip resumed. Your liver remembers everything.", kind: "info" });
    const gh = guideFirst?.();
    if (gh) hud.toast({ text: gh, kind: "info", after: true });
  };
  const replayIntro = async (): Promise<void> => {
    if (playing || introPlaying) return;
    introPlaying = true;
    const intro = await introMod;
    if (intro) {
      title.hide();
      hud.root.style.display = "none";
      await intro.playIntro({ renderer, scene, world, container: document.body, gfx, hide: [avatar.root, npcs.root], replay: true });
      hud.root.style.display = "";
      title.show();
    }
    introPlaying = false;
    last = performance.now();
  };
  const hotelName = f.venues.find((v) => /your hotel/i.test(v.name))?.name.replace(/\s*\(your hotel\)/i, "") ?? "your hotel";
  const title = new TitleScreen(hud.root, true, world.meta.attribution, (fresh) => void startTrip(fresh));
  initPwa(title.slot.parentElement);

  const net = new Net({ scene, world, hudRoot: hud.root, bubbles: npcs.bubbles, controls, toast: (t) => hud.toast(t), titleSlot: title.slot, avatar });
  const worldClock = new WorldClock();
  const profiles = new Profiles({
    titleSlot: title.slot,
    hudRoot: hud.root,
    avatar,
    net,
    start: (fresh) => void startTrip(fresh),
    watchIntro: () => void replayIntro(),
    hotel: {
      name: hotelName,
      block: (save) => {
        const st = deserialize(save);
        const why = st ? hotelStartBlock(st) : null;
        return why ? HOTEL_BLOCK_TEXT[why] : null;
      },
      start: () => void startTrip(false, true),
    },
  });
  host.provide("net", net);
  host.provide("worldClock", worldClock);
  host.provide("profiles", profiles);
  const playerSink = new SinkSmoother();

  const interiors = new InteriorSystem({
    world,
    outdoor: scene,
    parent: app,
    outdoorBubbles: npcs.bubbles,
    playerLook: () => coatLook(avatar.look),
    hooks: {
      push: (c) => commands.push(c),
      toast: (text, kind = "info") => hud.toast({ text, kind }),
      openCounter: (title, sub, entries, line) => {
        const room = state.interior?.id;
        openCounter(title, sub.charAt(0).toUpperCase() + sub.slice(1), line, () => counterRows(sub, entries), {
          keep: () => state.player.mode === "inside" && state.interior?.id === room,
        });
      },
    },
  });
  simWorld.interior = (id) => interiors.interiorWorld(id);
  interiors.connectNet(
    () => net.remotes.map.values(),
    (id) => net.remotes.map.get(id),
    () => net.selfId,
  );
  net.interiorFlags = () => interiors.wireFlags();
  host.provide("interiors", interiors);
  brawl.connectNet(net);
  const crime = new CrimeGlue({
    scene,
    world,
    npcs,
    avatar,
    commands,
    getState: () => state,
    hudRoot: hud.root,
    hooks: {
      choice,
      menuOpen: () => choice.isOpen,
      toast: (text, kind = "info") => hud.toast({ text, kind }),
    },
  });
  brawl.hooks = crime;
  brawl.indoor = interiors.fight;
  brawl.toast = (text) => hud.toast({ text, kind: "bad" });
  brawl.gunDrawn = () => !!crime.guns.drawn();
  brawl.rig = rig;
  crime.connectNet(net);
  crime.connectInteriors(interiors);
  host.provide("crime", crime);
  const throws = new ThrowGlue({
    scene,
    world,
    npcs,
    avatar,
    interiors,
    crime,
    rig,
    commands,
    getState: () => state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
  });
  throws.connectNet(net);
  host.provide("throws", throws);
  crime.guns.attach(rig, camera);
  crime.guns.keysTaken = () => wheels.isOpen;
  drive.connectNet(net, commands);
  impacts.connectNet(net);
  net.chatHook = (id, nick, text, self) => interiors.chatBubble(id, nick, text, self);
  const doorOf = (id: string) => interiors.interiorWorld(id)?.door ?? null;
  const miniMap = MAPREWORK_ENABLED ? new MiniMap(hud.root, world, net, doorOf) : null;
  const minimap = miniMap ?? new Minimap(hud.root, world, (map as TrailMap).layer, net, doorOf);
  host.provide("maps", bigMap && miniMap ? { big: bigMap, mini: miniMap } : null);
  const spawnSel = new SpawnNear({
    world,
    net,
    interiors,
    controls,
    commands,
    getState: () => state,
    hudRoot: hud.root,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    onPlaced: (yaw) => ((rig.yaw = yaw), rig.snap()),
  });
  spawnSel.mountTitle();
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
  addSettingToggle(
    "Minimap (− / = zoom)",
    () => minimap.visible,
    (on) => minimap.setOn(on),
  );
  addSettingToggle(
    "Invert mouse Y",
    () => prefs.invertY,
    (on) => setPrefs({ invertY: on }),
  );
  addSettingToggle(
    "Invert mouse X",
    () => prefs.invertX,
    (on) => setPrefs({ invertX: on }),
  );
  addSettingSlider(
    "Mouse sensitivity",
    0.3,
    2.5,
    0.05,
    () => prefs.sens,
    (v) => setPrefs({ sens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "Field of view",
    50,
    90,
    1,
    () => prefs.fov,
    (v) => setPrefs({ fov: v }),
    (v) => `${v}°`,
  );
  addSettingToggle(
    "Drunk camera sway",
    () => prefs.shake,
    (on) => setPrefs({ shake: on }),
  );
  addSettingSlider(
    "Aim sensitivity",
    0.3,
    2,
    0.05,
    () => prefs.aimSens,
    (v) => setPrefs({ aimSens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "Scope sensitivity",
    0.3,
    2,
    0.05,
    () => prefs.scopeSens,
    (v) => setPrefs({ scopeSens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "Aim: hold / toggle",
    0,
    1,
    1,
    () => (prefs.aimToggle ? 1 : 0),
    (v) => setPrefs({ aimToggle: v >= 0.5 }),
    (v) => (v >= 0.5 ? "toggle" : "hold"),
  );
  mountMarkerSetting();
  const applyFov = () => {
    if (rig.aim > 0.001) return;
    camera.fov = prefs.fov;
    camera.updateProjectionMatrix();
  };
  applyFov();
  onPrefs(applyFov);
  const events = new EventSystem({ scene, world, npcs, hudRoot: hud.root, net });
  host.provide("events", events);
  const quests = new QuestSystem({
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

  host.provide("quests", quests);

  renderer.domElement.addEventListener("click", () => {
    if (playing && !choice.isOpen && !map.isOpen && !phone.isOpen) controls.lock();
  });

  const pickEntry = (e: MenuEntry) => {
    if (crime.onPick(e)) return;
    if (hunt.onPick(e)) return;
    if (shotski.onPick(e)) return;
    if (skiHire.onPick(e)) return;
    if (e.kind === "item") commands.push({ type: "buy", item: e.id as ItemId });
    else commands.push({ type: "act", action: e.id as ActionId });
    interiors.onPick(e);
  };
  const openCounter = (
    title: string,
    idle: string,
    line: string | undefined,
    rows: () => MenuEntry[],
    o: { keep?: () => boolean; onLeave?: () => void; leaves?: boolean } = {},
  ) => {
    const build = () => counterChoices(rows(), state.stats.money, (id) => priceOf(state, id, simWorld));
    choice.open<CounterChoice>({
      title,
      idle,
      line,
      choices: build(),
      groups: COUNTER_GROUPS,
      rest: COUNTER_REST,
      stay: true,
      wallet: true,
      rebuild: build,
      keep: o.keep,
      leaves: (c) => o.leaves !== false && leavesCounter(c.entry),
      onPick: (c) => pickEntry(c.entry),
      onLeave: o.onLeave,
    });
  };
  const counterRows = (sub: string, rows: MenuEntry[]) => shotski.extendMenu(sub, hunt.extendMenu(sub, crime.extendMenu(sub, rows)));
  const openBooth = (liftName: string) => {
    const at = { x: state.player.x, z: state.player.z };
    openCounter(
      `Ticket booth · ${liftName}`,
      "Lift tickets & rental",
      '"Day pass? Rental? Both? Cash is fine, card is finer."',
      () => [...skiHireMenu(state).filter((m) => m.kind === "action"), ...venueMenu("booth")],
      { keep: () => Math.hypot(state.player.x - at.x, state.player.z - at.z) < 6 },
    );
  };

  const keys = new ActionKeys(commands);
  const promptFade = new PromptFade();
  let promptAll = "";
  let stillSince = 0;
  // desktop: the melee keys on the prompt line for a few seconds when a fight starts (at most once per fight,
  const FIGHT_HINT_S = 4,
    FIGHT_HINT_GAP = 75,
    FIGHT_OVER_S = 10;
  const FIGHT_HINT = "<b>F</b>: Punch · <b>V</b>: Kick · <b>G</b>: Shove · <b>Hold G</b>: Guard";
  let fightSeen = -1e9,
    fightHintAt = -1e9;
  if (import.meta.env.DEV || location.search.includes("debug")) {
    Object.assign(window, {
      __leviPromptAll: () => promptAll.replace(/<[^>]+>/g, ""),
      __leviTargets: () => debugTargets(state),
    });
  }
  registerBuiltinActions({ world, npcs, drive, events, interiors, openBooth });
  host.provide("keys", keys);
  const brushHeld = () => (keys.holding("E")?.id === "vehicle" && controls.down("KeyE")) || (keys.holding("Q")?.id === "drive" && controls.down("KeyQ"));

  const toggleMap = (on: boolean) => {
    keys.cancel(state);
    events.showScheduleIn(on ? map.schedule : null);
    if (on) {
      map.open(state.player.x, state.player.z, state.player.yaw);
      controls.unlock();
      controls.enabled = false;
    } else {
      map.close();
      controls.enabled = true;
      controls.lock();
    }
  };
  map.onAction = (a) => {
    if (a === "taxi") {
      toggleMap(false);
      phone.openApp("taxi");
    } else {
      events.onKey(a === "ping" ? "KeyL" : "KeyJ", { shiftKey: a === "arrow" } as KeyboardEvent, state, commands);
      for (const t of state.events) hud.toast(t);
      state.events.length = 0;
    }
  };
  map.onTeleport = (x, z, name) => {
    commands.push({ type: "teleport", x, z });
    toggleMap(false);
    rig.snap();
    hud.toast({ text: `Teleported to ${name}. (Dev magic. Don't tell the taxi drivers.)`, kind: "info" });
  };

  const wheels = new Wheels({
    hudRoot: hud.root,
    controls,
    avatar,
    npcs,
    interiors,
    net,
    rig,
    brawl,
    commands,
    getState: () => state,
    toggleMap,
    toast: (text) => hud.toast({ text, kind: "info" }),
    openPhone: () => phone.open(),
  });
  host.provide("wheels", wheels);
  host.require("pee");
  police.attach({ commands, avatar, net, drive }); // cuffed pose + wire bit (after wheels / pee: chains their emote hooks), out-of-sight removals
  host.provide("police", police);
  host.require("bear", "moose", "forest");
  const hunt = new HuntGlue({
    npcs,
    guns: crime.guns,
    world,
    blood: crime.blood,
    commands,
    getState: () => state,
    toast: (text, kind) => hud.toast({ text, kind }),
    hudRoot: hud.root,
    lastShot: () => phone.lastShot,
  });
  hunt.connectNet(net);
  const minigames = new Minigames({
    scene,
    world,
    npcs,
    rig,
    controls,
    commands,
    getState: () => state,
    hudRoot: hud.root,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    avatar,
  });
  const shotski = new ShotSkiGlue({
    scene,
    world,
    simWorld,
    npcs,
    avatar,
    interiors,
    net,
    commands,
    getState: () => state,
    hudRoot: hud.root,
    rig,
    hooks: {
      openCounter: (title, idle, line, rows, keep) => openCounter(title, idle, line, rows, { keep }),
    },
  });
  host.provide("minigames", minigames);
  host.provide("shotski", shotski);
  const conga = new CongaGlue({
    world,
    npcs,
    net,
    avatar,
    interiors,
    commands,
    getState: () => state,
    hudRoot: hud.root,
    wheels,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
  });
  host.provide("conga", conga);
  const phone = new Phone({
    hudRoot: hud.root,
    controls,
    rig,
    world,
    net,
    events,
    interiors,
    wheels: () => wheels,
    commands,
    getState: () => state,
    toggleMap,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
  });
  host.provide("phone", phone);
  const social = new SocialSystem({
    hudRoot: hud.root,
    world,
    net,
    events,
    interiors,
    commands,
    getState: () => state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    spots: () => {
      const out: { act: string; x: number; z: number; r: number; label: string; title: string }[] = [];
      const m = minigames.molkky.spot,
        i = minigames.ice.spot;
      if (m) out.push({ act: "molkky", x: m.x, z: m.z, r: 16, label: "at the mölkky court", title: "Mölkky at the village green" });
      if (i) out.push({ act: "icefish", x: i.x, z: i.z, r: 14, label: "at the ice-fishing hut", title: "Ice fishing at the hut" });
      return out;
    },
    busy: () => !!minigames.current,
    keyBusy: (code) => (code === "KeyB" && drive.usesB(state)) || (code === "KeyK" && radioAvailable(state)),
    closePhone: () => phone.close(),
    activity: (s) => {
      const r = s.shotski?.run;
      return r ? { act: "shotski", open: r.phase === "gather" && r.who.some((w) => w === -1) } : null;
    },
  });
  phone.together = (el) => social.fillPhone(el);
  const notifier = new Notifier({
    hudRoot: hud.root,
    open: (app, item) => phone.openAt(app, item),
    phoneOpen: () => phone.isOpen,
    covered: () => overlayOpen() || wheels.isOpen,
  });
  phone.homeExtra = (scr) => notifier.fillHome(scr);
  phone.notifKey = () => notifier.openKey();
  phone.onShow = (app) => notifier.seen(app);
  if (location.search.includes("debug")) Object.assign(window, { __leviNotif: notifier });
  host.provide("notifier", notifier);
  phone.inFrame = () => npcs.forest.animalInFrame(30);
  const socialX = installSocialExtras({
    world,
    npcs,
    events,
    interiors,
    net,
    commands,
    bum: host.get("bum"),
    getState: () => state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    choice,
  });
  shotski.onOpenSlots = (x, z, interior, free) => {
    const door = interior ? interiors.interiorWorld(interior)?.door : null;
    social.offer("shotski", door ? door.x : x, door ? door.z : z, interior ?? "", { need: free, quiet: true });
  };
  const touch = TOUCH
    ? new TouchControls({
        controls,
        canvas: renderer.domElement,
        wheels,
        ctx: () => ({
          playing: playing && !introPlaying,
          overlay: overlayOpen(),
          wheel: wheels.isOpen,
          game: events.karaoke.active ? "karaoke" : minigames.current || interiors.bar.busy ? "game" : null,
          e: brawl.down || state.blackout ? "" : promptFor("E", state),
          q: brawl.down || state.blackout ? "" : promptFor("Q", state),
          c: EQUIP_ENABLED && !brawl.down && !state.blackout ? promptFor("C", state) : "",
          gun: !!crime.guns.drawn(),
          throw: throws.canThrow(),
          mode: state.player.mode,
          shotski: !!state.shotski?.run,
          xc: XC_ENABLED && state.player.mode === "ski" && !!state.stats.xcSkis && !state.player.butt,
          mg: events.karaoke.active
            ? "karaoke"
            : minigames.current === minigames.ice
              ? "ice"
              : minigames.current === minigames.molkky
                ? minigames.molkky.phase === "pick"
                  ? "pick"
                  : "molkky"
                : interiors.bar.busy
                  ? interiors.bar.ui.isPicking
                    ? "pick"
                    : interiors.bar.darts.running
                      ? "darts"
                      : "arm"
                  : null,
          ride: !!ride?.riding,
          tour: tours?.riding ? (tours.active?.kind === "husky" ? "husky" : "seat") : null,
          derby: !!(state as { happenings?: { sled?: unknown } }).happenings?.sled,
          conga: conga.active,
          seated: !!state.player.bench || (state.interior?.seat ?? -1) >= 0,
          radio: radioAvailable(state),
          fighting: performance.now() / 1000 - brawl.fightAt < 4,
        }),
        guns: crime.guns,
        tags: (n) => (state.interior ? interiors.touchTargets(state, n).map((t) => ({ ...t, id: "interior" })) : touchTagsE(state, n)),
        pickTag: (t) => (t.key ? interiors.touchPick(state, t.key) && preferE("interior") : preferE(t.id)),
        indoors: () => !!state.interior,
        camera: () => camera,
        heightAt: (x, z) => world.heightAt(x, z),
      })
    : null;
  phone.extraApp = profiles.phoneApp(() => state);
  const skiHire = new SkiHire({
    scene,
    world,
    npcs,
    net,
    interiors,
    events,
    commands,
    getState: () => state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    openCounter: (title, idle, line, rows, keep) => openCounter(title, idle, line, rows, { keep }),
  });
  phone.skiApp = skiHire.phoneApp();
  host.provide("skiHire", skiHire);
  const scores = SCORES_ENABLED
    ? new Scores({
        net,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        char: () => profiles.playing,
        charIds: () => profiles.store.list.map((c) => c.id),
      })
    : null;
  if (scores) phone.scoresApp = scores.phoneApp();
  const loot = LOOT_ENABLED
    ? new LootGlue({
        scene,
        world,
        npcs,
        avatar,
        crime,
        rig,
        net,
        wheels,
        commands,
        getState: () => state,
        toast: (text) => hud.toast({ text, kind: "info" }),
        dayShift: () => worldClock.dayShift,
      })
    : null;
  const snowball = SNOWBALL_ENABLED
    ? new SnowballGlue({
        scene,
        world,
        npcs,
        avatar,
        crime,
        throws,
        rig,
        net,
        camera,
        commands,
        getState: () => state,
        hudRoot: hud.root,
        places: events.places,
        active: (t, kind) => events.rules.active(t, kind as never),
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        clockOffset: () => worldClock.debugOffsetMs,
      })
    : null;
  const tours = TOURS_ENABLED
    ? new ToursGlue({
        scene,
        world,
        npcs,
        net,
        events,
        avatar,
        camera,
        commands,
        getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        lastShot: () => phone.lastShot,
        closePhone: () => phone.close(),
        choice,
      })
    : null;
  if (tours) phone.toursApp = tours.phoneApp();
  host.provide("tours", tours);
  const ride = RIDE_ENABLED
    ? new ReindeerRide({
        scene,
        world,
        npcs,
        net,
        avatar,
        commands,
        getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        busy: () => !!tours?.riding || conga.active || !!state.shotski?.run || !!minigames.current,
        tours,
        print: (x, z, fx, fz, sz) => host.get("tracks").paw(x, z, fx, fz, sz),
      })
    : null;
  crime.guns.busy = () => !!ride?.riding || ladderClimbing(state);
  brawl.busy = () => !!ride?.riding || ladderClimbing(state);
  impacts.ride = ride;
  host.provide("ride", ride);
  const sledHill = SLEDHILL_ENABLED
    ? new SledHill({
        scene,
        world,
        simWorld,
        npcs,
        net,
        avatar,
        commands,
        getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        busy: () => !!ride?.riding || !!tours?.riding || conga.active || !!state.shotski?.run || !!minigames.current,
      })
    : null;
  host.provide("sledHill", sledHill);
  const join = JOIN_ENABLED
    ? mountJoin({
        scene,
        world,
        npcs,
        net,
        avatar,
        getState: () => state,
        camera,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        rules: events.rules,
        tour: events.tour,
        lastShot: () => phone.lastShot,
        seasonStars: () => host.get("season").stats.stars,
      })
    : null;
  host.provide("join", join);
  if (MEETUP_ENABLED) {
    const meetup = new Meetup({
      world,
      net,
      interiors,
      commands,
      getState: () => state,
      toast: (text, kind = "info") => hud.toast({ text, kind }),
      busy: () =>
        minigames.current || state.shotski?.run || conga.active || snowball?.fight.joined
          ? "finish the game first"
          : ride?.riding || tours?.riding || sledHill?.riding || join?.bus.riding
            ? "hop off first"
            : null,
    });
    social.meetup = meetup;
    phone.meetupTaxi = (id, nick) => meetup.taxiTo(id, nick);
  }
  if (bigMap)
    bigMap.hopBusy = () =>
      minigames.current || conga.active || snowball?.fight.joined
        ? "finish the game first"
        : ride?.riding || tours?.riding || sledHill?.riding || join?.bus.riding
          ? "hop off first"
          : null;
  const footKnock = new FootKnock({ scene, world, npcs, getState: () => state, commands, net, avatar, snowball, ride });
  brawl.knock = footKnock;
  host.provide("footKnock", footKnock);
  let achv: import("./achievements").Achievements | null = null;
  if (ACHIEVEMENTS_ENABLED)
    void import("./achievements")
      .then((m) => {
        achv = new m.Achievements({
          world,
          net,
          commands,
          hud,
          getState: () => state,
          char: () => profiles.playing,
          charIds: () => profiles.store.list.map((c) => c.id),
          pbs: (id) => scores?.store.of(id).pb ?? {},
          save,
        });
        phone.achvApp = achv.phoneApp();
        const a = achv;
        if (DAILY_ENABLED)
          void import("./daily")
            .then((d) => {
              daily = new d.Daily({
                world,
                net,
                commands,
                hud,
                getState: () => state,
                char: () => profiles.playing,
                save,
                achv: a,
                tile: phone.achvApp,
              });
            })
            .catch((e) => console.warn("[daily] failed to load", e));
      })
      .catch((e) => console.warn("[achv] failed to load", e));
  let daily: import("./daily").Daily | null = null;
  const guide = GUIDE_ENABLED
    ? new Guide({
        scene,
        world,
        commands,
        getState: () => state,
        places: events.places,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        target: (t) => (events.guideTarget = t),
        openGuide: (id) => phone.openAt("guide", id),
        closePhone: () => phone.close(),
        openApp: (a) => (a === "map" ? (phone.close(), toggleMap(true)) : phone.openAt(a === "friends" ? "calls" : a)),
        online: () => net.client.isOnline,
        tourStart: tours ? (id) => tours.startOf(id) : null,
        tourDesk: () => tours?.desk ?? null,
        ice: () => minigames.ice.hut,
        molkky: () => minigames.molkky.site,
        fightSpot: () => snowball?.fight.spots[0] ?? null,
        fireworks: () => {
          const sp = host.get("season").standPos;
          return sp && (sp[0] || sp[1]) ? { x: sp[0], z: sp[1] } : null;
        },
        meet: () => {
          const d = interiors.interiorWorld(MEET_ID)?.door;
          return d ? { x: d.x, z: d.z } : null;
        },
        ach: (id) => {
          const ch = profiles.playing;
          return !!(ch && achv && (achv.store.of(ch.id).got[id] ?? 0) > 0);
        },
        pb: (b) => {
          const ch = profiles.playing;
          return !!(ch && scores && scores.store.of(ch.id).pb[b]);
        },
        live: (k) => !!events.rules.active(state.time, k as never),
      })
    : null;
  if (guide) {
    phone.guideApp = guide.phoneApp();
    map.guidePois = () => guide.mapPois();
    guideFirst = () => guide.firstHint(TOUCH);
  }
  profiles.onQuit = () => {
    if (!playing) return;
    save();
    phone.close();
    choice.close();
    if (map.isOpen) toggleMap(false);
    if (help.isOpen) help.toggle(false);
    playing = false;
    controls.unlock();
    controls.enabled = true;
    brawl.resetSequence();
    hud.root.classList.add("pregame");
    profiles.toTitle();
    title.show();
  };

  /** seconds F has been held (-1 = not held / already fired): tap = punch, hold = haymaker */
  let fHold = -1;
  const F_HAYMAKER = 0.3;
  controls.onPress = (code, e) => {
    if (!playing) return;
    if (wheels.isOpen && wheels.onPress(code, e)) return;
    if (phone.onPress(code, e, choice.isOpen || map.isOpen || help.isOpen)) return;
    if (!choice.isOpen && !map.isOpen && !help.isOpen && shotski.onKey(code)) return;
    if (!choice.isOpen && !map.isOpen && !help.isOpen && conga.onKey(code)) return;
    if (net.onKey(code, e, choice.isOpen || map.isOpen || help.isOpen)) return;
    if (social.onKey(code, e, choice.isOpen || map.isOpen || help.isOpen)) return;
    const p = state.player;
    if (code === "KeyH") return help.toggle();
    if (help.isOpen && code === "Escape") return help.toggle(false);
    if (map.isOpen) {
      if (code === "KeyM" || code === "Escape" || (code === "KeyE" && THINGS_ENABLED)) toggleMap(false);
      return;
    }
    if (
      (code === "KeyX" || code === "KeyZ") &&
      carry.onKey(code, controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey, state, commands, choice.isOpen)
    )
      return;
    if (choice.isOpen) {
      if (/^(Enter|NumpadEnter|Arrow(Up|Down|Left|Right)|Space)$/.test(code)) e.preventDefault();
      choice.key(code);
      return;
    }
    if (wheels.onPress(code, e)) return;
    if (code === "Backspace") return quests.quitFocused();
    if (code === "KeyM") return toggleMap(true);
    if (!ladderClimbing(state) && events.onKey(code, e, state, commands)) return;
    const shift = controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey;
    const onLadder = ladderClimbing(state);
    if (code === "KeyE" || code === "KeyQ") {
      if (code === "KeyQ" && shift && !EQUIP_ENABLED && !state.interior && !onLadder && buttSlide(state, commands)) return;
      if (!keys.press(code === "KeyE" ? "E" : "Q", state)) promptFade.poke();
      return;
    }
    // equipped controls: skis on C (hold: stash, Shift: butt-slide); in a car C stays the car's
    if (EQUIP_ENABLED && code === "KeyC" && !state.interior && !onLadder) {
      if (shift ? buttSlide(state, commands) : keys.press("C", state)) return;
    }
    if (code === "KeyR" && crime.guns.reloadKey()) return;
    if (code === "KeyR" && throws.press()) return;
    if (code === "KeyR" && !state.interior && snowball?.press()) return;
    if (state.interior && brawl.indoorOk) {
      if (code === "KeyF") {
        if (shift) brawl.swing("haymaker");
        else fHold = 0;
      }
      if (code === "KeyG") brawl.press("guard");
      if (code === "KeyV") brawl.press("kick");
      if (code === "Space" && brawl.guarding) brawl.press("dodge");
      return;
    }
    if (state.interior) return;
    if (audio.radio?.onKey(code, state)) return;
    if (!onLadder && drive.onKey(code, state, commands)) return;
    if (code === "Space" && p.mode === "lift") commands.push({ type: "fastForward", on: true });
    if (code === "KeyF") {
      // old alias: F = fast-forward on the lift, punch otherwise (Shift: haymaker)
      if (p.mode === "lift") commands.push({ type: "fastForward", on: true });
      else if (shift || crime.guns.drawn()) brawl.swing("haymaker");
      else fHold = 0;
    }
    if (code === "KeyG") brawl.press("guard");
    if (code === "KeyV" && (p.mode === "walk" || p.mode === "ski")) brawl.press("kick");
    if (code === "Space" && brawl.guarding && (p.mode === "walk" || p.mode === "ski")) {
      controls.cancelJump();
      brawl.press("dodge");
    } else if (code === "Space") controls.armJump();
  };
  const jumpBlocked = (): boolean => !playing || overlayOpen() || wheels.isOpen;
  controls.jumpBlocked = jumpBlocked;
  controls.onMouse = (button) => {
    if (!playing || choice.isOpen || map.isOpen || help.isOpen || phone.isOpen) return;
    if (button === 0) brawl.swing(controls.down("ShiftLeft") || controls.down("ShiftRight") ? "haymaker" : "punch");
    else if (button === 2) brawl.swing("shove");
  };
  controls.onRelease = (code) => {
    wheels.onRelease(code);
    if (code === "KeyF" && fHold >= 0) {
      fHold = -1;
      if (playing && (!state.interior || brawl.indoorOk) && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("punch");
    }
    if ((code === "KeyF" || code === "Space") && state.player.fastForward) commands.push({ type: "fastForward", on: false });
    if (code === "KeyE" && !keys.release("E", state)) promptFade.poke();
    if (code === "KeyR") throws.release();
    if (code === "KeyG") brawl.release("guard");
    if (code === "KeyV") brawl.release("kick");
    if (code === "KeyR") snowball?.release();
    if (code === "KeyQ" && !keys.release("Q", state)) promptFade.poke();
    if (EQUIP_ENABLED && code === "KeyC") keys.release("C", state);
  };

  const promptText = (): string => {
    const p = state.player;
    // the side guide's fight list follows the hint below; every early return leaves it off
    const hints = host.maybe("controlHints");
    hints?.fight(false);
    if (state.blackout) return "";
    if (choice.isOpen) return state.venueLine ? escapeHtml(stripEmoji(state.venueLine)) : "";
    const override = host.promptOverride(state);
    if (override !== null) return override;
    if (p.liftDrop && !p.liftDrop.landed) return "";
    if (p.mode === "crashed") return "Getting up… slowly…";
    if (brawl.down) return "";
    const info = drive.info(state);
    if (info?.only) return info.text;
    const sideDrivingGuide = !TOUCH && drive.driving(state) !== null;
    const ePrompt = sideDrivingGuide ? "" : promptFor("E", state);
    const qOnly = sideDrivingGuide ? "" : promptFor("Q", state);
    // equipped controls: the skis key rides along with Q as a standing prompt (it fades the same way)
    const cPrompt = EQUIP_ENABLED && !sideDrivingGuide ? promptFor("C", state) : "";
    const qPrompt = cPrompt ? (qOnly ? `${qOnly} · ${cPrompt}` : cPrompt) : qOnly;
    const parts = [ePrompt, qPrompt, info?.text ?? ""];
    if (p.mode === "lift" && (!CONTEXT_HINTS_ENABLED || TOUCH)) parts.push("Hold <b>Space</b> to fast-forward ▶▶");
    if (TOUCH) return parts.filter(Boolean).join(" · ");
    promptAll = parts.filter(Boolean).join(" · ");
    const eId = focusE()?.id ?? "E";
    const ambientE = isAmbientE(eId) || isIdleOption(focusEAction());
    const standingE = isStandingE(eId, ePrompt) || ambientE;
    const covered = hints?.showActions(standingE, ePrompt, qPrompt);
    if (covered?.e) parts[0] = "";
    if (covered?.q) parts[1] = "";
    // equipped controls: Q and C live in the hotbar and the side guide; a standing exit leaves the line only when the
    // ride's guide shows it (covered.e above), so exits without a guide (the conga, busking) stay
    if (EQUIP_ENABLED) parts[1] = "";
    const now = performance.now() / 1000;
    if (Math.hypot(p.vx, p.vz) > 0.3 || p.mode !== "walk") stillSince = now;
    // a new fight (none for FIGHT_OVER_S before): show the fight keys once, unless riding / driving / in a menu
    const fightOk =
      (p.mode === "walk" || p.mode === "ski" || (p.mode === "inside" && brawl.indoorOk)) &&
      !brawl.busy() &&
      !drive.driving(state) &&
      !choice.isOpen &&
      !phone.isOpen &&
      !help.isOpen &&
      !map.isOpen;
    if (brawl.fightAt > now - 1 || npcs.angryCount > 0 || interiors.fight.fighting) {
      if (now - fightSeen > FIGHT_OVER_S && now - fightHintAt > FIGHT_HINT_GAP && fightOk) fightHintAt = now;
      fightSeen = now;
    }
    const fightOn = fightOk && now - fightHintAt < FIGHT_HINT_S;
    hints?.fight(fightOn);
    // with the equipped controls the guide carries the fight keys; without a guide they stay on the line
    const fightHint = fightOn && (!EQUIP_ENABLED || !hints) ? FIGHT_HINT : "";
    return promptFade.compose(
      [
        { id: eId, html: parts[0], standing: standingE, ambient: ambientE },
        { id: "Q:" + (currentAction("Q", state)?.id ?? ""), html: parts[1], standing: true },
        { id: "info", html: parts[2], standing: /^riding with/.test(parts[2]) },
        { id: "lift:ff", html: parts[3] ?? "", standing: true },
        { id: "fight", html: fightHint, standing: false },
      ],
      now,
      now - stillSince,
    );
  };

  const camProbe = new THREE.Vector3();
  const pushProbe = new THREE.Vector3();
  const CAM_MIN_POST = 0.15;
  const camBlocked = (x: number, z: number, y?: number) => {
    const sp = state.player;
    if (sp.bench && Math.abs(x - sp.x) < 1 && Math.abs(z - sp.z) < 1) return false;
    camProbe.set(x, 0, z);
    return world.collide(camProbe, 0.3, y === undefined ? undefined : y - 0.75, CAM_MIN_POST);
  };

  let acc = 0;
  let last = performance.now();
  let hudT = 0;
  let saveT = 0;
  let clock = 0;
  let wasInside = false;
  let menuWasOpen = false;
  const pos = new THREE.Vector3();
  const frameInfo: FrameInfo = { dt: 0, playing: false, paused: true, active: false, clock: 0, bg: false, state, pos };
  const tickInfo: TickInfo = { dt: TICK, state, input };
  let timeScale = 1;
  let virtMs = 0;

  const frame = (now: number, bg = false, scaled = false) => {
    if (!bg) {
      requestAnimationFrame(frame);
      if (document.hidden) return;
      if (timeScale > 1 && !introPlaying) {
        const d = now + virtMs - last;
        for (let i = 1; i < timeScale; i++) frame(last + d, true, true);
        virtMs += (timeScale - 1) * d;
      }
      now += virtMs;
    }
    if (introPlaying) {
      last = now;
      return;
    }
    const menuOpen = overlayOpen() || wheels.isOpen;
    if (menuOpen && !menuWasOpen) closeAudioSettings();
    menuWasOpen = menuOpen;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;
    const paused = !playing || help.isOpen || map.isOpen;
    if (playing) worldClock.sync(state, net.remotes.serverNow(), net.client.isOnline);
    events.rules.setShift(worldClock.dayShift);
    const p = state.player;
    frameInfo.dt = dt;
    frameInfo.playing = playing;
    frameInfo.paused = paused;
    frameInfo.active = playing && !introPlaying;
    frameInfo.clock = clock;
    frameInfo.bg = bg;
    frameInfo.state = state;
    tickInfo.state = state;

    if (jumpBlocked()) controls.dropCharge();
    if (!paused) {
      acc += dt;
      let n = 0;
      while (acc >= TICK) {
        prev.x = p.x;
        prev.y = p.y;
        prev.z = p.z;
        controls.sample(rig.yaw, input);
        conga.steer(state, input);
        snowball?.steer(input);
        crime.guns.steer(input);
        tours?.steer(state, input);
        ride?.steer(state, input);
        join?.steer(input);
        if (brushHeld()) input.brush = true;
        host.tick("beforeStep", tickInfo);
        step(state, input, commands.splice(0), simWorld, TICK);
        tours?.tick(state, TICK);
        events.step(state, TICK);
        ride?.tick(state, TICK);
        footKnock?.tick(state, TICK);
        sledHill?.tick(state, TICK);
        join?.tick(state, TICK);
        acc -= TICK;
        if (++n > 8) {
          acc = 0;
          break;
        }
      }
      setViewYaw(rig.yaw);
      keys.tick(state);
      if (n > 0) brawl.afterStep();
      if (n > 0) events.tick(state, n * TICK, commands);
      if (n > 0) quests.tick(state, n * TICK);
      // seated on a bench or a planter rim, passers-by do not shove the sitter out of the seat's own solid; a
      if (n > 0 && !ride?.riding && !join?.busy && !(CLIMB_ENABLED && climbBusy(state))) {
        const shoved = npcs.pushPlayer(
          p,
          n * TICK,
          (x, z) => {
            pushProbe.set(x, 0, z);
            world.collide(pushProbe, 0.4);
            return pushProbe;
          },
          !p.bench,
        );
        if (shoved && p.bench) p.bench = null;
      }
      for (const t of state.events) hud.toast(t);
      state.events.length = 0;

      if (p.mode === "inside" && !state.interior && !choice.isOpen && !commands.some((c) => c.type === "leave")) {
        const v = f.venues.find((q) => q.id === p.venueId);
        if (v) {
          const rows = () =>
            counterRows(
              v.kind,
              venueMenu(v.kind, hourOfDay(state)).map((e) =>
                state.clockShared && e.kind === "action" && e.id === "sleep"
                  ? { ...e, label: "Power nap (online: the world never sleeps)", short: "Power nap" }
                  : e,
              ),
            );
          openCounter(v.name, v.kind.charAt(0).toUpperCase() + v.kind.slice(1), undefined, rows, {
            keep: () => state.player.mode === "inside" && !state.interior,
            onLeave: () => {
              if (state.player.mode === "inside" && !state.interior) commands.push({ type: "leave" });
            },
            leaves: false,
          });
        }
      }
      if (wasInside && p.mode !== "inside") save();
      wasInside = p.mode === "inside";

      saveT += dt;
      if (saveT > 60) {
        saveT = 0;
        save();
      }
    }

    const a = paused ? 1 : acc / TICK;
    if (Math.abs(p.x - prev.x) + Math.abs(p.z - prev.z) > 20) pos.set(p.x, p.y, p.z);
    else pos.set(prev.x + (p.x - prev.x) * a, prev.y + (p.y - prev.y) * a, prev.z + (p.z - prev.z) * a);

    avatar.root.position.copy(pos);
    {
      const g = world.heightAt(pos.x, pos.z);
      const onSnow = !state.interior && p.grounded && pos.y < g + 0.3 && pos.y > g - 0.3 && (p.mode === "walk" || p.mode === "crashed" || p.mode === "ski");
      const inBank = (world.snowBankAt?.(pos.x, pos.z) ?? 0) > 0.05;
      const onSkis = p.mode === "ski" && !p.butt; // skis float a few cm deep, on the visible snow relief
      avatar.root.position.y -= playerSink.update(
        onSnow && !inBank ? (onSkis ? skiSinkAt(pos.x, pos.z, p.yaw, !!state.stats.xcSkis) : snowSinkAt(pos.x, pos.z)) : 0,
        dt,
      );
    }
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const pitch = p.mode === "ski" ? Math.atan2(world.heightAt(pos.x + fx, pos.z + fz) - world.heightAt(pos.x - fx, pos.z - fz), 2) : 0;
    avatar.fight = state.brawl ?? null;
    wheels.update(paused ? 0 : dt);
    if (!paused) brawl.update(dt);
    if (fHold >= 0 && !paused && (fHold += dt) >= F_HAYMAKER) {
      fHold = -1;
      if ((!state.interior || brawl.indoorOk) && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("haymaker");
    }
    avatar.rideKind = p.mode === "drive" ? (state.drive?.vehicles.find((q) => q.id === state.drive!.current)?.kind ?? state.drive?.ride?.kind ?? null) : null;
    {
      const rv = p.mode === "drive" ? state.drive?.vehicles.find((q) => q.id === state.drive!.current) : undefined;
      avatar.rideRole = rv ? 0 : 1;
      avatar.rideSteer = rv?.steer ?? 0;
      avatar.rideSpeed = rv?.speed ?? state.drive?.ride?.speed ?? 0;
    }
    host.frame("pose", frameInfo);
    tours?.pose(avatar.root, pos);
    ride?.frame(avatar.root, pos, p.yaw, paused ? 0 : dt, clock);
    sledHill?.frame(avatar.root, pos, paused ? 0 : dt);
    host.frame("beforeAvatar", frameInfo);
    avatar.skisAway = skisAway(state);
    avatar.board = state.drive?.skis?.kind === "board";
    avatar.update(p, state.stats, dt, pitch, clock);
    applyTrickRotation(avatar.root, p);
    carry.update(state, dt, clock);
    crime.update(dt, paused);
    loot?.update(dt, paused);
    host.frame("player", frameInfo);
    hunt.update();
    throws.update(dt, paused);
    snowball?.update(dt, paused);
    host.frame("beforeDrive", frameInfo);
    drive.update(state, pos, dt, clock, paused, avatar.root);
    impacts.update(state, dt, paused);
    footKnock?.frame(dt, paused);
    host.frame("afterVehicles", frameInfo);
    const mouse = wheels.filterMouse(controls.consumeMouse());
    phone.update(dt);
    notifier.update(dt, state, playing && !introPlaying);
    scores?.update(paused ? 0 : dt, state, playing && !introPlaying);
    achv?.update(paused ? 0 : dt, state, playing && !introPlaying);
    daily?.update(paused ? 0 : dt, state, playing && !introPlaying);
    social.update(dt, state, playing, paused || choice.isOpen || phone.isOpen);
    socialX?.update(dt, state, paused || !playing);
    minigames.update(paused ? 0 : dt, state, camera.position);
    if (!drive.camera(state, pos, mouse, dt, clock, camBlocked))
      rig.update(pos.x, pos.y + (ride?.camLift() ?? 0) + (join?.camLift() ?? 0), pos.z, p, mouse, dt, clock, state.stats.intox, world.heightAt, camBlocked);

    weatherFrame(state, dt, net.remotes.serverNow(), playing && !paused, (k) => !!events.rules.active(state.time, k));
    const skyHour = worldClock.skyHour(hourOfDay(state), dt);
    world.setTimeOfDay(skyHour);
    world.update(dt, camera);
    updateFlagSims(dt, camera, !state.interior);
    host.frame("sky", frameInfo);
    police.frame(playing && !map.isOpen && !help.isOpen);
    spawnSel.update(dt);
    if (net.arrivePending && performance.now() - net.arrivePending > 120_000) net.arrivePending = 0;
    if (MEET_START || hotelStart) net.arrivePending = 0;
    if (net.arrivePending && playing && !paused && state.player.mode === "walk" && !state.interior && [...net.remotes.map.values()].some((r) => r.cur)) {
      net.arrivePending = 0;
      {
        let best: { nick: string; x: number; z: number } | null = null;
        let bestN = -1;
        const spots: { nick: string; x: number; z: number }[] = [];
        for (const rp of net.remotes.map.values()) {
          const c = rp.cur;
          if (!c) continue;
          const door = c.interior ? interiors.interiorWorld(c.interior)?.door : null;
          if (c.interior && !door) continue;
          spots.push({ nick: rp.nick, x: door ? door.x : c.x, z: door ? door.z : c.z });
        }
        for (const sp of spots) {
          const n = spots.filter((o) => Math.hypot(o.x - sp.x, o.z - sp.z) < 60).length;
          if (n > bestN) {
            bestN = n;
            best = sp;
          }
        }
        const p = state.player;
        if (best && Math.hypot(best.x - p.x, best.z - p.z) > 120) {
          const name = bestN > 1 ? `${best.nick} and ${bestN - 1} other${bestN > 2 ? "s" : ""}` : best.nick;
          commands.push({ type: "drive", cmd: { a: "arriveTaxi", name, x: best.x, z: best.z } });
        }
      }
    }
    markerCtx.hide = choice.isOpen || phone.isOpen || !!minigames.current || interiors.bar.busy || events.karaoke.active;
    tours?.update(paused || !playing ? 0 : dt, state, pos, camera, paused || !playing);
    guide?.update(dt, playing, paused || choice.isOpen || phone.isOpen);
    events.update(paused ? 0 : dt, state, camera, paused || !playing, pos);
    join?.update(paused || !playing ? 0 : dt, state);
    quests.update(paused ? 0 : dt, state, camera, paused || !playing);
    shotski.update(paused ? 0 : dt, clock);
    npcs.update(paused ? 0 : dt, { x: pos.x, y: pos.y, z: pos.z, yaw: p.yaw, mode: p.mode, hour: hourOfDay(state), down: brawl.down }, camera);
    host.frame("afterNpcs", frameInfo);
    skiHire.update(paused || !playing ? 0 : dt);
    host.frame("beforeNet", frameInfo);
    if (!scaled) net.update(dt, state, camera, clock);
    join?.frame(paused ? 0 : dt, pos, p.yaw, avatar);
    host.frame("afterRemotes", frameInfo);
    conga.update(paused ? 0 : dt, state);
    if (!state.interior) world.venueWindows.update(camera, hourOfDay(state), net.remotes.map.values(), (id) => interiors.layout(id));
    const indoors = interiors.frame(paused ? 0 : dt, state, rig, clock, camera);
    shotski.late(dt, camera);
    conga.late(dt, camera);
    gfx.setHour(skyHour);
    if (!bg) gfx.update(dt, pos); // shadows + the frame-time quality probe: a 10 Hz hidden tick must not read as a slow GPU
    if (!bg) {
      if (!indoors) capFog(scene), distanceCull(scene, camera);
      gfx.render(indoors ? interiors.scene : scene, camera, !indoors);
      restoreCull();
      phone.afterRender(renderer.domElement);
    }
    effects.update(state, clock);
    audio.update(dt, state, camera, world, { playing, paused, menu: choice.isOpen, map: map.isOpen, help: help.isOpen, npcs });

    minimap.update(dt, state, playing && !map.isOpen && !help.isOpen);
    hudT += dt;
    if (hudT > 0.1 && playing) {
      hudT = 0;
      const piste = p.pisteId ? (pisteById.get(p.pisteId) ?? null) : host.pisteName(state);
      choice.tick(state.stats.money);
      hud.update(state, piste, promptText(), !controls.locked && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen);
      if (map.isOpen) map.setPlayer(p.x, p.z, p.yaw);
      touch?.update();
    }
  };
  state.player.y = world.heightAt(spawn.x, spawn.z);
  requestAnimationFrame(frame);
  startBackgroundTicker(() => frame(performance.now() + virtMs, true));

  if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { __leviThrow: throws });
  if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { __leviSkis: skiHire });
  if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { __leviSnow: snowball });
  if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { __leviKnock: footKnock });
  if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { __leviClock: worldClock });
  const levi =
    import.meta.env.DEV || location.search.includes("debug")
      ? ({
          get state() {
            return state;
          },
          commands,
          world,
          npcs,
          renderer,
          avatar,
          rig,
          camera,
          scene,
          drive,
          interiors,
          carry,
          impacts,
          events,
          crime,
          wheels,
          phone,
          hunt,
          minigames,
          social,
          shotski,
          conga,
          tours,
          ride,
          sled: sledHill,
          loot,
          skiHire,
          choice,
          timeScale(k: number) {
            timeScale = Math.max(1, Math.min(16, Math.round(k) || 1));
            return timeScale;
          },
        } as Record<string, unknown>)
      : null;
  if (levi) Object.assign(window, { __levi: levi });
  host.finish(levi);
}

const _tq = new THREE.Quaternion(),
  _tq2 = new THREE.Quaternion(),
  _tv = new THREE.Vector3(),
  _tc = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
function applyTrickRotation(root: THREE.Object3D, p: import("./sim").PlayerState): void {
  const t = p.trick;
  if (!t || p.grounded || (p.mode !== "ski" && p.mode !== "walk") || (Math.abs(t.flip) < 1e-3 && Math.abs(t.spin) < 1e-3)) return;
  _tv.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
  _tq.setFromAxisAngle(_UP, t.spin).multiply(_tq2.setFromAxisAngle(_tv, t.flip));
  root.quaternion.copy(_tq);
  _tc.set(0, 0.95, 0);
  root.position.add(_tc).sub(_tc.clone().applyQuaternion(_tq));
}

main();
