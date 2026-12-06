// Node unit checks for the choice wheel's decisions (src/ui/choiceLayout.ts): short labels, the grouped layout of
// long lists (every slot one key away), what each key does, stepping the highlight.
//   node tests/choicewheel-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [`export * from "./src/ui/choiceLayout.ts";`, `export { FLAT_MAX, RING_MAX, slotKey } from "./src/ui/wheelKeys.ts";`].join("\n"),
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

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
