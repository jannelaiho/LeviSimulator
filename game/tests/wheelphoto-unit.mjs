import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
    export { registerPhoto } from "./src/player/photoAction.ts";
    export { ActionKeys, focusEKind, HOLD_S, PRIORITY, promptFor, registerAction } from "./src/player/actions.ts";
    export { newState } from "./src/sim/state.ts";`,
});
const load = (name) => import(`data:text/javascript;base64,${Buffer.from(`${out.outputFiles[0].text}\n// ${name}`).toString("base64")}`);
const M = await load("desktop");
location.search = "?touch";
document.documentElement = { classList: { add() {}, toggle() {} } };
const T = await load("touch");

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const s = M.newState(0, 0, 1);
let kind = "leave";
let inView = true;
let left = 0;
let photos = 0;
const drive = { eKind: () => kind, eLabel: () => "Get out" };
for (const m of [M, T]) {
  m.registerAction({
    id: "seat",
    standing: true,
    priority: m.PRIORITY.seat,
    label: (q) => (q.player.mode === "drive" ? drive.eLabel(q) : null),
    kind: drive.eKind,
    run: () => void left++,
  });
  m.registerPhoto(
    {
      id: "sight",
      priority: 735,
      wheelPriority: m.PRIORITY.seat + 5,
      offered: () => inView,
      take: () => void photos++,
      at: () => (inView ? { x: 5, z: 5 } : null),
    },
    drive,
  );
}

const keys = new M.ActionKeys([]);
let now = 100;
const press = (seconds) => {
  left = photos = 0;
  now += 10;
  for (let i = 0; i < 20; i++) M.promptFor("E", s, (now += 0.05));
  keys.press("E", s, now);
  keys.tick(s, now + seconds);
  keys.release("E", s);
  return `${left} out, ${photos} photos`;
};
const TAP = 0.1;
const LONG = M.HOLD_S + 0.1;

s.player.mode = "drive";
for (const k of ["leave", "danger", null]) {
  kind = k;
  ok(press(TAP) === "1 out, 0 photos", `a tap still leaves the vehicle (${k}): ${press(TAP)}`);
  ok(press(LONG) === "0 out, 1 photos", `a held E takes the photo (${k}): ${press(LONG)}`);
}
kind = "leave";
press(TAP);
ok(
  M.promptFor("E", s, now + 1).includes("<b>Hold E</b>: Take a photo") && M.focusEKind() === "leave",
  "the prompt names the held photo, and E is still the way out",
);

const buttonText = () => {
  for (let i = 0; i < 20; i++) T.promptFor("E", s, (now += 0.05));
  return T.promptFor("E", s, now);
};
ok(buttonText() === "<b>E</b>: Get out · <b>Hold E</b>: Take a photo" && T.focusEKind() === "leave", `the touch button names both: ${buttonText()}`);

kind = "bail";
ok(buttonText() === "<b>E</b>: Take a photo" && T.focusEKind() === null, `at speed the touch button is the photo alone: ${buttonText()}`);
ok(press(TAP) === "0 out, 1 photos", `at speed a tap takes the photo and does not bail out: ${press(TAP)}`);
ok(M.focusEKind() === null, "that photo needs no held button on touch");

inView = false;
ok(press(TAP) === "1 out, 0 photos", `with nothing in view E is the way out alone: ${press(TAP)}`);

inView = true;
s.player.mode = "walk";
ok(press(TAP) === "0 out, 1 photos", `on foot a tap takes the photo: ${press(TAP)}`);

if (bad) process.exit(1);
console.log("ALL OK");
