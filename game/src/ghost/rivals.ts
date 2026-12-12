/**
 * The ghost picker inside the Kunniataulu phone app (src/scores/app.ts "extra" page): every piste that holds ghosts, and
 * per piste the fastest runs, your own and the one just ahead of you. Tapping a run makes it the ghost on that piste;
 * tapping your own switches back to your best. All player text goes in through textContent.
 */
import type { PhoneExtra } from "../scores/app";
import { fmtTime, type Course, type Run } from "./model";
import type { GhostIndex, GhostList, GhostRow } from "./proto";

type Call = <T>(method: string, path: string, body?: unknown, q?: Record<string, string>) => Promise<(T & { error?: string }) | null>;

export interface RivalHost {
  courses: readonly Course[];
  online: () => boolean;
  uploads: boolean;
  call: Call;
  charId: () => string | null;
  myBest: (piste: string) => Run | undefined;
  chosen: (piste: string) => { id: string; nick: string; time: number } | null;
  /** null picks the player's own best; false when the run could not be fetched */
  choose: (piste: string, row: GhostRow | null) => Promise<boolean>;
}

const INDEX_TTL = 20_000;

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class RivalsView {
  private body: HTMLElement | null = null;
  private piste: Course | null = null;
  private gen = 0;
  private idx: { t: number; data: GhostIndex } | null = null;

  constructor(private h: RivalHost) {}

  readonly extra: PhoneExtra = {
    label: "Piste ghosts",
    render: (body) => {
      this.body = body;
      this.piste = null;
      this.draw();
    },
    back: () => {
      if (!this.piste) {
        // an answer still on its way must not paint over the screen the app returns to
        this.gen++;
        return false;
      }
      this.piste = null;
      this.draw();
      return true;
    },
  };

  private draw(): void {
    const body = this.body;
    if (!body?.isConnected) return;
    const gen = ++this.gen;
    if (this.piste) void this.drawPiste(body, gen, this.piste);
    else void this.drawList(body, gen);
  }

  private head(title: string, sub: string): HTMLElement {
    const h = el("div", "sc-h");
    h.append(el("b", "", title), el("small", "", sub));
    return h;
  }

  private async drawList(body: HTMLElement, gen: number): Promise<void> {
    const online = this.h.online();
    const paint = (data: GhostIndex | null, down: boolean): void => {
      body.replaceChildren(this.head("Piste ghosts", "Race another player's best run down a long piste."));
      if (!online) body.append(el("div", "ph-card", "Offline: only your own ghosts, nobody else's."));
      else if (down) body.append(el("div", "ph-card", "The ghost keeper is in the sauna. Try again in a moment."));
      else if (!this.h.uploads) body.append(el("div", "ph-card", "Practice session: your runs stay on this device."));
      const rows = this.h.courses
        .map((c) => ({ c, g: data?.pistes[c.id], mine: this.h.myBest(c.id) }))
        .filter((r) => r.g || r.mine)
        .sort((a, b) => (b.g?.[2] ?? 0) - (a.g?.[2] ?? 0) || a.c.name.localeCompare(b.c.name));
      if (!rows.length) body.append(el("div", "sc-empty", data ? "No ghosts yet. Ski a long piste from its top to the bottom and yours is the first." : "…"));
      for (const { c, g, mine } of rows) {
        const b = el("button", "sc-b") as HTMLButtonElement;
        const n = el("span", "n");
        n.append(el("b", "", c.name || "Piste"), el("small", "", g ? `${g[0]} · ${fmtTime(g[1])}` : `Your best ${fmtTime(mine!.time)}`));
        b.append(n);
        const pick = this.h.chosen(c.id);
        if (pick) b.append(el("span", "v", `vs ${pick.nick}`));
        b.onclick = () => {
          this.piste = c;
          this.draw();
        };
        body.append(b);
      }
      body.scrollTop = 0;
    };
    paint(this.idx?.data ?? null, false);
    if (!online) return;
    if (this.idx && performance.now() - this.idx.t < INDEX_TTL) return;
    const r = await this.h.call<GhostIndex>("GET", "/ghost/index");
    if (gen !== this.gen || !body.isConnected) return;
    if (r?.pistes) {
      this.idx = { t: performance.now(), data: r };
      paint(r, false);
    } else paint(null, true);
  }

  private async drawPiste(body: HTMLElement, gen: number, c: Course): Promise<void> {
    const mine = this.h.myBest(c.id);
    const pick = this.h.chosen(c.id);
    body.replaceChildren(
      this.head(c.name || "Piste", pick ? `Racing ${pick.nick}'s run (${fmtTime(pick.time)}).` : "Pick the run you race on the next descent."),
    );
    const rows = el("div", "sc-rows");
    body.append(rows);
    const add = (label: string, time: number, on: boolean, tag: string, go: () => void): HTMLElement => {
      const b = el("button", `sc-b${on ? " best" : ""}`) as HTMLButtonElement;
      const n = el("span", "n");
      n.append(el("b", "", label));
      if (tag) n.append(el("small", "", tag));
      b.append(n, el("span", "v", fmtTime(time)));
      b.onclick = go;
      rows.append(b);
      return b;
    };
    const choose = async (row: GhostRow | null): Promise<void> => {
      const ok = await this.h.choose(c.id, row);
      if (gen !== this.gen || !body.isConnected) return;
      if (!ok) body.append(el("div", "sc-note", "Could not fetch that run. Try again."));
      else this.draw();
    };
    const local = mine ? add("Your best", mine.time, !pick, "on this device", () => void choose(null)) : null;
    if (!this.h.online()) return void body.append(el("div", "sc-note", "Offline: other players' runs need a connection."));
    rows.append(el("div", "sc-quiet", "…"));
    const r = await this.h.call<GhostList>("GET", "/ghost", undefined, { p: c.id, c: this.h.charId() ?? "" });
    if (gen !== this.gen || !body.isConnected) return;
    rows.querySelector(".sc-quiet")?.remove();
    if (!r?.rows) return void rows.append(el("div", "sc-quiet", "The ghost keeper is in the sauna."));
    const mineAt = r.rows.findIndex((x) => x[4] === 1);
    // the table already lists the player's run: one row for it, not two
    if (mineAt >= 0) local?.remove();
    r.rows.forEach((row, i) => {
      const isMe = row[4] === 1;
      const ahead = mineAt > 0 && i === mineAt - 1;
      add(
        `${row[0]}. ${isMe ? `${row[1]} (you)` : row[1]}`,
        row[2],
        pick?.id === row[3] || (!pick && isMe),
        ahead ? "just ahead of you" : "",
        () => void choose(isMe ? null : row),
      );
    });
    if (!r.rows.length && !mine) rows.append(el("div", "sc-empty", "No ghosts here yet."));
    rows.after(el("div", "sc-note", "The next run from the top races the one you pick."));
  }
}
