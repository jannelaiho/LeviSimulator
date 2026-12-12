import { audio } from "../audio";
import { EQUIP_ENABLED } from "../flags";
import { ladderClimbing } from "../sim/climb";
import { buttSlide } from "../player/builtinActions";
import type { Game } from "./game";
import { overlayOpen, toggleMap } from "./overlays";

/** seconds F has been held (-1 = not held / already fired): tap = punch, hold = haymaker */
let fHold = -1;
const F_HAYMAKER = 0.3;

/** Frame step of the F hold: a hold long enough turns the punch into a haymaker. */
export const tickPunchHold = (g: Game, dt: number): void => {
  const { run, choice, map, help, phone, brawl } = g;
  if (fHold >= 0 && (fHold += dt) >= F_HAYMAKER) {
    fHold = -1;
    if ((!run.state.interior || brawl.indoorOk) && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("haymaker");
  }
};

/** Wires the keyboard and mouse to the game: presses, releases and the hold-to-haymaker punch. */
export const bindInput = (g: Game): void => {
  const { run, controls, wheels, phone, choice, map, help, host, net, social, quests, events, keys, promptFade, crime, brawl, drive, commands } = g;
  controls.onPress = (code, e) => {
    const { state } = run;
    if (!run.playing) return;
    if (wheels.isOpen && wheels.onPress(code, e)) return;
    if (phone.onPress(code, e, choice.isOpen || map.isOpen || help.isOpen)) return;
    if (!choice.isOpen && !map.isOpen && !help.isOpen && host.get("shotski").onKey(code)) return;
    if (!choice.isOpen && !map.isOpen && !help.isOpen && host.get("conga").onKey(code)) return;
    if (net.onKey(code, e, choice.isOpen || map.isOpen || help.isOpen)) return;
    if (social.onKey(code, e, choice.isOpen || map.isOpen || help.isOpen)) return;
    const p = state.player;
    if (code === "KeyH") return help.toggle();
    if (help.isOpen && code === "Escape") return help.toggle(false);
    if (map.isOpen) {
      if (code === "KeyM" || code === "Escape" || code === "KeyE") toggleMap(g, false);
      return;
    }
    // equipped controls: Q uses, puts down and drags whatever is in the hand, so X and Z retire
    if (
      !EQUIP_ENABLED &&
      (code === "KeyX" || code === "KeyZ") &&
      host.get("carry").onKey(code, controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey, state, commands, choice.isOpen)
    )
      return;
    if (choice.isOpen) {
      if (/^(Enter|NumpadEnter|Arrow(Up|Down|Left|Right)|Space)$/.test(code)) e.preventDefault();
      choice.key(code);
      return;
    }
    if (wheels.onPress(code, e)) return;
    if (code === "Backspace") return quests.quitFocused();
    if (code === "KeyM") return toggleMap(g, true);
    if (!ladderClimbing(state) && events.onKey(code, e, state, commands)) return;
    if (code === "Escape" && host.maybe("gameMenu")?.open()) return;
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
    if (code === "KeyR" && host.get("throws").press()) return;
    if (code === "KeyR" && !state.interior && host.get("snowball").press()) return;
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
  controls.jumpBlocked = () => jumpBlocked(g);
  controls.onMouse = (button) => {
    if (!run.playing || choice.isOpen || map.isOpen || help.isOpen || phone.isOpen) return;
    if (button === 0) brawl.swing(controls.down("ShiftLeft") || controls.down("ShiftRight") ? "haymaker" : "punch");
    else if (button === 2) brawl.swing("shove");
  };
  controls.onRelease = (code) => {
    const { state } = run;
    wheels.onRelease(code);
    if (code === "KeyF" && fHold >= 0) {
      fHold = -1;
      if (run.playing && (!state.interior || brawl.indoorOk) && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("punch");
    }
    if ((code === "KeyF" || code === "Space") && state.player.fastForward) commands.push({ type: "fastForward", on: false });
    if (code === "KeyE" && !keys.release("E", state)) promptFade.poke();
    if (code === "KeyR") host.get("throws").release();
    if (code === "KeyG") brawl.release("guard");
    if (code === "KeyV") brawl.release("kick");
    if (code === "KeyR") host.get("snowball").release();
    if (code === "KeyQ" && !keys.release("Q", state)) promptFade.poke();
    if (EQUIP_ENABLED && code === "KeyC") keys.release("C", state);
  };
};

/** Jumping is held off while a menu, the phone or a wheel is up, or before the trip has started. */
export const jumpBlocked = (g: Game): boolean => !g.run.playing || overlayOpen(g) || g.wheels.isOpen;
