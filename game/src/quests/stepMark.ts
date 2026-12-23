export const STEP_MS = 1400;

/** Writes a task's new step in from the left, in the colour of a change (the rule is in quests/ui.ts). */
export class StepMark {
  private last = "";
  private at = 0;

  constructor(private el: HTMLElement) {
    el.addEventListener("animationend", () => el.classList.remove("new"));
  }

  /** Call when the text has been set. A counter inside a step makes the line anew: it goes on from where it was. */
  check(now = performance.now()): void {
    const text = (part: string): string => this.el.querySelector(part)?.textContent ?? "";
    const step = `${text(".qt-t")}${text(".qt-s")}`.replace(/\d+/g, "");
    if (step && step !== this.last) {
      this.last = step;
      this.at = now;
      this.el.classList.add("new");
    }
    const since = now - this.at;
    if (!step || since >= STEP_MS) this.el.classList.remove("new");
    else this.el.style.setProperty("--since", `${-Math.round(since)}ms`);
  }
}
