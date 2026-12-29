import { wx } from "../weather/state";
import { season, toRealNewYear } from "./index";
import { greetingFirst, shellsUp, skyTaken } from "./newYear";

export const newYearShowing = (): boolean => season().id === "nye" && skyTaken(wx.now, toRealNewYear());

export const newYearShells = (): boolean => season().id === "nye" && shellsUp(wx.now, toRealNewYear());

let greetedMin: number | null = null;

export function newYearGreeted(): void {
  greetedMin = toRealNewYear();
}

export const newYearGreetingFirst = (): boolean => greetingFirst(toRealNewYear(), greetedMin);
