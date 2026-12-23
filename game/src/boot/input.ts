import { audio } from "../audio";
import { ladderClimbing } from "../sim/climb";
import { buttSlide } from "../player/builtinActions";
import type { Game } from "./game";
import { HoldKey } from "./holdKey";
import { prefs } from "../ui/prefs";
import { overlayOpen, toggleMap } from "./overlays";

let fHold = -1;
const F_HAYMAKER = 0.3;
const callHold = new HoldKey(0.6);

export const tickHolds = (g: Game, dt: number): void => {
  // a window that lost the focus never sends the key-up; a menu, the wheel and the chat switch the controls off
  if (callHold.tick(dt, g.controls.down("KeyL") && !overlayOpen(g))) g.host.get("events").dropPing(g.run.state);
  const { run, choice, map, help } = g;
  const brawl = g.host.get("brawl");
  if (fHold >= 0 && (fHold += dt) >= F_HAYMAKER) {
    fHold = -1;
    const phone = g.host.get("phone");
    if ((!run.state.interior || brawl.indoorOk) && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("haymaker");
  }
};

export const bindInput = (g: Game): void => {
  const { run, controls, choice, map, help, host, net, keys, promptFade, drive, commands } = g;
  const brawl = host.get("brawl");
  const phone = host.get("phone");
  const wheels = host.get("wheels");
  const social = host.get("social");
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
    if (help.isOpen) {
      if (code === "Escape") help.toggle(false);
      return;
    }
    if (map.isOpen) {
      if (code === "KeyM" || code === "Escape" || code === "KeyE") toggleMap(g, false);
      return;
    }
    if (choice.isOpen) {
      if (/^(Enter|NumpadEnter|Arrow(Up|Down|Left|Right)|Space)$/.test(code)) e.preventDefault();
      choice.key(code);
      return;
    }
    if (wheels.onPress(code, e)) return;
    if (code === "Backspace") return host.get("quests").quitFocused();
    if (code === "KeyM") return toggleMap(g, true);
    if (code === "KeyL" && !ladderClimbing(state)) return callHold.press();
    if (!ladderClimbing(state) && host.get("events").onKey(code, e, state, commands)) return;
    if (code === "Escape" && host.get("events").closeToday()) return;
    if (code === "Escape" && host.maybe("gameMenu")?.open()) return;
    const shift = controls.down("ShiftLeft") || controls.down("ShiftRight") || e.shiftKey;
    const onLadder = ladderClimbing(state);
    if (code === "KeyE" || code === "KeyQ") {
      if (!keys.press(code === "KeyE" ? "E" : "Q", state)) promptFade.poke();
      return;
    }
    if (code === "KeyC" && !state.interior && !onLadder) {
      if (shift ? buttSlide(state, commands) : keys.press("C", state)) return;
    }
    if (code === "KeyR" && host.get("crime").guns.reloadKey()) return;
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
    if (code === "Space" && p.mode === "lift") commands.push({ type: "fastForward", on: !prefs.holdToggle || !p.fastForward });
    if (code === "KeyF") {
      // old alias: F = fast-forward on the lift, punch otherwise (Shift: haymaker), nothing with a gun drawn
      if (p.mode === "lift") commands.push({ type: "fastForward", on: !prefs.holdToggle || !p.fastForward });
      else if (host.get("crime").guns.drawn()) return;
      else if (shift) brawl.swing("haymaker");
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
  controls.onLost = () => {
    const { state } = run;
    fHold = -1;
    host.get("throws").cancel();
    keys.cancel(state);
    brawl.letGo();
    host.get("snowball").release();
    if (state.player.fastForward) commands.push({ type: "fastForward", on: false });
  };
  controls.onRelease = (code) => {
    const { state } = run;
    wheels.onRelease(code);
    if (code === "KeyL" && callHold.release()) state.events.push({ text: "Hold L to call everyone online to you.", kind: "info" });
    if (code === "KeyF" && fHold >= 0) {
      fHold = -1;
      if (run.playing && (!state.interior || brawl.indoorOk) && !choice.isOpen && !map.isOpen && !help.isOpen && !phone.isOpen) brawl.swing("punch");
    }
    if ((code === "KeyF" || code === "Space") && state.player.fastForward && !prefs.holdToggle) commands.push({ type: "fastForward", on: false });
    if (code === "KeyE" && !keys.release("E", state)) promptFade.poke();
    if (code === "KeyR") host.get("throws").release();
    if (code === "KeyG") brawl.release("guard");
    if (code === "KeyV") brawl.release("kick");
    if (code === "KeyR") host.get("snowball").release();
    if (code === "KeyQ" && !keys.release("Q", state)) promptFade.poke();
    if (code === "KeyC") keys.release("C", state);
  };
};

export const jumpBlocked = (g: Game): boolean => !g.run.playing || overlayOpen(g) || g.host.get("wheels").isOpen;
