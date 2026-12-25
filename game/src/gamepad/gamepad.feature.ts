import { audio } from "../audio";
import { filmPlaying } from "../cutscene/holdSkip";
import { defineFeature } from "../features/context";
import type { SimState } from "../sim";
import { namePadButtons } from "../ui/keyLayout";
import { padKind } from "../ui/padNames";
import { askedCardOpen } from "../ui/popCard";
import { prefs } from "../ui/prefs";
import { isTextField } from "../ui/typing";
import { voiceApi } from "../voice/flag";
import type { PadMode } from "./layout";
import { Pad } from "./pad";

const CSS = `
html.pad{cursor:none}
html.pad :focus{outline:3px solid var(--sign);outline-offset:2px}
html.pad :is(button,.btn) kbd,html.pad .rwheel .slot .n{display:none}
html.pad .map2-stage::after{content:"";position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;box-sizing:border-box;border:3px solid var(--ink);border-radius:50%;box-shadow:0 0 0 2px var(--paper),inset 0 0 0 2px var(--paper);pointer-events:none}
`;
const HAND_MOVED_PX = 4;

export default defineFeature("gamepad", {
  after: ["wheels", "phone", "interiors", "events", "crime", "social", "gameMenu", "minigames", "conga", "ride", "tours", "heliFly"],
  mount(ctx) {
    const { controls, ui } = ctx;
    const wheels = ctx.get("wheels");
    const phone = ctx.get("phone");
    const interiors = ctx.get("interiors");
    const events = ctx.get("events");
    const guns = ctx.get("crime").guns;
    const social = ctx.get("social");
    const menu = ctx.get("gameMenu");
    const minigames = ctx.get("minigames");
    const conga = ctx.get("conga");
    const ride = ctx.get("ride");
    const tours = ctx.get("tours");
    const heli = ctx.get("heliFly");

    const inGame = (s: SimState): PadMode | null => {
      if (events.karaoke.active) return "karaoke";
      if (interiors.bar.picking || (minigames.current && minigames.molkky?.phase === "pick")) return "pick";
      if (interiors.bar.dartsRunning) return "darts";
      if (minigames.current && minigames.current === minigames.molkky) return "molkky";
      if (interiors.bar.busy || minigames.current || interiors.plungeHold) return "game";
      return (s as SimState & { happenings?: { sled?: unknown } }).happenings?.sled ? "derby" : null;
    };
    const mode = (front: Element | undefined): PadMode => {
      if (filmPlaying()) return "film";
      if (document.querySelector(".webcam.show")) return "webcams";
      if (wheels.isOpen) return "wheel";
      if (menu.isOpen) return "keys";
      if (phone.selfie) return phone.feed.sheetOpen ? "keys" : "camera";
      if (front) return front.classList.contains("map2") ? "map" : "panel";
      if (ui.choice.isOpen) return "choice";
      if (!ctx.active()) return "panel";
      if (ui.overlayOpen() || isTextField(document.activeElement)) return "keys";
      const s = ctx.state();
      const game = inGame(s);
      if (game) return game;
      if (conga.active) return "conga";
      if (s.player.mode === "drive") return "drive";
      if (heli?.flight) return "heli";
      if (ride.riding || tours?.huskyRiding) return "mount";
      return guns.drawn() ? "gun" : "foot";
    };

    let scope: 0 | 4 | 8 = 0;
    let aiming = false;
    const pad = new Pad({
      controls,
      mode,
      askedCard: askedCardOpen,
      invite: () => (voiceApi.ringing?.() ? "call" : social.asking),
      talk: (on) => voiceApi.setTalking?.(on),
      aimWheel: (x, y) => wheels.aim(x, y),
      aimChoice: (x, y) => ui.choice.aim(x, y),
      aimGame: (dx, dy) => (interiors.bar.dartsRunning ? interiors.bar.aim(dx, dy) : minigames.current?.look?.(dx, dy)),
      panMap: (dx, dy) => ui.map.pan(dx, dy),
      zoomMap: (f) => ui.map.zoomBy(f),
      pickOnMap: () => ui.map.pickMiddle(),
      teleportOnMap: () => ui.map.teleportPicked(),
      guns: {
        get aim() {
          return guns.aim;
        },
        aimButton(down) {
          if (prefs.aimToggle && !down) return;
          aiming = prefs.aimToggle ? !(aiming && guns.aim > 0) : down;
          guns.setAim(aiming);
          if (!aiming) guns.setScope((scope = 0));
        },
        fireOnce: () => guns.fireOnce(),
        setBreath: (on) => guns.setBreath(on),
        secondary() {
          if (guns.drawn() !== "rifle" || guns.aim < 0.5) return guns.swapShoulder();
          scope = scope === 0 ? 4 : scope === 4 ? 8 : 0;
          guns.setScope(scope);
        },
      },
      used(id) {
        if (controls.byPad) return;
        controls.byPad = true;
        namePadButtons(padKind(id));
        document.documentElement.classList.add("pad");
        audio.start();
      },
    });

    const byHand = (): void => {
      if (!controls.byPad) return;
      controls.byPad = false;
      namePadButtons(null);
      document.documentElement.classList.remove("pad");
    };

    let index = -1;
    let loop = 0;
    let last = 0;
    const read = (now: number): void => {
      loop = requestAnimationFrame(read);
      const dt = (now - last) / 1000;
      last = now;
      const p = navigator.getGamepads()[index];
      if (p?.connected && document.hasFocus() && !document.hidden) pad.frame(p, dt);
      else pad.letGo();
    };
    const stop = (): void => {
      cancelAnimationFrame(loop);
      index = -1;
      pad.letGo();
      byHand();
    };
    const start = (found: Gamepad): void => {
      if (found.mapping !== "standard") {
        ctx.toast("This browser can't read your controller. Try Chrome or Edge.", "bad");
        return;
      }
      if (index >= 0) return;
      index = found.index;
      last = performance.now();
      loop = requestAnimationFrame(read);
    };
    const gone = (e: GamepadEvent): void => {
      if (e.gamepad.index !== index) return;
      stop();
      const other = navigator.getGamepads().find((q) => q?.connected && q.mapping === "standard");
      if (other) start(other);
    };
    const byKeys = (e: Event): void => {
      if (e.isTrusted) byHand();
    };
    const byMouse = (e: MouseEvent): void => {
      if (e.isTrusted && Math.hypot(e.movementX, e.movementY) > HAND_MOVED_PX) byHand();
    };
    const undo = new AbortController();
    const own = { capture: true, signal: undo.signal };
    window.addEventListener("gamepadconnected", (e) => start(e.gamepad), own);
    window.addEventListener("gamepaddisconnected", gone, own);
    window.addEventListener("keydown", byKeys, own);
    window.addEventListener("pointerdown", byKeys, own);
    window.addEventListener("mousemove", byMouse, own);

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    ctx.onDispose(() => {
      undo.abort();
      stop();
      style.remove();
    });
  },
});
