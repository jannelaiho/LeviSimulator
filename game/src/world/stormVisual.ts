import { MathUtils } from "three";
import { hiDetail, quality } from "../render/quality";
import { weather } from "../render/weather";

let enabled = hiDetail();
quality.onChange(() => (enabled = hiDetail()));

export const highWeather = () => enabled;

export function stormVisual(blizzard = weather.wxKind === "blizzard" ? (weather.wxK ?? 0) : 0): number {
  if (!enabled) return 0;
  const wind = Math.hypot(weather.windX, weather.windZ);
  const drifting = MathUtils.smoothstep(weather.snow, 0.6, 1) * MathUtils.smoothstep(wind, 3.5, 11);
  return Math.max(blizzard, drifting * 0.86);
}

export function fallingSnowVisual(): number {
  return enabled ? weather.snow : 0;
}
