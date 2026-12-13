// Node unit checks for the bar games and karaoke other players see (src/interiors/barWire.ts) and the room's check of
// their messages (validBarGame in src/net/protocol.ts): board offsets in millimetres, the result lines, and refused shapes.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/interiors/barWire.ts"; export { validBarGame } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

check(m.boardMm(0.0123) === 12 && m.boardMm(-0.2251) === -225, "board metres round to whole millimetres");
check(m.boardMm(3) === m.BOARD_LIMIT_MM && m.boardMm(-3) === -m.BOARD_LIMIT_MM, "a wild offset is held to the limit");
check(/301 checked out in 7 turns/.test(m.resultLine(m.GAME_DARTS, 1, 7)) && /Lost/.test(m.resultLine(m.GAME_DARTS, 0, 5)), "darts results read as lines");
check(/42 points/.test(m.resultLine(m.GAME_DARTS, 2, 42)), "practice reports its points");
check(/Won the arm wrestle in 9 s/.test(m.resultLine(m.GAME_ARM, 1, 9)) && /Lost/.test(m.resultLine(m.GAME_ARM, 0, 3)), "arm wrestling results read as lines");
check(/742/.test(m.resultLine(m.GAME_KARAOKE, 742, 0)), "karaoke shows its score");
check(
  m.resultLine(9, 1, 1) === null &&
    m.resultLine(m.GAME_DARTS, 7, 1) === null &&
    m.resultLine(m.GAME_KARAOKE, 1001, 0) === null &&
    m.resultLine(0, "x", 1) === null,
  "unknown games and values give no line",
);

const V = m.validBarGame;
const at = (interior) => [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, interior];
const inBar = at("v12");
check(V("mark", [0, 120, -80], inBar), "a dart on the board passes");
check(!V("mark", [0, 120, -80], at("")) && !V("mark", [0, 120, -80], null), "a dart from outdoors or from no known state is refused");
check(!V("mark", [0, 401, 0], inBar) && !V("mark", [0, 0, -401], inBar) && !V("mark", [0, 1.5, 0], inBar), "an offset off the board or not whole is refused");
check(!V("mark", [1, 0, 0], inBar) && !V("mark", [0, 0], inBar) && !V("mark", [0, 0, 0, 0], inBar), "another game or shape is refused");
check(V("leave", [0], inBar) && !V("leave", [0, 0], inBar) && !V("leave", [0], at("")), "taking the darts off passes only as one value from indoors");
check(V("done", [0, 1, 6], inBar) && V("done", [1, 0, 12], inBar) && V("done", [2, 742, 0], inBar), "a result for each game passes");
check(
  !V("done", [0, 3, 6], inBar) && !V("done", [1, 5, 6], inBar) && !V("done", [2, 1001, 0], inBar) && !V("done", [3, 1, 1], inBar),
  "a result out of range or for no game is refused",
);
check(!V("done", [2, 742, 0], at("")), "a result from outdoors is refused");
check(!V("open", [0], inBar) && !V("join", [0, 1], inBar), "ops the games do not use are refused");

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
