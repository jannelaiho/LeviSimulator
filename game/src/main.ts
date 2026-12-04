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
import { playIntro } from "./intro";
import { CameraRig } from "./player/cameraRig";
import { ScreenEffects } from "./player/effects";
import { Hud, escapeHtml } from "./ui/hud";
import { VenueMenu } from "./ui/menu";
import { TrailMap } from "./ui/map";
import { Minimap } from "./ui/minimap";
import { EventSystem } from "./events";
import { HelpScreen, LoadingScreen, TitleScreen } from "./ui/screens";
import { Net } from "./net";
import { audio } from "./audio";
import { mountAudioSettings } from "./ui/audioSettings";
import { InteriorSystem } from "./interiors";
import { CarryView } from "./player/carry";
import { IceView } from "./player/ice";
import type { Look } from "./npc/rig";

const SAVE_KEY = "levisim.save.v1";

async function main(): Promise<void> {
  const app = document.getElementById("app")!;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.className = "gl";
  app.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 8000);
  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  const loading = new LoadingScreen(app);
  let world: World;
  try {
    world = await loadWorld(scene, renderer);
  } catch (e) {
    loading.error(e instanceof Error ? e.message : String(e));
    throw e;
  }
  loading.hide();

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
  const controls = new Controls(renderer.domElement);
  const avatar = new Avatar(f);
  scene.add(avatar.root);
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
  const brawl = new BrawlGlue(npcs, world, commands, () => state);
  const police = new PoliceGlue(npcs, world, () => state, hud.root);

  const save = () => {
    if (playing) localStorage.setItem(SAVE_KEY, serialize(state));
  };
  addEventListener("beforeunload", save);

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
  // ---- Title
  const saved = localStorage.getItem(SAVE_KEY);
  const title = new TitleScreen(hud.root, !!saved && !!deserialize(saved), world.meta.attribution, async (fresh) => {
    if (fresh) {
      // New trip: play the arrival cinematic first (skippable with Space/Esc/Enter/click).
      title.hide();
      hud.root.style.display = "none";
      introPlaying = true;
      await playIntro({ renderer, scene, world, container: document.body, hide: [avatar.root, npcs.root] });
      introPlaying = false;
      hud.root.style.display = "";
      last = performance.now();
    }
    const loaded = !fresh && saved ? deserialize(saved) : null;
    state = loaded ?? newState(spawn.x, spawn.z);
    if (!loaded) state.player.yaw = spawnYaw();
    state.player.y = world.heightAt(state.player.x, state.player.z);
    rig.yaw = state.player.yaw;
    rig.snap();
    title.hide();
    playing = true;
    controls.lock();
    net.start(); // online multiplayer (after the intro)
    if (!loaded) {
      hud.toast({ text: "Welcome to Levi! It's December, −22 °C and the sun has retired for the season.", kind: "info" });
      hud.toast({ text: "Rent skis and a lift pass at the Ski Rental by the Front Slope, just north of your hotel (or at any lift's ticket booth). H = help, M = map.", kind: "good" });
    } else hud.toast({ text: "Trip resumed. Your liver remembers everything.", kind: "info" });
  });

  const net = new Net({ scene, world, hudRoot: hud.root, bubbles: npcs.bubbles, controls, toast: (t) => hud.toast(t), titleSlot: title.slot, avatar });

  // ---- Walkable interiors (src/interiors): E at a door, counters open menus, sim keeps state.interior
  const interiors = new InteriorSystem({
    world,
    outdoor: scene,
    parent: app,
    outdoorBubbles: npcs.bubbles,
    playerLook: () => (avatar as unknown as { look?: Look }).look,
    hooks: {
      push: (c) => commands.push(c),
      toast: (text, kind = "info") => hud.toast({ text, kind }),
      openMenu: (title, sub, entries, line) => {
        menuKind = "counter";
        state.venueLine = line;
        menu.open(title, sub, entries, pickEntry);
        controls.unlock();
        controls.enabled = false;
      },
    },
  });
  simWorld.interior = (id) => interiors.interiorWorld(id);
  interiors.connectNet(() => net.remotes.map.values(), () => net.selfId);
  net.interiorFlags = () => interiors.wireFlags();
  brawl.connectNet(net);
  drive.connectNet(net, commands);
  impacts.connectNet(net);
  net.chatHook = (id, nick, text, self) => interiors.chatBubble(id, nick, text, self);
  const minimap = new Minimap(hud.root, world, map.layer, net, (id) => interiors.interiorWorld(id)?.door ?? null);
  const events = new EventSystem({ scene, world, npcs, hudRoot: hud.root, net }); // live happenings (src/events)

  renderer.domElement.addEventListener("click", () => {
    if (playing && !menu.isOpen && !map.isOpen) controls.lock();
  });

  // ---- Menus
  const pickEntry = (e: MenuEntry) => {
    if (e.kind === "item") commands.push({ type: "buy", item: e.id as ItemId });
    else commands.push({ type: "act", action: e.id as ActionId });
    interiors.onPick(e);
  };
  const openBooth = (liftName: string) => {
    menuKind = "booth";
    state.venueLine = "\"Day pass? Rental? Both? Cash is fine, card is finer.\"";
    menu.open(`Ticket booth — ${liftName}`, "lift tickets & rental", venueMenu("booth"), pickEntry);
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
  const toggleMap = (on: boolean) => {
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
  map.onTeleport = (x, z, name) => {
    commands.push({ type: "teleport", x, z });
    toggleMap(false);
    rig.snap();
    hud.toast({ text: `Teleported to ${name}. (Dev magic. Don't tell the taxi drivers.)`, kind: "info" });
  };

  controls.onPress = (code, e) => {
    if (!playing) return;
    if (net.onKey(code, e, menu.isOpen || map.isOpen || help.isOpen)) return;
    const p = state.player;
    if (code === "KeyH") return help.toggle();
    if (help.isOpen && code === "Escape") return help.toggle(false);
    if (map.isOpen) {
      if (code === "KeyM" || code === "Escape") toggleMap(false);
      return;
    }
    if ((code === "KeyX" || code === "KeyZ") && carry.onKey(code, controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey, state, commands, menu.isOpen)) return;
    if (menu.isOpen) {
      if (code === "KeyE" || code === "Escape") closeMenu();
      else menu.key(code);
      return;
    }
    if (code === "KeyM") return toggleMap(true);
    if (events.onKey(code, e, state, commands)) return;
    if (state.interior) {
      if (code === "KeyE") interiors.interact(state);
      return;
    }
    if (drive.onKey(code, state, commands)) return;
    if (code === "KeyQ") commands.push({ type: "toggleSkis", butt: controls.down("ShiftLeft") || controls.down("ShiftRight") });
    if (code === "KeyF") {
      if (p.mode === "lift") commands.push({ type: "fastForward", on: true });
      else brawl.swing(controls.down("ShiftLeft") || controls.down("ShiftRight") ? "haymaker" : "punch");
    }
    if (code === "KeyG") brawl.swing("shove");
    if (code === "KeyE" && (p.mode === "walk" || p.mode === "ski")) {
      if (world.venueNear(p.x, p.z, 1.5) === null && npcs.talk(p.x, p.z, p.yaw)) return;
      const v = interiors.doorNear(p.x, p.z, 4);
      if (v) {
        if (p.mode === "ski") commands.push({ type: "toggleSkis" });
        interiors.requestEnter(v.id);
        return;
      }
      const lift = world.liftNear(p.x, p.z, 15);
      if (lift && events.liftHold(state)) return;
      if (lift) {
        if (!state.stats.hasLiftPass) openBooth(lift.name);
        else commands.push({ type: "rideLift", liftId: lift.id });
      }
    }
  };
  controls.onMouse = (button) => {
    if (!playing || menu.isOpen || map.isOpen || help.isOpen) return;
    if (button === 0) brawl.swing(controls.down("ShiftLeft") || controls.down("ShiftRight") ? "haymaker" : "punch");
    else if (button === 2) brawl.swing("shove");
  };
  controls.onRelease = (code) => {
    if (code === "KeyF") commands.push({ type: "fastForward", on: false });
  };

  // ---- HUD helpers
  const promptText = (): string => {
    const p = state.player;
    if (state.blackout) return "";
    if (state.interior) return interiors.prompt(state);
    const ip = ice.prompt(state);
    if (ip !== null) return ip;
    const dp = drive.prompt(state);
    if (dp !== null) return dp;
    if (p.mode === "lift") return "Hold <b>F</b> to fast-forward ▶▶";
    if (p.mode === "crashed") return "Getting up… slowly…";
    if (brawl.down) return "Seeing stars… ★";
    if (p.mode !== "walk" && p.mode !== "ski") return "";
    const ev = events.prompt(state);
    if (ev) return ev;
    const npc = world.venueNear(p.x, p.z, 1.5) ? null : npcs.nearestTalkable(p.x, p.z, p.yaw);
    if (npc) return `<b>E</b>: Talk to the ${escapeHtml(npc.label)}`;
    const v = interiors.doorNear(p.x, p.z, 4);
    if (v) return `<b>E</b>: Enter ${escapeHtml(v.name)}`;
    const lift = world.liftNear(p.x, p.z, 15);
    if (lift) return `<b>E</b>: Ride ${escapeHtml(lift.name)}${state.stats.hasLiftPass ? "" : " (buy a lift pass)"}`;
    if (p.mode === "walk" && state.stats.hasSkis && p.onRoad === false) return "<b>Q</b>: Skis on";
    return "";
  };

  const camProbe = new THREE.Vector3();
  const pushProbe = new THREE.Vector3();
  const camBlocked = (x: number, z: number) => {
    camProbe.set(x, 0, z);
    return world.collide(camProbe, 0.3);
  };

  // ---- Loop
  let acc = 0;
  let last = performance.now();
  let hudT = 0;
  let saveT = 0;
  let clock = 0;
  let wasInside = false;
  const pos = new THREE.Vector3();

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (introPlaying) {
      last = now;
      return; // the intro runs its own render loop
    }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;
    const paused = !playing || help.isOpen || map.isOpen;
    const p = state.player;

    if (!paused) {
      acc += dt;
      let n = 0;
      while (acc >= TICK) {
        prev.x = p.x;
        prev.y = p.y;
        prev.z = p.z;
        controls.sample(rig.yaw, input);
        step(state, input, commands.splice(0), simWorld, TICK);
        acc -= TICK;
        if (++n > 8) {
          acc = 0;
          break;
        }
      }
      if (n > 0) brawl.afterStep();
      if (n > 0) events.tick(state, n * TICK, commands);
      if (n > 0) npcs.pushPlayer(p, n * TICK, (x, z) => {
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
          menu.open(v.name, v.kind, venueMenu(v.kind, hourOfDay(state)), pickEntry);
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
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const pitch = p.mode === "ski" ? Math.atan2(world.heightAt(pos.x + fx, pos.z + fz) - world.heightAt(pos.x - fx, pos.z - fz), 2) : 0;
    avatar.fight = state.brawl ?? null;
    avatar.update(p, state.stats, dt, pitch, clock);
    applyTrickRotation(avatar.root, p);
    carry.update(state, dt, clock);
    ice.update(state, paused ? 0 : dt, clock, avatar.root);
    drive.update(state, pos, dt, clock, paused, avatar.root);
    impacts.update(state, dt, paused);
    const mouse = controls.consumeMouse();
    if (!drive.camera(state, pos, mouse, dt, clock, camBlocked)) rig.update(pos.x, pos.y, pos.z, p, mouse, dt, clock, state.stats.intox, world.heightAt, camBlocked);

    world.setTimeOfDay(hourOfDay(state));
    world.update(dt, camera);
    police.frame(playing && !map.isOpen && !help.isOpen);
    events.update(paused ? 0 : dt, state, camera, paused || !playing);
    npcs.update(paused ? 0 : dt, { x: pos.x, y: pos.y, z: pos.z, yaw: p.yaw, mode: p.mode, hour: hourOfDay(state), down: brawl.down }, camera);
    net.update(dt, state, camera, clock);
    const indoors = interiors.frame(paused ? 0 : dt, state, rig, clock, camera);
    renderer.render(indoors ? interiors.scene : scene, camera);
    effects.update(state, clock);
    audio.update(dt, state, camera, world, { playing, paused, menu: menu.isOpen, map: map.isOpen, help: help.isOpen, npcs });

    minimap.update(dt, state, playing && !map.isOpen && !help.isOpen);
    hudT += dt;
    if (hudT > 0.1 && playing) {
      hudT = 0;
      const piste = p.pisteId ? pisteById.get(p.pisteId) ?? null : null;
      hud.update(state, piste, carry.prompt(state, promptText()), !controls.locked && !menu.isOpen && !map.isOpen && !help.isOpen);
      if (map.isOpen) map.setPlayer(p.x, p.z, p.yaw);
    }
  };
  // Initial camera so the title screen shows the village
  state.player.y = world.heightAt(spawn.x, spawn.z);
  requestAnimationFrame(frame);

  // Dev handle for testing from the console
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__levi = { get state() { return state; }, commands, world, npcs, renderer, avatar, rig, camera, scene, drive, interiors, carry, impacts, ice, events };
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
