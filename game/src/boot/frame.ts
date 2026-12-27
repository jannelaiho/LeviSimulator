import { sceneTaken } from "../cutscene/holdSkip";
import { eyesFit, OwnEyes, setNear } from "../player/ownEyes";
import { feetDrop } from "../world/drawnRoofs";
import * as THREE from "three";
import { hourOfDay, step, TICK, type PlayerState } from "../sim";
import { climbBusy } from "../sim/climb";
import { DREAM_HOUR, dreaming } from "../sim/dream";
import { skisAway } from "../sim/skiStash";
import { onBoard } from "../sim/board";
import { audio } from "../audio";
import { prefs } from "../ui/prefs";
import { closeAudioSettings } from "../ui/audioSettings";
import { markerCtx } from "../ui/markers";
import { adaptiveQuiet } from "../render/adaptiveQuiet";
import { heldUpright, PHONE } from "../ui/device";
import { COVERED_MS, frameCap } from "../render/frameCap";
import { occupied, Stillness } from "../render/stillness";
import { quality } from "../render/quality";
import { runFrameTasks } from "../render/frameTasks";
import { weatherFrame } from "../render/weather";
import { updateFlagSims } from "../render/flagSim";
import { capFog, distanceCull, restoreCull } from "../render/budget";
import { SinkSmoother, skiSinkAt, snowSinkAt } from "../fx/snowDepth";
import { setViewYaw } from "../player/actions";
import type { FrameInfo, TickInfo } from "../features/context";
import type { Phone } from "../player/phone";
import type { BrawlGlue } from "../player/brawl";
import type { InteriorSystem } from "../interiors";
import type { Game } from "./game";
import { riseAcross, riseAhead } from "../npc/skiFeet";
import { staysPut } from "./trip";
import { frameSeconds } from "./frameSeconds";
import { jumpBlocked, tickHolds } from "./input";
import { openVenueCounter, overlayOpen } from "./overlays";
import type { PromptLine } from "./promptLine";
import { Settle } from "../player/settle";
import { applyTrickRotation } from "../player/trickTurn";
import { isHotTubSeat } from "../world/seats";

const CAM_MIN_POST = 0.15;
const TURN_SNAP = 0.3;
const RADIUS_NEAR_PLAYER = 60;
const TAXI_MIN_DISTANCE = 120;
const NEAR_OUTSIDE = 0.3;
/** In a room the camera comes close to tables and people, and what is nearer than this is cut open. */
const NEAR_IN_ROOM = 0.1;

export class FrameLoop {
  private hudT = 0;
  private saveT = 0;
  private clock = 0;
  private wasInside = false;
  private menuWasOpen = false;
  private frameStart = performance.now() / 1000;
  private skyHour = 0;
  private pitch = 0;
  private indoors = false;
  private readonly pos = new THREE.Vector3();
  private drawnInside = false;
  private readonly prev = { x: 0, y: 0, z: 0, yaw: 0 };
  /** How far the drawn heading is from the simulated one: the drawn body stands between two ticks, and has to turn as smoothly as it moves. */
  private turnLag = 0;
  private readonly camProbe = new THREE.Vector3();
  private readonly pushProbe = new THREE.Vector3();
  private readonly pushCollide = (x: number, z: number): { x: number; z: number } => {
    this.pushProbe.set(x, 0, z);
    this.g.world.collide(this.pushProbe, 0.4);
    return this.pushProbe;
  };
  private readonly stillness = PHONE ? new Stillness() : null;
  private readonly settle = new Settle();
  private readonly playerSink = new SinkSmoother();
  private readonly frameInfo: FrameInfo;
  private readonly tickInfo: TickInfo;
  private readonly phone: Phone;
  private readonly eyes: OwnEyes;
  private readonly brawl: BrawlGlue;
  private readonly interiors: InteriorSystem;

  constructor(
    private readonly g: Game,
    private readonly prompt: PromptLine,
    private readonly save: () => void,
  ) {
    this.frameInfo = { dt: 0, playing: false, paused: true, active: false, clock: 0, bg: false, state: g.run.state, pos: this.pos };
    this.phone = g.host.get("phone");
    this.eyes = new OwnEyes(g.camera, g.rig);
    this.brawl = g.host.get("brawl");
    this.interiors = g.host.get("interiors");
    this.tickInfo = { dt: TICK, state: g.run.state, input: g.input };
  }

  readonly camBlocked = (x: number, z: number, y?: number): boolean => {
    const g = this.g;
    const sp = g.run.state.player;
    if (sp.bench && Math.abs(x - sp.x) < 1 && Math.abs(z - sp.z) < 1) return false;
    if (y !== undefined && g.world.inEave(x, y, z)) return true;
    this.camProbe.set(x, 0, z);
    return g.world.collide(this.camProbe, 0.3, y === undefined ? undefined : y - 0.75, CAM_MIN_POST);
  };

  readonly frame = (now: number, bg = false, scaled = false): void => {
    const g = this.g;
    const { run, help, map, host, controls, worldClock, net } = g;
    const wheels = host.get("wheels");
    let workStart = 0;
    if (!bg) {
      this.frameStart = now / 1000;
      requestAnimationFrame(this.frame);
      if (document.hidden) return;
      runFrameTasks(now);
      if (!frameCap.due(now, frameCap.limit(jumpBlocked(g) || heldUpright() || !document.hasFocus() || this.resting()))) return;
      workStart = performance.now();
      this.judgePace(now);
      g.cover.frame(workStart);
      if (run.timeScale > 1 && !run.introPlaying) {
        const d = now + run.virtMs - run.last;
        for (let i = 1; i < run.timeScale; i++) this.frame(run.last + d, true, true);
        run.virtMs += (run.timeScale - 1) * d;
      }
      now += run.virtMs;
    }
    if (run.introPlaying) {
      run.last = now;
      return;
    }
    const menuOpen = overlayOpen(g) || wheels.isOpen;
    if (menuOpen && !this.menuWasOpen) closeAudioSettings();
    this.menuWasOpen = menuOpen;
    let dt = frameSeconds(now, run.last);
    run.last = now;
    this.clock += dt;
    const { state } = run;
    const paused = !run.playing || help.isOpen || map.isOpen;
    const live = !run.playing && host.worldLive();
    if (run.playing) worldClock.sync(state, net.remotes.serverNow(), net.client.isOnline, net.id.online);
    host.get("events").rules.setShift(worldClock.dayShift);
    const p = state.player;
    const fi = this.frameInfo;
    fi.dt = dt;
    fi.playing = run.playing;
    fi.paused = paused;
    fi.active = run.playing && !run.introPlaying;
    fi.clock = this.clock;
    fi.bg = bg;
    fi.state = state;
    this.tickInfo.state = state;

    if (jumpBlocked(g)) controls.dropCharge();
    if (this.brawl.guardKept && (jumpBlocked(g) || !controls.enabled)) this.brawl.letGo();
    const hidden = !bg && (g.cover.holds || (map.isOpen && !this.indoors && !frameCap.coveredDue(performance.now())));
    if (hidden) {
      if (!scaled) g.net.update(dt, state, g.camera, this.clock);
      audio.update(dt, state, g.camera, g.world, { playing: run.playing, paused, menu: g.choice.isOpen, map: true, help: help.isOpen, npcs: g.npcs });
      this.hiddenDt += dt;
      this.updateHud(dt, p);
      return;
    }
    if (this.hiddenDt > 0 && map.isOpen) {
      dt = Math.min(dt + this.hiddenDt, COVERED_MS / 1000 + 0.1);
      fi.dt = dt;
    }
    this.hiddenDt = 0;
    if (!paused) this.simulate(dt, p);
    this.placePlayer(dt, paused, p);
    this.updatePlayerAndVehicles(dt, paused, p);
    this.updateSky(dt, paused, bg);
    this.updateWorld(dt, paused, live, scaled, p);
    this.render(dt, bg);
    if (!bg) this.updateHud(dt, p);
    if (!bg) this.stillness?.watch(this.pos, g.camera, paused || this.handsFull());
    if (workStart > 0) {
      const end = performance.now();
      this.frameMs = end - this.frameEnd;
      this.workMs = end - workStart;
      this.frameEnd = end;
      this.paceActive = run.playing && !paused && !g.cover.active && run.timeScale <= 1 && !jumpBlocked(g) && !heldUpright() && document.hasFocus();
    }
  };

  private resting(): boolean {
    return this.stillness?.resting() ?? false;
  }

  private hiddenDt = 0;
  private frameEnd = 0;
  private shownAt = 0;
  private frameMs = 0;
  private workMs = 0;
  private paceActive = false;

  /** Judges the frame before this one: a new size empties the canvas, so it has to change before a picture is drawn, not after. */
  private judgePace(now: number): void {
    const { run, cover } = this.g;
    if (!run.playing) adaptiveQuiet.reset();
    if (!run.playing || cover.blind) quality.raiseUnseen();
    const active = this.paceActive;
    const ms = this.frameMs;
    this.paceActive = false;
    this.frameMs = 0;
    quality.watchPace(now - this.shownAt, active, frameCap.limit(this.resting()));
    this.shownAt = now;
    if (ms === 0) return;
    if (!active || ms > 250) return adaptiveQuiet.pause();
    adaptiveQuiet.sample(ms, this.workMs);
  }

  private simulate(dt: number, p: PlayerState): void {
    const { run, controls, rig, input, commands, host, keys, npcs, hud, choice, simWorld } = this.g;
    const { brawl } = this;
    const { state } = run;
    const { prev } = this;
    run.acc += dt;
    let n = 0;
    while (run.acc >= TICK) {
      prev.x = p.x;
      prev.y = p.y;
      prev.z = p.z;
      prev.yaw = p.yaw;
      controls.sample(this.phone.camera.moveYaw ?? rig.yaw, input);
      host.tick("steer", this.tickInfo);
      host.get("tours").steer(state, input);
      host.get("ride").steer(state, input);
      this.phone.camera.steer(input);
      if (this.brushHeld()) input.brush = true;
      host.tick("beforeStep", this.tickInfo);
      host.tick("preStep", this.tickInfo);
      step(state, input, commands.splice(0), simWorld, TICK);
      host.tick("stepped", this.tickInfo);
      host.get("tours").tick(state, TICK);
      host.get("events").step(state, TICK);
      host.get("ride").tick(state, TICK);
      host.tick("afterStep", this.tickInfo);
      run.acc -= TICK;
      if (++n > 8) {
        run.acc = 0;
        break;
      }
    }
    setViewYaw(rig.yaw);
    keys.tick(state, performance.now() / 1000, this.frameStart);
    if (n > 0) brawl.afterStep();
    if (n > 0) host.get("events").tick(state, n * TICK, commands);
    const conga = host.get("conga");
    // seated on a bench or a planter rim, passers-by do not shove the sitter out of the seat's own solid
    if (n > 0 && !host.get("ride").riding && !host.get("join").busy && !climbBusy(state)) {
      const passing = conga.active && conga.squeezing;
      const shoved = npcs.pushPlayer(p, n * TICK, this.pushCollide, !p.bench && !passing);
      if (shoved && p.bench) p.bench = null;
    }
    for (const t of state.events) hud.toast(t);
    state.events.length = 0;

    if (p.mode === "inside" && !state.interior && !choice.isOpen && !commands.some((c) => c.type === "leave") && p.venueId) openVenueCounter(this.g, p.venueId);
    if (this.wasInside && p.mode !== "inside") this.save();
    this.wasInside = p.mode === "inside";

    this.saveT += dt;
    if (this.saveT > 60) {
      this.saveT = 0;
      this.save();
    }
  }

  private eyesBusy(): boolean {
    const { host, choice } = this.g;
    return (
      sceneTaken() ||
      this.phone.selfie ||
      !!host.get("ride").riding ||
      host.get("tours").riding ||
      !!host.get("heliFly").flight ||
      !!host.get("join").busy ||
      !!host.get("minigames").current ||
      choice.isOpen ||
      host.get("events").karaoke.active
    );
  }

  private handsFull(): boolean {
    const { avatar, run, host } = this.g;
    return this.eyesBusy() || occupied(avatar, host.get("wheels"), this.interiors, this.brawl, run.state.brawl?.calm);
  }

  private brushHeld(): boolean {
    const { keys, controls, run } = this.g;
    const { state } = run;
    return keys.goesOn("E", "vehicle", controls.down("KeyE"), state) || keys.goesOn("Q", "drive", controls.down("KeyQ"), state);
  }

  private placePlayer(dt: number, paused: boolean, p: PlayerState): void {
    const { run, avatar, world, host } = this.g;
    const { brawl } = this;
    const wheels = host.get("wheels");
    const { state } = run;
    const { pos, prev } = this;
    const a = paused ? 1 : run.acc / TICK;
    const inside = !!state.interior;
    if (inside !== this.drawnInside) Object.assign(prev, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
    this.drawnInside = inside;
    if (Math.abs(p.x - prev.x) + Math.abs(p.z - prev.z) > 20) pos.set(p.x, p.y, p.z);
    else pos.set(prev.x + (p.x - prev.x) * a, prev.y + (p.y - prev.y) * a, prev.z + (p.z - prev.z) * a);
    const turn = Math.atan2(Math.sin(p.yaw - prev.yaw), Math.cos(p.yaw - prev.yaw));
    this.turnLag = this.g.rig.aim <= 0 && Math.abs(turn) < TURN_SNAP ? turn * (a - 1) : 0;
    avatar.settle = null;
    if (p.mode !== "walk" || !p.grounded || p.jumpWind || (p.bench && isHotTubSeat(p.bench.key))) this.settle.reset();
    else if (this.settle.step(paused ? 0 : dt, !!p.bench, p.x, p.z, p.yaw)) {
      const { at } = this.settle;
      pos.set(at.x, world.heightAt(at.x, at.z), at.z);
      this.turnLag = Math.atan2(Math.sin(at.yaw - p.yaw), Math.cos(at.yaw - p.yaw));
      avatar.settle = this.settle;
    }
    avatar.turnLag = this.turnLag;

    if (!state.interior) pos.y -= feetDrop(p.mode, pos.x, pos.y, pos.z);

    avatar.root.position.copy(pos);
    {
      const gh = world.heightAt(pos.x, pos.z);
      const onSnow = !state.interior && p.grounded && pos.y < gh + 0.3 && pos.y > gh - 0.3 && (p.mode === "walk" || p.mode === "crashed" || p.mode === "ski");
      const inBank = (world.snowBankAt?.(pos.x, pos.z) ?? 0) > 0.05;
      const onSkis = (p.mode === "ski" && !p.butt) || (p.mode === "walk" && avatar.onSnowGear);
      avatar.root.position.y -= this.playerSink.update(
        onSnow && !inBank ? (onSkis ? skiSinkAt(pos.x, pos.z, p.yaw, !!state.stats.xcSkis) : snowSinkAt(pos.x, pos.z)) : 0,
        dt,
      );
    }
    const onSnow = p.mode === "ski" || p.mode === "lift";
    this.pitch = onSnow ? riseAhead(world.heightAt, pos.x, pos.z, p.yaw) : 0;
    avatar.across = onSnow ? riseAcross(world.heightAt, pos.x, pos.z, p.yaw) : 0;
    avatar.fight = state.brawl ?? null;
    wheels.update(paused ? 0 : dt);
    if (!paused) brawl.update(dt);
    tickHolds(this.g, paused ? 0 : dt);
  }

  private updatePlayerAndVehicles(dt: number, paused: boolean, p: PlayerState): void {
    const { run, avatar, world, host, drive, controls, rig } = this.g;
    const { phone } = this;
    const wheels = host.get("wheels");
    const { state } = run;
    const { pos } = this;
    avatar.rideKind = p.mode === "drive" ? (state.drive?.vehicles.find((q) => q.id === state.drive!.current)?.kind ?? state.drive?.ride?.kind ?? "taxi") : null;
    {
      const rv = p.mode === "drive" ? state.drive?.vehicles.find((q) => q.id === state.drive!.current) : undefined;
      avatar.rideSeat = rv ? 0 : (state.drive?.ride?.seat ?? drive.cabSeat);
      avatar.rideSteer = rv?.steer ?? 0;
      avatar.rideSpeed = rv?.speed ?? state.drive?.ride?.speed ?? 0;
    }
    const fi = this.frameInfo;
    host.frame("pose", fi);
    host.frame("beforeAvatar", fi);
    avatar.skisAway = skisAway(state);
    avatar.board = onBoard(state);
    const { eyes } = this;
    eyes.step(eyesFit(state, rig, this.eyesBusy()));
    if (!paused) eyes.turnBody(state, dt);
    drive.chooseView(state, phone.selfie);
    avatar.headless = eyes.on || drive.fromDriversEyes;
    avatar.paused = paused;
    avatar.climbing = drive.climb(state, paused ? 0 : dt, p.mode === "drive" ? null : avatar.root.position);
    avatar.update(p, state.stats, dt, this.pitch, this.clock);
    applyTrickRotation(avatar.root, p);
    host.frame("player", fi);
    host.frame("beforeDrive", fi);
    drive.turnLag = this.turnLag;
    drive.update(state, pos, dt, this.clock, paused, avatar.root);
    if (phone.backCamera && p.mode === "drive") avatar.root.visible = false;
    host.frame("afterVehicles", fi);
    const mouse = wheels.filterMouse(controls.consumeMouse());
    eyes.zoom(mouse, dt);
    if (phone.selfie && state.player.mode === "drive" && this.g.camera.fov !== prefs.fov) {
      this.g.camera.fov = prefs.fov;
      this.g.camera.updateProjectionMatrix();
    }
    if (phone.selfie || !drive.camera(state, pos, mouse, dt, this.clock, this.camBlocked))
      rig.update(
        pos.x,
        pos.y + (host.get("ride").camLift() ?? 0) + host.get("join").camLift(),
        pos.z,
        p,
        mouse,
        dt,
        this.clock,
        state.stats.intox,
        world.heightAt,
        this.camBlocked,
        p.yaw + this.turnLag,
        world.clearLogEnds,
        world.slopeUnderCover,
        world.clearEaves,
      );
    eyes.look(avatar, p.mode === "ski" ? avatar.slope.ahead : null, dt);
    setNear(this.g.camera, avatar.headless);
    host.frame("camera", fi);
  }

  private updateSky(dt: number, paused: boolean, bg: boolean): void {
    const { run, world, net, worldClock, camera, host, police, map, help } = this.g;
    const { state } = run;
    weatherFrame(state, dt, net.remotes.serverNow(), run.playing && !paused, (k) => !!host.get("events").rules.active(state.time, k));
    const hour = worldClock.skyHour(hourOfDay(state), dt);
    this.skyHour = dreaming(state) ? DREAM_HOUR : hour;
    world.setTimeOfDay(this.skyHour);
    if (bg || (this.indoors && state.interior)) world.updateIndoors(dt);
    else world.update(dt, camera);
    if (!bg) updateFlagSims(dt, camera, !state.interior);
    host.frame("sky", this.frameInfo);
    police.frame(run.playing && !map.isOpen && !help.isOpen);
  }

  private arriveByTaxi(): void {
    const { run, net, commands } = this.g;
    const { interiors } = this;
    const { state } = run;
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
      const n = spots.filter((o) => Math.hypot(o.x - sp.x, o.z - sp.z) < RADIUS_NEAR_PLAYER).length;
      if (n > bestN) {
        bestN = n;
        best = sp;
      }
    }
    const p = state.player;
    if (best && Math.hypot(best.x - p.x, best.z - p.z) > TAXI_MIN_DISTANCE) {
      const name = bestN > 1 ? `${best.nick} and ${bestN - 1} other${bestN > 2 ? "s" : ""}` : best.nick;
      commands.push({ type: "drive", cmd: { a: "arriveTaxi", name, x: best.x, z: best.z } });
    }
  }

  private updateWorld(dt: number, paused: boolean, live: boolean, scaled: boolean, p: PlayerState): void {
    const { run, net, npcs, host, camera, world, rig, choice } = this.g;
    const { interiors, brawl } = this;
    const { phone } = this;
    const { state } = run;
    const { pos } = this;
    const idle = paused || !run.playing;
    if (net.arrivePending && performance.now() - net.arrivePending > 120_000) net.arrivePending = 0;
    if (staysPut(run)) net.arrivePending = 0;
    if (net.arrivePending && run.playing && !paused && state.player.mode === "walk" && !state.interior && [...net.remotes.map.values()].some((r) => r.cur)) {
      net.arrivePending = 0;
      this.arriveByTaxi();
    }
    markerCtx.hide =
      markerCtx.tv ||
      choice.isOpen ||
      phone.isOpen ||
      !!host.get("minigames").current ||
      interiors.bar.busy ||
      host.get("events").karaoke.active ||
      dreaming(state);
    host.get("tours").update(idle ? 0 : dt, state, pos, camera, idle);
    host.get("events").update(paused ? 0 : dt, state, camera, idle, pos);
    npcs.outOfView = this.indoors && !!state.interior;
    npcs.update(paused && !live ? 0 : dt, { x: pos.x, y: pos.y, z: pos.z, yaw: p.yaw, mode: p.mode, hour: hourOfDay(state), down: brawl.down }, camera);
    const fi = this.frameInfo;
    host.frame("afterNpcs", fi);
    host.frame("beforeNet", fi);
    if (!scaled) net.update(dt, state, camera, this.clock);
    host.frame("afterRemotes", fi);
    if (!state.interior) world.venueWindows.update(camera, hourOfDay(state), net.remotes.map.values(), (id) => interiors.layout(id));
    this.indoors = interiors.frame(paused && !live ? 0 : dt, state, rig, this.clock, camera);
    const near = this.indoors ? NEAR_IN_ROOM : NEAR_OUTSIDE;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    host.frame("late", fi);
  }

  private render(dt: number, bg: boolean): void {
    const { run, gfx, scene, camera, renderer, effects, choice, map, help, npcs, world } = this.g;
    const { phone, interiors } = this;
    const { state } = run;
    const { indoors, pos } = this;
    const paused = !run.playing || help.isOpen || map.isOpen;
    gfx.setHour(this.skyHour);
    if (!bg) gfx.update(dt, pos);
    const mapAsked = map.isOpen && !indoors;
    if (!bg && !this.g.cover.blind && (mapAsked || !heldUpright() || frameCap.coveredDue(performance.now()))) {
      if (!indoors) capFog(scene), distanceCull(scene, camera);
      if (!indoors) world.cullTerrain(camera);
      gfx.render(indoors ? interiors.scene : scene, camera, !indoors);
      restoreCull();
      phone.camera.afterRender(renderer.domElement);
    }
    if (!bg) effects.update(state, this.clock);
    audio.update(dt, state, camera, world, {
      playing: run.playing,
      paused,
      menu: choice.isOpen,
      map: map.isOpen,
      help: help.isOpen,
      npcs,
      stepPhase: this.g.avatar.stepPhase,
    });
  }

  private updateHud(dt: number, p: PlayerState): void {
    const { run, hud, choice, controls, map, help, pisteById, host, touch } = this.g;
    const { phone } = this;
    const { state } = run;
    this.hudT += dt;
    if (!run.playing) touch?.hide();
    else if (this.hudT > 0.1) {
      this.hudT = 0;
      const piste = p.pisteId ? (pisteById.get(p.pisteId) ?? null) : host.pisteName(state);
      choice.tick(state.stats.money);
      hud.update(
        state,
        piste,
        this.prompt.text(),
        !controls.locked && !controls.byPad && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen && !host.maybe("gameMenu")?.isOpen,
      );
      if (map.isOpen) map.setPlayer(p.x, p.z, p.yaw);
      touch?.update();
    }
  }
}
