import { dreaming } from "../sim/dream";
import { escapeHtml } from "../ui/hud";
import { stripEmoji } from "../ui/theme";
import { TOUCH } from "../ui/device";
import { current as currentAction, focusE, focusEAction, isIdleOption, PRIORITY, promptFor } from "../player/actions";
import { isAmbientE, isStandingE } from "../player/promptFade";
import type { Game } from "./game";

// desktop: the melee keys on the prompt line for a few seconds when a fight starts (at most once per fight,
const FIGHT_HINT_S = 4,
  FIGHT_HINT_GAP = 75,
  FIGHT_OVER_S = 10;
// the side guide lists the fight keys for as long as the fight goes on, and a moment after
const FIGHT_GUIDE_LINGER_S = 5;
const FIGHT_HINT = "<b>F</b>: Punch · <b>V</b>: Kick · <b>G</b>: Shove · <b>Hold G</b>: Guard";

/** The prompt line under the crosshair: what E, Q and the ride offer right now, and the fight-key hint. */
export class PromptLine {
  /** The whole line as plain markup, for the debug handle. */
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
    // the side guide's fight list follows the hint below; every early return leaves it off
    const hints = host.maybe("controlHints");
    hints?.fight(false);
    if (state.blackout) return dreaming(state) ? (host.promptOverride(state) ?? "") : "";
    if (choice.isOpen) return state.venueLine ? escapeHtml(stripEmoji(state.venueLine)) : "";
    const override = host.promptOverride(state);
    if (override !== null) return override;
    if (p.liftDrop && !p.liftDrop.landed) return "";
    if (p.mode === "crashed") return "Getting up… slowly…";
    if (brawl.down) return "";
    const info = drive.info(state);
    if (info?.only) return info.text;
    const sideDrivingGuide = !TOUCH && drive.driving(state) !== null;
    // the driving guide's own E row says "Get out"; only an action ranked above getting out (a race start) shows here
    const eLine = promptFor("E", state);
    const ePrompt = sideDrivingGuide && (focusEAction()?.priority ?? 0) <= PRIORITY.seat ? "" : eLine;
    const qOnly = sideDrivingGuide ? "" : promptFor("Q", state);
    // the skis key rides along with Q as a standing prompt (it fades the same way)
    const cPrompt = !sideDrivingGuide ? promptFor("C", state) : "";
    const qPrompt = cPrompt ? (qOnly ? `${qOnly} · ${cPrompt}` : cPrompt) : qOnly;
    const parts = [ePrompt, qPrompt, info?.text ?? ""];
    if (p.mode === "lift" && TOUCH) parts.push("Hold <b>Space</b> to fast-forward ▶▶");
    if (TOUCH) return parts.filter(Boolean).join(" · ");
    this.all = parts.filter(Boolean).join(" · ");
    const eId = focusE()?.id ?? "E";
    const ambientE = isAmbientE(eId) || isIdleOption(focusEAction());
    const standingE = isStandingE(eId, ePrompt) || ambientE;
    const covered = hints?.showActions(standingE, ePrompt, qPrompt);
    if (covered?.e) parts[0] = "";
    // Q and C live in the hotbar and the side guide; a standing exit leaves the line only when the
    // ride's guide shows it (covered.e above), so exits without a guide (the conga, busking) stay
    parts[1] = "";
    const now = performance.now() / 1000;
    if (Math.hypot(p.vx, p.vz) > 0.3 || p.mode !== "walk") this.stillSince = now;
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
      if (now - this.fightSeen > FIGHT_OVER_S && now - this.fightHintAt > FIGHT_HINT_GAP && fightOk) this.fightHintAt = now;
      this.fightSeen = now;
    }
    const fightOn = fightOk && now - this.fightHintAt < FIGHT_HINT_S;
    hints?.fight(fightOk && now - this.fightSeen < FIGHT_GUIDE_LINGER_S);
    // the guide carries the fight keys; without a guide they stay on the line
    const fightHint = fightOn && !hints ? FIGHT_HINT : "";
    return promptFade.compose(
      [
        { id: eId, html: parts[0], standing: standingE, ambient: ambientE },
        { id: "Q:" + (currentAction("Q", state)?.id ?? ""), html: parts[1], standing: true },
        { id: "info", html: parts[2], standing: /^riding with/.test(parts[2]) },
        { id: "lift:ff", html: parts[3] ?? "", standing: true },
        { id: "fight", html: fightHint, standing: false },
      ],
      now,
      now - this.stillSince,
    );
  }
}
