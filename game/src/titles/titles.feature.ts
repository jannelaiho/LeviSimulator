/**
 * The holiday title ladder on the nameplate: sends the local character's rung with their look and re-sends it when
 * a quest moves it. Remote nameplates read it in net/remotes.ts. Needs Local Legend, which owns standing.
 */
import { defineFeature } from "../features/context";
import { LOCAL_LEGEND_ENABLED } from "../flags";
import { titleOf } from "../legend/state";
import { LOOK_MIN_MS } from "../net/protocol";
import { withTitle } from "./ladder";

export default defineFeature(
  "titles",
  LOCAL_LEGEND_ENABLED && {
    after: ["net", "coat", "legend"],
    mount(ctx) {
      const net = ctx.get("net");
      const prev = net.lookWire;
      net.lookWire = (w) => withTitle(prev ? prev(w) : w, titleOf(ctx.state()).id);
      let sent = titleOf(ctx.state()).id;
      let wait = 0;
      let repeat = false;
      ctx.onFrame("afterRemotes", (f) => {
        wait -= f.dt;
        if (wait > 0) return;
        wait = LOOK_MIN_MS / 1000 + 0.25;
        const id = titleOf(f.state).id;
        // the server drops a look sent within LOOK_MIN_MS of another one (an outfit change), so send a change twice
        if (id === sent && !repeat) return;
        repeat = id !== sent;
        sent = id;
        net.sendLook();
      });
      ctx.onDispose(() => {
        net.lookWire = prev;
      });
    },
  },
);
