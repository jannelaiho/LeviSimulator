// Node unit checks for the context action registry: wall ladders and blocking actions.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { ActionKeys, available, promptFor, registerAction, HOLD_S } from "./src/player/actions.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { ActionKeys, available, promptFor, registerAction, HOLD_S } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const state = {
  player: { x: 0, z: 0, yaw: 0, mode: "walk" },
  interior: null,
  blackout: false,
};
const log = [];
const e = registerAction({
  id: "test:e",
  priority: 100,
  label: () => "Interact",
  holdLabel: () => "Hold interact",
  run: () => void log.push("E tap"),
  hold: () => void log.push("E hold"),
});
const q = registerAction({
  id: "test:q",
  key: "Q",
  priority: 100,
  label: () => "Personal action",
  run: () => void log.push("Q"),
});
const keys = new ActionKeys([]);

try {
  ok(
    available("E", state).some(({ a }) => a.id === "test:e"),
    "registered E actions are available on foot",
  );
  ok(
    available("Q", state).some(({ a }) => a.id === "test:q"),
    "registered Q actions are available on foot",
  );

  state.player.clm = { k: 7 };
  ok(available("E", state).length === 0 && available("Q", state).length === 0, "a wall ladder blocks every registered E and Q action");
  ok(promptFor("E", state) === "" && promptFor("Q", state) === "", "a wall ladder clears action prompts immediately");
  ok(!keys.press("E", state) && !keys.press("Q", state) && log.length === 0, "ladder key presses run no registered action");

  state.player.clm = { k: 2 };
  ok(available("E", state).length === 1 && available("Q", state).length === 1, "other climb acts keep their existing action behavior");
  state.player.clm = null;

  keys.press("E", state, 10);
  state.player.clm = { k: 7 };
  keys.tick(state, 10 + HOLD_S + 0.1);
  keys.release("E", state);
  ok(log.length === 0, "starting a ladder climb cancels a pending action hold");
  state.player.clm = null;

  let busy = true;
  const blocker = registerAction({
    id: "test:blocker",
    priority: 200,
    blocks: true,
    label: () => (busy ? "" : null),
    run: () => void log.push("blocker"),
  });
  try {
    const list = available("E", state);
    ok(list.length === 1 && list[0].a.id === "test:blocker", "a blocking action hides every lower-priority action on its key");
    ok(
      available("Q", state).some(({ a }) => a.id === "test:q"),
      "a blocking action leaves the other key alone",
    );
    ok(promptFor("E", state) === "", "a silent blocking action shows no E prompt");
    keys.press("E", state, 20);
    keys.release("E", state);
    ok(log.join() === "blocker", "E runs the blocking action, not the one beneath it");
    busy = false;
    log.length = 0;
    ok(
      available("E", state).some(({ a }) => a.id === "test:e"),
      "an unavailable blocking action hides nothing",
    );
  } finally {
    blocker();
  }
} finally {
  e();
  q();
}

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
