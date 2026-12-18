import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { RoadMooseGlue, mooseFee } from "./src/roadmoose/roadMoose.feature.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { RoadMooseGlue, mooseFee } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const h = { id: "d3:moose", kind: "moose", x: 100, z: 50, start: 600, end: 780 };
const make = (ceded = false) => {
  const herd = {
    list: [],
    mirrors: [],
    spawns: 0,
    releases: 0,
    suppress: () => ceded,
    spawnAt(x, z) {
      this.spawns++;
      const m = { active: true, calf: false, x, z, state: "stand", held: false, t: 0 };
      this.list.push(m);
      return m;
    },
    release(m) {
      this.releases++;
      m.held = false;
      m.state = "leave";
    },
  };
  return { herd, glue: new RoadMooseGlue({ herd, spotTangent: () => [1, 0] }) };
};

{
  const { herd, glue } = make();
  ok(glue.update(610, 0, 0, h) === 0 && herd.spawns === 0, "no moose is spawned for a player far away");
  glue.update(610, 100, 70, h);
  ok(herd.spawns === 1 && herd.list[0].held, "a nearby player's client spawns one held moose");
  glue.update(611, 100, 70, h);
  ok(herd.spawns === 1, "it is spawned once");
  const m = herd.list[0];
  m.state = "alert";
  ok(glue.update(612, 100, 70, h) === 0, "an alert moose pays nothing yet");
  m.state = "leave";
  const fee = glue.update(613, 100, 70, h);
  ok(fee === mooseFee(h) && fee >= 40 && fee <= 70, `a calm shoo pays the fee (${fee})`);
  ok(glue.update(614, 100, 70, h) === 0, "and only once");
}
{
  const { herd, glue } = make();
  glue.update(610, 100, 70, h);
  glue.update(611, 100, 70, h);
  const m = herd.list[0];
  m.state = "alert";
  glue.update(612, 100, 70, h);
  m.state = "leave";
  ok(glue.update(613, 100, 70, h, false) === 0, "a driver sitting in a car is not paid for the moose leaving");
}
{
  const { herd, glue } = make();
  glue.update(610, 100, 70, h);
  const m = herd.list[0];
  m.state = "charge";
  glue.update(611, 100, 70, h);
  m.state = "leave";
  ok(glue.update(612, 100, 70, h) === 0, "a moose that charged pays nothing");
  m.active = false;
  glue.update(613, 100, 70, h);
  ok(herd.spawns === 1, "a moose that moved on is not replaced");
}
{
  const { herd, glue } = make(true);
  glue.update(610, 100, 70, h);
  ok(herd.spawns === 0, "a client that does not keep the area spawns nothing");
  herd.mirrors.push({ active: true, calf: false, x: 101, z: 51, state: "stand" });
  glue.update(611, 100, 70, h);
  herd.mirrors[0].state = "leave";
  ok(glue.update(612, 100, 70, h) === mooseFee(h), "the keeper's copy pays a nearby player too");
}
{
  const { herd, glue } = make();
  glue.update(610, 100, 70, h);
  const m = herd.list[0];
  ok(glue.update(779.9, 100, 70, h) === 0 && herd.releases === 1, "at the end of the event the moose is released");
  ok(m.state === "leave", "and ambles off");
  ok(glue.update(780.5, 100, 70, null) === 0, "no event, no pay");
}
{
  const { herd, glue } = make();
  glue.update(610, 100, 70, h);
  herd.list[0].held = true;
  glue.update(2000, 100, 70, null);
  ok(herd.releases === 1 && !herd.list[0].held, "a clock jump past the event still lets the held moose go");
}
{
  const { glue } = make();
  glue.update(610, 100, 70, h);
  ok(glue.update(612, 400, 400, h) === 0, "a player far away is not paid");
}
process.exit(bad ? 1 : 0);
