import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/ui/wheelArc.ts";\nexport * from "./src/ui/tabWheelLayout.ts";\nexport { stepDir, keysHint } from "./src/ui/wheelKeys.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const {
  arcEdges,
  slotAtEdges,
  GEAR_FAMILIES,
  stackGear,
  cycleAt,
  extraMember,
  fixedMember,
  tabKey,
  openTab,
  tabFor,
  isSwipe,
  tapKeepsOpen,
  movedOffTap,
  swallowsDrag,
  EXTRA_KEYS,
  hintWithExtraKeys,
  keysHint,
  extraKey,
  stepDir,
} = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const circle = arcEdges(8, 100, 100);
ok(
  circle.every((e, k) => Math.abs(e - ((k - 0.5) / 8) * Math.PI * 2) < 0.01),
  "circle: the edges are equal angles, slot 0 centred at the top",
);
const rx = 230,
  ry = 115,
  n = 21;
const edges = arcEdges(n, rx, ry);
const len = (a, b) => {
  let s = 0;
  for (let k = 0; k < 200; k++) {
    const t = a + ((b - a) * (k + 0.5)) / 200;
    s += Math.hypot(rx * Math.cos(t), ry * Math.sin(t)) * ((b - a) / 200);
  }
  return s;
};
const lens = [];
for (let k = 0; k < n; k++) lens.push(len(edges[k], edges[k + 1]));
ok(
  Math.max(...lens) / Math.min(...lens) < 1.02,
  `wide ellipse: slots within 2% of each other (${Math.round(Math.min(...lens))}–${Math.round(Math.max(...lens))} px)`,
);
ok(Math.abs(edges[n] - edges[0] - Math.PI * 2) < 1e-6, "the last edge is the first plus a full turn");
let back = true;
for (let k = 0; k < n; k++) {
  const mid = (edges[k] + edges[k + 1]) / 2;
  if (slotAtEdges(edges, mid) !== k || slotAtEdges(edges, mid + Math.PI * 2) !== k || slotAtEdges(edges, mid - Math.PI * 2) !== k) back = false;
}
ok(back, "the middle of each slot (any turn) maps back to that slot");
ok(slotAtEdges(edges, 0) === 0, "straight up is slot 0");

const fx = (i, disabled = false) => ({ ...fixedMember(i), disabled });
const ex = (label, group, disabled = false) => ({ ...extraMember(label, group), rank: 1, disabled });
const fullMembers = [
  fx(0),
  fx(1),
  fx(3),
  fx(4),
  fx(5),
  fx(6, true),
  fx(7),
  fx(8),
  ex("Thermos", "food"),
  ex("Light a firecracker"),
  ex("Stolen skis in the snow", "skis"),
  { fam: "weapon", key: "gun:rifle", rank: 0 },
  { fam: "weapon", key: "gun:flaregun", rank: 0 },
];
const st = stackGear(fullMembers, new Map());
ok(
  st.length === 7 && st.map((x) => x.fam).join() === GEAR_FAMILIES.slice(0, 7).join(),
  `full: seven stacks, no pockets stack (${st.map((x) => x.fam).join(" ")})`,
);
ok(st.length <= 10, "full: the Gear tab fits keys 1–9, 0 (never a ring of groups)");
const fam = (f) => st.find((x) => x.fam === f);
ok(fam("drink").members.length === 2, "drink + thermos share a slot");
ok(fam("weapon").members.length === 3, "two guns and the firecracker share a slot");
ok(
  fam("skis").members.length === 3 && !fam("skis").members.some((m) => fullMembers[m].key === "f6"),
  "skis: on, away and the stolen pair; the greyed 'in the snow' is left out",
);
ok(fullMembers[fam("skis").members[0]].key === "f7", "skis: 'on / off' first");
ok(extraMember("Headlamp on").key === extraMember("Headlamp off").key, "a relabelled pocket thing keeps its key");
ok(extraMember("Light a rocket").fam === "weapon" && extraMember("Light a rocket").key === "rocket", "rockets stack with firecrackers in Weapons");
const ownedRocket = { ...extraMember("Light a rocket"), rank: 1, disabled: true, showWhenDisabled: true };
const withOwnedRocket = stackGear([fx(2), ownedRocket], new Map());
ok(withOwnedRocket[2].members.length === 2, "owned unavailable stock stays reachable beside a usable member of its stack");
const bare = stackGear([fx(0, true), fx(1, true), fx(2, true), fx(3, true), fx(4), fx(5), fx(6, true), fx(7, true), fx(8, true)], new Map());
ok(bare.length === 7 && bare[2].members.length === 1 && bare[2].members[0] === 2, "nothing usable: one greyed placeholder ('No weapon'), slot 3 stays slot 3");
const withPocket = stackGear([...fullMembers, ex("Binoculars")], new Map());
ok(withPocket.length === 8 && withPocket[7].fam === "pockets", "a pocket tool: the Pockets stack appears last (key 8)");
const remembered = stackGear(fullMembers, new Map([["weapon", "gun:flaregun"]]));
ok(fullMembers[remembered[2].members[remembered[2].at]].key === "gun:flaregun", "the thing chosen last is the one shown");
const gone = stackGear(fullMembers, new Map([["weapon", "gun:pistol"]]));
ok(gone[2].at === 0, "the thing chosen last is gone: the first is shown");
ok(cycleAt(fam("weapon"), 1) === 1 && cycleAt(fam("weapon"), -1) === 2 && cycleAt({ ...fam("weapon"), at: 2 }, 1) === 0, "cycling wraps both ways");

const slots = st.length;
const stacked = (i) => st[i].members.length > 1;
const opts = (sel, keyed = true) => ({ slots, sel, stacked, off: () => false, keyHighlighted: keyed });
let reachAll = true;
for (let i = 0; i < slots; i++) {
  const code = `Digit${i + 1}`;
  const a = tabKey(code, opts(-1));
  if (!stacked(i)) {
    if (a.a !== "pick" || a.i !== i) reachAll = false;
    continue;
  }
  if (a.a !== "highlight" || a.i !== i) reachAll = false;
  const seen = new Set([0]);
  let at = 0;
  for (let k = 0; k < st[i].members.length; k++) {
    const c = tabKey(code, opts(i));
    if (c.a !== "cycle") reachAll = false;
    at = cycleAt({ ...st[i], at }, c.d);
    seen.add(at);
  }
  if (seen.size !== st[i].members.length) reachAll = false;
  if (tabKey("KeyE", opts(i)).a !== "commit" || tabKey("Enter", opts(i)).a !== "commit") reachAll = false;
}
ok(reachAll, "every thing in every stack is reached by its digit (and the digit again), then E or Enter uses it");
ok(tabKey("ArrowDown", opts(2)).a === "cycle" && tabKey("KeyW", opts(2)).d === -1, "Down / W on a stack: next / previous thing in it");
ok(tabKey("ArrowDown", opts(3)).a === "step", "Down on a plain slot: a step, as on the two wheels");
ok(tabKey("ArrowRight", opts(2)).a === "step" && tabKey("KeyA", opts(2)).d === -1, "Right / A always step to the next slot");
ok(tabKey("KeyE", opts(2, false)).a === "none" && tabKey("Enter", opts(2, false)).a === "commit", "E only after keys, Enter on any highlight");
ok(tabKey("Digit9", opts(-1)).a === "none", "a digit past the last slot does nothing");
const flat = (n, off = () => false) => ({ slots: n, sel: -1, stacked: () => false, off, keyHighlighted: false });
const lettered = [...EXTRA_KEYS].map((c, j) => ({ code: `Key${c}`, i: 10 + j }));
ok(
  lettered.every(({ code, i }) => tabKey(code, flat(10 + EXTRA_KEYS.length)).i === i && extraKey(i) === code),
  "every slot past ten is picked by the letter it shows",
);
ok(extraKey(9) === "" && extraKey(10 + EXTRA_KEYS.length) === "", "the first ten slots and those past the letters show no letter");
ok(
  tabKey("KeyZ", flat(10)).a === "none" &&
    tabKey(
      "KeyX",
      flat(12, (i) => i === 11),
    ).a === "none",
  "a letter with no slot or a greyed one does nothing",
);
ok(
  lettered.every(
    ({ code }) => !stepDir(code) && code !== "KeyE" && code !== "KeyG" && !tabFor(code, { tab: "emotes", openKey: "Tab", held: true, repeat: false }),
  ),
  "no letter of a slot is a key the wheel already uses",
);
ok(new Set(EXTRA_KEYS).size === EXTRA_KEYS.length, "no letter twice");
ok(hintWithExtraKeys(`${keysHint(12)} · RMB / Q: tab`, ["Z", "X"]) === "1–9 · 0 Z X · RMB / Q: tab", "the hint names the letters after the digits");
ok(hintWithExtraKeys("1–9 · 0 · RMB / Q: tab", []) === "1–9 · 0 · RMB / Q: tab", "ten entries or fewer: the hint as it was");
ok(hintWithExtraKeys("△: tab · ✕: use", ["Z"]) === "△: tab · ✕: use", "a controller's hint names no letters");
ok(hintWithExtraKeys("1–9 · 0 · RMB / A: tab", ["$&", "W"]) === "1–9 · 0 $& W · RMB / A: tab", "a key name is put in as it is");
ok(tabKey("Digit3", { ...opts(-1), off: (i) => i === 2 }).a === "none", "a greyed slot's digit does nothing");

ok(openTab("KeyY", false, "gear") === "emotes" && openTab("KeyI", false, "emotes") === "gear", "Y opens Emotes, I opens Gear, whatever was used last");
ok(openTab("Tab", true, "emotes") === "gear", "Shift+Tab opens Gear");
ok(openTab("Tab", false, "emotes") === "emotes" && openTab("Tab", false, "gear") === "gear", "plain Tab opens the tab used last");
ok(openTab("KeyQ", false, "gear") === null, "Q does not open the wheel");
ok(openTab("Tab", false, null) === null && openTab("KeyY", false, null) === "emotes", "plain Tab leaves the tab to the wheel's memory; Y still names one");
const held = { tab: "gear", openKey: "KeyI", held: true, repeat: false };
ok(tabFor("KeyQ", held) === "emotes" && tabFor("KeyQ", { ...held, tab: "emotes" }) === "gear", "Q toggles the tab");
ok(tabFor("KeyY", held) === "emotes" && tabFor("KeyI", { ...held, tab: "emotes", openKey: "KeyY" }) === "gear", "Y shows Emotes, I shows Gear");
ok(tabFor("Tab", held) === "emotes", "Tab toggles");
ok(tabFor("KeyI", held) === null, "the opening key still held: nothing");
ok(tabFor("KeyI", { ...held, held: false }) === "emotes", "a second tap of the opening key toggles");
ok(tabFor("KeyI", { ...held, held: false, repeat: true }) === null && tabFor("KeyQ", { ...held, repeat: true }) === null, "auto-repeat changes nothing");
ok(tabFor("KeyE", held) === null && tabFor("Digit1", held) === null, "other keys leave the tab alone");
ok(isSwipe(40, 5) && isSwipe(-40, 10), "a sideways move is a swipe, either way");
ok(!isSwipe(12, 0) && !isSwipe(40, 35), "a short or slanting move is not");
ok(tapKeepsOpen({ mode: "walk", speed: 0 }) && tapKeepsOpen({ mode: "inside", speed: 0.2 }), "a tap leaves the wheel open standing still on foot");
ok(!tapKeepsOpen({ mode: "walk", speed: 1.4 }) && !tapKeepsOpen({ mode: "walk", speed: -1 }), "walking along, a tap closes it on release");
ok(
  ["ski", "lift", "drive", "crashed"].every((mode) => !tapKeepsOpen({ mode, speed: 0 })),
  "on skis, a lift, in a car or down, a tap closes it on release (the steering stays)",
);
const still = { mode: "walk", speed: 0 };
ok(!movedOffTap({ held: false, key: "KeyI", player: still }), "a tapped wheel stays open while the player stands still");
ok(
  movedOffTap({ held: false, key: "KeyI", player: { mode: "walk", speed: 3 } }) && movedOffTap({ held: false, key: "KeyY", player: { mode: "ski", speed: 0 } }),
  "it closes once the player moves after all (a reindeer, a conga, a slope) or is on skis",
);
ok(!movedOffTap({ held: true, key: "KeyI", player: { mode: "walk", speed: 3 } }), "a held key keeps it open while moving");
ok(!movedOffTap({ held: false, key: "", player: { mode: "walk", speed: 3 } }), "a wheel opened by touch stays (the stick is a separate thumb)");
const drag = { from: 2, to: 2, stacked: true, swipe: false, moved: 50 };
ok(swallowsDrag(drag), "a slanted drag that ends on the stack it began on uses nothing");
ok(!swallowsDrag({ ...drag, to: 4 }), "a drag from a stack onto another slot chooses that slot");
ok(!swallowsDrag({ ...drag, to: -2 }) && !swallowsDrag({ ...drag, to: -3 }), "one ending on the middle or off the wheel is the wheel's own business");
ok(
  !swallowsDrag({ ...drag, moved: 10 }) && !swallowsDrag({ ...drag, swipe: true }) && !swallowsDrag({ ...drag, stacked: false }),
  "a short press, a swipe or a plain slot: not this rule",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
