import { dreaming } from "../sim/dream";
import { escapeHtml } from "../ui/escapeHtml.ts";
import { stripEmoji } from "../ui/theme";
import { TOUCH } from "../ui/device";
import { onTouch } from "../ui/touchTexts";
import { current as currentAction, focusE, focusEAction, focusEStanding, isIdleOption, PRIORITY, promptFor, kindFor } from "../player/actions";
import { isAmbientE } from "../player/promptFade";
import type { Game } from "./game";

const FIGHT_HINT_S = 4,
  FIGHT_HINT_GAP = 75,
  FIGHT_OVER_S = 10;
const FIGHT_GUIDE_LINGER_S = 5;
const FIGHT_HINT = "<b>F</b>: Punch · <b>V</b>: Kick · <b>G</b>: Shove · <b>Hold G</b>: Guard";

const withNote = (note: string, action: string): string => (action ? `${note} · ${action}` : note);

export class PromptLine {
  all = "";
  private stillSince = 0;
  private fightSeen = -1e9;
  private fightHintAt = -1e9;

  constructor(private readonly g: Game) {}

  text(): string {
    const { run, host, choice, drive, help, map, npcs, promptFade } = this.g;
    const brawl = host.get("brawl");
    const interiors = host.get("interiors");
    const phone = host.get("phone");
    const state = run.state;
    const p = state.player;
    const hints = host.maybe("controlHints");
    hints?.fight(false);
    if (state.blackout) return dreaming(state) ? (host.promptOverride(state) ?? "") : "";
    if (choice.isOpen) return state.venueLine ? escapeHtml(stripEmoji(onTouch(state.venueLine))) : "";
    const override = host.promptOverride(state);
    if (override !== null) return override;
    const note = host.promptNote(state);
    if (note !== null && ((p.liftDrop && !p.liftDrop.landed) || p.mode === "crashed" || brawl.down)) return note;
    if (p.liftDrop && !p.liftDrop.landed) return "";
    if (p.mode === "crashed") return "Getting up… slowly…";
    if (brawl.down) return "";
    const info = drive.info(state);
    if (info?.only) {
      const text = TOUCH ? promptFade.compose([{ id: "police", html: info.text, standing: true }]) : info.text;
      return note === null ? text : withNote(note, text);
    }
    if (note !== null && TOUCH) return note;
    const sideDrivingGuide = !TOUCH && drive.driving(state) !== null;
    const eLine = promptFor("E", state);
    const ePrompt = sideDrivingGuide && (focusEAction()?.priority ?? 0) <= PRIORITY.seat ? "" : eLine;
    const padUp = TOUCH && (!!host.get("minigames").current || interiors.bar.busy || host.get("events").karaoke.active);
    const handsOff = sideDrivingGuide || padUp;
    const qOnly = handsOff ? "" : promptFor("Q", state);
    const cPrompt = !handsOff ? promptFor("C", state) : "";
    const qPrompt = cPrompt ? (qOnly ? `${qOnly} · ${cPrompt}` : cPrompt) : qOnly;
    const parts = [ePrompt, qPrompt, info?.text ?? ""];
    const riding = !!info?.standing;
    if (p.mode === "lift" && TOUCH) parts.push("Hold <b>Space</b> to fast-forward ▶▶");
    if (TOUCH) return (riding ? parts.slice(0, 2) : parts).filter(Boolean).join(" · ");
    this.all = parts.filter(Boolean).join(" · ");
    const eId = focusE()?.id ?? "E";
    const ambientE = isAmbientE(eId) || isIdleOption(focusEAction());
    const standingE = focusEStanding() || ambientE;
    const covered = hints?.showActions(standingE, ePrompt, qPrompt, cPrompt ? kindFor("C", state) : null);
    if (covered?.e) parts[0] = "";
    if (note !== null) return withNote(note, ambientE ? "" : parts[0]);
    parts[1] = "";
    const now = performance.now() / 1000;
    if (Math.hypot(p.vx, p.vz) > 0.3 || p.mode !== "walk") this.stillSince = now;
    const fightOk =
      (p.mode === "walk" || p.mode === "ski" || (p.mode === "inside" && brawl.indoorOk)) &&
      !brawl.busy() &&
      !drive.driving(state) &&
      !choice.isOpen &&
      !phone.isOpen &&
      !help.isOpen &&
      !map.isOpen;
    if (brawl.fightAt > now - 1 || npcs.angryCount > 0 || interiors.fight.fighting) {
      if (now - this.fightSeen > FIGHT_OVER_S && now - this.fightHintAt > FIGHT_HINT_GAP && fightOk) this.fightHintAt = now;
      this.fightSeen = now;
    }
    const fightOn = fightOk && now - this.fightHintAt < FIGHT_HINT_S;
    hints?.fight(fightOk && now - this.fightSeen < FIGHT_GUIDE_LINGER_S);
    const fightHint = fightOn && !hints ? FIGHT_HINT : "";
    return promptFade.compose(
      [
        { id: eId, html: parts[0], standing: standingE, ambient: ambientE },
        { id: "Q:" + (currentAction("Q", state)?.id ?? ""), html: parts[1], standing: true },
        { id: "info", html: parts[2], standing: riding },
        { id: "lift:ff", html: parts[3] ?? "", standing: true },
        { id: "fight", html: fightHint, standing: false },
      ],
      now,
      now - this.stillSince,
    );
  }
}
