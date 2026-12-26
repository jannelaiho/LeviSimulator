import { runTimedHold } from "./holdLoop";
import { keyHeld, sendKey, tapKey } from "./touchKeys";
import { CONFIRM_MS } from "./touchModes";

export interface ConfirmHooks {
  holdOnly?: (send: () => void) => boolean;
  goesOn: () => boolean;
  walking: () => boolean;
}

/** The E button's guard: a risky action needs a longer press, and a tap then gives the safe option beside it. */
export class TouchConfirm {
  danger = false;
  tapHolds = false;
  hold = "";
  private holding = false;
  private stop = false;
  private timer = 0;

  constructor(
    private btn: HTMLElement,
    private o: ConfirmHooks,
  ) {}

  guard(danger: boolean, driving: boolean): void {
    this.danger = danger;
    this.tapHolds = danger && !!this.hold && !!this.o.holdOnly && !driving;
    if (!danger) this.cancel();
  }

  /** True when the touch only ends a hold that is going on. */
  stopHold(): boolean {
    if (this.holding) this.stop = true;
    return this.holding;
  }

  /** True when the press has to last before it counts. */
  begin(): boolean {
    if (!this.danger) return false;
    this.start();
    return true;
  }

  /** True when the lifted finger had not pressed E, so there is no key to let go. */
  end(lifted: boolean): boolean {
    if (!this.timer && keyHeld("KeyE")) return false;
    if (this.timer && this.tapHolds && lifted) this.holdE();
    this.cancel();
    return true;
  }

  private start(): void {
    this.cancel();
    this.btn.classList.add("conf");
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.btn.classList.remove("conf");
      if (this.danger) tapKey("KeyE");
    }, CONFIRM_MS);
  }

  /** Presses E as a hold, for the option beside a risky action. Clearing snow goes on until it is done, the player walks off or the button is touched again. */
  private holdE(): void {
    this.holding = true;
    this.stop = false;
    const taken = !!this.o.holdOnly?.(() => sendKey("KeyE", true));
    runTimedHold(
      {
        label: this.hold,
        long: this.o.goesOn(),
        currentLabel: () => this.hold,
        taken,
        interrupted: () => this.stop || this.o.walking() || !keyHeld("KeyE"),
        release: () => {
          this.holding = false;
          sendKey("KeyE", false);
        },
      },
      (next) => requestAnimationFrame(next),
      () => performance.now(),
    );
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = 0;
    this.btn.classList.remove("conf");
  }
}
