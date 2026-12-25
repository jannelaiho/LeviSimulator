import { inAirport } from "../airport/model";
import { defineFeature } from "../features/context";
import { fmtTime } from "../ghost/model";
import { notify } from "../ui/notif";
import { allTimeOf } from "./app";
import { type Beaten, findBeaten, markTold } from "./beaten";
import { better, fmtScore, type BeatenReply } from "./proto";

declare module "../features/context" {
  interface Handles {
    beaten: BeatenNews;
  }
}

export interface BeatenLine {
  nick: string;
  title: string;
  value: string;
  mine: string;
}

export interface BeatenNews {
  /** what others have beaten and the player has not taken back, the most painful first */
  list: () => readonly Beaten[];
  line: (b: Beaten) => BeatenLine;
  told: () => void;
}

const ASK_AGAIN_S = 30;
const TRIES = 3;
const HOLD_S = 15;
const LOOK_S = 0.5;
const PHONE_LINES = 4;

export default defineFeature("beaten", {
  after: ["net", "scores", "ghost", "today", "notifier"],
  mount(ctx) {
    const scores = ctx.get("scores");
    const ghost = ctx.get("ghost");
    const today = ctx.get("today");
    const net = ctx.get("net");
    const { link, store } = scores;

    let char = "";
    let found: Beaten[] = [];
    let news = false;
    let onPhone = false;
    let asking = false;
    let tries = 0;
    let waitS = 0;
    let playedS = 0;
    let lookS = 0;
    let answered = false;

    const courseOf = (piste?: string) => ghost.courses.find((c) => c.id === piste);
    const nameOf = (piste?: string): string => {
      const name = courseOf(piste)?.name ?? "";
      return /^\d/.test(name) ? `Piste ${name}` : name;
    };

    const retaken = (b: Beaten): boolean => {
      if (b.def) {
        const pb = store.of(char).pb[b.def.id];
        return !!pb && !better(b.def, b.value, pb.v);
      }
      const run = ghost.own(b.piste!);
      return !!run && run.time <= b.value;
    };

    const line = (b: Beaten): BeatenLine => ({
      nick: b.nick,
      title: b.def ? b.def.title : nameOf(b.piste),
      value: b.def ? fmtScore(b.def, b.value) : fmtTime(b.value),
      mine: b.def ? fmtScore(b.def, b.mine) : fmtTime(b.mine),
    });

    const list = (): readonly Beaten[] => found.filter((b) => !retaken(b));

    const told = (): void => {
      if (!news) return;
      news = false;
      onPhone = true;
      markTold(store.of(char).seen, found);
      store.touch(char);
    };

    const ask = async (): Promise<void> => {
      const who = char;
      asking = true;
      tries++;
      const r = await link.call<BeatenReply>("GET", "/beaten", undefined, { c: who });
      asking = false;
      if (who !== char) return;
      if (!r?.boards || !r.pistes) {
        // a server from before this answers 404, and will go on doing so
        if (r?.status === 404) answered = true;
        else waitS = ASK_AGAIN_S;
        return;
      }
      answered = true;
      const { seen } = store.of(who);
      const own = link.nick();
      const { tell, quiet } = findBeaten(r, seen, {
        skip: (nick) => nick === own || net.mutes.hasName(nick),
        retaken,
        hasPiste: (piste) => !!courseOf(piste),
      });
      for (const [key, rank] of quiet) (seen[key] ??= {}).a = rank;
      store.touch(who);
      found = tell;
      news = tell.length > 0;
    };

    const tellPhone = (): void => {
      const open = list();
      told();
      if (!open.length) return;
      const [first] = open;
      const { nick, title } = line(first);
      const text = `${nick} beat you on ${title}${open.length > 1 ? `, and ${open.length - 1} more` : ""}`;
      if (!notify({ app: "scores", key: "scores.away", text, item: open.length === 1 && first.def ? allTimeOf(first.def.id) : undefined }))
        ctx.toast(`${text}.`, "info");
    };

    scores.holdBack = () => scores.uploads && !answered && tries < 2 && playedS < HOLD_S;
    scores.awayNews = () => {
      const open = onPhone ? list().slice(0, PHONE_LINES) : [];
      onPhone = false;
      return open.map((b) => {
        const l = line(b);
        return { board: b.def?.id, text: `${l.nick} beat you on ${l.title}: ${l.value}, yours ${l.mine}.` };
      });
    };

    ctx.onFrame("afterNpcs", (f) => {
      if (!f.active || !scores.uploads || (lookS += f.dt) < LOOK_S) return;
      const dt = lookS;
      lookS = 0;
      const id = link.char()?.id ?? "";
      if (id !== char) {
        char = id;
        found = [];
        news = onPhone = answered = false;
        tries = waitS = playedS = 0;
      }
      if (!char) return;
      playedS += dt;
      waitS -= dt;
      if (!answered && !asking && tries < TRIES && waitS <= 0 && link.online()) void ask();
      if (news && !today.due() && !inAirport(f.state)) tellPhone();
    });

    const handle: BeatenNews = { list, line, told };
    ctx.debug("beaten", handle);
    return handle;
  },
});
