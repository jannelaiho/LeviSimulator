import { calmMotion } from "../comfort/motion";
import { defineFeature } from "../features/context";
import { keepPhoto } from "../player/photoFile";
import { season, seasonDateMoved, seasonWallMs } from "../season";
import { helsinkiParts } from "../season/calendar";
import { newYearShowing } from "../season/newYearNow";
import { StepAside } from "../today/stepAside";
import { closeButton } from "../ui/closeButton";
import { popCard, popCardOpen, racePlateUp } from "../ui/popCard";
import { cleanBook, countsOf, turnTo, yearIn, type Year, type YearBook } from "./book";
import { boxesOf, cardYear, hasAny, spoken, totalKm, worthOpening } from "./lines";
import { crossBoxes, drawCard, sizeOf } from "./paper";

declare module "../features/context" {
  interface Handles {
    yearcard: { ready(): boolean; show(): void };
  }
}

const SHOW_S = 20;
const SETTLE_S = 45;
const CHECK_S = 1;
const CROSS_MS = 1500;
const PAGE_MARGIN = 28;
const UNDER_PAPER = 72;
const SAVED_PX = 3;

const CSS = `
.yearcard.pop-card{box-sizing:border-box;padding:8px;width:min(calc(100vw - 20px),760px,calc((100vh - ${PAGE_MARGIN + UNDER_PAPER}px)*${2 * 1.08} + 16px))}
.yearcard.pop-card.upright{width:min(calc(100vw - 20px),440px,calc((100vh - ${PAGE_MARGIN + UNDER_PAPER}px)*.54 + 16px))}
.yearcard canvas{display:block;width:100%;height:auto;border-radius:2px}
.yearcard.pop-card footer{display:flex;justify-content:flex-end;gap:8px;position:static;padding:8px 0 0}
`;

export default defineFeature("yearcard", {
  after: ["profiles", "achvLoader"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const card = document.createElement("div");
    card.className = "yearcard pop-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Your year in Levi");
    ctx.hud.root.append(card);
    const pop = popCard(card, SHOW_S);
    const aside = new StepAside();

    const yearNow = (): number => helsinkiParts(seasonWallMs()).y;
    const mine = () => {
      const achv = ctx.maybe("achievements");
      const who = profiles.playing;
      return achv && who ? { achv, who, c: achv.store.of(who.id) } : null;
    };

    function keep(book: YearBook): void {
      const m = mine();
      // a date moved by hand must not close a real year
      if (!m || !m.achv.live || seasonDateMoved()) return;
      m.c.year = book;
      m.achv.store.touch(m.who.id);
    }

    function current(): { name: string; book: YearBook; year: Year } | null {
      const m = mine();
      if (!m) return null;
      const now = yearNow();
      const y = cardYear(season(), now);
      if (y === null) return null;
      const counts = countsOf(m.c.m);
      const book = turnTo(cleanBook(m.c.year), now, counts);
      const year = yearIn(book, y, counts);
      return year && hasAny(year) ? { name: m.who.name, book, year } : null;
    }

    let drawing = 0;
    let upright = false;
    const isUpright = (): boolean => innerHeight > innerWidth;
    const stamped = (): string => {
      const s = season();
      return `${s.day}.${s.month}.${yearNow()}`;
    };

    function draw(name: string, y: Year, byHand: boolean): void {
      cancelAnimationFrame(drawing);
      upright = isUpright();
      card.classList.toggle("upright", upright);
      const wide = card.clientWidth || sizeOf(upright).w;
      const paper = drawCard({ y, name, stamped: stamped(), upright }, (wide / sizeOf(upright).w) * Math.min(2, devicePixelRatio || 1));
      paper.setAttribute("role", "img");
      paper.setAttribute("aria-label", spoken(name, y));
      card.querySelector("canvas")?.remove();
      card.prepend(paper);
      const all = boxesOf(totalKm(y)).crossed;
      if (!byHand || calmMotion()) return crossBoxes(paper, upright, 0, all);
      const from = performance.now() + 350;
      let done = 0;
      const step = (now: number): void => {
        if (!paper.isConnected) return;
        const to = Math.min(all, Math.floor((Math.max(0, now - from) / CROSS_MS) * all));
        crossBoxes(paper, paper.width < paper.height, done, to);
        done = Math.max(done, to);
        if (done < all) drawing = requestAnimationFrame(step);
      };
      drawing = requestAnimationFrame(step);
    }

    function save(name: string, y: Year): void {
      const paper = drawCard({ y, name, stamped: stamped(), upright: false }, SAVED_PX);
      crossBoxes(paper, false, 0, boxesOf(totalKm(y)).crossed);
      paper.toBlob((png) => {
        if (!png) return ctx.toast("The picture could not be made.", "bad");
        const url = URL.createObjectURL(png);
        void keepPhoto(png, url).finally(() => setTimeout(() => URL.revokeObjectURL(url), 10_000));
      }, "image/png");
    }

    function show(auto: boolean): void {
      const now = current();
      if (!now) return;
      aside.opened(auto);
      card.innerHTML = `<footer><button type="button" data-a="save">Save picture</button>${closeButton()}</footer>`;
      draw(now.name, now.year, true);
      card.onclick = (e) => {
        const a = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-a]")?.dataset.a;
        if (a === "close") pop.hide();
        else if (a === "save") save(now.name, now.year);
      };
      pop.show(auto);
      keep({ ...now.book, shown: now.year.y });
    }

    const turned = (): void => {
      if (!pop.isOpen() || upright === isUpright()) return;
      const now = current();
      if (now) draw(now.name, now.year, false);
    };
    addEventListener("resize", turned);

    let who = "";
    let key = "";
    let record: unknown = null;
    function turnYear(): void {
      const m = mine();
      if (!m) return;
      const day = season().dateKey;
      if (m.who.id === who && day === key && m.c === record) return;
      who = m.who.id;
      key = day;
      record = m.c;
      const was = m.c.year === undefined ? null : cleanBook(m.c.year);
      const book = turnTo(was ?? cleanBook(undefined), yearNow(), countsOf(m.c.m));
      if (book !== was) keep(book);
    }

    const asPlayer = !ctx.debugOn || /[?&]notices\b/.test(location.search);
    let wait = 0;
    let settled = 0;
    let playing = "";
    let again = false;
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.playing) return;
      const s = f.state;
      const id = profiles.playing?.id ?? "";
      if (id !== playing) (playing = id), (settled = 0), (again = false), pop.hide();
      if (!f.paused) aside.moved(f.pos.x, f.pos.z, f.dt, s.player.mode === "lift");
      if (pop.isOpen() && ctx.ui.overlayOpen()) pop.hide();
      if (pop.isOpen() && aside.gives()) {
        pop.hide();
        again = aside.mayReturn();
      }
      if (f.active) settled += f.dt;
      if ((wait += f.dt) < CHECK_S) return;
      wait = 0;
      turnYear();
      if (!asPlayer || !f.active || settled < SETTLE_S || season().id !== "nye") return;
      if (popCardOpen() || ctx.ui.overlayOpen() || s.blackout || s.player.mode === "crashed" || newYearShowing() || racePlateUp()) return;
      if (!aside.still || ctx.maybe("today")?.due()) return;
      const now = current();
      if (!now || !worthOpening(now.year) || (!again && now.book.shown === now.year.y)) return;
      again = false;
      show(true);
    });
    ctx.debug("yearcard", { show: () => show(false), current, hide: pop.hide });
    ctx.onDispose(() => (removeEventListener("resize", turned), cancelAnimationFrame(drawing), pop.hide(), card.remove(), style.remove()));
    return { ready: () => current() !== null, show: () => show(false) };
  },
});
