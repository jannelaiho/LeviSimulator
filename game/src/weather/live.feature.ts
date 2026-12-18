import { defineFeature } from "../features/context";
import { LIVE_WEATHER_ENABLED } from "../flags";
import { LIVE_REFRESH_MS } from "./liveData";
import { liveWx, setLive } from "./live";

export default defineFeature(
  "liveweather",
  LIVE_WEATHER_ENABLED && {
    mount(ctx) {
      let timer = 0;
      const pull = async () => {
        const res = await fetch("/api/weather", { cache: "no-store" }).catch(() => null);
        if (res?.ok) setLive(await res.json().catch(() => null));
        timer = window.setTimeout(pull, LIVE_REFRESH_MS);
      };
      void pull();
      ctx.debug("liveWeather", {
        set: (d: unknown) => {
          window.clearTimeout(timer);
          if (d === null) liveWx.data = null;
          else setLive(d);
        },
        get data() {
          return liveWx.data;
        },
      });
    },
  },
);
