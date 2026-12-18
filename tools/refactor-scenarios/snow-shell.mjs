import { geoHash } from "./vehicle-look.mjs";

const KINDS = ["car", "taxi", "van", "police", "pickup", "snowmobile", "snowcat", "bus", "plow"];

export default (M, seed) => {
  const log = [];
  for (const kind of KINDS) {
    const variants = kind === "car" ? 4 : 1;
    for (let v = 0; v < variants; v++)
      for (const low of [false, true]) {
        const sh = M.snowShell(kind, v * 5 + 1, seed % 32, low, false);
        if (!sh) {
          log.push(`${kind}${v}${low},null`);
          continue;
        }
        log.push(
          `${kind}${v}${low},${geoHash(sh.geo)},${sh.top.toFixed(5)},${JSON.stringify(sh.details)},${sh.hints.map((p) => `${p.role}:${geoHash(p.geo)}`).join("|")}`,
        );
      }
  }
  return log;
};
