import { fmtTime } from "../ghost/model";
import type { PhoneExtra } from "../scores/app";
import { ordinal } from "./model";
import type { RaceResult } from "./results";

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function resultsPage(read: () => readonly RaceResult[]): PhoneExtra {
  return {
    label: "Race results",
    render: (body) => {
      const list = read();
      const wins = list.filter((r) => r.place === 1).length;
      const head = el("div", "sc-h");
      head.append(
        el("b", "", "Race results"),
        el("small", "", list.length ? `${list.length} ${list.length === 1 ? "race" : "races"}, ${wins} won` : "Your races with players and villagers."),
      );
      body.replaceChildren(head);
      if (!list.length)
        body.append(el("div", "sc-empty", "No races yet. Start one on skis at the top of a piste, or with a friend at the wheel of a car or snowmobile."));
      for (const r of [...list].reverse()) {
        const row = el("div", `sc-b${r.place === 1 ? " best" : ""}`);
        const n = el("span", "n");
        n.append(el("b", "", `${ordinal(r.place)} of ${r.of} · ${r.name}`), el("small", "", `Day ${r.day}${r.villagers ? " · villagers" : ""}`));
        row.append(n, el("span", "v", fmtTime(r.time)));
        body.append(row);
      }
      body.scrollTop = 0;
    },
    back: () => false,
  };
}
