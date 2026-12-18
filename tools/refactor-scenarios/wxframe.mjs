export default (M, seed, THREE) => {
  const log = [];
  globalThis.window = undefined;
  const s = { time: 0, clockShared: false, interior: false, player: { mode: "walk" }, events: [] };
  const w = { snow: 0.2, cloud: 0.3, activity: 0.4, windX: 3, windZ: 1 };
  const kinds = [null, "blizzard", "cold", "bluebird", "powder", null];
  M.forceWx(null);
  for (let t = 0; t < 4000; t++) {
    if (t % 500 === 0) M.forceWx(kinds[Math.floor(t / 500) % kinds.length], M.wx.now, t % 1000 ? 20 : undefined);
    s.time = seed * 3000 + t * 2;
    s.interior = t % 700 > 500;
    s.player.mode = t % 900 > 800 ? "inside" : "walk";
    M.wxFrame(s, 0.05, 1.7e12 + seed * 86400000 * 9 + t * 100000, w, t % 13 !== 0);
    const x = M.wx;
    log.push(
      JSON.stringify([
        x.now,
        x.tempC,
        x.kind,
        x.phase,
        x.k,
        x.windMs,
        x.windX,
        x.windZ,
        x.daylight,
        x.upperClosed,
        x.closingIn,
        x.slush,
        x.ice,
        x.powder,
        x.skiMu,
        x.traffic,
        x.barFill,
        x.wildlife,
        x.carSnow,
        x.carFrost,
        x.windGain,
        x.squeak,
        x.battery,
        x.today,
        w,
        s.events.length,
        s.events.at(-1)?.text,
      ]),
    );
  }
  return log;
};
