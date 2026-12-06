// (wheelkeys) Node unit checks for src/ui/wheelKeys.ts: slot → key labels, key → slot, the grouping of big wheels.
//   node tests/wheelkeys-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { slotKey, keyIndex, keysHint, namedKeys, layoutWheel, stepDir, stepSlot, confirmsHighlight, FLAT_MAX, RING_MAX } from "../src/ui/wheelKeys.ts";

/** letters for keys past the tenth (any list that hands slotKey / keyIndex its own) */
const LETTERS = "ABCDFG";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// labels: 1–9, 0, then letters (or nothing)
ok([...Array(10)].map((_, i) => slotKey(i)).join("") === "1234567890", "first ten keys are 1–9 then 0");
ok(slotKey(10) === "" && slotKey(-1) === "", "no letters given: no key past ten");
ok(slotKey(10, LETTERS) === LETTERS[0], "past ten: a letter");

// every label maps back to its slot with one key
for (const n of [3, 9, 10, 15]) {
  let all = true;
  for (let i = 0; i < n; i++) {
    const k = slotKey(i, LETTERS);
    const code = /\d/.test(k) ? `Digit${k}` : `Key${k}`;
    if (keyIndex(code, LETTERS) !== i || keyIndex(code.replace("Digit", "Numpad"), LETTERS) !== i) all = false;
  }
  ok(all, `${n} entries: each label's key selects it (digits and numpad)`);
}
ok(keyIndex("KeyQ") === -1 && keyIndex("Space") === -1, "no letters given: letters do nothing");
ok(keysHint(4) === "1–4" && keysHint(10) === "1–9 · 0" && keysHint(1) === "1", "hints");

// phone tiles: 11th gets a letter from its name, never a reserved one, never twice
const names = [
  "Ruber",
  "WhatsSnow",
  "Frostagram",
  "Moogle Maps",
  "Profile",
  "SkiBuddy",
  "Safaris",
  "Bufo Album",
  "Achievements",
  "Kunniataulu",
  "Visit Sirkka",
  "Oops",
];
const keys = namedKeys(names, "OEWSAD");
ok(keys.slice(0, 10).join("") === "1234567890" && keys[10] === "V", `phone: 11th tile = V (${keys[10]})`);
ok(keys[11] && !"OEWSADV".includes(keys[11]), `phone: 12th tile avoids reserved / taken letters (${keys[11]})`);

// grouping
const G = [
  { id: "food", label: "Food", icon: "" },
  { id: "weapon", label: "Weapons", icon: "" },
  { id: "hands", label: "Hands", icon: "" },
  { id: "skis", label: "Skis", icon: "" },
];
const REST = { id: "pockets", label: "Pockets", icon: "" };
const fixed = ["food", "food", "weapon", "hands", "hands", "skis", "skis", "skis", "skis"].map((group) => ({ group }));
ok(layoutWheel(fixed, G, REST) === null, "9 entries: flat");
ok(layoutWheel([...fixed, {}], G, REST) === null, `${FLAT_MAX} entries: flat (0 = the 10th)`);
const eleven = layoutWheel([...fixed, {}, { group: "nope" }], G, REST);
ok(eleven && eleven.length === 5, "11 entries: 5 top nodes");
ok(eleven[1].kind === "item" && eleven[1].item === 2, "a group of one collapses to its entry (weapon)");
ok(eleven[4].kind === "group" && eleven[4].items.join() === "9,10", "ungrouped / unknown → the rest group");
ok(
  eleven.every((n) => n.kind === "item" || n.items.length <= RING_MAX),
  "no ring over RING_MAX",
);
const covered = eleven
  .flatMap((n) => (n.kind === "item" ? [n.item] : n.items))
  .sort((a, b) => a - b)
  .join();
ok(covered === [...Array(11).keys()].join(), "every entry reachable exactly once");
const many = layoutWheel(
  [...Array(20)].map(() => ({})),
  [],
  REST,
);
ok(
  many.length === 3 && many.every((n) => n.kind === "group" && n.items.length <= RING_MAX) && many[0].label === "Pockets 1/3",
  "20 in one group: split into rings of ≤ 9",
);
const noEmpty = layoutWheel(
  [...Array(11)].map(() => ({ group: "skis" })),
  G,
  REST,
);
ok(noEmpty.length === 2 && noEmpty.every((n) => n.kind === "group"), "empty groups hidden (11 skis → 2 rings)");

// arrows / WASD: one slot per press round the ring, so every slot is reachable
ok(
  ["ArrowRight", "ArrowDown", "KeyD", "KeyS"].every((c) => stepDir(c) === 1) &&
    ["ArrowLeft", "ArrowUp", "KeyA", "KeyW"].every((c) => stepDir(c) === -1) &&
    stepDir("Enter") === 0 &&
    stepDir("Digit1") === 0,
  "right / down step clockwise, left / up back, other keys are not steps",
);
ok(stepSlot([], -1, 1) === -1 && stepSlot([true, true], -1, 1) === -1 && stepSlot([true, true], 0, -1) === -1, "nothing selectable: no highlight");
ok(stepSlot([false, false, false], -1, 1) === 0 && stepSlot([false, false, false], -1, -1) === 2, "from nothing: the top slot, or the last one going back");
ok(stepSlot([false, false, false], 2, 1) === 0 && stepSlot([false, false, false], 0, -1) === 2, "wraps both ways");
ok(stepSlot([false, true, true, false], 0, 1) === 3 && stepSlot([false, true, true, false], 3, -1) === 0, "disabled slots are skipped");
ok(stepSlot([true, false], -1, 1) === 1, "from nothing past a disabled top slot");
ok(stepSlot([false, false, false], 7, 1) === 0, "a stale highlight past the end starts again");

/** slots reached by pressing d from `from` until the walk comes round again */
const walk = (off, from, d) => {
  const seen = new Set();
  let i = from;
  for (let k = 0; k < off.length + 1; k++) {
    i = stepSlot(off, i, d);
    if (i < 0) break;
    seen.add(i);
  }
  return seen;
};
// 1..16 slots, every disabled pattern of the first slots and a scattered one: every enabled slot is reached from
// every start (nothing highlighted, or each enabled slot) in both directions, and a disabled one never is
let allReach = true;
for (let n = 1; n <= 16; n++) {
  const patterns = [[...Array(n)].map(() => false), [...Array(n)].map((_, i) => i % 3 === 1), [...Array(n)].map((_, i) => i < n - 1)];
  for (const off of patterns) {
    const want = off.flatMap((o, i) => (o ? [] : [i]));
    for (const from of [-1, ...want])
      for (const d of [1, -1]) {
        const seen = walk(off, from, d);
        if (seen.size !== want.length || want.some((i) => !seen.has(i))) allReach = false;
      }
  }
}
ok(allReach, "1–16 slots, with and without disabled ones: every enabled slot reachable from every other, both ways");

// a grouped wheel (more than ten): step the top ring to a group, Enter opens it, step its ring to the entry
const big = [...Array(23)].map((_, i) => ({ group: ["food", "weapon", "skis", "pockets", undefined][i % 5] }));
const nodes = layoutWheel(big, G, REST);
const offTop = nodes.map(() => false);
const topSeen = walk(offTop, -1, 1);
const reached = new Set();
for (const ni of topSeen) {
  const n = nodes[ni];
  if (n.kind === "item") reached.add(n.item);
  else
    for (const j of walk(
      n.items.map(() => false),
      -1,
      1,
    ))
      reached.add(n.items[j]);
}
ok(topSeen.size === nodes.length && reached.size === big.length, `23 entries in ${nodes.length} groups: every entry reached with arrows + Enter`);

// Enter / E: E chooses only a highlight made with the keys (a locked mouse highlights at the slightest movement)
const hl = (highlighted, keyHighlighted) => ({ highlighted, keyHighlighted });
ok(confirmsHighlight("Enter", hl(true, false)) && confirmsHighlight("NumpadEnter", hl(true, true)), "Enter chooses any highlight");
ok(!confirmsHighlight("Enter", hl(false, false)), "Enter with nothing highlighted chooses nothing");
ok(!confirmsHighlight("KeyE", hl(true, false)), "E leaves a mouse-made highlight alone");
ok(confirmsHighlight("KeyE", hl(true, true)), "E chooses a highlight made with the arrows");
ok(!confirmsHighlight("KeyE", hl(false, false)) && !confirmsHighlight("Space", hl(true, true)), "E with nothing highlighted, or another key: nothing");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
