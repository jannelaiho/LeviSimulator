import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { ArmWrestle } from "./src/interiors/armwrestle.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [`${ROOT}node_modules`],
  define: { "import.meta.env": '{"DEV":false}' },
});
const { ArmWrestle } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const TABLE = { t: "armTable", x: 5, z: 3 };
const layout = {
  props: [TABLE],
  seats: [
    { x: TABLE.x + 0.755, z: TABLE.z, yaw: 0, y: 0.46 },
    { x: TABLE.x - 0.755, z: TABLE.z, yaw: 0, y: 0.46 },
  ],
  spots: [{ role: "arm wrestler", seat: 1 }],
};
const s = { interior: { id: "v1", x: TABLE.x + 1, z: TABLE.z, seat: -1, yaw: 0 }, stats: { intox: 0, energy: 100, money: 100 } };

const table = () => {
  const life = { playerSeats: new Set(), lookForRole: () => null };
  const sent = [];
  const answers = [];
  const ui = { pick: (_t, _d, _o, cb) => answers.push(cb), show: () => {}, linger: () => {}, hide: () => {} };
  const duel = { bout: null, offer: null, link: null };
  const game = new ArmWrestle({ life, duel, layout: () => layout, push: (c) => sent.push(c) }, ui);
  return { game, life, duel, sent, answer: (v) => answers.shift()(v) };
};

{
  const t = table();
  check(t.game.available(s), "a free table can be used");
  t.game.open(s);
  t.answer(0);
  check(t.game.running && t.sent[0].type === "sit", "and a bout against the local starts");
}
for (const [seat, who] of [
  [0, "the free chair"],
  [1, "the local's chair"],
]) {
  const t = table();
  t.game.open(s);
  t.life.playerSeats.add(seat);
  t.answer(0);
  check(!t.game.running && !t.sent.length, `no bout starts while a player sits in ${who}, even with the menu already open`);
  check(!t.game.available(s), "and the table is not offered");
}
{
  const t = table();
  const hides = (dx, dz) => t.life.inTheWay(TABLE.x + dx, TABLE.z + dz);
  t.game.available(s);
  check(!hides(0.2, 1.2), "people by the table are drawn while nobody wrestles");
  t.game.open(s);
  t.answer(0);
  check(hides(0.2, 1.2) && hides(-0.8, 0.8) && hides(0.3, 2.1), "whoever stands between the camera and the table during a bout is not");
  check(!hides(0.755, 0) && !hides(-0.755, 0) && !hides(-0.3, -0.95) && !hides(3, 1), "the wrestlers, the referee and people elsewhere are");
  t.game.quit(null);
  check(!hides(0.2, 1.2), "and everybody is again afterwards");
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
