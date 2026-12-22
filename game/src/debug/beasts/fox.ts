import { FOX, FOX_COAT } from "../../npc/beast/fox";
import { forestShow, stride } from "../forestShow";

const pitchInAir = (vy: number) => (vy > 0 ? 0.5 : -1.3 * Math.min(1, -vy / 3));

export default forestShow("fox", FOX, [FOX_COAT], {
  stand: () => ({}),
  walk: stride(0.9),
  trot: stride(2.3),
  gallop: stride(9),
  stare: () => ({ state: "stare", pitch: 0.05 }),
  listen: (at) => ({ state: "listen", pitch: -0.32, st: at * 2 }),
  pounce: (at) => {
    const st = at * 0.836;
    const vy = 4.6 - 11 * st;
    return { state: "pounce", st, vy, alt: Math.max(0, 4.6 * st - 5.5 * st * st), pitch: pitchInAir(vy) };
  },
  buried: () => ({ state: "buried", pitch: -1.15, sink: 0.12 }),
  shake: (at) => ({ state: "shake", st: at * 0.8, pitch: -1.15 * Math.exp(-4 * at), sink: Math.max(0, 0.12 - 1.6 * at) }),
  stalk: (at) => ({ state: "stalk", v: 0.9, phase: at * Math.PI * 2, sink: 0.07, pitch: -0.15 }),
  scraps: () => ({ state: "scraps", pitch: -0.5 }),
  dead: () => ({ state: "dead", roll: 1.45 }),
});
