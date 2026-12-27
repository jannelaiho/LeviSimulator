import { radioAvailable } from "../radio/api";
import { current, focusEKind, focusELongHold, kindFor, preferE, promptFor, touchTagsE } from "../player/actions";
import { stow, stowOffer } from "../player/stow";
import { TOUCH } from "../ui/device";
import { TouchControls } from "../ui/touch";
import { MENU } from "../menu/names";
import { askedCardOpen } from "../ui/popCard";
import type { Game } from "./game";
import { filmPlaying } from "../cutscene/holdSkip";
import { overlayOpen } from "./overlays";
import { currentVehicle } from "../sim/vehicle";
import type { SimState } from "../sim";

const speedOf = (s: SimState): number =>
  s.player.mode === "drive" ? (currentVehicle(s)?.speed ?? s.drive?.ride?.speed ?? 0) : s.player.mode === "ski" ? s.player.speed : 0;

export const mountTouch = (g: Game): TouchControls | null => {
  if (!TOUCH) return null;
  const { run, host, controls } = g;
  const interiors = host.get("interiors");
  const brawl = host.get("brawl");
  const wheels = host.get("wheels");
  const phone = host.get("phone");
  const mgOn = (k: "ice" | "molkky"): boolean => {
    const m = host.get("minigames");
    return !!m.current && m.current === m[k];
  };
  return new TouchControls({
    controls,
    canvas: g.renderer.domElement,
    wheels,
    qIdle: () => !current("Q", g.run.state),
    holdOnly: (send) => g.keys.holdOnly(send),
    ctx: () => ({
      playing: run.playing && !run.introPlaying,
      overlay: overlayOpen(g) && !phone.selfie,
      card: askedCardOpen(),
      camera: phone.selfie,
      wheel: wheels.isOpen,
      game: host.get("events").karaoke.active ? "karaoke" : host.get("minigames").current || interiors.bar.busy ? "game" : null,
      e: brawl.down || g.run.state.blackout || filmPlaying() ? "" : promptFor("E", g.run.state),
      eKind: focusEKind(),
      eHoldLong: focusELongHold(),
      qKind: kindFor("Q", g.run.state),
      cKind: kindFor("C", g.run.state),
      q: brawl.down || g.run.state.blackout || filmPlaying() ? "" : promptFor("Q", g.run.state),
      c: !brawl.down && !g.run.state.blackout && !filmPlaying() ? promptFor("C", g.run.state) : "",
      gun: !!host.get("crime").guns.drawn(),
      mode: g.run.state.player.mode,
      passenger: g.run.state.player.mode === "drive" && !g.drive.driving(g.run.state),
      speed: speedOf(g.run.state),
      stow: brawl.down || filmPlaying() ? null : stowOffer(g.run.state),
      skisWorn: g.run.state.player.mode === "ski" && !g.run.state.player.butt && !brawl.down && !g.run.state.blackout,
      shotski: !!g.run.state.shotski?.run,
      xc: g.run.state.player.mode === "ski" && !!g.run.state.stats.xcSkis && !g.run.state.player.butt,
      mg: host.get("events").karaoke.active
        ? "karaoke"
        : mgOn("ice")
          ? "ice"
          : mgOn("molkky")
            ? host.get("minigames").molkky?.phase === "pick"
              ? "pick"
              : "molkky"
            : interiors.bar.busy
              ? interiors.bar.picking
                ? "pick"
                : interiors.bar.dartsRunning
                  ? "darts"
                  : "arm"
              : interiors.plungeHold
                ? "avanto"
                : null,
      ride: !!host.get("ride").riding,
      tour: host.get("tours").riding ? (host.get("tours").active?.kind === "husky" ? "husky" : "seat") : null,
      derby: !!(g.run.state as { happenings?: { sled?: unknown } }).happenings?.sled,
      conga: host.get("conga").active,
      seated: !!g.run.state.player.bench || (g.run.state.interior?.seat ?? -1) >= 0,
      radio: radioAvailable(g.run.state),
      fighting: performance.now() / 1000 - brawl.fightAt < 4 || brawl.guardKept,
    }),
    guns: host.get("crime").guns,
    stow: () => stow(g.run.state, g.commands),
    lowerGuard: () => brawl.letGo(),
    tags: (n) =>
      filmPlaying() ? [] : g.run.state.interior ? interiors.touchTargets(g.run.state, n).map((t) => ({ ...t, id: "interior" })) : touchTagsE(g.run.state, n),
    pickTag: (t) => (t.key ? interiors.touchPick(g.run.state, t.key) && preferE("interior") : preferE(t.id)),
    indoors: () => !!g.run.state.interior,
    signBox: (camera, w, h, out) => host.get("season").signBox(camera, w, h, out),
    camera: () => g.camera,
    heightAt: (x, z) => g.world.heightAt(x, z),
    cards: [
      [MENU.today, () => host.get("today").show(false)],
      [MENU.dayRecap, () => host.get("recap").soFar()],
    ],
    toTitle: () => g.profiles.onQuit?.(),
  });
};
