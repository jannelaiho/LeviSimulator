// Node unit checks for street encounters (src/encounters): every answer's outcome in the sim (money, intox, fun,
// the reply line), that no and a broke player change no money, that the state survives a save, the kinds of the
// day, and the client glue: who is picked, the E / Hold E action and an ask ending when the player walks away.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { applyEncounterCommand, encountersOf, ENCOUNTER_KINDS, COIN_BET, FLASK_INTOX, TIPSY } from "./src/encounters/sim.ts";`,
      `export { Encounters, inHours } from "./src/encounters/glue.ts";`,
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { actionById, promptFor, registerAction, PRIORITY } from "./src/player/actions.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const fresh = (seed = 7) => {
  const s = M.newState(0, 0, seed);
  s.stats.money = 100;
  s.stats.intox = 0;
  return s;
};
const answer = (s, kind, yes = true) => M.applyEncounterCommand(s, { a: "answer", kind, yes });

for (const kind of M.ENCOUNTER_KINDS) {
  const s = fresh();
  const { money, intox, fun } = s.stats;
  answer(s, kind, false);
  const e = M.encountersOf(s);
  ok(
    e.seq === 1 && e.line.length > 0 && s.stats.money === money && s.stats.intox === intox && s.stats.fun === fun,
    `no to ${kind}: a reply, nothing else changes`,
  );
  answer(s, kind, true);
  ok(e.seq === 2 && e.n === 2 && e.line.length > 0 && s.stats.fun > fun, `yes to ${kind}: a reply and some fun`);
}

{
  let won = 0,
    lost = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = fresh(seed);
    answer(s, "coin");
    if (s.stats.money === 100 + M.COIN_BET) won++;
    else if (s.stats.money === 100 - M.COIN_BET) lost++;
  }
  ok(won + lost === 200 && won > 60 && lost > 60, `the coin toss is won or lost by exactly €${M.COIN_BET}, about half each (${won}/${lost})`);
  const s = fresh();
  s.stats.money = M.COIN_BET - 1;
  answer(s, "coin");
  ok(s.stats.money === M.COIN_BET - 1 && M.encountersOf(s).line.length > 0, "a player without the stake cannot bet and loses nothing");
}

{
  const s = fresh();
  s.stats.intox = 98;
  answer(s, "flask");
  ok(s.stats.intox === 100, "a sip from the flask adds intox, never past 100");
  const t = fresh();
  answer(t, "flask");
  ok(t.stats.intox === M.FLASK_INTOX, `a sip from the flask adds ${M.FLASK_INTOX} intox`);
}

{
  let tips = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = fresh(seed);
    answer(s, "directions");
    if (s.stats.money === 102) tips++;
    else if (s.stats.money !== 100) tips = -1e9;
  }
  ok(tips > 20 && tips < 120, `directions sometimes earn a €2 tip and never anything else (${tips}/200)`);
  let drunkTips = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = fresh(seed);
    s.stats.intox = M.TIPSY + 10;
    answer(s, "directions");
    if (s.stats.money !== 100) drunkTips++;
  }
  ok(drunkTips === 0, "pointing the wrong way while drunk earns no tip");
}

{
  const a = fresh(42),
    b = fresh(42);
  answer(a, "survey");
  answer(b, "survey");
  ok(M.encountersOf(a).line === M.encountersOf(b).line, "the same state gives the same answer");
  const back = M.deserialize(M.serialize(a));
  ok(back?.encounters?.seq === 1 && back.encounters.line === M.encountersOf(a).line, "the encounter state survives a save");
  const old = fresh();
  ok(old.encounters === undefined, "a new or old save has no encounter state until the first answer");
}

ok(M.inHours(12, [9, 20]) && !M.inHours(20, [9, 20]) && !M.inHours(8.9, [9, 20]), "daytime kinds: from inclusive, to exclusive");
ok(M.inHours(23, [15, 3]) && M.inHours(2, [15, 3]) && !M.inHours(3, [15, 3]) && !M.inHours(10, [15, 3]), "evening kinds wrap past midnight");

{
  const said = [];
  const bodies = [];
  const npcs = { bodies, bubbles: { say: (text) => said.push(text) } };
  const world = { features: { venues: [{ id: "b", name: "Bar Testi", kind: "bar", x: 0, z: 0, door: [0, 0] }] } };
  const E = new M.Encounters({ world, npcs });
  const held = [];
  const body = (role, x, z, kind = "person") => {
    const b = { role, x, z, y: 0, h: 1.8, r: 0.4, yaw: 0, kind, fight: null, talked: 0 };
    b.onTalk = () => b.talked++;
    b.holdTalk = (t) => held.push(t);
    bodies.push(b);
    return b;
  };
  const s = fresh();
  s.player.mode = "walk";
  s.player.x = 10;
  s.player.z = 0;
  ok(E.eligible(s), "near a venue door on foot is the village");
  s.player.x = 500;
  ok(!E.eligible(s), "far from every venue is not");
  s.player.x = 10;
  s.player.mode = "ski";
  ok(!E.eligible(s), "on skis is not");
  s.player.mode = "walk";

  body("kid", 11, 0, "kid");
  body("police", 11, 1);
  body("tourist", 30, 0);
  ok(!E.force(s), "kids, the police and people far away are never picked");
  const t = body("tourist", 12, 0);
  ok(E.force(s, "photo") && E.cur?.b === t && t.talked === 1 && said.length === 1, "a tourist near the player stops and asks for a photo");
  const a = M.actionById("encounter");
  ok(a.label(s) === "Take their photo" && a.holdLabel(s) === "say no", "E takes the photo, Hold E says no");
  {
    // someone else right in front of the player: E still answers the one who asked
    const off = M.registerAction({
      id: "talk",
      priority: M.PRIORITY.talk,
      focus: "mobile",
      label: () => "Talk to the skier",
      run: () => true,
      aim: () => 1,
      at: (st) => ({ x: st.player.x - 0.6, z: st.player.z }),
    });
    let shown = "";
    for (let k = 0; k < 10; k++) shown = M.promptFor("E", s, 100 + k * 0.1);
    off();
    ok(/Take their photo/.test(shown) && /say no/.test(shown), `E answers the asker even with someone else nearer (${shown})`);
  }
  const cmds = [];
  a.run(s, cmds);
  ok(
    cmds.length === 1 && cmds[0].type === "encounter" && cmds[0].cmd.kind === "photo" && cmds[0].cmd.yes && E.cur === null,
    "E sends the yes and ends the ask",
  );
  M.applyEncounterCommand(s, cmds[0].cmd);
  E.update(0.016, s, false);
  ok(said.length === 2 && said[1] === s.encounters.line, "the tourist says the sim's reply");
  ok(!E.force(s, "photo"), "the same person does not ask again straight away");
  const t3 = body("tourist", 11.5, 0.5);
  ok(E.force(s, "survey") && E.cur?.b === t3, "another tourist asks for the survey");
  const no = [];
  a.hold(s, no);
  ok(no.length === 1 && no[0].cmd.kind === "survey" && no[0].cmd.yes === false && E.cur === null, "Hold E sends a no and ends the ask");
  bodies.splice(bodies.indexOf(t3), 1);
  const t2 = body("tourist", 13, 0);
  ok(E.force(s, "directions") && /Bar Testi/.test(said.at(-1)), "a tourist asks the way to one of the village's places");
  s.player.x = 13 + 20;
  E.update(0.016, s, false);
  ok(E.cur === null && a.label(s) === null, "walking away ends the ask and takes the prompt away");
  s.player.x = 12.5;
  E.cur = { kind: "survey", b: t2, t: 0 };
  for (let i = 0; i < 16; i++) E.update(1, s, false);
  ok(E.cur === null, "an ask nobody answers ends after a while");
  bodies.length = 0;
  const kinds = new Set();
  for (let k = 0; k < 40; k++) {
    E.cur = null;
    body("partier", 11, 0.5);
    if (E.force(s)) kinds.add(E.cur.kind);
    bodies.pop();
  }
  ok(kinds.size >= 1 && [...kinds].every((k) => k === "coin"), `an après-skier only ever bets on a coin (${[...kinds]})`);
  bodies.length = 0;
  body("tourist", 11, 0.5);
  s.time = 12 * 60;
  E.cur = null;
  E.wait = 0;
  s.player.vx = s.player.vz = 0;
  M.promptFor("E", s, 300);
  E.update(0.1, s, false);
  ok(E.cur === null, "a player standing still is not stopped");
  const seat = M.registerAction({ id: "seat-test", priority: M.PRIORITY.seat, focus: "static", label: () => "Sit down", run: () => true });
  s.player.vx = 1.2;
  for (let k = 0; k < 5; k++) M.promptFor("E", s, 301 + k * 0.1);
  E.update(0.1, s, false);
  ok(E.cur === null, "nobody stops a player whose E prompt is about something else");
  seat();
  for (let k = 0; k < 5; k++) M.promptFor("E", s, 302 + k * 0.1);
  E.update(0.1, s, false);
  ok(E.cur !== null && E.cur.b.role === "tourist", "walking past with nothing else on E, a tourist stops you");
  E.dispose();
  ok(M.actionById("encounter") == null, "dispose takes the E action away");
}

if (bad) {
  console.error(`${bad} encounter checks failed`);
  process.exit(1);
}
console.log("encounter checks passed");
