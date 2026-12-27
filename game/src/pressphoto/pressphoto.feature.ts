import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { BOARD_REACH } from "../player/reach";
import { day } from "../sim/state";
import type { SimState } from "../sim/types";
import { standPlace } from "../world/standPlace";
import { setThinSolids } from "../world/thinSolids";
import { ageBursts, inPicture } from "./frame";
import { bestShot, cleanPress, keepShot, rollPay, sellRoll, soldToday, subjectOf, WANTED_TIMES, wantedOn } from "./rules";
import { type FrontPage, NewsStand, newsPrint, standSolid } from "./stand";

declare module "../features/context" {
  interface Handles {
    pressphoto: { stand: () => { x: number; z: number } | null };
  }
}

const SEE_M = 140;
const LINE_S = 7;
const APART_M = 8;
const SMALL = 0.35;

interface PressSt {
  ctx: AppContext;
  stand: NewsStand | null;
  at: { x: number; z: number; r: number };
  state: SimState | null;
  prints: Map<string, HTMLCanvasElement>;
  front: FrontPage | null;
  shownDay: number;
  line: string;
  lineT: number;
}

function about(st: PressSt, gl: HTMLCanvasElement): string | null {
  const s = st.ctx.state();
  const top = bestShot(s, inPicture(st.ctx, s));
  if (!top) return null;
  const { key, title, good, pay, wished } = top;
  const { name } = subjectOf(key, title);
  const first = !s.press?.sales && !s.press?.roll.length;
  const kept = keepShot(s, { key, title, pay, wished });
  if (kept === "sold") return key === wantedOn(day(s)) ? `The paper has today's picture of ${name}.` : `The paper bought ${name} less than a day ago.`;
  if (kept === "worse") return `The last one of ${name} was better.`;
  st.prints.set(key, newsPrint(gl));
  st.ctx.get("profiles").save(s);
  const named = name[0].toUpperCase() + name.slice(1);
  const more = wished ? " It is the picture they want today." : good < SMALL ? " Closer pays more." : "";
  return `${named}: €${pay} at the newspaper case${first ? " by the village square" : ""}.${more}`;
}

const atStand = (st: PressSt, s: SimState): boolean =>
  !!st.stand && onFoot(s) && !s.interior && Math.hypot(st.at.x - s.player.x, st.at.z - s.player.z) < BOARD_REACH;

function label(st: PressSt, s: SimState): string | null {
  if (!atStand(st, s)) return null;
  const n = s.press?.roll.length ?? 0;
  if (!n) return "Read the newspaper";
  return `Sell ${n === 1 ? "your picture" : `${n} pictures`} for €${rollPay(s)}`;
}

function use(st: PressSt, s: SimState): void {
  if (!atStand(st, s)) return;
  if (!s.press?.roll.length) {
    const key = wantedOn(day(s));
    const { name } = subjectOf(key, "");
    st.line = soldToday(s, key)
      ? "The paper has its picture. It buys animals, falls, fights and events too."
      : `Wanted today: ${name}, for ${WANTED_TIMES} times the usual. Your phone has a camera.`;
    st.lineT = LINE_S;
    return;
  }
  const sum = rollPay(s);
  const sold = sellRoll(s);
  audio.play("cash", null, { gain: 0.6 });
  const printed = sold.find((r) => st.prints.has(r.key));
  if (printed) {
    st.front = { key: printed.key, title: printed.title, by: st.ctx.get("net").id.nick || "a tourist", print: st.prints.get(printed.key)! };
    paint(st, s);
  }
  st.prints.clear();
  st.lineT = 0;
  st.ctx.get("profiles").save(s);
  st.ctx.toast(`€${sum} for ${sold.length === 1 ? "the picture" : `${sold.length} pictures`}.${printed ? " You made the front page." : ""}`, "good");
}

function paint(st: PressSt, s: SimState): void {
  st.shownDay = day(s);
  st.stand?.show(st.front, subjectOf(wantedOn(st.shownDay), "").name);
}

function update(st: PressSt, dt: number, s: SimState): void {
  if (s !== st.state) {
    st.state = s;
    cleanPress(s);
    st.prints.clear();
    st.front = null;
    st.shownDay = -1;
    st.lineT = 0;
  }
  if (st.lineT > 0) st.lineT = atStand(st, s) ? st.lineT - dt : 0;
  if (!st.stand) return;
  const eye = st.ctx.camera.position;
  const { group } = st.stand;
  group.visible = !s.interior && Math.hypot(st.at.x - eye.x, st.at.z - eye.z) < SEE_M;
  if (group.visible && st.shownDay !== day(s)) {
    if (st.shownDay >= 0) st.front = null;
    paint(st, s);
  }
}

function buildStand(st: PressSt): void {
  const { world, scene } = st.ctx;
  const post = st.ctx.maybe("coldspot")?.post();
  const at = standPlace(world, post ? [post] : [], APART_M);
  if (!at) return;
  st.at.x = at.x;
  st.at.z = at.z;
  st.stand = new NewsStand(at.x, world.heightAt(at.x, at.z), at.z, at.yaw);
  scene.add(st.stand.group);
  setThinSolids("newsstand", standSolid(at));
  world.clearGround(at.x, at.z, 1.5);
}

export default defineFeature("pressphoto", {
  after: ["phone", "net", "profiles", "events", "coldspot", "yeti", "season"],
  mount(ctx) {
    const st: PressSt = {
      ctx,
      stand: null,
      at: { x: 0, z: 0, r: 0.5 },
      state: null,
      prints: new Map(),
      front: null,
      shownDay: -1,
      line: "",
      lineT: 0,
    };
    buildStand(st);
    const phone = ctx.get("phone");
    phone.camera.aboutShot = (gl) => about(st, gl);
    ctx.onDispose(
      registerAction({
        id: "press:stand",
        priority: PRIORITY.talk + 3,
        focus: "static",
        label: (s) => label(st, s),
        at: () => st.at,
        run: (s) => use(st, s),
      }),
    );
    ctx.onPromptNote(() => (st.lineT > 0 ? st.line : null));
    const season = ctx.get("season");
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.playing) return;
      update(st, f.paused ? 0 : f.dt, f.state);
      ageBursts(season.bursts, f.paused ? 0 : f.dt);
    });
    ctx.debug("press", { st, found: () => inPicture(ctx, ctx.state()) });
    ctx.onDispose(() => {
      phone.camera.aboutShot = undefined;
      st.stand?.dispose();
      setThinSolids("newsstand", []);
    });
    return { stand: () => (st.stand ? st.at : null) };
  },
});
