import { inAirport } from "../airport/model";
import { defineFeature } from "../features/context";
import { fmtTime } from "../ghost/model";
import { notify } from "../ui/notif";
import { allTimeOf } from "./app";
import { type Beaten, findBeaten } from "./beaten";
import { better, fmtScore, type BeatenReply } from "./proto";
import type { Ahead } from "./store";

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
  /** the phone still has the whole list to show */
  onPhone: () => boolean;
}

const ASK_AGAIN_S = 30;
const TRIES = 3;
const LOOK_S = 0.5;
const PLACED_S = 10;
const PHONE_LINES = 8;
const AWAY_MS = 3_600_000;

export default defineFeature("beaten", {
  after: ["net", "scores", "ghost", "today", "notifier"],
  mount(ctx) {
    const scores = ctx.get("scores");
    const ghost = ctx.get("ghost");
    const today = ctx.get("today");
    const net = ctx.get("net");
    const { link, store } = scores;

    let char = "";
    // who was ahead when the player left: results of this visit must not change what is compared
    let last: Record<string, Ahead> = {};
    let next: Record<string, Ahead> = {};
    // where the player has done better in this visit: the answer to `ask` may be from before that
    const moved = new Set<string>();
    let found: Beaten[][] = [];
    let news = false;
    let onPhone = false;
    let asking = false;
    let tries = 0;
    let waitS = 0;
    let placedS = 0;
    let placeDue = false;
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

    const list = (): readonly Beaten[] => found.flatMap((by) => by.find((b) => !retaken(b)) ?? []);

    const remember = (keys: Iterable<string>): void => {
      const { ahead } = store.of(char);
      for (const key of keys) if (!moved.has(key)) ahead[key] = next[key];
      store.touch(char);
    };

    const told = (): void => {
      if (!news) return;
      news = false;
      remember(found.map(([b]) => b.key));
    };

    const start = (id: string): void => {
      char = id;
      last = id ? { ...store.of(id).ahead } : {};
      next = {};
      moved.clear();
      found = [];
      news = onPhone = answered = placeDue = false;
      tries = waitS = placedS = 0;
    };

    const fetchAhead = async (): Promise<BeatenReply | null> => {
      const who = char;
      asking = true;
      const r = await link.call<BeatenReply>("GET", "/beaten", undefined, { c: who });
      asking = false;
      if (who !== char) return null;
      if (r?.boards && r.pistes) return r;
      // a server from before this answers 404, and will go on doing so
      if (r?.status === 404) answered = true;
      else if (r && tries >= TRIES) console.warn("[scores] who beat the player:", r.status, r.error);
      return null;
    };

    const ask = async (): Promise<void> => {
      tries++;
      waitS = ASK_AGAIN_S;
      const r = await fetchAhead();
      if (!r) return;
      answered = true;
      const own = link.nick();
      const { tell, ahead } = findBeaten(r, last, {
        skip: (nick) => nick === own || net.mutes.hasName(nick),
        retaken,
        hasPiste: (piste) => !!courseOf(piste),
      });
      next = ahead;
      found = tell;
      news = onPhone = tell.length > 0;
      const waiting = new Set(tell.map(([b]) => b.key));
      remember(Object.keys(ahead).filter((key) => !waiting.has(key)));
    };

    /** After a better result, those still ahead are not news later, and those now behind may be again. */
    const askPlace = async (): Promise<void> => {
      placeDue = false;
      const r = await fetchAhead();
      // a still better result came meanwhile, and asks again
      if (!r || placedS > 0 || placeDue) return;
      const { ahead } = store.of(char);
      const { ahead: fresh } = findBeaten(r, {}, { skip: () => true, retaken, hasPiste: () => false });
      for (const key of moved) if (fresh[key]) ahead[key] = next[key] = fresh[key];
      moved.clear();
      store.touch(char);
    };

    const tellPhone = (): void => {
      const open = list();
      told();
      if (!open.length) return;
      const [first] = open;
      const { nick, title } = line(first);
      const text = `${nick} beat you on ${title}${open.length > 1 ? `, and ${open.length - 1} more` : ""}`;
      const item = open.length === 1 && first.def ? allTimeOf(first.def.id) : undefined;
      if (!notify({ app: "scores", key: "scores.away", text, item })) ctx.toast(`${text}.`, "info");
    };

    scores.onPlaced = (key, who) => {
      if (who !== char) return;
      moved.add(key);
      placedS = PLACED_S;
    };
    scores.awayNews = () => {
      if (!onPhone) return [];
      onPhone = false;
      const open = list();
      // told here before the Today card came: the card need not say it again
      if (news) told(), (found = []);
      const lines = open.slice(0, PHONE_LINES).map((b): { board?: string; text: string } => {
        const l = line(b);
        return { board: b.def?.id, text: `${l.nick} beat you on ${l.title}: ${l.value}, yours ${l.mine}.` };
      });
      if (open.length > PHONE_LINES) lines.push({ text: `And ${open.length - PHONE_LINES} more.` });
      return lines;
    };

    // a phone keeps the page for days: coming back to it is a return too
    let hiddenAt = 0;
    const onHidden = (): void => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) start(char);
    };
    document.addEventListener("visibilitychange", onHidden);
    ctx.onDispose(() => document.removeEventListener("visibilitychange", onHidden));

    ctx.onFrame("afterNpcs", (f) => {
      if (!f.active || !scores.uploads || (lookS += f.dt) < LOOK_S) return;
      const dt = lookS;
      lookS = 0;
      const id = link.char()?.id ?? "";
      if (id !== char) start(id);
      if (!char) return;
      waitS -= dt;
      if (placedS > 0 && (placedS -= dt) <= 0) placeDue = true;
      if (!asking && link.online()) {
        if (!answered && tries < TRIES) {
          if (waitS <= 0) void ask();
        } else if (placeDue) void askPlace();
      }
      if (news && !today.due() && !inAirport(f.state) && !ctx.ui.overlayOpen()) tellPhone();
    });

    const handle: BeatenNews = { list, line, told, onPhone: () => onPhone };
    ctx.debug("beaten", handle);
    return handle;
  },
});
