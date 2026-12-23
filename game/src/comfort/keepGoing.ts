import { prefs } from "../ui/prefs";

const isForward = (code: string): boolean => code === "KeyW" || code === "ArrowUp";
const isBack = (code: string): boolean => code === "KeyS" || code === "ArrowDown";

/** Forward without a held key, for players who asked for it in Settings: one press goes, the next one, a press back or using something stops. */
export class KeepGoing {
  private going = false;

  get on(): boolean {
    return this.going && prefs.keepGoing;
  }

  press(code: string): void {
    if (isForward(code)) this.going = prefs.keepGoing && !this.going;
    else if (isBack(code) || code === "KeyE") this.going = false;
  }

  stop(): void {
    this.going = false;
  }
}
