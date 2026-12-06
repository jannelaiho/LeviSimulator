// Node unit checks for the choice wheel's decisions (src/ui/choiceLayout.ts): short labels, the grouped layout of
// long lists (every slot one key away), what each key does, stepping the highlight.
//   node tests/choicewheel-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/ui/choiceLayout.ts";`,
      `export { FLAT_MAX, RING_MAX, slotKey } from "./src/ui/wheelKeys.ts";`,
      `export * from "./src/ui/counterChoices.ts";`,
      `export { joinAt, backAt, nextAt } from "./src/ui/toastQueue.ts";`,
      `export { ITEMS, venueMenu, styleMenu } from "./src/sim/items.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { shortLabel, layoutChoices, choiceKey, stepSlot, LABEL_MAX, FLAT_MAX, RING_MAX, slotKey } = M;
const { joinAt, backAt, nextAt } = M;
const { counterChoices, leavesCounter, COUNTER_GROUPS, COUNTER_REST, ITEMS, venueMenu, styleMenu } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// ---------------------------------------------------------------- short labels
ok(shortLabel("Bye!") === "Bye!", "a short label stays as it is");
ok(shortLabel("Salmari shot (salty liquorice vodka)") === "Salmari shot", "an aside in brackets goes");
ok(shortLabel("Sautéed reindeer, mash & lingonberries") === "Sautéed reindeer", "a list after a comma goes");
ok(shortLabel("Erä-Pöllö: day hunting permit (today)") === "Day hunting permit", "a seller before a colon goes");
ok(shortLabel("📜 Black diamond, white knuckles") === "Black diamond", "emoji go");
const long = shortLabel("Antidisestablishmentarianism of the reindeer herding cooperative board");
ok(long.length <= LABEL_MAX && long.endsWith("…"), `nothing to cut at: cut at a word with … ("${long}")`);
for (const l of ["Pohjantähti Lights (10)", "Kossu-vissy (shot + mineral water)", "Bottle service: Kuohari magnum with sparklers (VIP)"])
  ok(shortLabel(l).length <= LABEL_MAX, `"${l}" → "${shortLabel(l)}" fits`);

// ---------------------------------------------------------------- grouped layout
const G = [
  { id: "beer", label: "Beer & cider" },
  { id: "shot", label: "Shots" },
  { id: "party", label: "Party" },
];
const REST = { id: "other", label: "Other" };
const list = (spec) => spec.flatMap(([g, n]) => Array.from({ length: n }, () => ({ group: g })));
ok(
  layoutChoices(
    list([
      ["beer", 4],
      ["shot", 6],
    ]),
    G,
    REST,
  ) === null,
  `${FLAT_MAX} or fewer entries: one flat ring`,
);
const bar = layoutChoices(
  list([
    ["beer", 3],
    ["shot", 5],
    ["party", 4],
    ["water", 1],
  ]),
  G,
  REST,
);
ok(
  !!bar && bar.length === 4 && bar[0].kind === "group" && bar[0].label === "Beer & cider" && bar[3].kind === "item",
  "groups in the order given, a lone entry on the top ring",
);
// a list with many lone entries: the top ring is capped so 1–9 and 0 reach every slot
const crowd = list([["beer", 2], ["shot", 2], ["party", 2], ...Array.from({ length: 9 }, (_, i) => [`x${i}`, 1])]);
const capped = layoutChoices(crowd, [...G, ...Array.from({ length: 9 }, (_, i) => ({ id: `x${i}`, label: `X${i}` }))], REST);
ok(!!capped && capped.length <= FLAT_MAX, `lone entries crowding the top ring move into "Other" (${capped?.length} on the ring)`);
const every = new Set();
for (const n of capped ?? []) {
  if (n.kind === "item") every.add(n.item);
  else {
    for (const i of n.items) every.add(i);
    if (n.items.length > RING_MAX) ok(false, `group ${n.label} has more than ${RING_MAX}`);
  }
}
ok(every.size === crowd.length, "every entry is still on the wheel exactly once");
ok(
  (capped ?? []).every((_, i) => slotKey(i) !== ""),
  "every top-ring slot has a key",
);

// ---------------------------------------------------------------- counters
const known = new Set(COUNTER_GROUPS.map((g) => g.id));
ok(
  Object.entries(ITEMS).every(([, d]) => known.has(d.cat)),
  "every item has a category that is one of the counter groups",
);
const longLabels = Object.entries(ITEMS).filter(
  ([id]) => counterChoices([{ kind: "item", id, label: ITEMS[id].name }], 1e9, () => 1)[0].label.length > LABEL_MAX,
);
ok(!longLabels.length, `every item's wheel label fits (${longLabels.map(([id]) => id).join(", ") || "all"})`);
// the rows other systems add at a counter (src/player/crime.ts, guns.ts, hunting.ts, shotski.ts, src/cards)
const act = (id, label, more = {}) => ({ kind: "action", id, label, ...more });
const guns = (group, seller) =>
  ["pistol", "rifle", "shotgun", "flaregun"].map((g) => act(`crime:gun:buy:${g}`, `${seller}: ${g} + 10 rounds`, { short: g, group, price: 100 }));
const extras = {
  bar: [
    act("crime:shift", "Work a bartending shift (€15 + tips)", { short: "Bartending shift" }),
    act("shotski", "Shot ski", { short: "Shot ski", price: 30 }),
    ...guns("local", "A local").slice(0, 3),
  ],
  shop: [
    act("crime:pantti", "Return 3 empties", { short: "Return empties" }),
    act("crime:till", "Hold up the till with a knife", { short: "Hold up the till" }),
    ...guns("shelf", "Hunting shelf"),
    act("cards:buy", "Bufo card pack (3 cards)", { short: "Bufo card pack", price: 5 }),
  ],
  rental: [
    act("hunt:licence", "Hunting card + permit", { short: "Hunting card + permit", price: 60 }),
    act("hunt:pelt", "Sell pelts", { short: "Sell fox pelts" }),
    ...guns("hunt", "Erä-Pöllö"),
  ],
  restaurant: [act("hunt:sell", "Sell your game meat", { short: "Sell game meat" })],
};
const barLike = new Set(["bar", "club", "apres", "pub", "karaoke", "arena", "club:disco", "club:techno", "club:lodge", "club:other"]);
const counters = [
  ...["bar", "club", "restaurant", "cafe", "hotel", "shop", "rental", "sauna", "booth"].map((k) => [`kind ${k}`, k, venueMenu(k, 16)]),
  ...[
    "apres",
    "bar",
    "pub",
    "karaoke",
    "club",
    "arena",
    "lappish",
    "restaurant",
    "seafood",
    "asian",
    "fastfood",
    "cafe",
    "kiosk",
    "hotel",
    "shop",
    "sauna",
    "club:disco",
    "club:techno",
    "club:lodge",
    "club:other",
  ].map((st) => [`style ${st}`, st, styleMenu(st, 16)]),
];
let worst = 0;
for (const [name, kind, rows] of counters) {
  const more = barLike.has(kind)
    ? extras.bar
    : kind === "shop"
      ? extras.shop
      : kind === "rental" || kind === "booth"
        ? extras.rental
        : /restaurant|lappish|seafood/.test(kind)
          ? extras.restaurant
          : [];
  const ch = counterChoices([...more, ...rows], 50, (id) => ITEMS[id].price);
  const nodes = layoutChoices(ch, COUNTER_GROUPS, COUNTER_REST);
  const top = nodes ? nodes.length : ch.length;
  worst = Math.max(worst, top);
  const split = (nodes ?? []).some((n) => n.kind === "group" && n.id.includes("#"));
  const big = (nodes ?? []).some((n) => n.kind === "group" && n.items.length > RING_MAX);
  const lbl = ch.filter((c) => c.label.length > LABEL_MAX).map((c) => c.label);
  ok(
    top <= FLAT_MAX && !split && !big && !lbl.length,
    `${name}: ${ch.length} rows → ${nodes ? `${top} on the ring (${nodes.map((n) => (n.kind === "group" ? `${n.label} ${n.items.length}` : ch[n.item].label)).join(", ")})` : "flat"}${lbl.length ? ` long: ${lbl}` : ""}`,
  );
}
const one = counterChoices([{ kind: "item", id: "beer", label: "Beer (big one) (happy hour!)", price: 6 }], 5, () => 6)[0];
ok(
  one.label === "Beer" && one.sub === "€6 · happy hour" && one.disabled && one.group === "beer",
  "a row: short label, the till's price, happy hour, greyed out when short of money",
);
ok(counterChoices([act("kippis", "Round", { price: 40 })], 40, () => 0)[0].disabled === false, "exactly enough money: not greyed out");
ok(
  leavesCounter(act("dance", "Dance")) && !leavesCounter({ kind: "item", id: "beer", label: "" }) && !leavesCounter(act("crime:pantti", "")),
  "buying keeps the counter open; starting something leaves it",
);

// ---------------------------------------------------------------- keys
const st = (o = {}) => ({ highlighted: false, keyHighlighted: false, canBack: false, slots: 6, ...o });
ok(choiceKey("Digit3", st()).a === "pick" && choiceKey("Digit3", st()).i === 2, "3 picks the third slot");
ok(choiceKey("Digit0", st({ slots: 10 })).i === 9 && choiceKey("Digit0", st()).a === "none", "0 is the tenth, only if there is one");
ok(choiceKey("Numpad1", st()).i === 0, "numpad digits too");
ok(choiceKey("KeyS", st()).d === 1 && choiceKey("ArrowRight", st()).d === 1 && choiceKey("KeyW", st()).d === -1, "W/S and arrows step");
ok(choiceKey("KeyE", st()).a === "leave", "E with nothing highlighted leaves");
ok(choiceKey("KeyE", st({ highlighted: true })).a === "leave", "E with only a mouse highlight leaves (no accidental purchase)");
ok(choiceKey("KeyE", st({ highlighted: true, keyHighlighted: true })).a === "commit", "E chooses a highlight made with the keys");
ok(choiceKey("Enter", st({ highlighted: true })).a === "commit" && choiceKey("Enter", st()).a === "none", "Enter chooses any highlight");
ok(choiceKey("Escape", st()).a === "leave" && choiceKey("Escape", st({ canBack: true })).a === "back", "Esc goes back, then leaves");
ok(choiceKey("Backspace", st()).a === "none" && choiceKey("Backspace", st({ canBack: true })).a === "back", "Backspace only goes back");
ok(choiceKey("KeyX", st()).a === "none" && choiceKey("Space", st()).a === "none", "other keys do nothing");

// ---------------------------------------------------------------- stepping
ok(stepSlot([false, false, false], -1, 1) === 0 && stepSlot([false, false, false], -1, -1) === 2, "first step: the top slot, or the last");
ok(stepSlot([false, true, false], 0, 1) === 2, "steps over a disabled slot");
ok(stepSlot([false, false, false], 2, 1) === 0, "wraps round");
ok(stepSlot([true, true], -1, 1) === -1, "nothing enabled: nothing");

// ---------------------------------------------------------------- the toast line while a wheel is open
{
  const q = [];
  const join = (t) => q.splice(joinAt(q, t), 0, t);
  join({ id: "tip2", after: true });
  join({ id: "served" }); // an ordinary line goes ahead of the waiting tip
  ok(q.map((t) => t.id).join() === "served,tip2", "an ordinary line joins ahead of a waiting tip");
  // a tip on screen when a wheel opens goes back ahead of the other tips, behind the ordinary line
  q.splice(backAt(q), 0, { id: "tip1", after: true });
  ok(q.map((t) => t.id).join() === "served,tip1,tip2", `the tip on screen goes back behind the ordinary line (${q.map((t) => t.id)})`);
  ok(nextAt(q, true) === 0, "with the wheel open the ordinary line shows next");
  q.splice(0, 1);
  ok(nextAt(q, true) === -1, "with the wheel open the tips wait");
  join({ id: "tip3", after: true });
  join({ id: "next order" });
  ok(nextAt(q, true) === 0 && q[0].id === "next order", "a later ordinary line still passes the held tips");
  q.splice(0, 1);
  ok(nextAt(q, false) === 0 && q.map((t) => t.id).join() === "tip1,tip2,tip3", "once it closes the tips show in their order");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
