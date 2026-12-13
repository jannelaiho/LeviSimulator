import { hourOfDay, venueMenu, type ActionId, type ItemId } from "../sim";
import type { MenuEntry } from "../sim/items";
import { COUNTER_GROUPS, COUNTER_REST, counterChoices, leavesCounter, type CounterChoice } from "../ui/counterChoices";
import { pickCounterExtra, withCounterExtras } from "../ui/counterExtras";
import { priceOf } from "../sim/party";
import { skiHireMenu } from "../sim/skiHire";
import type { Game } from "./game";

export const overlayOpen = (g: Game): boolean =>
  g.choice.isOpen || g.map.isOpen || g.help.isOpen || !!g.host.maybe("phone")?.isOpen || !!g.host.maybe("things")?.boardOpen;

/** A menu, the map or the help screen is up (not the phone). */
export const menuOpen = (g: Game): boolean => g.choice.isOpen || g.map.isOpen || g.help.isOpen;

const pickEntry = (g: Game, e: MenuEntry): void => {
  if (pickCounterExtra(e)) return;
  if (g.host.get("crime").onPick(e)) return;
  if (e.kind === "item") g.commands.push({ type: "buy", item: e.id as ItemId });
  else g.commands.push({ type: "act", action: e.id as ActionId });
  g.host.get("interiors").onPick(e);
};

export const openCounter = (
  g: Game,
  title: string,
  idle: string,
  line: string | undefined,
  rows: () => MenuEntry[],
  o: { keep?: () => boolean; onLeave?: () => void; leaves?: boolean } = {},
): void => {
  const build = () => counterChoices(rows(), g.run.state.stats.money, (id) => priceOf(g.run.state, id, g.simWorld));
  g.choice.open<CounterChoice>({
    title,
    idle,
    line,
    choices: build(),
    groups: COUNTER_GROUPS,
    rest: COUNTER_REST,
    stay: true,
    wallet: true,
    rebuild: build,
    keep: o.keep,
    leaves: (c) => o.leaves !== false && leavesCounter(c.entry),
    onPick: (c) => pickEntry(g, c.entry),
    onLeave: o.onLeave,
  });
};

export const counterRows = (g: Game, sub: string, rows: MenuEntry[]): MenuEntry[] => withCounterExtras(sub, g.host.get("crime").extendMenu(sub, rows));

export const openBooth = (g: Game, liftName: string): void => {
  const at = { x: g.run.state.player.x, z: g.run.state.player.z };
  openCounter(
    g,
    `Ticket booth · ${liftName}`,
    "Lift tickets & rental",
    '"Day pass? Rental? Both? Cash is fine, card is finer."',
    () => [...skiHireMenu(g.run.state).filter((m) => m.kind === "action"), ...venueMenu("booth")],
    { keep: () => Math.hypot(g.run.state.player.x - at.x, g.run.state.player.z - at.z) < 6 },
  );
};

export const toggleMap = (g: Game, on: boolean): void => {
  const { state } = g.run;
  g.keys.cancel(state);
  g.host.get("events").showScheduleIn(on ? g.map.schedule : null);
  if (on) {
    g.map.open(state.player.x, state.player.z, state.player.yaw);
    g.controls.unlock();
    g.controls.enabled = false;
  } else {
    g.map.close();
    g.controls.enabled = true;
    g.controls.lock();
  }
};

/** The counter menu of the venue the player is standing in (outdoor shops), opened by the frame. */
export const openVenueCounter = (g: Game, venueId: string): void => {
  const v = g.f.venues.find((q) => q.id === venueId);
  if (!v) return;
  const rows = () =>
    counterRows(
      g,
      v.kind,
      venueMenu(v.kind, hourOfDay(g.run.state)).map((e) =>
        g.run.state.clockShared && e.kind === "action" && e.id === "sleep"
          ? { ...e, label: "Power nap (online: the world never sleeps)", short: "Power nap" }
          : e,
      ),
    );
  openCounter(g, v.name, v.kind.charAt(0).toUpperCase() + v.kind.slice(1), undefined, rows, {
    keep: () => g.run.state.player.mode === "inside" && !g.run.state.interior,
    onLeave: () => {
      if (g.run.state.player.mode === "inside" && !g.run.state.interior) g.commands.push({ type: "leave" });
    },
    leaves: false,
  });
};
