import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { stow, stowOffer } from "./src/player/stow.ts";
export { registerAction } from "./src/player/actions.ts";
export { holdSkis, skisHoldLabel } from "./src/player/skiHold.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { stow, stowOffer, registerAction, holdSkis, skisHoldLabel } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

registerAction({ id: "skis", key: "C", priority: 300, label: () => "", run: () => {}, hold: holdSkis, holdLabel: skisHoldLabel });

const street = (o = {}) => ({
  time: 0,
  player: { mode: "walk", x: 0, y: 0, z: 0, yaw: 0, speed: 0, onRoad: true, ...o.player },
  stats: { hasSkis: true, ...o.stats },
  crime: { weapon: o.weapon ? { id: o.weapon, dur: 3 } : null, heat: o.heat ?? 0 },
  carry: { hand: o.drink === undefined ? null : { item: "beer", sips: o.drink, total: 5 }, smoke: null, ground: [] },
  drive: o.drive ?? null,
  ...o.top,
});
const does = (s) => {
  const c = [];
  stow(s, c);
  return JSON.stringify(c);
};
const NONE = "[]";
const DROP = JSON.stringify([{ type: "carry", cmd: { a: "drop", put: true } }]);
const noSkis = { hasSkis: false };

ok(stowOffer(street()) === "skis", "skis on the shoulder on a street");
ok(does(street()) === JSON.stringify([{ type: "skiHire", a: "away", on: true }]), "one tap puts them away");
ok(stowOffer(street({ heat: 40 })) === "skis", "police stars change nothing");
ok(stowOffer(street({ top: { skisAway: true } })) === null, "skis already away: no button");
ok(does(street({ top: { skisAway: true } })) === NONE, "and nothing to run, so a second tap never brings them back");
ok(stowOffer(street({ drink: 3 })) === "skis", "the skis come before the drink");
ok(stowOffer(street({ drink: 3, top: { skisAway: true } })) === "down", "then the drink");
ok(does(street({ stats: noSkis, drink: 3 })) === DROP, "a drink is put down");
ok(does(street({ stats: noSkis, weapon: "shovel" })) === DROP, "a shovel is put down");
ok(stowOffer(street({ stats: noSkis, drink: 0 })) === null, "an empty glass is the Hands button's");
ok(stowOffer(street({ stats: noSkis, weapon: "snowball" })) === null, "a snowball is thrown, not put down");
ok(stowOffer(street({ stats: noSkis, weapon: "pistol" })) === null, "a gun has its own holster button");
ok(stowOffer(street({ stats: noSkis })) === null, "empty hands: no button");
ok(stowOffer(street({ player: { mode: "ski" }, drink: 3 })) === null, "not while skiing");
ok(stowOffer(street({ top: { interior: { id: "v1" } }, drink: 3 })) === null, "not indoors");
ok(stowOffer(street({ top: { blackout: { t: 1 } }, drink: 3 })) === null, "not while passed out");
const borrowed = { drive: { skis: { itemId: 5, label: "Fizzer pair" } } };
ok(does(street(borrowed)) === DROP, "borrowed skis are laid down");
ok(
  stowOffer(street({ ...borrowed, top: { carry: { hand: null, smoke: { drags: 3 }, ground: [] } } })) === null,
  "not with a cigarette, which would go out instead",
);
registerAction({ id: "skis", key: "C", priority: 300, label: () => "", run: () => {}, hold: (_, c) => c.push("ditch"), holdLabel: () => "put skis down" });
const robbed = { skirob: { carried: { itemId: 5, label: "Fizzer pair" } } };
ok(does(street({ stats: noSkis, top: robbed })) === '["ditch"]', "robbed skis are ditched as holding C does");
ok(does(street({ top: { ...robbed, skisAway: true } })) === '["ditch"]', "also with your own pair put away");
process.exit(failed ? 1 : 0);
