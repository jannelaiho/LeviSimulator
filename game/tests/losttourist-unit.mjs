import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/lostTourist/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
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

const hotels = [
  [10, 0],
  [300, 0],
  [500, 0],
];
ok(M.pickHotel(hotels, [0, 0], 0)[0] === 300, "the hotel is never the one next door");
ok(M.pickHotel(hotels, [0, 0], 0.999)[0] === 500, "the pick spreads over the far hotels");
ok(M.pickHotel([[5, 5]], [0, 0], 0.5)[0] === 5, "a lone near hotel is still picked");

ok(M.arrived(100, 0, 98, 0, 100, 0), "arriving together at the door counts");
ok(!M.arrived(100, 0, 60, 0, 100, 0), "arriving without the tourist does not");
ok(!M.arrived(50, 0, 100, 0, 100, 0), "the tourist at the door alone does not");

ok(!M.lostThem(0, 0, 10, 0) && M.lostThem(0, 0, M.LOSE_M + 1, 0), "the tourist is lost beyond the lose distance");

let [x, z] = [0, 0];
for (let i = 0; i < 100; i++) [x, z] = M.trail(50, 0, x, z, 0.1);
ok(Math.abs(x - (50 - M.TRAIL_M)) < 0.01 && z === 0, "the tourist settles just behind the player");
const [fx] = M.trail(1000, 0, 0, 0, 1);
ok(fx === M.TOURIST_MPS, "the tourist walks no faster than a trot");

ok(M.tip(10, 200) === M.TIP, "a brisk walk earns the whole tip");
ok(M.tip(1e6, 200) === 0, "a very slow walk earns none");

process.exit(bad ? 1 : 0);
