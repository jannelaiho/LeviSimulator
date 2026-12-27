import { markWorldLoaded } from "./telemetry/errorsEarly";
import "./ui/style.css";
import "./ui/motion.css";
import { debugAction, debugTargets } from "./player/actions";
import { takeCarryOn, takeStyleNotice } from "./art/styles";
import { frameCap } from "./render/frameCap";
import { startBackgroundTicker } from "./ui/bgTicker";
import { bindInput } from "./boot/input";
import { DEBUG, type Game } from "./boot/game";
import { FrameLoop } from "./boot/frame";
import { PromptLine } from "./boot/promptLine";
import { takeStart } from "./boot/newPage";
import { bootCore, bootSystems, bootUi, saveGame } from "./boot/setup";
import { loadIntro } from "./boot/trip";
import { loadOtherBeasts } from "./npc/beast/data";
import { propsRegistry } from "./world/propsRegistry";

function installDebugHandles(g: Game, prompt: PromptLine): void {
  if (!DEBUG) return;
  Object.assign(window, {
    __leviPromptAll: () => prompt.all.replace(/<[^>]+>/g, ""),
    __leviTargets: () => debugTargets(g.run.state),
    __leviAction: () => debugAction(g.run.state),
    __leviClock: g.worldClock,
  });
  const levi = {
    get state() {
      return g.run.state;
    },
    commands: g.commands,
    world: g.world,
    get props() {
      return propsRegistry.current;
    },
    npcs: g.npcs,
    renderer: g.renderer,
    frameCap,
    avatar: g.avatar,
    rig: g.rig,
    camera: g.camera,
    scene: g.scene,
    drive: g.drive,
    interiors: g.host.get("interiors"),
    phone: g.host.get("phone"),
    choice: g.choice,
    timeScale(k: number) {
      g.run.timeScale = Math.max(1, Math.min(16, Math.round(k) || 1));
      return g.run.timeScale;
    },
  } as Record<string, unknown>;
  Object.assign(window, { __levi: levi });
  g.host.finish(levi);
}

const g = {} as Game;

async function main(): Promise<void> {
  await bootCore(g);
  bootSystems(g);
  bootUi(g);
  bindInput(g);
  const prompt = new PromptLine(g);
  const loop = new FrameLoop(g, prompt, () => saveGame(g));
  g.run.last = performance.now();
  g.run.state.player.y = g.world.heightAt(g.spawn.x, g.spawn.z);
  if (!g.profiles.activeSave()) void loadIntro();
  requestAnimationFrame(loop.frame);
  markWorldLoaded();
  startBackgroundTicker(() => loop.frame(performance.now() + g.run.virtMs, true));
  if (DEBUG) installDebugHandles(g, prompt);
  else g.host.finish(null);
  performance.mark("title");
  g.late.warm(); // the trip waits for them, and asks again
  const start = takeStart();
  const notice = takeStyleNotice();
  if (notice) g.title.say(notice);
  if (takeCarryOn() && !notice && g.profiles.hasActive) {
    g.run.keepPlace = true;
    g.cover.arrive(() => g.loading.hide());
    g.profiles.playBehindCover();
  } else if (start && g.profiles.choose(start.id)) {
    g.run.filmSeen = start.filmSeen ? start.id : null;
    g.cover.arrive(() => g.loading.hide());
    g.profiles.playBehindCover(start.how);
  } else g.loading.hide();
  void loadOtherBeasts().catch(() => {}); // the trip waits for them, and asks again
}

main().catch((e) => {
  if (g.loading) g.loading.error(e instanceof Error ? e.message : String(e), { again: () => location.reload() });
  else window.firstLoadFailed?.("This browser could not start the game's 3D graphics. Close other tabs or restart the browser, then try again.");
  throw e;
});
