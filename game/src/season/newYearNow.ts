import { wx } from "../weather/state";
import { season, toRealNewYear } from "./index";
import { shellsUp, skyTaken } from "./newYear";

export const newYearShowing = (): boolean => season().id === "nye" && skyTaken(wx.now, toRealNewYear());

export const newYearShells = (): boolean => season().id === "nye" && shellsUp(wx.now, toRealNewYear());
