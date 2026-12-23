/** Writes a task's new step in from the left, in the colour of a change (the rule is in quests/ui.ts). */
export class StepMark {
  private last = "";

  constructor(private el: HTMLElement) {
    el.addEventListener("animationend", () => el.classList.remove("new"));
  }

  /** Call when the text has been set. Counters inside a step run on without writing it anew. */
  check(): void {
    const text = (part: string): string => this.el.querySelector(part)?.textContent ?? "";
    const step = `${text(".qt-t")}${text(".qt-s")}`.replace(/\d+/g, "");
    if (step !== this.last) this.el.classList.toggle("new", !!step);
    this.last = step;
  }
}
