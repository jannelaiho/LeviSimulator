// Node unit checks for when NPC traffic runs the player over (src/drive/trafficHit.ts): never a body that is
// already down, never the same vehicle twice in a row, never one far above or below the player.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/drive/trafficHit.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(M.playerDown("crashed", 0), "a crashed skier is down");
ok(M.playerDown("walk", 1.5), "a knocked-down walker is down");
ok(!M.playerDown("walk", 0) && !M.playerDown("ski", 0), "a walker or skier on their feet is not down");

ok(M.mayHitAgain(undefined, 5), "a vehicle that never hit may hit");
ok(!M.mayHitAgain(10, 10 + M.HIT_AGAIN_S - 0.1), "the same vehicle cannot hit again straight after getting up");
ok(M.mayHitAgain(10, 10 + M.HIT_AGAIN_S), `it may again after ${M.HIT_AGAIN_S} s`);
ok(M.HIT_AGAIN_S > 4.5 + M.GETUP_GRACE_S, "the repeat guard outlasts a ski-crash knockdown (4.5 s) plus the get-up grace");

ok(M.levelWithVehicle(100.2, 100, 2), "feet at the bus's road level: struck");
ok(!M.levelWithVehicle(104, 100, 2), "4 m above a bus (a bank or a roof over its road): not struck");
ok(!M.levelWithVehicle(97, 100, 2), "3 m below a bus: not struck");
ok(M.levelWithVehicle(102, 100, 2) && !M.levelWithVehicle(102, 100, 0), "2 m up clears a car but not a bus");
ok(M.levelWithVehicle(98.5, 100, 5, -4) && M.levelWithVehicle(97.5, 100, 2, 6.5), "downhill of a groomer or at a bus's front bumper on a steep slope: struck");
ok(!M.levelWithVehicle(94, 100, 2, 6.5), "far below even allowing for the slope: not struck");
ok(M.levelWithVehicle(Number.NaN, 100, 2), "an unknown height falls back to the flat footprint test");

process.exit(bad ? 1 : 0);
