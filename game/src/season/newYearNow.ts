import { wx } from "../weather/state";
import { season, toRealNewYear } from "./index";
import { skyTaken } from "./newYear";

/** The New Year countdown or show is on: a card that would open by itself waits. */
export const newYearShowing = (): boolean => season().id === "nye" && skyTaken(wx.now, toRealNewYear());
