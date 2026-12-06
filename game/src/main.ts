import * as THREE from "three";
import "./ui/style.css";
import { loadWorld } from "./world";
import type { PisteData, World } from "./types";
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
import type { MenuEntry } from "./sim/items";
import { makeSimWorld } from "./player/worldAdapter";
import { Controls } from "./player/controls";
import { Avatar } from "./player/avatar";
import { NpcSystem } from "./npc";
import { DriveSystem } from "./drive";
import { Impacts } from "./drive/impacts";
import { BrawlGlue } from "./player/brawl";
import { PoliceGlue } from "./player/police";
// (perf) the intro cinematic is code-split: fetched in the background once the title shows (see introMod below)
import { CameraRig } from "./player/cameraRig";
import { ScreenEffects } from "./player/effects";
import { Hud, escapeHtml } from "./ui/hud";
import { VenueMenu } from "./ui/menu";
import { TrailMap } from "./ui/map";
import { Minimap } from "./ui/minimap";
import { EventSystem } from "./events";
import { QuestSystem } from "./quests";
import { HelpScreen, LoadingScreen, TitleScreen } from "./ui/screens";
import { Net } from "./net";
import { WorldClock } from "./net/worldClock"; // (clock) shared world time online
import { audio } from "./audio";
import { RADIO_ENABLED } from "./flags";
import { radioAvailable } from "./radio/api"; // (touch3)
import { addSettingSlider, addSettingToggle, mountAudioSettings } from "./ui/audioSettings";
import { onPrefs, prefs, setPrefs } from "./ui/prefs"; // (settings) invert mouse, sensitivity, FOV
import { InteriorSystem } from "./interiors";
import { CarryView } from "./player/carry";
import { CrimeGlue } from "./player/crime";
import { initSkiRob } from "./crime/skirob"; // (skirob) taking skis from NPCs (flag inside: SKIROB_ENABLED)
import { ThrowGlue } from "./player/throwables"; // (throw) R: throw what you carry
import { IceView } from "./player/ice";
import { ActionKeys, promptFor, setViewYaw, touchTagsE, preferE } from "./player/actions"; // (interact) setViewYaw (touch3) touchTagsE / preferE
import { focusE, current as currentAction, debugTargets } from "./player/actions"; // (prompt2)
import { PromptFade, isStandingE, isAmbientE } from "./player/promptFade"; // (prompt2) standing controls fade on desktop
import { buttSlide, registerBuiltinActions } from "./player/builtinActions";
import { Bum } from "./player/bum"; // (bum)
import { isSmoker, SmokeFx, smokingPose, smokeBudget, smokeClock, smokeForce } from "./npc/smoking"; // (bum2)
import { quality } from "./render/quality"; // (bum2) smoker cap per tier
import { Wheels } from "./player/wheels";
import { PeeGlue } from "./player/pee"; // (pee)
import { CongaGlue } from "./player/conga"; // (conga)
import { XcGlue } from "./player/xc"; // (xc) cross-country skiing: HUD, course, kota, NPC XC skiers
import { XC_ENABLED } from "./flags";
import { startBackgroundTicker } from "./ui/bgTicker"; // (bgtick)
import { Phone } from "./player/phone";
import { Notifier } from "./ui/notif"; // (notif) phone notifications // phone apps: taxi · friends/chat/ping · selfie (O)
import { SkiHire } from "./player/skiHire"; // (skis) SkiBuddy huts at the lift bases + ski delivery app
import { skiHireMenu } from "./sim/skiHire"; // (skis)
import { SkiStashView } from "./player/skiStash"; // (skistash)
import { skisAway } from "./sim/skiStash"; // (skistash)
import { SocialSystem } from "./social"; // (social) "do it together" suggestions + invites
import { Meetup } from "./social/meetup"; // (meetup) taxi / beam to the player a prompt points at
import { MEET_ID, Standup } from "./interiors/meetroom"; // (meetroom) Kokoustila Poro + its synced stand-up screen
import { MEETUP_ENABLED } from "./flags";
import { SpawnNear } from "./social/spawnNear"; // (spawnsel) start where you left off / near players
import { installSocialExtras } from "./social/extras"; // (social) NPC invites / give / ask the way, give to players
import type { Look } from "./npc/rig";
import { CoatGlue, coatLook } from "./player/coatCheck"; // (coat)
import { Graphics, mountQualitySetting } from "./render";
import { weather, weatherFrame } from "./render/weather"; // snow / clouds / aurora from the server clock
import { flagSimGroup, updateFlagSims } from "./render/flagSim"; // (flagfix) near flags as simulated cloth
import { Tracks } from "./fx/tracks"; // (tracks) footprints / ski grooves / tyre tracks in the snow
import { SinkSmoother, skiSinkAt, snowSinkAt } from "./fx/snowDepth"; // (deepski) skiSinkAt // (tracks) boots sink into deep powder
import { BankFx } from "./fx/bankFx"; // (banks)
import { SkiSpray } from "./fx/skiSpray"; // (skifun) edge spray / landing puffs / snow dust at speed
import { bankSupport } from "./sim/snowBank"; // (banks)
import { BearGlue } from "./player/bearGlue"; // (bear) brown-bear encounters: src/npc/bear.ts
import { MooseGlue } from "./player/mooseGlue"; // (moose) moose encounters: src/npc/moose.ts
import { LiftExitGlue } from "./player/liftExit"; // (liftexit) leave a lift mid-ride
import { ForestGlue } from "./player/forestGlue"; // (forest) forest life: src/npc/forestLife.ts
import { HuntGlue } from "./player/hunting"; // (hunt) hunting: licences, legality, meat, joining the hunters
import { markerCtx, mountMarkerSetting } from "./ui/markers"; // (markers)
import { Minigames } from "./minigames"; // (minigames) ice fishing + mölkky outdoors (src/minigames)
import { Profiles } from "./profiles"; // (profiles) character slots, creator, skills, recovery codes
import { ShotSkiGlue } from "./player/shotski"; // (shotski)
import { TOUCH } from "./ui/device"; // (mobile)
import { TouchControls } from "./ui/touch"; // (mobile) joystick, look drag, buttons, minigame key pad
import { initPwa } from "./ui/pwa"; // (pwa) full screen entries, iPhone home-screen hint, standalone reload
import { capFog, distanceCull, restoreCull } from "./render/budget"; // (mobile) phone render budget
import { watchContextLoss } from "./render/contextLoss"; // (mobile) WebGL context lost: save, note, reload
import { SnowballGlue } from "./snowball";
import { SNOWBALL_ENABLED } from "./flags";
import { FootKnock } from "./props/footKnock"; // (knock)
import { KNOCK_ENABLED } from "./flags";
import { Cards } from "./cards";
import { CARDS_ENABLED } from "./flags";
import { Scores } from "./scores";
import { SCORES_ENABLED } from "./flags";
import { VOICE_ENABLED } from "./flags";
import { ACHIEVEMENTS_ENABLED } from "./flags";
import { DAILY_ENABLED } from "./flags";
import { ToursGlue } from "./tours"; // (tours) husky safari, snowmobile safari, reindeer sleigh, aurora hunt
import { TOURS_ENABLED } from "./flags";
import { GUIDE_ENABLED } from "./flags";
import { Guide } from "./guide"; // (guide)
import { ReindeerRide } from "./player/reindeerRide"; // (ride) riding reindeer
import { RIDE_ENABLED } from "./flags";
import { SledHill } from "./sledhill"; // (sled) the sled hill: toboggans, snow tubes, kids
import { SLEDHILL_ENABLED } from "./flags";
import { mountJoin } from "./events/join"; // (join) board the buses, join the happenings
import { JOIN_ENABLED } from "./flags";
import { initSitting } from "./player/sit"; // (sit)
import { initNpcSitSync } from "./player/npcSitSync"; // (npcsit2)
import { wxBindWorld } from "./weather/runtime"; // (wx)
import { mountSeasonWx } from "./season/mount"; // (season) (wx)
import { TUIKKU_ENABLED } from "./flags";
import { mountTuikkuLife } from "./tuikku/life"; // (tuikku)
import { ClimbGlue } from "./player/climb"; // (climb)
import { CLIMB_ENABLED } from "./flags";
import { climbBusy } from "./sim/climb"; // (climb)
import { ThingsGlue } from "./things"; // (things)
import { THINGS_ENABLED } from "./flags";
import { LOOT_ENABLED } from "./flags";
import { LootGlue } from "./loot"; // (loot)
import { FeatureHost } from "./features/host";
import { FEATURES } from "./features/registry";
import type { FrameInfo, TickInfo } from "./features/context";

const SAVE_KEY = "levisim.save.v1";

async function main(): Promise<void> {
  const app = document.getElementById("app")!;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  // (popin) three checks every newly linked shader synchronously (getProgramParameter + getProgramInfoLog), which
  // waits for the driver to finish compiling: 8-25 % of the CPU profile while driving into new areas, and frame hitches.
  // Keep the check in dev builds and with ?shadercheck only.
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
    world = await loadWorld(scene, renderer);
  } catch (e) {
    loading.error(e instanceof Error ? e.message : String(e));
    throw e;
  }
  loading.hide();
  const gfx = new Graphics(renderer, scene); // quality tiers, post, shadows (src/render)

  const f = world.features;
  const spawn = f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  const simWorld = makeSimWorld(world);
  const pisteById = new Map<string, PisteData>(f.pistes.map((p) => [p.id, p]));

  // ---- Game objects
  const effects = new ScreenEffects(renderer.domElement, app);
  const hud = new Hud(app);
  const menu = new VenueMenu(hud.root);
  const map = new TrailMap(hud.root, f, world.meta);
  const help = new HelpScreen(hud.root);
  mountAudioSettings();
  mountQualitySetting();
  const controls = new Controls(renderer.domElement);
  const avatar = new Avatar(f);
  avatar.heightAt = (x, z) => world.heightAt(x, z); // falls follow the slope (src/npc/ragdoll.ts)
  scene.add(avatar.root);
  scene.add(flagSimGroup); // (flagfix)
  const npcs = new NpcSystem(scene, world, document.body);
  const rig = new CameraRig(camera);
  const drive = new DriveSystem({ scene, world, npcs, hudRoot: hud.root, camera, rig });
  const impacts = new Impacts({ scene, world, simWorld, npcs, drive, avatar, getState: () => state });
  const carry = new CarryView(scene, world, avatar);
  const ice = new IceView(scene, world);

  let state: SimState = newState(spawn.x, spawn.z);
  const commands: Command[] = [];
  const input: SimInput = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  let playing = false;
  let menuKind: "venue" | "booth" | "counter" | null = null;
  const prev = { x: 0, y: 0, z: 0 };
  // Features (src/**/*.feature.ts) mount as soon as what they list in `after` is published below.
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
    push: (c) => commands.push(c),
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    ui: {
      openMenu: (title, sub, entries, line, onPick) => {
        menuKind = null;
        state.venueLine = line;
        menu.open(title, sub, entries, onPick);
        controls.unlock();
        controls.enabled = false;
      },
      closeMenu: () => closeMenu(),
      menuOpen: () => menu.isOpen,
      toggleMap: (on) => toggleMap(on),
    },
  });
  host.start();
  const brawl = new BrawlGlue(npcs, world, commands, () => state);
  host.provide("brawl", brawl);
  const police = new PoliceGlue(npcs, world, () => state, hud.root);

  const save = () => {
    if (playing) profiles.save(state, serialize(state)); // (profiles) per-character save (SAVE_KEY is migrated into character 1)
  };
  addEventListener("beforeunload", save);
  document.addEventListener("visibilitychange", () => document.hidden && save()); // (mobile) no beforeunload when a tab is swiped away
  watchContextLoss(renderer.domElement, save); // (mobile)

  /** Face away from the building whose door we spawn at. */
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

  let introPlaying = false;
  const MEET_START = new URLSearchParams(location.search).has("meet"); // (meetroom) ?meet: start at the meeting-room door, no intro
  const introMod = import("./intro").catch((e) => (console.warn("[intro] failed to load", e), null)); // (perf)
  // ---- Title
  // (profiles) the active character's save; with no character yet the creator opens instead
  let guideFirst: (() => string | null) | null = null; // (guide) the one-time "Visit Sirkka" line (set once the guide exists)
  const startTrip = async (fresh: boolean): Promise<void> => {
    if (playing || introPlaying || !profiles.ensure()) return;
    const saved = profiles.activeSave();
    if (!saved || !deserialize(saved)) fresh = true;
    if (fresh && !MEET_START) { // (meetroom) ?meet skips the cinematic
      // New trip: play the arrival cinematic first (skippable with Space/Esc/Enter/click).
      title.hide();
      hud.root.style.display = "none";
      introPlaying = true;
      const intro = await introMod; // (perf) lazy chunk; null if it failed to load -> skip the cinematic
      if (intro) await intro.playIntro({ renderer, scene, world, container: document.body, gfx, hide: [avatar.root, npcs.root] }); // (intro2) gfx: filmed through the game's own frame pipeline
      introPlaying = false;
      hud.root.style.display = "";
      last = performance.now();
    }
    const loaded = !fresh && saved ? deserialize(saved) : null;
    state = loaded ?? newState(spawn.x, spawn.z);
    if (!loaded) state.player.yaw = spawnYaw();
    state.player.y = world.heightAt(state.player.x, state.player.z);
    profiles.begin(state, !loaded); // (profiles) look + name on the avatar / net, skills carried into a new trip
    const meetAt = MEET_START && !state.interior ? interiors.interiorWorld(MEET_ID)?.door : null; // (meetroom) outside the door, facing it
    if (meetAt) {
      state.player.x = meetAt.x - Math.sin(meetAt.yaw) * 1.0;
      state.player.z = meetAt.z - Math.cos(meetAt.yaw) * 1.0;
      state.player.y = world.heightAt(state.player.x, state.player.z);
      state.player.yaw = meetAt.yaw + Math.PI;
      hud.toast({ text: "Kokoustila Poro is right in front of you: E to go in. Stand-up at the screen.", kind: "good" });
    }
    rig.yaw = state.player.yaw;
    rig.snap();
    title.hide();
    playing = true;
    // (popin) pre-warm: compile the programs of everything already in the scene in the background (parallel shader
    // compile where supported), so the first look at a new area / NPC type doesn't stall a frame
    setTimeout(() => void renderer.compileAsync?.(scene, camera).catch(() => {}), 1500);
    controls.lock();
    net.start(); // online multiplayer (after the intro)
    spawnSel.begin(); // (spawnsel) "near players": placed behind the loading plate once the room answers
    if (!loaded) {
      hud.toast({ text: "Welcome to Levi. −22 °C, no sun until January.", kind: "info" }); // (uipolish) short toasts
      hud.toast({ text: "Skis + lift pass: Ski Rental north of your hotel, a SkiBuddy hut at every lift base, or phone (O) → SkiBuddy delivers.", kind: "good" }); // (skis)
    } else hud.toast({ text: "Trip resumed. Your liver remembers everything.", kind: "info" });
    const gh = guideFirst?.(); // (guide) first trip only (localStorage)
    if (gh) hud.toast({ text: gh, kind: "info" });
  };
  const title = new TitleScreen(hud.root, true, world.meta.attribution, (fresh) => void startTrip(fresh)); // (profiles) bare click = continue
  initPwa(title.slot.parentElement); // (pwa)

  const net = new Net({ scene, world, hudRoot: hud.root, bubbles: npcs.bubbles, controls, toast: (t) => hud.toast(t), titleSlot: title.slot, avatar });
  const worldClock = new WorldClock(); // (clock)
  const profiles = new Profiles({ titleSlot: title.slot, hudRoot: hud.root, avatar, net, start: (fresh) => void startTrip(fresh) }); // (profiles)
  host.provide("net", net);
  host.provide("worldClock", worldClock);
  host.provide("profiles", profiles);
  // (tracks) dynamic tracks in the snow + NPCs standing in deep powder sink in a little (src/fx)
  const tracks = new Tracks({ scene, world, npcs, remotes: () => net.remotes.map.values() });
  const skiSpray = new SkiSpray(scene, (x, z) => world.heightAt(x, z)); // (skifun)
  const npcBatch = (npcs as unknown as { batch?: { sinkAt: ((x: number, y: number, z: number) => number) | null } }).batch;
  // (banks) NPCs wade through snowbanks instead of clipping into them: lifted onto the packed bank snow (boots in)
  if (npcBatch) npcBatch.sinkAt = (x, y, z) => {
    if (y - world.heightAt(x, z) > 0.3) return 0;
    const b = bankSupport(world.snowBankAt?.(x, z) ?? 0);
    return b > 0.02 ? -b : snowSinkAt(x, z);
  };
  const bankFx = new BankFx(scene, world); // (banks) snow kicked up in snowbanks
  const playerSink = new SinkSmoother();

  // ---- Walkable interiors (src/interiors): E at a door, counters open menus, sim keeps state.interior
  const interiors = new InteriorSystem({
    world,
    outdoor: scene,
    parent: app,
    outdoorBubbles: npcs.bubbles,
    playerLook: () => coatLook((avatar as unknown as { look?: Look }).look), // (coat) jacketless while it's in the narikka
    hooks: {
      push: (c) => commands.push(c),
      toast: (text, kind = "info") => hud.toast({ text, kind }),
      openMenu: (title, sub, entries, line) => {
        menuKind = "counter";
        state.venueLine = line;
        menu.open(title, sub, cardsMenu(sub, shotski.extendMenu(sub, hunt.extendMenu(sub, crime.extendMenu(sub, entries)))), pickEntry); // (cards) shop packs (shotski) ski last (hunt) licences / selling game
        controls.unlock();
        controls.enabled = false;
      },
    },
  });
  simWorld.interior = (id) => interiors.interiorWorld(id);
  interiors.connectNet(() => net.remotes.map.values(), () => net.selfId);
  net.interiorFlags = () => interiors.wireFlags();
  host.provide("interiors", interiors);
  brawl.connectNet(net);
  // weapons, blood, robbery, odd jobs, chats with the poliisi (src/player/crime.ts)
  const crime = new CrimeGlue({
    scene, world, npcs, avatar, commands, getState: () => state, hudRoot: hud.root,
    hooks: {
      openMenu: (title, sub, entries, line, onPick) => {
        if (!menu.isOpen) menuKind = null;
        state.venueLine = line;
        menu.open(title, sub, entries, onPick);
        controls.unlock();
        controls.enabled = false;
      },
      closeMenu: () => closeMenu(),
      menuOpen: () => menu.isOpen,
      toast: (text, kind = "info") => hud.toast({ text, kind }),
    },
  });
  brawl.hooks = crime;
  brawl.indoor = interiors.fight; // (barfight) fights in bars / clubs / restaurants
  brawl.toast = (text) => hud.toast({ text, kind: "bad" });
  brawl.gunDrawn = () => !!crime.guns.drawn(); // (fight2) G aims with a gun drawn, guards without
  brawl.rig = rig; // (fight2) camera kick when hit
  crime.connectNet(net);
  crime.connectInteriors(interiors); // held weapons drawn indoors too
  host.provide("crime", crime);
  initSkiRob({ npcs, getState: () => state }); // (skirob) no-op when SKIROB_ENABLED is false
  initSitting({ world, getState: () => state, remotes: () => net.remotes.map.values() }); // (sit) benches / chairs outdoors (src/player/sit.ts)
  const climbGlue = CLIMB_ENABLED ? new ClimbGlue({ world, npcs, getState: () => state, push: (c) => commands.push(c) }) : null; // (climb) tour bus / poliisi vans to climb, heat (src/player/climb.ts)
  // (throw) hold R to wind up, release to throw whatever you carry (src/player/throwables.ts)
  const throws = new ThrowGlue({ scene, world, npcs, avatar, interiors, crime, rig, commands, getState: () => state, toast: (text, kind = "info") => hud.toast({ text, kind }) });
  throws.connectNet(net);
  crime.guns.attach(rig, camera); // (guns) aiming camera, recoil, crosshair (src/player/guns.ts)
  drive.connectNet(net, commands);
  impacts.connectNet(net);
  net.chatHook = (id, nick, text, self) => interiors.chatBubble(id, nick, text, self);
  const minimap = new Minimap(hud.root, world, map.layer, net, (id) => interiors.interiorWorld(id)?.door ?? null);
  // (spawnsel) title radios + the "near players" start (src/social/spawnNear.ts)
  const spawnSel = new SpawnNear({ world, net, interiors, controls, commands, getState: () => state, hudRoot: hud.root, toast: (text, kind = "info") => hud.toast({ text, kind }), onPlaced: (yaw) => ((rig.yaw = yaw), rig.snap()) });
  spawnSel.mountTitle();
  // other players on the big map (M): at their building's door when they're inside
  map.others = () => {
    const out: { nick: string; x: number; z: number; color: string; inside: boolean }[] = [];
    for (const rp of net.remotes.map.values()) {
      const cur = rp.cur;
      if (!cur) continue;
      const door = cur.interior ? interiors.interiorWorld(cur.interior)?.door : null;
      if (cur.interior && !door) continue;
      out.push({ nick: rp.nick, x: door ? door.x : cur.x, z: door ? door.z : cur.z, color: `#${rp.look.jacket.getHexString()}`, inside: !!cur.interior || cur.mode === "inside" });
    }
    return out;
  };
  addSettingToggle("Minimap (− / = zoom)", () => minimap.visible, (on) => minimap.setOn(on));
  // controls / view (src/ui/prefs.ts, saved in localStorage)
  addSettingToggle("Invert mouse Y", () => prefs.invertY, (on) => setPrefs({ invertY: on }));
  addSettingToggle("Invert mouse X", () => prefs.invertX, (on) => setPrefs({ invertX: on }));
  addSettingSlider("Mouse sensitivity", 0.3, 2.5, 0.05, () => prefs.sens, (v) => setPrefs({ sens: v }), (v) => `${v.toFixed(2)}×`);
  addSettingSlider("Field of view", 50, 90, 1, () => prefs.fov, (v) => setPrefs({ fov: v }), (v) => `${v}°`);
  addSettingToggle("Drunk camera sway", () => prefs.shake, (on) => setPrefs({ shake: on }));
  // (shoot) guns: look speed while aimed / scoped (on top of the field-of-view scaling), right mouse hold or toggle
  addSettingSlider("Aim sensitivity", 0.3, 2, 0.05, () => prefs.aimSens, (v) => setPrefs({ aimSens: v }), (v) => `${v.toFixed(2)}×`);
  addSettingSlider("Scope sensitivity", 0.3, 2, 0.05, () => prefs.scopeSens, (v) => setPrefs({ scopeSens: v }), (v) => `${v.toFixed(2)}×`);
  addSettingSlider("Aim: hold / toggle", 0, 1, 1, () => (prefs.aimToggle ? 1 : 0), (v) => setPrefs({ aimToggle: v >= 0.5 }), (v) => (v >= 0.5 ? "toggle" : "hold"));
  mountMarkerSetting(); // (markers) "Quest & event markers: nearby / all / off"
  const applyFov = () => {
    if (rig.aim > 0.001) return; // the aiming zoom owns the FOV for now; applied when it lets go
    camera.fov = prefs.fov;
    camera.updateProjectionMatrix();
  };
  applyFov();
  onPrefs(applyFov);
  const events = new EventSystem({ scene, world, npcs, hudRoot: hud.root, net }); // live happenings (src/events)
  host.provide("events", events);
  if (RADIO_ENABLED) void import("./radio").then((m) => m.installRadio({ toast: (t) => hud.toast({ text: t, kind: "info" }), net: net as never, events: events as never, npcs: npcs as never, jacket: () => (avatar as unknown as { look?: Look }).look?.jacket?.getHex() ?? null })).catch((e) => console.warn("[radio] failed to load", e)); // (radio) Radio Poronkusema (src/radio)
  wxBindWorld(world.features.lifts, world.heightAt); // (wx) lift tops for the blizzard closures
  const seasonWx = mountSeasonWx({ scene, world, places: events.rules.P, extras: npcs.extras as unknown as ((c: unknown) => void)[], achieve: (s, k) => events.rules.achieve(s, k), replan: () => (events.rules as unknown as { plans: Map<number, unknown> }).plans.clear() }); // (season) (wx) decorations, New Year fireworks, weather fx
  const tuikkuLife = TUIKKU_ENABLED ? mountTuikkuLife({ world, extras: npcs.extras as unknown as ((c: unknown) => void)[] }) : null; // (tuikku) skiers, deck and terrace people at the panorama restaurant
  // quest givers, tracker, co-op quests (src/quests); E at a giver is a context action registered there
  const quests = new QuestSystem({
    scene, world, npcs, events, net, hudRoot: hud.root,
    mokkiDoor: () => interiors.interiorWorld("mokki")?.door ?? null,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    dialog: {
      open: (title, sub, entries, line, onPick) => {
        menuKind = null;
        state.venueLine = line;
        menu.open(title, sub, entries, onPick);
        controls.unlock();
        controls.enabled = false;
      },
      close: () => closeMenu(),
      get isOpen() {
        return menu.isOpen;
      },
    },
  });

  host.provide("quests", quests);

  renderer.domElement.addEventListener("click", () => {
    if (playing && !menu.isOpen && !map.isOpen && !phone.isOpen) controls.lock();
  });

  // ---- Menus
  const cardsMenu = (sub: string, entries: MenuEntry[]) => (cards ? cards.extendMenu(sub, entries) : entries); // (cards) the shop sells card packs
  const pickEntry = (e: MenuEntry) => {
    if (cards?.onPick(e)) return; // (cards)
    if (crime.onPick(e)) return; // jobs / hold-ups / pantti (src/player/crime.ts)
    if (hunt.onPick(e)) return; // (hunt) src/player/hunting.ts
    if (shotski.onPick(e)) return; // (shotski) src/player/shotski.ts
    if (skiHire.onPick(e)) return; // (skis) re-issue lost rental skis
    if (e.kind === "item") commands.push({ type: "buy", item: e.id as ItemId });
    else commands.push({ type: "act", action: e.id as ActionId });
    interiors.onPick(e);
  };
  const openBooth = (liftName: string) => {
    menuKind = "booth";
    state.venueLine = "\"Day pass? Rental? Both? Cash is fine, card is finer.\"";
    menu.open(`Ticket booth — ${liftName}`, "lift tickets & rental", [...skiHireMenu(state).filter((m) => m.kind === "action"), ...venueMenu("booth")], pickEntry); // (skis) + re-issue
    controls.unlock();
    controls.enabled = false;
  };
  const closeMenu = () => {
    if (menuKind === "venue") commands.push({ type: "leave" });
    menu.close();
    menuKind = null;
    controls.enabled = true;
    controls.lock();
  };
  // ---- E / Q context actions (src/player/actions.ts; other modules can registerAction() too)
  const keys = new ActionKeys(commands);
  const promptFade = new PromptFade(); // (prompt2)
  let promptAll = "";
  let stillSince = 0; // (prompt2) when the player last moved (ambient prompts wait for a stop)
  // (fighthint) desktop: the melee keys on the prompt line for a few seconds when a fight starts (at most once per fight,
  // not more often than FIGHT_HINT_GAP); a fight = a swing thrown / a blow from a person, NPCs angry at you, a bar fight
  const FIGHT_HINT_S = 4, FIGHT_HINT_GAP = 75, FIGHT_OVER_S = 10; // (fighthint)
  const FIGHT_HINT = "<b>F</b>: Punch · <b>V</b>: Kick · <b>G</b>: Shove · <b>Hold G</b>: Guard"; // (fighthint)
  let fightSeen = -1e9, fightHintAt = -1e9; // (fighthint) last moment of fighting, when the hint last began
  if (import.meta.env.DEV || location.search.includes("debug")) {
    // (prompt2) tests: the full line (faded parts included) and the competing-target costs
    const w = window as unknown as Record<string, unknown>;
    w.__leviPromptAll = () => promptAll.replace(/<[^>]+>/g, "");
    w.__leviTargets = () => debugTargets(state);
  }
  registerBuiltinActions({ world, npcs, drive, events, interiors, openBooth });
  host.provide("keys", keys);
  // (voice) proximity voice chat: off until the player opts in; only in a trip (never on the title / in the intro)
  if (VOICE_ENABLED)
    void import("./voice")
      .then((m) => m.installVoice({ net, getState: () => state, active: () => playing && !introPlaying, doorOf: (id) => interiors.interiorWorld(id)?.door ?? null, camera, hudRoot: hud.root, profileId: () => profiles.playing?.id ?? "", phone: () => {
        try {
          return phone; // (call) created further down
        } catch {
          return null;
        }
      } }))
      .then((v) => void (notifier.dnd = () => v.calls.dnd)) // (notif) the phone's Do-not-disturb: notification banners become badges
      .catch((e) => console.warn("[voice] failed to load", e));
  const bum = new Bum({ world, npcs }); // (bum) bum a cigarette (src/player/bum.ts; sim/bum.ts)
  const smokeFx = new SmokeFx(scene); // (bum2) NPC smokers: glowing tips, puffs (src/npc/smoking.ts)
  /** hold E next to a snowy car (brush / dig) · hold Q at the wheel (max wipers + lean out) */
  const brushHeld = () =>
    (keys.holding("E")?.id === "vehicle" && controls.down("KeyE")) || (keys.holding("Q")?.id === "drive" && controls.down("KeyQ"));

  const toggleMap = (on: boolean) => {
    keys.cancel(state);
    events.showScheduleIn(on ? map.schedule : null); // "Today in Levi" lives in the map's side panel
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
  // map side panel = the phone: taxi (opens phone → Ruber), meet-up ping (old L), arrow target (old Shift+J) // (taxiphone)
  map.onAction = (a) => {
    if (a === "taxi") {
      toggleMap(false);
      phone.openApp("taxi"); // (taxiphone) the taxi lives on the phone (Ruber); was: drive.openTaxi picker
    } else {
      events.onKey(a === "ping" ? "KeyL" : "KeyJ", { shiftKey: a === "arrow" } as KeyboardEvent, state, commands);
      for (const t of state.events) hud.toast(t); // the sim is paused while the map is open
      state.events.length = 0;
    }
  };
  map.onTeleport = (x, z, name) => {
    commands.push({ type: "teleport", x, z });
    toggleMap(false);
    rig.snap();
    hud.toast({ text: `Teleported to ${name}. (Dev magic. Don't tell the taxi drivers.)`, kind: "info" });
  };

  // ---- emote wheel (hold Y) + equipment wheel (hold I / Shift+Tab): src/player/wheels.ts
  const wheels = new Wheels({
    hudRoot: hud.root, controls, avatar, npcs, interiors, net, rig, brawl, commands,
    getState: () => state, toggleMap, toast: (text) => hud.toast({ text, kind: "info" }),
    openPhone: () => phone.open(),
    digitsBusy: () => drive.pickerOpen, // number keys = equipment hotkeys unless the taxi picker is up
  });
  host.provide("wheels", wheels);
  // (pee) E "Pee" + steam / yellow snow / wire pose: src/player/pee.ts (after wheels: chains net.emoteBits)
  const pee = new PeeGlue({ scene, world, npcs, net, getState: () => state, avatar, interiors, push: (c) => commands.push(c), wheels, toast: (text) => hud.toast({ text, kind: "info" }) }); // (pee) avatar: pee dance; push: contest / lamp post; (pee wheel) Y wheel entry
  // (coat) narikka: hand in / collect the jacket at a club's coat check (src/player/coatCheck.ts, sim/coat.ts)
  const coat = new CoatGlue({ interiors, net, hudRoot: hud.root, getState: () => state, push: (c) => commands.push(c), avatarLook: () => (avatar as unknown as { look?: Look }).look });
  police.attach({ commands, avatar, net, drive }); // (police) cuffed pose + wire bit (after wheels / pee: chains their emote hooks), out-of-sight removals; (policeintel) drive: the horn is heard
  host.provide("police", police);
  // (bear) rare brown-bear encounters in the forest (src/npc/bear.ts)
  const bear = new BearGlue({ npcs, drive, getState: () => state, emote: () => wheels.emote, down: () => brawl.down, toast: (text, kind) => hud.toast({ text, kind }) });
  const moose = new MooseGlue({ npcs, drive, getState: () => state, emote: () => wheels.emote, down: () => brawl.down, toast: (text, kind) => hud.toast({ text, kind }) }); // (moose) after bear: chains drive.onHonk
  const liftExit = new LiftExitGlue({ scene, simWorld, npcs, getState: () => state }); // (liftexit) E: let go / jump off
  const forest = new ForestGlue({ npcs, drive, getState: () => state, emote: () => wheels.emote, toast: (text, kind) => hud.toast({ text, kind }), print: (x, z, fx, fz, s) => tracks.paw(x, z, fx, fz, s), lastShot: () => phone.lastShot }); // (forest) after moose: chains drive.onHonk
  const hunt = new HuntGlue({ npcs, guns: crime.guns, world, blood: crime.blood, commands, getState: () => state, toast: (text, kind) => hud.toast({ text, kind }), hudRoot: hud.root, lastShot: () => phone.lastShot }); // (hunt) after forest / bear / moose glues: chains their events
  hunt.connectNet(net); // (hunt) kills relayed (quest channel)
  // (minigames) ice fishing at the lake hut + mölkky by the square; E starts, they take over input while active
  const minigames = new Minigames({ scene, world, npcs, rig, controls, commands, getState: () => state, hudRoot: hud.root, toast: (text, kind = "info") => hud.toast({ text, kind }), avatar });
  // (meetroom) synced stand-up over the quest relay; after quests (coop.ts sets net.onQuest without chaining), chains the rest
  interiors.meetHook = new Standup({ net, getState: () => state, toast: (text, kind = "info") => hud.toast({ text, kind }) });
  // (shotski) shot ski at outdoor bar counters + inside bars (src/player/shotski.ts; sim/shotski.ts). After quests: chains net.onQuest
  const shotski = new ShotSkiGlue({
    scene, world, simWorld, npcs, avatar, interiors, net, commands, getState: () => state, hudRoot: hud.root, rig, // (shotski) rig: side view of the row during the round
    hooks: {
      openMenu: (title, sub, entries, line, onPick) => {
        if (!menu.isOpen) menuKind = null;
        state.venueLine = line;
        menu.open(title, sub, entries, onPick);
        controls.unlock();
        controls.enabled = false;
      },
      closeMenu: () => closeMenu(),
    },
  });
  host.provide("shotski", shotski);
  // (conga) join / start conga lines, player lines over the quest relay (src/player/conga.ts). After police / shotski: chains emoteBits, avatar.emote, onQuest, life hooks
  const xc = XC_ENABLED ? new XcGlue({ world, npcs, avatar, getState: () => state, hudRoot: hud.root }) : null; // (xc)
  const conga = new CongaGlue({ world, npcs, net, avatar, interiors, commands, getState: () => state, hudRoot: hud.root, wheels, toast: (text, kind = "info") => hud.toast({ text, kind }) }); // (conga) wheels: "Start a conga" on the emote wheel
  // ---- phone (O / equipment wheel): src/player/phone.ts
  const phone = new Phone({
    hudRoot: hud.root, controls, rig, world, net, events, interiors, wheels: () => wheels, commands,
    getState: () => state, toggleMap, toast: (text, kind = "info") => hud.toast({ text, kind }),
  });
  host.provide("phone", phone);
  // (social) "do it together": one suggestion line (U go · K skip), player invites, Together list in the phone
  const social = new SocialSystem({
    hudRoot: hud.root, world, net, events, interiors, commands, getState: () => state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    spots: () => {
      const out: { act: string; x: number; z: number; r: number; label: string; title: string }[] = [];
      const m = minigames.molkky.spot, i = minigames.ice.spot;
      if (m) out.push({ act: "molkky", x: m.x, z: m.z, r: 16, label: "at the mölkky court", title: "Mölkky at the village green" });
      if (i) out.push({ act: "icefish", x: i.x, z: i.z, r: 14, label: "at the ice-fishing hut", title: "Ice fishing at the hut" });
      return out;
    },
    busy: () => !!minigames.current,
    closePhone: () => phone.close(),
    // (social) a shot ski round you're in: drops "join our shot ski" invites once joined, withdraws yours once full / started
    activity: (s) => {
      const r = s.shotski?.run;
      return r ? { act: "shotski", open: r.phase === "gather" && r.who.some((w) => w === -1) } : null;
    },
  });
  phone.together = (el) => social.fillPhone(el); // (social)
  // (notif) phone notifications (src/ui/notif.ts): banner + badges + the list on the phone's home screen
  const notifier = new Notifier({ hudRoot: hud.root, open: (app, item) => phone.openAt(app, item), phoneOpen: () => phone.isOpen });
  phone.homeExtra = (scr) => notifier.fillHome(scr); // (notif)
  phone.notifKey = () => notifier.openKey(); // (notif)
  phone.onShow = (app) => notifier.seen(app); // (notif)
  if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviNotif = notifier; // (notif)
  host.provide("notifier", notifier);
  phone.inFrame = () => npcs.forest.animalInFrame(30); // (frosta) Frostagram achievements: a reindeer / animal in the posted snap (the forest's selfie check)
  // (social) Hold E on "Talk to …": invite / give / ask the way; "Give something to <player>" (src/social/extras.ts)
  const socialX = installSocialExtras({
    world, npcs, events, interiors, net, commands, bum, getState: () => state, // (bum) cigarettes go through sim/bum.ts
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    openMenu: (title, sub, entries, line, onPick) => {
      if (!menu.isOpen) menuKind = null;
      state.venueLine = line;
      menu.open(title, sub, entries, onPick);
      controls.unlock();
      controls.enabled = false;
    },
    closeMenu: () => closeMenu(),
  });
  // (shotski) a shot ski with free slots and other players around: invite them (social shows "join our shot ski")
  shotski.onOpenSlots = (x, z, interior, free) => {
    const door = interior ? interiors.interiorWorld(interior)?.door : null;
    social.offer("shotski", door ? door.x : x, door ? door.z : z, interior ?? "", { need: free, quiet: true });
  };
  // (mobile) touch controls on phones / tablets only (src/ui/touch.ts); it talks to the game through key / mouse events
  const touch = TOUCH
    ? new TouchControls({
        controls,
        canvas: renderer.domElement,
        wheels, // (touch2) HANDS / emote fan slots
        ctx: () => ({
          playing: playing && !introPlaying,
          overlay: menu.isOpen || map.isOpen || help.isOpen || phone.isOpen || drive.pickerOpen,
          wheel: wheels.isOpen,
          game: events.karaoke.active ? "karaoke" : minigames.current || interiors.bar.busy ? "game" : null,
          e: brawl.down || state.blackout ? "" : promptFor("E", state),
          q: brawl.down || state.blackout ? "" : promptFor("Q", state),
          gun: !!crime.guns.drawn(),
          throw: throws.canThrow(), // (throw)
          mode: state.player.mode,
          shotski: !!state.shotski?.run,
          xc: XC_ENABLED && state.player.mode === "ski" && !!state.stats.xcSkis && !state.player.butt, // (xc) Jump button = Pole
          // (touch3) which layout: minigame by name, riding / sled / seated / conga, the pack opening view
          mg: events.karaoke.active ? "karaoke" : minigames.current === minigames.ice ? "ice" : minigames.current === minigames.molkky ? (minigames.molkky.phase === "pick" ? "pick" : "molkky") : interiors.bar.busy ? (interiors.bar.ui.isPicking ? "pick" : interiors.bar.darts.running ? "darts" : "arm") : null,
          ride: !!ride?.riding,
          tour: tours?.riding ? (tours.active?.kind === "husky" ? "husky" : "seat") : null,
          derby: !!(state as { happenings?: { sled?: unknown } }).happenings?.sled,
          conga: conga.active,
          seated: !!state.player.bench || (state.interior?.seat ?? -1) >= 0,
          pack: !!cards?.overlayOpen,
          radio: RADIO_ENABLED && radioAvailable(state), // (touch3) RADIO button in the drive layout
        }),
        guns: crime.guns, // (touch3) gun mode: setAim / fireOnce / setBreath / swapShoulder / ammo / scope
        tags: (n) => (state.interior ? interiors.touchTargets(state, n).map((t) => ({ ...t, id: "interior" })) : touchTagsE(state, n)), // (touch3) world tags
        pickTag: (t) => (t.key ? interiors.touchPick(state, t.key) && preferE("interior") : preferE(t.id)), // (touch3)
        indoors: () => !!state.interior, // (touch3)
        camera: () => camera, // (touch3) world tags are projected with the camera that draws the frame
        heightAt: (x, z) => world.heightAt(x, z), // (touch3)
      })
    : null;
  phone.extraApp = profiles.phoneApp(() => state); // (profiles) 5 · Profile: skills + wardrobe
  // (skis) SkiBuddy rental huts (lift bases, XC start) + 6 · SkiBuddy ski delivery (src/player/skiHire.ts). After shotski / conga: chains net.onQuest
  const skiHire = new SkiHire({
    scene, world, npcs, net, interiors, events, commands, getState: () => state,
    toast: (text, kind = "info") => hud.toast({ text, kind }),
    openMenu: (title, sub, entries, line) => {
      menuKind = null;
      state.venueLine = line;
      menu.open(title, sub, entries, pickEntry);
      controls.unlock();
      controls.enabled = false;
    },
  });
  phone.skiApp = skiHire.phoneApp(); // (skis)
  host.provide("skiHire", skiHire);
  const skiStash = new SkiStashView({ scene, world, net, getState: () => state }); // (skistash) stashed skis: rack / planted model, E to take, map marker, relay. Chains net.onQuest
  // (scores) Kunniataulu: listens to reportScore() from every system, keeps personal bests, submits online (src/scores)
  const scores = SCORES_ENABLED
    ? new Scores({ net, toast: (text, kind = "info") => hud.toast({ text, kind }), char: () => profiles.playing, charIds: () => profiles.store.list.map((c) => c.id) })
    : null;
  if (scores) phone.scoresApp = scores.phoneApp(); // (scores) the last app on the phone
  // (cards) bufo cards: packs from events / records / venues / hidden spots / the shop, the Bufo Album app (src/cards)
  const cards = CARDS_ENABLED
    ? new Cards({
        scene, world, commands, getState: () => state,
        toast: (text, kind = "info", after, life) => hud.toast({ text, kind, after, life }), // (fix3) after, life
        hudRoot: hud.root, // (fix3) unopened-pack badges
        notice: (t) => hud.toast(t), // (fix3) the "open it now" offer
        openAlbum: () => phone.openApp("cards"), // (fix3)
        busy: () => !!ride?.riding, // (fix3) no pack offer from the saddle
        char: () => profiles.playing,
        charIds: () => profiles.store.list.map((c) => c.id),
        pbs: (id) => scores?.store.of(id).pb ?? {},
        toastReady: () => !hud.root.classList.contains("pregame"), // (cards) the day-1 pack's toast waits until the HUD shows toasts
      })
    : null;
  if (cards) phone.cardsApp = cards.phoneApp(); // (cards) after Safaris, before Kunniataulu
  if (cards) phone.onOpenKey = () => cards.takeOffer(); // (fix3) O while the pack offer shows: straight into it
  host.provide("cards", cards);
  // (loot) things to find around the world: weapons, throwables, pocket things; shared per room + world day (src/loot)
  const loot = LOOT_ENABLED
    ? new LootGlue({ scene, world, npcs, avatar, crime, rig, net, wheels, commands, getState: () => state, toast: (text) => hud.toast({ text, kind: "info" }), dayShift: () => worldClock.dayShift, givePack: cards ? (reason) => cards.give(reason) : null })
    : null;
  initNpcSitSync({ npcs, net, getState: () => state }); // (npcsit2) who sits on the seats: the shared schedule (src/player/npcSitSync.ts). After the quests: chains net.onQuest
  // (snowball) scoop / throw snowballs anywhere on snow + the Lumisota snowball fight (src/snowball). After crime / throws: chains their hooks
  const snowball = SNOWBALL_ENABLED
    ? new SnowballGlue({
        scene, world, npcs, avatar, crime, throws, rig, net, camera, commands, getState: () => state, hudRoot: hud.root,
        places: events.places,
        active: (t, kind) => events.rules.active(t, kind as never),
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        grantPacks: cards ? (n) => cards.grantPacks(n) : null,
        clockOffset: () => worldClock.debugOffsetMs,
      })
    : null;
  // (tours) day trips from the safari base west of Sirkka + the booking kiosk by the square (src/tours). After police / conga: chains net.emoteBits + avatar.emote
  const tours = TOURS_ENABLED
    ? new ToursGlue({
        scene, world, npcs, net, events, avatar, camera, commands, getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        lastShot: () => phone.lastShot,
        closePhone: () => phone.close(),
        openMenu: (title, sub, entries, line, onPick) => {
          menuKind = null;
          state.venueLine = line;
          menu.open(title, sub, entries, onPick);
          controls.unlock();
          controls.enabled = false;
        },
        closeMenu: () => closeMenu(),
      })
    : null;
  if (tours) phone.toursApp = tours.phoneApp(); // (tours) Safaris app, before Kunniataulu
  // (ride) E on a reindeer: mount it (src/player/reindeerRide.ts). After tours: chains avatar.emote; sets net.mountBits
  const ride = RIDE_ENABLED
    ? new ReindeerRide({
        scene, world, npcs, net, avatar, commands, getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        busy: () => !!tours?.riding || conga.active || !!state.shotski?.run || !!minigames.current,
        tours, // (ride) the safari farm's paddock herd is rideable too
        print: (x, z, fx, fz, sz) => tracks.paw(x, z, fx, fz, sz), // (ride) hoof prints
      })
    : null;
  if (ride) crime.guns.busy = () => ride.riding; // (shoot) no aiming / firing a gun from the saddle
  if (ride) brawl.busy = () => ride.riding; // (deerhit) no punches / kicks / shoves from the saddle
  impacts.ride = ride; // (deerhit) the ridden reindeer knocks people over (src/drive/impacts.ts ridePeople)
  // (sled) the sled hill east of Lastenmaa (src/sledhill). After ride: chains avatar.emote; sets net.sledBits, the stepSki hook
  const sledHill = SLEDHILL_ENABLED
    ? new SledHill({
        scene, world, simWorld, npcs, net, avatar, commands, getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        busy: () => !!ride?.riding || !!tours?.riding || conga.active || !!state.shotski?.run || !!minigames.current,
      })
    : null;
  // (join) ski bus line + tour coach rides (src/bus), torch / sparkler / aurora / clap (src/events/join.ts). After sledHill: chains avatar.emote and remoteSled.pose; sets net.joinBits
  const join = JOIN_ENABLED
    ? mountJoin({
        scene, world, npcs, net, avatar, getState: () => state, camera,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        rules: events.rules, tour: events.tour, lastShot: () => phone.lastShot, seasonStars: () => seasonWx.stats.stars,
      })
    : null;
  // (meetup) taxi / beam to the player a suggestion / invite / ping / the phone points at (src/social/meetup.ts). After join: reads its bus
  if (MEETUP_ENABLED) {
    const meetup = new Meetup({
      world, net, interiors, commands, getState: () => state, toast: (text, kind = "info") => hud.toast({ text, kind }),
      busy: () => (minigames.current || state.shotski?.run || conga.active || snowball?.fight.joined ? "finish the game first" : ride?.riding || tours?.riding || sledHill?.riding || join?.bus.riding ? "hop off first" : null),
    });
    social.meetup = meetup;
    phone.meetupTaxi = (id, nick) => meetup.taxiTo(id, nick);
  }
  // (knock) knock props over on foot + build snowmen (src/props/footKnock.ts, src/snowman). After snowball / ride / quests: chains net.onQuest, avatar.toss, snowball.balls.onHit
  const footKnock = KNOCK_ENABLED ? new FootKnock({ scene, world, npcs, getState: () => state, commands, net, avatar, snowball, ride }) : null;
  brawl.knock = footKnock; // (freeze) fight2 -> knock: fists / feet that meet no body knock props
  host.provide("footKnock", footKnock);
  // (things) fires warm you, yard props you can use, readable boards, Nosto ATMs + vending machines (src/things)
  const things = THINGS_ENABLED
    ? new ThingsGlue({
        scene, world, hudRoot: hud.root, commands, getState: () => state,
        toast: (text, kind = "info") => hud.toast({ text, kind }),
        openMenu: (title, sub, entries, line, onPick) => {
          menuKind = null;
          state.venueLine = line;
          menu.open(title, sub, entries, onPick);
          controls.unlock();
          controls.enabled = false;
        },
        closeMenu: () => closeMenu(),
        menuOpen: () => menu.isOpen,
        openMap: () => toggleMap(true),
        happenings: (now) => events.rules.around(now),
        givePack: cards ? (reason) => cards.give(reason) : undefined,
      })
    : null;
  // (achv) achievements: reads the state, commands, score reports and toasts; rewards wait in the phone app (src/achievements)
  let achv: import("./achievements").Achievements | null = null;
  if (ACHIEVEMENTS_ENABLED)
    void import("./achievements").then((m) => {
      achv = new m.Achievements({ world, net, commands, hud, getState: () => state, char: () => profiles.playing, charIds: () => profiles.store.list.map((c) => c.id), cards, pbs: (id) => scores?.store.of(id).pb ?? {}, save });
      phone.achvApp = achv.phoneApp(); // (achv) after Bufo Album, before Kunniataulu
      const a = achv;
      if (DAILY_ENABLED) // (daily) three challenges a day, on top of the achievement engine; the Today section lives in the Achievements app
        void import("./daily").then((d) => {
          daily = new d.Daily({ world, net, commands, hud, getState: () => state, char: () => profiles.playing, cards, save, achv: a, tile: phone.achvApp });
        }).catch((e) => console.warn("[daily] failed to load", e));
    }).catch((e) => console.warn("[achv] failed to load", e));
  let daily: import("./daily").Daily | null = null; // (daily)
  // (guide) Visit Sirkka: the things-to-do phone app, activity badges on the map (M), brochure racks, rare suggestions (src/guide)
  const guide = GUIDE_ENABLED
    ? new Guide({
        scene, world, commands, getState: () => state, places: events.places,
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
          const sp = (seasonWx as unknown as { standPos?: [number, number] }).standPos;
          return sp && (sp[0] || sp[1]) ? { x: sp[0], z: sp[1] } : null;
        },
        meet: () => { // (guide) Kokoustila Poro's street door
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
  // (profiles) "Switch character" (Profile app): save, back to the title, no page reload
  profiles.onQuit = () => {
    if (!playing) return;
    save();
    phone.close();
    if (menu.isOpen) closeMenu();
    if (map.isOpen) toggleMap(false);
    if (help.isOpen) help.toggle(false);
    playing = false;
    controls.unlock();
    controls.enabled = true;
    (brawl as unknown as { seq: number }).seq = -1; // the next character's state starts its own swing counter
    hud.root.classList.add("pregame");
    profiles.toTitle();
    title.show();
  };

  /** seconds F has been held (-1 = not held / already fired): tap = punch, hold = haymaker */
  let fHold = -1;
  const F_HAYMAKER = 0.3;
  controls.onPress = (code, e) => {
    if (!playing) return;
    if (cards?.onKey(code, e)) return; // (cards) the pack opening view takes the keys while it is up
    if (wheels.isOpen && wheels.onPress(code, e)) return;
    if (phone.onPress(code, e, menu.isOpen || map.isOpen || help.isOpen)) return; // phone (O)
    if (!menu.isOpen && !map.isOpen && !help.isOpen && shotski.onKey(code)) return; // (shotski) Space = drink on "KIPPIS"
    if (!menu.isOpen && !map.isOpen && !help.isOpen && conga.onKey(code)) return; // (conga) Space = kick on the beat, Esc = leave
    if (net.onKey(code, e, menu.isOpen || map.isOpen || help.isOpen)) return;
    if (social.onKey(code, e, menu.isOpen || map.isOpen || help.isOpen)) return; // (social) U go · K skip
    const p = state.player;
    if (code === "KeyH") return help.toggle();
    if (help.isOpen && code === "Escape") return help.toggle(false);
    if (map.isOpen) {
      if (code === "KeyM" || code === "Escape" || (code === "KeyE" && THINGS_ENABLED)) toggleMap(false); // (things) E closes a trail map you read at a board
      return;
    }
    if ((code === "KeyX" || code === "KeyZ") && carry.onKey(code, controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey, state, commands, menu.isOpen)) return;
    if (menu.isOpen) {
      if (/^(Enter|NumpadEnter|Arrow(Up|Down))$/.test(code)) e.preventDefault(); // (sweepfix) no native button click / list scroll on top of ours
      if (code === "KeyE" && menu.hasSel) menu.key(code); // (sweepfix) E picks the arrow-key highlight
      else if (code === "KeyE" || code === "Escape") closeMenu();
      else menu.key(code);
      return;
    }
    if (wheels.onPress(code, e)) return;
    if (code === "Backspace") return quests.quitFocused(); // quit the tracked quest (press twice)
    if (code === "KeyM") return toggleMap(true);
    // old keys J (events panel) · Shift+J (arrow target) · P (join) · L (ping) still work, unlisted
    if (events.onKey(code, e, state, commands)) return;
    const shift = controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey;
    // E = interact with what's here, Q = your own stuff (prompts and behaviour both come from the action registry)
    if (code === "KeyE" || code === "KeyQ") {
      if (code === "KeyQ" && shift && !state.interior && buttSlide(state, commands)) return;
      if (!keys.press(code === "KeyE" ? "E" : "Q", state)) promptFade.poke(); // (prompt2) nothing happened: show the controls again
      return;
    }
    if (code === "KeyR" && crime.guns.reloadKey()) return; // (shoot) R with a gun drawn = reload
    if (code === "KeyR" && throws.press()) return; // (throw)
    if (code === "KeyR" && !state.interior && snowball?.press()) return; // (snowball) R with empty hands on snow: scoop (hold: a big one)
    if (state.interior && brawl.indoorOk) {
      // (barfight) F tap = punch, hold F / Shift+F = haymaker, G = shove, indoors too
      if (code === "KeyF") {
        if (shift) brawl.swing("haymaker");
        else fHold = 0;
      }
      if (code === "KeyG") brawl.press("guard"); // (fight2) tap = shove, hold = guard
      if (code === "KeyV") brawl.press("kick"); // (fight2) tap = low kick, hold = push kick
      if (code === "Space" && brawl.guarding) brawl.press("dodge"); // (fight2)
      return;
    }
    if (state.interior) return;
    if (audio.radio?.onKey(code, state)) return; // (radio) K in a car / taxi: radio low / loud / off
    if (drive.onKey(code, state, commands)) return; // taxi picker digits + old aliases (V hood cam, R horn, B brush) // (taxiphone) C taxi removed
    if (code === "Space" && p.mode === "lift") commands.push({ type: "fastForward", on: true });
    if (code === "KeyF") {
      // old alias: F = fast-forward on the lift, punch otherwise (Shift: haymaker)
      if (p.mode === "lift") commands.push({ type: "fastForward", on: true });
      else if (shift || crime.guns.drawn()) brawl.swing("haymaker"); // (guns) a drawn gun fires on press, not release
      else fHold = 0; // tap F = punch on release, hold F = haymaker (see frame loop)
    }
    if (code === "KeyG") brawl.press("guard"); // (fight2) tap = shove (old alias for RMB), hold = guard; with a gun: aim
    if (code === "KeyV" && (p.mode === "walk" || p.mode === "ski")) brawl.press("kick"); // (fight2) tap = low kick, hold = push kick, running = dropkick
    if (code === "Space" && brawl.guarding && (p.mode === "walk" || p.mode === "ski")) {
      controls.cancelJump(); // (fight2) Space while guarding = dodge, not a jump
      brawl.press("dodge");
    }
  };
  controls.onMouse = (button) => {
    if (!playing || menu.isOpen || map.isOpen || help.isOpen || phone.isOpen) return;
    if (button === 0) brawl.swing(controls.down("ShiftLeft") || controls.down("ShiftRight") ? "haymaker" : "punch");
    else if (button === 2) brawl.swing("shove");
  };
  controls.onRelease = (code) => {
    wheels.onRelease(code);
    if (code === "KeyF" && fHold >= 0) {
      fHold = -1;
      if (playing && (!state.interior || brawl.indoorOk) && !menu.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("punch");
    }
    if ((code === "KeyF" || code === "Space") && state.player.fastForward) commands.push({ type: "fastForward", on: false });
    if (code === "KeyE" && !keys.release("E", state)) promptFade.poke(); // (prompt2)
    if (code === "KeyR") throws.release(); // (throw)
    if (code === "KeyG") brawl.release("guard"); // (fight2)
    if (code === "KeyV") brawl.release("kick"); // (fight2)
    if (code === "KeyR") snowball?.release(); // (snowball)
    if (code === "KeyQ" && !keys.release("Q", state)) promptFade.poke(); // (prompt2)
  };

  // ---- HUD helpers
  const promptText = (): string => {
    const p = state.player;
    if (state.blackout) return "";
    if (!state.interior) {
      const ip = ice.prompt(state);
      if (ip !== null) return ip;
    }
    const override = host.promptOverride(state);
    if (override !== null) return override;
    if (p.liftDrop && !p.liftDrop.landed) return ""; // (liftexit) mid-air off a lift: no "Getting up…" yet
    if (p.mode === "crashed") return "Getting up… slowly…";
    if (brawl.down) return "";
    const info = drive.info(state);
    if (info?.only) return info.text;
    const parts = [promptFor("E", state), promptFor("Q", state), info?.text ?? ""];
    if (p.mode === "lift") parts.push("Hold <b>Space</b> to fast-forward ▶▶");
    if (TOUCH) return parts.filter(Boolean).join(" · ");
    // (prompt2) desktop: standing controls (at the wheel, on a lift, seated, Q for what is in your hand…) show when the
    // state begins, then fade; contextual targets stay while relevant (src/player/promptFade.ts)
    promptAll = parts.filter(Boolean).join(" · "); // debug / tests: the line before fading
    const eId = focusE()?.id ?? "E";
    const now = performance.now() / 1000;
    if (Math.hypot(p.vx, p.vz) > 0.3 || p.mode !== "walk") stillSince = now;
    // (fighthint) a new fight (none for FIGHT_OVER_S before): show the fight keys once, unless riding / driving / in a menu
    const fightOk = (p.mode === "walk" || p.mode === "ski" || (p.mode === "inside" && brawl.indoorOk)) && !brawl.busy() && !drive.driving(state) && !menu.isOpen && !phone.isOpen && !help.isOpen && !map.isOpen; // (fighthint)
    if (brawl.fightAt > now - 1 || npcs.angryCount > 0 || interiors.fight.fighting) { // (fighthint)
      if (now - fightSeen > FIGHT_OVER_S && now - fightHintAt > FIGHT_HINT_GAP && fightOk) fightHintAt = now;
      fightSeen = now;
    }
    const fightHint = fightOk && now - fightHintAt < FIGHT_HINT_S ? FIGHT_HINT : ""; // (fighthint)
    return promptFade.compose([
      { id: eId, html: parts[0], standing: isStandingE(eId, parts[0]) || isAmbientE(eId), ambient: isAmbientE(eId) },
      { id: "Q:" + (currentAction("Q", state)?.id ?? ""), html: parts[1], standing: true },
      { id: "info", html: parts[2], standing: /^riding with/.test(parts[2]) },
      { id: "lift:ff", html: parts[3] ?? "", standing: true },
      { id: "fight", html: fightHint, standing: false }, // (fighthint)
    ], now, now - stillSince);
  };

  const camProbe = new THREE.Vector3();
  const pushProbe = new THREE.Vector3();
  const camBlocked = (x: number, z: number, y?: number) => {
    const sp = state.player; // (sit) seated: the bench / table the player sits in is no wall for the camera
    if (sp.bench && Math.abs(x - sp.x) < 1 && Math.abs(z - sp.z) < 1) return false;
    camProbe.set(x, 0, z);
    // (roofcam) y = the boom's height there: skip what it passes over with 0.3 m to spare (collide()'s feetY skips a top
    // up to its 0.45 m step below the feet, hence the 0.75)
    return world.collide(camProbe, 0.3, y === undefined ? undefined : y - 0.75);
  };

  // ---- Loop
  let acc = 0;
  let last = performance.now();
  let hudT = 0;
  let saveT = 0;
  let clock = 0;
  let wasInside = false;
  const pos = new THREE.Vector3();
  const frameInfo: FrameInfo = { dt: 0, playing: false, paused: true, active: false, clock: 0, bg: false, state, pos };
  const tickInfo: TickInfo = { dt: TICK, state, input };

  // (bgtick) bg = a sim-only frame from the background ticker while the tab is hidden (no rendering)
  const frame = (now: number, bg = false) => {
    if (!bg) {
      requestAnimationFrame(frame);
      if (document.hidden) return; // (bgtick) the background ticker drives the game while hidden
    }
    if (introPlaying) {
      last = now;
      return; // the intro runs its own render loop
    }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;
    const paused = !playing || help.isOpen || map.isOpen;
    if (playing) worldClock.sync(state, net.remotes.serverNow(), net.client.isOnline); // (clock) online: s.time follows the shared world clock
    events.rules.setShift(worldClock.dayShift); // (clock) online: happenings seeded from the shared world day
    const p = state.player;
    frameInfo.dt = dt;
    frameInfo.playing = playing;
    frameInfo.paused = paused;
    frameInfo.active = playing && !introPlaying;
    frameInfo.clock = clock;
    frameInfo.bg = bg;
    frameInfo.state = state;
    tickInfo.state = state;

    if (!paused) {
      acc += dt;
      let n = 0;
      while (acc >= TICK) {
        prev.x = p.x;
        prev.y = p.y;
        prev.z = p.z;
        controls.sample(rig.yaw, input);
        conga.steer(state, input); // (conga) the line steers you / sets the pace
        snowball?.steer(input); // (snowball) scooping / out in a snowball fight: stay put
        crime.guns.steer(input); // (shoot) aiming: slow walk, no sprint; a jump lets the aim go
        tours?.steer(state, input); // (tours) on a dog sled / in a sleigh the keys drive the sled
        ride?.steer(state, input); // (ride) on a reindeer the keys ask the reindeer
        join?.steer(input); // (join) on the bus / lying in the snow: no walking
        if (brushHeld()) input.brush = true;
        climbGlue?.update(TICK); // (climb) bus / van tops for this step, an officer watching
        host.tick("beforeStep", tickInfo);
        step(state, input, commands.splice(0), simWorld, TICK);
        tours?.tick(state, TICK); // (tours) the active tour; pins the player to the sled
        ride?.tick(state, TICK); // (ride) the reindeer moves, the rider is pinned to it / thrown off
        footKnock?.tick(state, TICK); // (knock) running / sliding / galloping into props, snowman rolling
        sledHill?.tick(state, TICK); // (sled) ride end / spills, the carpet, collisions, the speed trap
        join?.tick(state, TICK); // (join) board / pinned to the bus seat / torch formation
        acc -= TICK;
        if (++n > 8) {
          acc = 0;
          break;
        }
      }
      setViewYaw(rig.yaw); // (interact) "what you look at" for the stable E target
      keys.tick(state);
      if (n > 0) brawl.afterStep();
      if (n > 0) events.tick(state, n * TICK, commands);
      if (n > 0) quests.tick(state, n * TICK);
      if (n > 0 && !ride?.riding && !join?.busy && !(CLIMB_ENABLED && climbBusy(state))) npcs.pushPlayer(p, n * TICK, (x, z) => { // (ride) not the rider: the reindeer has its own collisions (a herd it walks through would shove you off it)
        pushProbe.set(x, 0, z);
        world.collide(pushProbe, 0.4);
        return pushProbe;
      });
      for (const t of state.events) hud.toast(t);
      state.events.length = 0;

      // venue menu follows sim state
      if (p.mode === "inside" && !state.interior && menuKind !== "venue" && !commands.some((c) => c.type === "leave")) {
        const v = f.venues.find((q) => q.id === p.venueId);
        if (v) {
          menuKind = "venue";
          menu.open(v.name, v.kind, cardsMenu(v.kind, hunt.extendMenu(v.kind, crime.extendMenu(v.kind, venueMenu(v.kind, hourOfDay(state)).map((e) => (state.clockShared && e.kind === "action" && e.id === "sleep" ? { ...e, label: "Power nap (online: the world never sleeps)" } : e))))), pickEntry); // (clock) (hunt) (cards)
          controls.unlock();
          controls.enabled = false;
        }
      } else if ((menuKind === "venue" || menuKind === "counter") && p.mode !== "inside") {
        menu.close();
        menuKind = null;
        controls.enabled = true;
      }
      if (menu.isOpen) menu.setLine(state.venueLine, state.stats.money);
      if (wasInside && p.mode !== "inside") save(); // autosave on venue exit
      wasInside = p.mode === "inside";

      saveT += dt;
      if (saveT > 60) {
        saveT = 0;
        save();
      }
    }

    // Interpolate render position between sim steps (skip on big jumps)
    const a = paused ? 1 : acc / TICK;
    if (Math.abs(p.x - prev.x) + Math.abs(p.z - prev.z) > 20) pos.set(p.x, p.y, p.z);
    else pos.set(prev.x + (p.x - prev.x) * a, prev.y + (p.y - prev.y) * a, prev.z + (p.z - prev.z) * a);

    avatar.root.position.copy(pos);
    // (tracks) boots sink into deep powder (0 on roads / pistes / indoors)
    {
      const g = world.heightAt(pos.x, pos.z);
      const onSnow = !state.interior && p.grounded && pos.y < g + 0.3 && pos.y > g - 0.3 && (p.mode === "walk" || p.mode === "crashed" || p.mode === "ski");
      const inBank = (world.snowBankAt?.(pos.x, pos.z) ?? 0) > 0.05; // (banks) sinking is the sim's business in a bank
      const onSkis = p.mode === "ski" && !p.butt; // (deepski) skis float a few cm deep, on the visible snow relief
      avatar.root.position.y -= playerSink.update(onSnow && !inBank ? (onSkis ? skiSinkAt(pos.x, pos.z, p.yaw, !!state.stats.xcSkis) : snowSinkAt(pos.x, pos.z)) : 0, dt);
    }
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const pitch = p.mode === "ski" ? Math.atan2(world.heightAt(pos.x + fx, pos.z + fz) - world.heightAt(pos.x - fx, pos.z - fz), 2) : 0;
    avatar.fight = state.brawl ?? null;
    wheels.update(paused ? 0 : dt);
    if (!paused) brawl.update(dt); // (fight2) hold timers (guard / push kick), PvP impact sync, camera kick
    if (fHold >= 0 && !paused && (fHold += dt) >= F_HAYMAKER) {
      fHold = -1;
      if ((!state.interior || brawl.indoorOk) && !menu.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("haymaker"); // (barfight) indoorOk
    }
    // what we're riding (open vehicles show the rider: snowmobile seat, kick sled runners)
    avatar.rideKind = p.mode === "drive" ? (state.drive?.vehicles.find((q) => q.id === state.drive!.current)?.kind ?? state.drive?.ride?.kind ?? null) : null;
    { const rv = p.mode === "drive" ? state.drive?.vehicles.find((q) => q.id === state.drive!.current) : undefined; avatar.rideRole = rv ? 0 : 1; avatar.rideSteer = rv?.steer ?? 0; avatar.rideSpeed = rv?.speed ?? state.drive?.ride?.speed ?? 0; } // (sled) ride pose inputs
    xc?.update(dt); // (xc) avatar XC pose inputs, HUD, NPC skiers
    host.frame("pose", frameInfo);
    tours?.pose(avatar.root, pos); // (tours) on the runners / the bench, not sunk into the snow
    ride?.frame(avatar.root, pos, p.yaw, paused ? 0 : dt, clock); // (ride) the reindeer under the rider
    sledHill?.frame(avatar.root, pos, paused ? 0 : dt); // (sled) the sled under you / on its rope; hill lights, carpet
    things?.update(paused ? 0 : dt, state, playing && !paused); // (things) machine glow, forest laavu heat, menus / boards you walked away from
    host.frame("beforeAvatar", frameInfo);
    avatar.skisAway = skisAway(state); // (skistash) put-away skis: not on the shoulder
    avatar.update(p, state.stats, dt, pitch, clock);
    applyTrickRotation(avatar.root, p);
    carry.update(state, dt, clock);
    crime.update(dt, paused);
    loot?.update(dt, paused); // (loot) after crime (guns set the camera aim; binoculars override it), before the camera
    bum.update(dt, state, paused); // (bum)
    host.frame("player", frameInfo);
    hunt.update(); // (hunt) licence plate, trophy selfies
    throws.update(dt, paused); // (throw)
    snowball?.update(dt, paused); // (snowball)
    host.frame("beforeDrive", frameInfo);
    ice.update(state, paused ? 0 : dt, clock, avatar.root);
    drive.update(state, pos, dt, clock, paused, avatar.root);
    impacts.update(state, dt, paused);
    footKnock?.frame(dt, paused); // (knock) melee on props, built snowmen, the room relay
    liftExit.update(dt, paused); // (liftexit) landing puff, the empty chair carrying on
    host.frame("afterVehicles", frameInfo);
    const mouse = wheels.filterMouse(controls.consumeMouse());
    phone.update(dt); // selfie: swings the camera rig round in front of the player
    notifier.update(dt, state, playing && !introPlaying); // (notif) banners at calm moments, badges
    scores?.update(paused ? 0 : dt, state, playing && !introPlaying); // (scores) speed / jump / trick / night watchers, submissions
    cards?.update(paused ? 0 : dt, state, playing && !introPlaying); // (cards) daily / venue / hidden packs, the toast
    achv?.update(paused ? 0 : dt, state, playing && !introPlaying); // (achv) a few reads a second, the "★" toast
    daily?.update(paused ? 0 : dt, state, playing && !introPlaying); // (daily) the day's three: progress, one toast per challenge
    social.update(dt, state, playing, paused || menu.isOpen || phone.isOpen); // (social)
    socialX?.update(dt, state, paused || !playing); // (social) companions, give offers
    minigames.update(paused ? 0 : dt, state, camera.position); // (minigames)
    if (!drive.camera(state, pos, mouse, dt, clock, camBlocked)) rig.update(pos.x, pos.y + (ride?.camLift() ?? 0) + (join?.camLift() ?? 0), pos.z, p, mouse, dt, clock, state.stats.intox, world.heightAt, camBlocked); // (ride) camera up with the rider

    weatherFrame(state, dt, net.remotes.serverNow(), playing && !paused, (k) => !!events.rules.active(state.time, k)); // shared weather (before the sky reads it)
    const skyHour = worldClock.skyHour(hourOfDay(state), dt); // (clock) eased after a clock sync jump
    world.setTimeOfDay(skyHour);
    world.update(dt, camera);
    updateFlagSims(dt, camera, !state.interior); // (flagfix) after the world picked its chunks; render/flagSim.ts
    seasonWx.update(paused || !playing ? 0 : dt, state, camera, renderer.domElement.height, paused || !playing); // (season) (wx) after the sky set its light (firework flashes add to it)
    tuikkuLife?.update(dt, state); // (tuikku)
    host.frame("sky", frameInfo);
    police.frame(playing && !map.isOpen && !help.isOpen);
    spawnSel.update(dt); // (spawnsel) before the arrival taxi: a "near players" start replaces it
    // joining a room with people in it: a taxi brings you to them (once, shortly after connecting)
    // (wait until at least one remote's position has arrived; give up after 2 minutes)
    if (net.arrivePending && performance.now() - net.arrivePending > 120_000) net.arrivePending = 0;
    if (MEET_START) net.arrivePending = 0; // (meetroom) ?meet: stay at the meeting-room door, no arrival taxi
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
          // go where the most people are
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
    markerCtx.hide = menu.isOpen || phone.isOpen || drive.pickerOpen || !!minigames.current || interiors.bar.busy || events.karaoke.active; // (markers) no quest / event markers in menus, photo mode, games
    tours?.update(paused || !playing ? 0 : dt, state, pos, camera, paused || !playing); // (tours) before events (waypoint) and npcs (guides drawn from this frame's scene)
    guide?.update(dt, playing, paused || menu.isOpen || phone.isOpen); // (guide) waypoint arrival + the odd suggestion
    events.update(paused ? 0 : dt, state, camera, paused || !playing);
    join?.update(paused || !playing ? 0 : dt, state); // (join) the ski bus line (before npcs draw the traffic)
    quests.update(paused ? 0 : dt, state, camera, paused || !playing);
    shotski.update(paused ? 0 : dt, clock); // (shotski) before the NPC / interior figures are posed
    npcs.update(paused ? 0 : dt, { x: pos.x, y: pos.y, z: pos.z, yaw: p.yaw, mode: p.mode, hour: hourOfDay(state), down: brawl.down }, camera);
    { const h = hourOfDay(state); smokeFx.update(paused ? 0 : dt, h < 9 || h > 15 ? 1 : h < 10 || h > 14 ? 0.5 : 0.15, quality.tier, paused); } // (bum2) NPC cigarette tips + smoke
    host.frame("afterNpcs", frameInfo);
    skiHire.update(paused || !playing ? 0 : dt); // (skis) courier + hut glow (after npcs: its spawn test uses this frame's frustum)
    skiStash.update(paused || !playing ? 0 : dt); // (skistash) after events.update (map marker list)
    host.frame("beforeNet", frameInfo);
    net.update(dt, state, camera, clock);
    join?.frame(paused ? 0 : dt, pos, p.yaw, avatar); // (join) torches / sparklers in hands (after the remote players were posed)
    tracks.update(dt, state, camera, paused || !playing); // (tracks)
    skiSpray.update(paused || !playing ? 0 : dt, state, camera, renderer.domElement.height); // (skifun)
    bankFx.update(paused || !playing ? 0 : dt, state, camera, net.remotes.map.values()); // (banks)
    pee.update(paused ? 0 : dt, state); // (pee)
    coat.update(paused ? 0 : dt); // (coat) narikka: jacketless look, wire bit, jackets on the rack, ticket / freezing HUD
    host.frame("afterRemotes", frameInfo);
    conga.update(paused ? 0 : dt, state); // (conga) before the interior figures are posed
    if (!state.interior) world.venueWindows.update(camera, hourOfDay(state), net.remotes.map.values(), (id) => interiors.layout(id));
    const indoors = interiors.frame(paused ? 0 : dt, state, rig, clock, camera);
    shotski.late(dt, camera); // (shotski) bubbles
    conga.late(dt, camera); // (conga) bubbles
    gfx.setHour(skyHour); // (clock)
    if (!bg) gfx.update(dt, pos); // (bgtick) shadows + the frame-time quality probe: a 10 Hz hidden tick must not read as a slow GPU
    if (!bg) { // (bgtick) nothing to draw while hidden
      if (!indoors) capFog(scene), distanceCull(scene, camera); // (mobile) no-ops on desktop
      gfx.render(indoors ? interiors.scene : scene, camera, !indoors);
      restoreCull(); // (mobile)
      phone.afterRender(renderer.domElement); // selfie snapshot (same frame as the render)
    }
    effects.update(state, clock);
    audio.update(dt, state, camera, world, { playing, paused, menu: menu.isOpen, map: map.isOpen, help: help.isOpen, npcs });

    minimap.update(dt, state, playing && !map.isOpen && !help.isOpen);
    hudT += dt;
    if (hudT > 0.1 && playing) {
      hudT = 0;
      const piste = p.pisteId ? pisteById.get(p.pisteId) ?? null : (xc?.trailPiste(state) ?? host.pisteName(state)); // (xc) XC trail name instead of "Off-piste"
      hud.update(state, piste, promptText(), !controls.locked && !menu.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen);
      if (map.isOpen) map.setPlayer(p.x, p.z, p.yaw);
      touch?.update(); // (mobile)
    }
  };
  // Initial camera so the title screen shows the village
  state.player.y = world.heightAt(spawn.x, spawn.z);
  requestAnimationFrame(frame);
  startBackgroundTicker(() => frame(performance.now(), true)); // (bgtick) keep the world going in a hidden tab

  // Dev handle for testing from the console
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviThings = things; // (things) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviThrow = throws; // (throw) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviBum = bum; // (bum) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviSmoke = { isSmoker, smokingPose, smokeBudget, smokeClock, force: smokeForce, fx: smokeFx }; // (bum2) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviSkis = skiHire; // (skis) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviSnow = snowball; // (snowball) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviKnock = footKnock; // (knock) debug / tests
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviClock = worldClock; // (clock) debug: __leviClock.debugOffsetMs fast-forwards the world
  const levi = import.meta.env.DEV || location.search.includes("debug") ? { get state() { return state; }, commands, world, npcs, renderer, avatar, rig, camera, scene, drive, interiors, carry, impacts, ice, events, crime, wheels, phone, tracks, pee, coat, bear, moose, forest, hunt, minigames, social, shotski, conga, xc, tours, ride, sled: sledHill, loot } as Record<string, unknown> : null; // (sled) (ride) (tours) (xc) (minigames) (shotski) (conga) // (moose)
  if (levi) (window as unknown as Record<string, unknown>).__levi = levi;
  host.finish(levi);
  // (hd) photoreal village-square slice: code-split, only fetched with ?hd (src/hd/README.md)
}

const _tq = new THREE.Quaternion(), _tq2 = new THREE.Quaternion(), _tv = new THREE.Vector3(), _tc = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
/** Air tricks (sim/tricks.ts): flip about the body's left-right axis, spin about vertical, pivoting at the hips. */
function applyTrickRotation(root: THREE.Object3D, p: import("./sim").PlayerState): void {
  const t = p.trick;
  if (!t || p.grounded || (p.mode !== "ski" && p.mode !== "walk") || (Math.abs(t.flip) < 1e-3 && Math.abs(t.spin) < 1e-3)) return;
  _tv.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)); // right-hand axis
  _tq.setFromAxisAngle(_UP, t.spin).multiply(_tq2.setFromAxisAngle(_tv, t.flip));
  root.quaternion.copy(_tq);
  // keep the hips (≈0.95 m up) where they were
  _tc.set(0, 0.95, 0);
  root.position.add(_tc).sub(_tc.clone().applyQuaternion(_tq));
}

main();
