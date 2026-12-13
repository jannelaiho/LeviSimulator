/**
 * Bear bait: buy it at the Erä-Pöllö counter, put it out in the forest, and a bear comes to eat it a few
 * minutes later (src/npc/bear.ts walks to `bears.bait` and feeds). Bait is yours alone: other players see only the
 * bear, which is an ordinary shared bear, so a friend nearby can photograph it too.
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { addCounterExtra } from "../ui/counterExtras";
import { audio } from "../audio";
import { BAIT_MAX, BAIT_PRICE, ARRIVE_S, FEED_S, GIVE_UP_TRIES, MAX_START_FROM_PLAYER, START_DIST, baitStep, canCarryMore, type BaitSpot } from "./rules";

const KEY = "levisim.bait";
const BUY = "bait:buy";

export default defineFeature("bait", {
  after: ["bear", "hunt"],
  mount(ctx) {
    const bears = ctx.npcs.bears;
    let held = 0;
    try {
      const n = Number(JSON.parse(localStorage.getItem(KEY) ?? "0"));
      if (Number.isFinite(n)) held = Math.max(0, Math.min(BAIT_MAX, Math.floor(n)));
    } catch {
      // unreadable save: start with none
    }
    const save = (): void => {
      try {
        localStorage.setItem(KEY, String(held));
      } catch {
        // storage full or blocked: the count lasts for this visit
      }
    };

    const geo = new THREE.SphereGeometry(0.16, 8, 6);
    const mat = new THREE.MeshLambertMaterial({ color: 0x8a5a3c });
    const bundle = new THREE.Mesh(geo, mat);
    bundle.scale.set(1.4, 0.6, 1.4);
    bundle.visible = false;
    ctx.scene.add(bundle);

    let spot: BaitSpot | null = null;
    let sentBear: (typeof bears.list)[number] | null = null;
    let tries = 0;
    let tryT = 0;
    const hang = (s: ReturnType<typeof ctx.state>): boolean => {
      const p = s.player;
      if (spot || held < 1 || p.mode !== "walk" || !bears.okSpot(p.x, p.z, 0.35)) return false;
      const k = Math.random();
      spot = { x: p.x, z: p.z, age: 0, due: ARRIVE_S[0] + k * (ARRIVE_S[1] - ARRIVE_S[0]), sent: false };
      held--;
      save();
      bundle.position.set(p.x, ctx.world.heightAt(p.x, p.z) + 0.08, p.z);
      bundle.visible = true;
      ctx.toast("Bait out. Now keep your distance and wait. Bears have a good nose and no schedule.", "good");
      return true;
    };
    const clear = (): void => {
      spot = null;
      sentBear = null;
      tries = 0;
      tryT = 0;
      bears.bait = null;
      bundle.visible = false;
    };

    ctx.onDispose(clear);
    ctx.onDispose(
      registerAction({
        id: "bait:hang",
        priority: PRIORITY.pickUp - 10,
        minor: true,
        ground: true,
        label: (s) => {
          if (spot || held < 1 || s.player.mode !== "walk") return null;
          return bears.okSpot(s.player.x, s.player.z, 0.35) ? `Put out bear bait here (${held} left)` : null;
        },
        run: (s) => hang(s),
      }),
    );

    ctx.onDispose(
      addCounterExtra({
        rows: (sub) =>
          sub === "rental counter" || sub === "rental"
            ? [
                {
                  kind: "action",
                  id: BUY,
                  label: "Erä-Pöllö: bear bait (smoked fish and honey). Put it out in the forest, then wait",
                  short: "Bear bait",
                  price: BAIT_PRICE,
                  note: held ? `${held} in pack` : undefined,
                },
              ]
            : [],
        pick: (e) => {
          if (e.id !== BUY) return false;
          const st = ctx.state().stats;
          if (!canCarryMore(held)) ctx.toast(`You already carry ${BAIT_MAX}. The smell is making the counter guy sit very still.`, "info");
          else if (st.money < BAIT_PRICE) ctx.toast(`That's €${BAIT_PRICE}. You have €${Math.floor(st.money)}.`, "bad");
          else {
            st.money -= BAIT_PRICE;
            held++;
            save();
            audio.play("cash", null, { gain: 0.6 });
            ctx.toast('Bear bait. "Put it out, stand far, and don\'t be the snack," says the Erä-Pöllö guy.', "good");
          }
          return true;
        },
      }),
    );

    ctx.onFrame("player", (f) => {
      if (!spot) return;
      const p = f.state.player;
      spot.age += f.dt;
      const dist = Math.hypot(p.x - spot.x, p.z - spot.z);
      const out = bears.activeCount > 0;
      const step = baitStep(spot, dist, out);
      if (step === "expire" || (spot.sent && (!bears.bait || !sentBear?.active || sentBear.state === "killed"))) return clear();
      if (step !== "send") return;
      tryT -= f.dt;
      if (tryT > 0) return;
      tryT = 1;
      if (++tries > GIVE_UP_TRIES) {
        held = Math.min(BAIT_MAX, held + 1);
        save();
        clear();
        ctx.toast("No bear wants this spot. You pick the bait back up.", "info");
        return;
      }
      for (let k = 0; k < 12; k++) {
        const a = Math.random() * Math.PI * 2;
        const d = START_DIST[0] + Math.random() * (START_DIST[1] - START_DIST[0]);
        const x = spot.x + Math.cos(a) * d;
        const z = spot.z + Math.sin(a) * d;
        const away = Math.hypot(x - p.x, z - p.z);
        if (away < 70 || away > MAX_START_FROM_PLAYER || !bears.okSpot(x, z, 0.3)) continue;
        bears.bait = { x: spot.x, z: spot.z, left: FEED_S };
        sentBear = bears.spawnAt(x, z, spot.x, spot.z);
        if (sentBear) {
          spot.sent = true;
          return;
        }
        bears.bait = null;
      }
    });

    ctx.debug("bait", {
      give: (n = 1) => {
        held = Math.min(BAIT_MAX, held + n);
        save();
      },
      get held() {
        return held;
      },
      get spot() {
        return spot;
      },
      /** make the bear due now */
      hurry: () => {
        if (spot) spot.due = 0;
      },
    });
  },
});
