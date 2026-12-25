import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { promptOnButtons } from "./src/ui/promptDup.ts";`,
      `export { touchText } from "./src/ui/touchTexts.ts";`,
      `export { GUIDE_BRIEF } from "../places/levi/content/tours/defs.ts";`,
      `export { Rules } from "./src/events/rules.ts";`,
      `export { raceActions } from "./src/events/raceActions.ts";`,
      `export { roundScoop } from "./src/snowball/roundScoop.ts";`,
      `export { ActionKeys, available, registerAction, promptFor, PRIORITY } from "./src/player/actions.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installStorageStub();
const g = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const keys = new Set(["e", "q", "c", "space", "jump"]);
const on = (html, action = html) => g.promptOnButtons(html, keys, action);
ok(on("<b>E</b>: Bum a cigarette · <b>Hold E</b>: invite · give · ask the way · <b>C</b>: Skis on"), "a hold label with several things in it is on the button");
ok(on("<b>E</b>: Open · Hold <b>Q</b>: throw"), "both ways of writing a hold are on the buttons");
ok(on("<strong>Wheel</strong> pick"), "the wheel hint is on the buttons");
ok(!on("<b>E</b>: Let go · 3 places free"), "news after a tap label still shows");
ok(!on("<b>E</b>: Open · <b>M</b>: map"), "a key without a button still shows");
ok(!on("IN THE LAKE! · <b>E</b>: climb"), "a line that starts with news still shows");
ok(!on("<b>E</b>: Get out · <b>Hold Q</b>: max wipers · Stuck! <b>S</b> reverse", "<b>E</b>: Get out"), "news after a hold on another button still shows");
ok(!on("<b>Hold E</b>: Host a car race · Stuck! <b>S</b> reverse", "<b>Hold E</b>: Host a car race"), "a stuck car at a race start still tells how to get out");

{
  const brief = g.touchText(g.GUIDE_BRIEF);
  ok(/GAS/.test(brief) && /BRAKE/.test(brief) && !/\b[WS]\b/.test(brief), "the safari guide names the pedals on a phone, not the keys");
}

{
  const rules = new g.Rules({});
  const s = g.newState();
  ok(!rules.inSleigh(s), "nobody is in a sleigh at first");
  rules.state(s).sled = { done: false };
  const offs = [
    ...g.raceActions(rules),
    { id: "host", priority: g.PRIORITY.lift - 10, label: () => "Host a race", run: () => true },
    { id: "skis", key: "C", priority: g.PRIORITY.skis, label: () => "Skis on", run: () => true },
  ].map((a) => g.registerAction(a));
  const ids = (key) =>
    g
      .available(key, s)
      .map((e) => e.a.id)
      .join();
  ok(ids("E") === "event:giveup" && ids("C") === "event:no-skis", "in the sleigh only giving up is offered, no race to host and no skis");
  ok(rules.inSleigh(s) && rules.giveUpLabel(s) === "give up the heat", "in a derby heat the sleigh has the player");
  rules.state(s).sled.done = true;
  ok(rules.giveUpLabel(s) === null, "after the finish there is nothing to give up");
  ok(
    ids("E") === "event:in-sleigh" && ids("C") === "event:no-skis" && g.available("E", s)[0].label === "",
    "still seated after the finish, nothing is offered",
  );
  rules.state(s).sled = null;
  ok(ids("E") === "host" && ids("C") === "skis", "out of the sleigh the other actions are back");
  for (const off of offs) off();
}
{
  const s = g.newState();
  const log = [];
  const keys = new g.ActionKeys([]);
  let t = 100;
  let busy = false;
  const scene = (actions, held) => {
    const offs = [
      g.roundScoop(
        () => true,
        () => !busy,
        () => !!log.push("scoop"),
      ),
      ...actions,
    ].map((a) => g.registerAction(a));
    let prompt = "";
    for (let i = 0; i < 20; i++) prompt = g.promptFor("E", s, (t += 0.05));
    log.length = 0;
    keys.press("E", s, t);
    for (const end = t + held; t < end; ) keys.tick(s, (t += 0.05));
    keys.release("E", s);
    for (const off of offs) off();
    return `${log.join()} / ${prompt.replace(/<[^>]+>/g, "")}`;
  };
  const act = (id, priority, more = {}) => ({ id, priority, label: () => id, run: () => !!log.push(id), ...more });
  const door = act("door", g.PRIORITY.door);
  const give = act("give", g.PRIORITY.talk - 2, { yields: true });
  const pick = act("pick", g.PRIORITY.pickUp, { minor: true });
  ok(scene([], 0.1).startsWith("scoop"), "in a round a tap scoops");
  ok(scene([door], 0.1).startsWith("door"), "a door in reach comes before the scoop");
  ok(scene([give], 0.1).startsWith("scoop"), "a friend beside the player does not take the button from the scoop");
  const talk = act("talk", g.PRIORITY.talk, { at: (q) => ({ x: q.player.x, z: q.player.z - 1 }) });
  ok(scene([talk], 0.1).startsWith("scoop"), "a villager beside the player does not take the button from the scoop");
  ok(scene([talk, door], 0.1).startsWith("door"), "a door still comes first with a villager near");
  busy = true;
  ok(scene([talk], 0.1).startsWith(" /"), "a tap in the middle of a scoop talks to nobody");
  busy = false;
  ok(scene([pick], 0.1).startsWith("scoop") && scene([pick], 0.8).startsWith("pick"), "with a thing in reach a tap scoops and a hold picks it up");
}
{
  const s = g.newState();
  const log = [];
  const keys = new g.ActionKeys([]);
  Object.assign(s.player, { x: 0, z: 0, yaw: 0 });
  const near = (dz) => (q) => ({ x: q.player.x, z: q.player.z - dz });
  const offs = [
    { id: "steal", priority: g.PRIORITY.vehicle, label: () => "Steal the car", at: near(1), run: () => !!log.push("steal") },
    { id: "talk", priority: g.PRIORITY.talk, label: () => "Talk to the local", at: near(2), run: () => !!log.push("talk") },
  ].map((a) => g.registerAction(a));
  let t = 500;
  const settle = () => {
    let prompt = "";
    for (let i = 0; i < 20; i++) prompt = g.promptFor("E", s, (t += 0.05));
    log.length = 0;
    return prompt.replace(/<[^>]+>/g, "");
  };
  const safe = () => keys.holdOnly(() => keys.press("E", s, t));
  ok(settle() === "E: Steal the car · Hold E: Talk to the local", "a car to steal comes before the person behind it");
  ok(safe(), "a tap on the shown prompt is taken");
  keys.tick(s, (t += 0.016));
  keys.release("E", s);
  ok(log.join() === "talk", "a tap for the safe option talks at once");
  settle();
  safe();
  keys.release("E", s);
  ok(!log.length, "letting go before the next frame, as when the phone turns, runs nothing");
  settle();
  for (let i = 0; i < 4; i++) {
    safe();
    if (i % 2) keys.tick(s, (t += 0.016));
    keys.release("E", s);
  }
  ok(!log.includes("steal"), "quick taps never steal");
  settle();
  const offGive = g.registerAction({ id: "give", priority: g.PRIORITY.vehicle + 5, label: () => "Give", at: near(1), run: () => !!log.push("give") });
  t += 0.35;
  ok(!safe(), "a tap on an old prompt is refused");
  keys.tick(s, (t += 0.016));
  keys.release("E", s);
  ok(!log.length, "after a stall, when the button shows an old option, the tap runs nothing");
  offGive();
  offs[1]();
  settle();
  safe();
  keys.tick(s, (t += 0.016));
  keys.release("E", s);
  ok(!log.length, "with the person gone the tap does not fall through to the car");
  keys.press("E", s, t);
  keys.release("E", s);
  ok(log.join() === "steal", "an ordinary press still runs the car");
  offs[0]();
}
process.exit(bad ? 1 : 0);
