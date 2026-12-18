import { defineFeature } from "../features/context";
import { LIVE_WEATHER_ENABLED } from "../flags";
import { LIVE_REFRESH_MS, parseLive } from "./liveData";
import { liveWx } from "./live";

export default defineFeature(
  "liveweather",
  LIVE_WEATHER_ENABLED && {
    mount(ctx) {
      let timer = 0;
      const pull = async () => {
        const res = await fetch("/api/weather", { cache: "no-store" }).catch(() => null);
        const fresh = res?.ok ? parseLive(await res.json().catch(() => null)) : null;
        if (fresh) liveWx.data = fresh;
        timer = window.setTimeout(pull, LIVE_REFRESH_MS);
      };
      void pull();
      ctx.debug("liveWeather", {
        set: (d: unknown) => {
          window.clearTimeout(timer);
          liveWx.data = parseLive(d);
        },
        get data() {
          return liveWx.data;
        },
      });
    },
  },
);
