// The screens a player acts in, for look-menus.mjs: each is reached as a player would, then left so the next starts clean.
import { play, until } from "./lib.mjs";

const run = (page, fn, arg) => page.evaluate(fn, arg);
const need = async (page, fn, what, arg = null, ms = 15000) => {
  if (!(await until(page, fn, arg, ms))) throw new Error(what);
};
const teleport = async (page, to) => {
  await run(page, (at) => window.__levi.commands.push({ type: "teleport", ...at }), to);
  await page.waitForTimeout(1500);
};
const room = async (page, venue, point) => {
  const entered = await run(page, ([v, p]) => window.__levi.setup.interior(v, p), [venue, point]);
  if (entered !== true) throw new Error(entered);
  await need(page, () => !window.__levi.interiors.busy, "the room is still loading");
};
const leaveRoom = async (page) => {
  await run(page, () => window.__levi.commands.push({ type: "leave" }));
  await need(page, () => !window.__levi.state.interior, "still indoors");
};

/** `home` is where the other states expect to find the player. */
export function screenStates({ phone, home, press }) {
  const act = (page) => (phone ? page.locator(".tc .tc-e").tap({ timeout: 10000 }) : press(page, "KeyE"));
  const goHome = async (page) => {
    await run(page, () => void (window.__levi.state.stats.money = Math.max(window.__levi.state.stats.money, 200)));
    await teleport(page, home);
  };
  // a minigame that never started must not get Escape, which would pause the game and spoil the states after it
  const quit = async (page) => {
    if (await run(page, () => !!document.querySelector(".mg.show, .bg-hud.show"))) await press(page, "Escape");
  };
  const state = (name, is, open, close, settle = 800) => ({
    name: `screen-${name}`,
    world: true,
    settle,
    is: (page) => run(page, is),
    open,
    close: async (page) => {
      await close?.(page);
      await goHome(page);
    },
  });
  return [
    state(
      "skis",
      () => window.__levi.state.player.mode === "ski",
      async (page) => {
        const piste = await run(page, () => window.__levi.world.features.pistes[0].id);
        await play.startRun(page, piste);
      },
      (page) => play.wearSkis(page, false),
    ),
    state(
      "lift",
      () => window.__levi.state.player.mode === "lift",
      async (page) => {
        await run(page, () => void (window.__levi.state.stats.money = 500));
        const lift = await run(page, () => window.__levi.world.features.lifts[0].id);
        await play.rideLift(page, lift, { cond: "true" });
      },
      null,
      10000,
    ),
    state(
      "gun",
      () => !!document.querySelector(".gun-ammo")?.checkVisibility(),
      async (page) => {
        await run(page, () => {
          window.__levi.state.stats.hasSkis = false; // carried skis hide the rifle
          window.__levi.setup.gun("rifle");
        });
        await page.waitForTimeout(800);
        if (phone) await page.locator(".tc .b.gun.aim").tap({ timeout: 10000 });
        else await page.keyboard.down("KeyG");
      },
      async (page) => {
        if (phone) await page.locator(".tc .b.gun.aim").tap({ timeout: 10000 });
        else await page.keyboard.up("KeyG");
        await run(page, () => window.__levi.setup.gun("rifle", false));
      },
      2000,
    ),
    state(
      "reindeer",
      () => /get off/i.test(document.body.innerText),
      async (page) => {
        const paddock = await run(page, () => window.__levi.tours.sites.reindeer.paddock);
        await teleport(page, paddock);
        // the herd wanders and is made only once somebody is near
        await need(page, () => window.__levi.tours.herd.length > 0, "no herd at the paddock");
        // a deer may step away or refuse, so go to one again until somebody is on its back
        for (let i = 0; i < 4 && !(await run(page, () => /get off/i.test(document.body.innerText))); i++) {
          const beside = await run(page, () => {
            const { x, z } = window.__levi.tours.herd[0];
            return { x, z: z + 1.5, yaw: 0 };
          });
          await run(page, (to) => window.__levi.commands.push({ type: "teleport", ...to }), beside);
          await need(page, () => document.querySelector(".hud-prompt")?.textContent.includes("Ride "), "no reindeer to ride at the paddock");
          await act(page);
          await page.waitForTimeout(1000);
        }
      },
      act,
      2500,
    ),
    state(
      "molkky",
      () => !!document.querySelector(".mg.show, .bg-hud.show"),
      async (page) => {
        await need(page, () => !!window.__levi.minigames.molkky?.site, "no mölkky pitch");
        const { x, z, dx, dz } = await run(page, () => window.__levi.minigames.molkky.site);
        await teleport(page, { x, z, yaw: Math.atan2(-dx, -dz) });
        await act(page);
      },
      quit,
      1500,
    ),
    state(
      "darts",
      () => !!document.querySelector(".mg.show, .bg-hud.show"),
      async (page) => {
        const found = await run(page, () => {
          for (const v of window.__levi.world.features.venues) {
            const oche = window.__levi.interiors.layout(v.id)?.props.find((p) => p.t === "oche");
            if (oche) return { venue: v.id, x: oche.x, z: oche.z };
          }
          return null;
        });
        if (!found) throw new Error("no dartboard in any venue");
        await room(page, found.venue, "");
        await run(page, (at) => window.__levi.commands.push({ type: "interiorWarp", x: at.x, z: at.z, yaw: 0 }), found);
        await page.waitForTimeout(800);
        await act(page);
      },
      async (page) => {
        await quit(page);
        await page.waitForTimeout(500);
        await leaveRoom(page);
      },
      1500,
    ),
    state(
      "karaoke",
      () => window.__levi.events.karaoke.active,
      async (page) => {
        const venue = await run(page, () => window.__levi.events.P.karaoke.id);
        await room(page, venue, "stage");
        await run(page, () => {
          const { events, state } = window.__levi;
          events.karaoke.start(events.songFor(state, { start: 1000, seed: 7, data: {} }), 7, () => {});
        });
      },
      async (page) => {
        await run(page, () => window.__levi.events.karaoke.hide());
        await leaveRoom(page);
      },
      5000,
    ),
    state(
      "race",
      () => window.__levi.race.busy(),
      async (page) => {
        const start = await run(page, () => {
          const [[x, z], [tx, tz]] = window.__levi.race.courses.find((c) => c.kind === "ski").pts;
          window.__levi.state.stats.hasSkis = true;
          return { x, z, yaw: Math.atan2(-(tx - x), -(tz - z)) };
        });
        await teleport(page, start);
        await play.wearSkis(page);
        await need(page, () => !!window.__levi.race.label(), "no race on offer at the start");
        await run(page, () => window.__levi.race.act());
      },
      async (page) => {
        await run(page, () => window.__levi.race.act());
        await page.waitForTimeout(500);
        await play.wearSkis(page, false);
      },
      2000,
    ),
    // last: a punch brings the police
    state(
      "fight",
      () => performance.now() / 1000 - window.__leviBrawl.fightAt < 4,
      async (page) => {
        const target = await run(page, () => {
          const { x, z } = window.__levi.state.player;
          const near = window.__levi.npcs.hittables([]).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
          return near && { x: near.x, z: near.z };
        });
        if (!target) throw new Error("nobody to fight");
        await teleport(page, { x: target.x, z: target.z + 1.1, yaw: 0 });
        for (let i = 0; i < 2; i++) {
          await run(
            page,
            (at) => {
              const p = window.__levi.state.player;
              const body = window.__levi.npcs.hittables([]).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0] ?? at;
              p.yaw = window.__levi.rig.yaw = Math.atan2(-(body.x - p.x), -(body.z - p.z));
              window.__leviBrawl.press("punch");
            },
            target,
          );
          await page.waitForTimeout(900);
        }
      },
    ),
  ];
}
