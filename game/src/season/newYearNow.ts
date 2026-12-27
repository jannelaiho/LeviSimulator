import { wx } from "../weather/state";
import { season, toRealNewYear } from "./index";
import { skyTaken } from "./newYear";

export const newYearShowing = (): boolean => season().id === "nye" && skyTaken(wx.now, toRealNewYear());
