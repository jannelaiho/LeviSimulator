// (wheelkeys) Node unit checks for src/ui/wheelKeys.ts: slot → key labels, key → slot, the grouping of big wheels.
//   node tests/wheelkeys-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { slotKey, keyIndex, keysHint, namedKeys, layoutWheel, FLAT_MAX, RING_MAX, MENU_LETTERS } from "../src/ui/wheelKeys.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// labels: 1–9, 0, then letters (or nothing)
ok([...Array(10)].map((_, i) => slotKey(i)).join("") === "1234567890", "first ten keys are 1–9 then 0");
ok(slotKey(10) === "" && slotKey(-1) === "", "no letters given: no key past ten");
ok(slotKey(10, MENU_LETTERS) === MENU_LETTERS[0], "past ten: a letter");
ok(!/[EWSHMXZ]/.test(MENU_LETTERS), "menu letters skip E / W / S / H / M / X / Z");

// every label maps back to its slot with one key
for (const n of [3, 9, 10, 15]) {
  let all = true;
  for (let i = 0; i < n; i++) {
    const k = slotKey(i, MENU_LETTERS);
    const code = /\d/.test(k) ? `Digit${k}` : `Key${k}`;
    if (keyIndex(code, MENU_LETTERS) !== i || keyIndex(code.replace("Digit", "Numpad"), MENU_LETTERS) !== i) all = false;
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

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
