import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { flashBeacons } from "./src/drive/beacons.ts";
export { setPrefs } from "./src/ui/prefs.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const lamps = (n) =>
  Array.from({ length: n }, () => {
    const lamp = { hex: 0, color: { setHex: (h) => (lamp.hex = h) } };
    return lamp;
  });
const seen = (n, kind, running, time) => {
  const l = lamps(n);
  g.flashBeacons(l, kind, running, time);
  return l.map((x) => x.hex);
};
const isBlue = (h) => (h & 0xff) > h >> 16;
const bright = (h) => Math.max(h >> 16, (h >> 8) & 0xff, h & 0xff) > 0x80;
const changes = (kind) => {
  let n = 0;
  let was = seen(2, kind, true, 0.001)[0];
  for (let t = 0.001; t < 10; t += 0.01) {
    const now = seen(2, kind, true, t)[0];
    if (now !== was) n++;
    was = now;
  }
  return n;
};

for (const time of [0.1, 0.3]) {
  const [left, right] = seen(2, "police", true, time);
  ok(isBlue(left) && isBlue(right), `a driven police van is blue at ${time} s`);
  ok(bright(left) !== bright(right), `one police lamp is lit at ${time} s`);
}
ok(bright(seen(2, "police", true, 0.1)[0]) !== bright(seen(2, "police", true, 0.3)[0]), "the police lamps take turns");
ok(
  seen(2, "police", false, 0.1).every((h) => isBlue(h) && !bright(h)),
  "a parked police van is dark blue",
);
ok(!isBlue(seen(1, "snowcat", true, 0.1)[0]) && bright(seen(1, "snowcat", true, 0.1)[0]), "a driven groomer flashes orange");
ok(!bright(seen(1, "snowcat", false, 0.1)[0]), "a parked groomer is dark");

const fast = changes("police");
g.setPrefs({ calm: "on" });
const calm = changes("police");
ok(calm > 0 && calm <= 10 && calm < fast / 3, `calmer motion slows the police lamps (${fast} to ${calm} changes in 10 s)`);

process.exit(bad ? 1 : 0);
