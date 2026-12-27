import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/touchIcons.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { BTN_ICON, setPicture, iconFor, handsIcon } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
ok(iconFor("Write in the guest book") === "eye", "the free guest book shows no coin");
ok(iconFor("Book a table") === "buy" && iconFor("Rent skis") === "buy", "what costs money still does");

const PICTURES = {
  "Get out of the hot tub": "out",
  "Get in the hot tub": "bath",
  "Get in the Passaati": "car",
  "Read the notice board": "eye",
  "Buy a lift pass at the ticket booth": "buy",
  "Use the Rahaa ATM": "buy",
  "Take a torch": "fire",
  "Ride the herder's reindeer": "deer",
  "Ride Gondoli 2000": "lift",
  "Register for the slalom (free ride up)": "flag",
  "Go into Aino's cabin": "door",
  "Enter Bar & Grill Selfie": "door",
  "Take the helicopter to the fell top": "heli",
  "Take a photo": "camera",
  "Have a coffee from the fire": "drink",
  "Call ski patrol": "phone",
  "Answer the ringing phone": "phone",
  "Give Pekka his ring back": "hand",
  "Get up": "up",
  "Rent skis": "buy",
  "Pick up skis": "hand",
  "Put your skis on to lead the class": "ski",
  "Get on the ski bus (€4)": "car",
  "Join the conga 💃": "music",
  "Watch the sky": "rest",
  "Watch the ski jumping": "eye",
  "Check the ski-boot dryer": "eye",
  "Read the beer list": "eye",
  "Join the race": "flag",
  "Call it a night (best photo 80/100)": "camera",
  "Give the ski instructor a cigarette": "smoke",
};
for (const [label, icon] of Object.entries(PICTURES)) ok(iconFor(label) === icon, `"${label}" shows ${icon}, got ${iconFor(label)}`);

const WHOEVER = ["local", "ski instructor", "ski patrol", "lift attendant", "Bus Stop", "Sauna Sami", "Beer Bear", "Photo Pia", "Buy Me", "Race Raimo"];
const OF_SOMEBODY = {
  talk: (who) => `Talk to the ${who}`,
  hand: (who) => `Pickpocket the ${who}`,
  "hand, robbing": (who) => `Rob the ${who}`,
  "hand, pockets": (who) => `Go through ${who}'s pockets`,
  "hand, giving": (who) => `Give something to ${who}`,
  "drink, clinking": (who) => `Clink glasses with ${who}`,
  "flag, a race": (who) => `Join ${who}'s race down the Front slope`,
  "flag, a sled race": (who) => `Join ${who}'s kick-sled race along the village`,
  "talk, joining": (who) => `Join ${who} in the ice hole: last one in wins`,
  phone: (who) => `Call ${who}`,
  car: (who) => `Ride along with ${who}`,
};
for (const [want, say] of Object.entries(OF_SOMEBODY)) {
  const icon = want.split(",")[0];
  const wrong = WHOEVER.filter((who) => iconFor(say(who)) !== icon);
  ok(!wrong.length, `"${say("…")}" shows ${icon} whoever it is, got another for ${wrong.join(", ") || "nobody"}`);
}

ok(handsIcon("hand", "Punch", "") === "punch", "empty hands show a fist, because a tap punches");
ok(handsIcon("hand", "", "") === "bag" && handsIcon("lift", "", "") === "bag", "with nothing to use the hands button shows the gear it opens");
ok(handsIcon("drink", "Sip", "Sip your lonkero (3/6)") === "drink", "a held thing shows itself");

const b = { ariaLabel: null, innerHTML: "" };
setPicture(b, "skisOn", "Skis on");
ok(b.ariaLabel === "Skis on" && b.innerHTML.includes(BTN_ICON.skisOn), "a small button shows a picture and keeps its name for screen readers");
setPicture(b, "skisOff", "Skis off");
ok(b.innerHTML.includes(BTN_ICON.skisOff) && BTN_ICON.skisOff !== BTN_ICON.skisOn, "taking the skis off has a picture of its own");
b.innerHTML = "kept";
setPicture(b, "skisOff", "Skis off");
ok(b.innerHTML === "kept", "the same name draws nothing again");
process.exit(failed ? 1 : 0);
