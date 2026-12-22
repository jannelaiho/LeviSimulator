import { dayOf } from "../daily/clock";
import { defineFeature } from "../features/context";
import { addTodayLine, goalsLine, onTodayLines, todayTexts } from "./todayLines";

const REFRESH_MS = 30_000;

export default defineFeature("todayLines", {
  after: ["title"],
  mount(ctx) {
    const slot = ctx.get("title").slot;
    const screen = slot.closest<HTMLElement>(".title")!;
    const box = document.createElement("div");
    box.className = "title-today";
    screen.querySelector(".title-menu > p")!.after(box);

    const draw = (): void => {
      if (!screen.classList.contains("show")) return;
      const text = todayTexts();
      box.replaceChildren(
        ...text.map((t) => {
          const row = document.createElement("div");
          row.textContent = t;
          return row;
        }),
      );
      box.hidden = !text.length;
    };

    const unwatch = onTodayLines(draw);
    const off = addTodayLine({
      id: "goals",
      order: 20,
      text: () => {
        const daily = ctx.maybe("daily");
        if (!daily) return null;
        const today = dayOf(daily.now());
        const cur = daily.data.cur?.day === today ? daily.data.cur : null;
        return goalsLine({
          known: daily.data.top > 0,
          done: cur ? cur.done.filter(Boolean).length : 0,
          of: cur ? cur.done.length : 3,
          streak: daily.book.streakNow(today),
        });
      },
    });

    const seen = new MutationObserver(draw);
    seen.observe(screen, { attributes: true, attributeFilter: ["class"] });
    const timer = window.setInterval(draw, REFRESH_MS);
    ctx.onDispose(() => {
      unwatch();
      off();
      seen.disconnect();
      clearInterval(timer);
      box.remove();
    });
  },
});
