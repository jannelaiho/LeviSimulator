/**
 * (coll) The Collection view of the Bufo Album: every card you own in one scrollable grid, instead of paging set by set.
 * Header: owned / total, copies, per-rarity counts (the counts are the rarity filter chips). Then filter chips (finish,
 * duplicates, "show missing" as silhouettes), a name / № search and a sort that cycles (newest, rarity, name, set,
 * duplicates). Tapping a card opens the album's own card view; there ‹ › (and ←/→) step through the current list.
 *
 * Performance: the grid is windowed. Only the rows in view (plus a small margin) exist in the DOM; a full collection
 * (1,726 cards) is a tall empty box with ~60 positioned cells in it, rebuilt per animation frame while scrolling.
 * Images are the card files themselves (128 px webp, ~7.5 kB): small enough to serve as thumbnails.
 *
 * album.ts owns the data helpers and card HTML and hands them in (CollKit); this module keeps only the view state
 * (filters, sort, scroll), no DOM between visits beyond what the current body holds. Names go in via kit.esc().
 */
import { FINISHES } from "./odds";
import type { CharCards, Copy } from "./store";
import { tradeOptions } from "./trade";
import { TOUCH } from "../ui/device";

export interface CollKit {
  N: number;
  ID: string[];
  SET: number[];
  RAR: number[];
  setNames: string[];
  byRarityId: string[][];
  RNAME: string[];
  nameOf: (i: number) => string;
  numOf: (i: number) => string;
  esc: (s: string) => string;
  cardHtml: (i: number, o: { finish?: number; mini?: boolean; own?: boolean; count?: number }) => string;
}

export interface CollHost {
  data: () => CharCards | null;
  /** open the album's card view for card i (copy index, -1 = not owned) */
  open: (i: number, copy: number) => void;
  /** run trade-up t (the album's own trade: saved first, then the reveal) */
  trade: (t: number) => void;
  foot: (t: string) => void;
}

export interface Collection {
  /** the view is entered from the album's front page: back to the top (with a query: the front page's search box) */
  enter: (query?: string) => void;
  draw: (body: HTMLElement, c: CharCards) => void;
  /** keys while the view is up; true = used */
  key: (code: string) => boolean;
  /** the card after / before card i in the current list (for the card view's ‹ ›), or null */
  step: (i: number, d: number) => number | null;
  /** "12 / 40" for card i in the current list, or "" */
  pos: (i: number) => string;
  /** which copy the card view should show for card i (the one matching the finish filter, else the best) */
  copyFor: (c: CharCards, i: number) => number;
}

const SORTS = [
  ["new", "Newest"],
  ["rar", "Rarity"],
  ["name", "Name"],
  ["set", "Set"],
  ["dup", "Duplicates"],
] as const;
const RCOL = ["#cfd6db", "#7fd36d", "#7ab8ff", "#c98bff", "#ffd768"];
const RSHORT = ["C", "U", "R", "E", "L"];
const GAP = 6;
/** smallest thumbnail width (px): auto-fill columns, 4 across in the 300 px phone, 6 in the wide (440 px) one */
const MIN_W = 56;
/** rows kept above and below the visible ones */
const OVERSCAN = 2;

const CSS = `
.bk-sum{gap:5px}
.bk-sum .l1 small{font:600 12px/1 var(--f-body);text-transform:none;letter-spacing:0;opacity:.85}
.bk-rar{display:flex;gap:4px}
.bk-rar button{all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:3px;min-height:28px;padding:3px 2px 1px;
  font:700 13px/1 var(--f-display);font-variant-numeric:tabular-nums;color:#c6cfb0;box-shadow:inset 0 0 0 1px rgba(198,207,176,.35)}
.bk-rar button i{font-style:normal;width:8px;height:8px;transform:rotate(45deg);background:var(--rc);flex:none}
.bk-rar button.on{background:var(--rc);color:#10150e;box-shadow:none}
.bk-rar button.on i{background:#10150e}
.bk-rar button:focus-visible,.bk-chips button:focus-visible,.bk-sort:focus-visible{outline:2px solid var(--sign,#ffd21a);outline-offset:1px}
.bk-chips{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;flex:none;padding:1px}
.bk-chips::-webkit-scrollbar{display:none}
.bk-chips button{all:unset;box-sizing:border-box;cursor:pointer;flex:none;min-height:28px;display:flex;align-items:center;padding:4px 8px 2px;font:700 12px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase;color:#1c2418;box-shadow:inset 0 0 0 2px #1c2418;white-space:nowrap}
.bk-chips button.on{background:#1c2418;color:#c6cfb0}
.bk-sum.compact{padding:6px 10px}
.bk-chips .rc{gap:4px;font-variant-numeric:tabular-nums}
.bk-chips .rc i{font-style:normal;width:8px;height:8px;transform:rotate(45deg);background:var(--rc);box-shadow:0 0 0 1px #1c2418;flex:none}
.bk-chips .rc.on{background:var(--rc);color:#10150e}
.bk-chips .bk-sort{min-width:0;background:#1c2418;color:#c6cfb0}
.bk-row[hidden]{display:none}
.bk-chips.wrap{flex-wrap:wrap;overflow:visible}
.bk-chips.wrap .sep{display:none}
.bk-chips .sep{flex:none;width:1px;background:rgba(28,36,24,.35);margin:3px 1px}
.bk-row{display:flex;gap:6px;flex:none}
.bk-row input{flex:1;min-width:0;font:inherit;padding:6px 9px;border-radius:0;border:2px solid #1c2418;background:#d8dfc4;color:#1c2418;outline:none}
.bk-sort{all:unset;box-sizing:border-box;cursor:pointer;flex:none;min-width:96px;display:flex;align-items:center;justify-content:center;gap:4px;padding:4px 8px 2px;background:#1c2418;color:#c6cfb0;font:700 12px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.bk-n{display:flex;justify-content:space-between;align-items:baseline;font:700 12px/1 var(--f-display);letter-spacing:.1em;text-transform:uppercase;opacity:.7;margin-top:2px}
.bk-grid{position:relative;flex:none;contain:strict}
.bk-cell{position:absolute;top:0;left:0;box-sizing:border-box}
.bk-cell.miss .bc{opacity:.5}
.bk-nav{display:flex;align-items:center;justify-content:space-between;gap:6px;align-self:stretch}
.bk-nav span{font:700 13px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;font-variant-numeric:tabular-nums}
.bk-nav .ph-btn{min-width:30px}
.bk-nav .ph-btn[disabled]{opacity:.3;cursor:default}
.ba-coll{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 10px;background:#1c2418;color:#c6cfb0}
.ba-coll:hover,.ba-coll:focus-visible{outline:2px solid var(--sign,#ffd21a);outline-offset:1px}
.ba-coll b{font:700 15px/1.05 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.ba-coll small{display:block;font-size:11px;opacity:.8}
.ba-coll .gl{flex:none;display:grid;grid-template-columns:repeat(3,7px);gap:2px}
.ba-coll .gl i{width:7px;height:9px;background:#c6cfb0;border-radius:1px}
.ba-coll .ar{margin-left:auto;font:700 18px/1 var(--f-display)}
html.touch .bk-rar button,html.touch .bk-chips button,html.touch .bk-sort,html.touch .bk-row input,html.touch .bk-nav .ph-btn{min-height:44px}
html.touch .bk-nav .ph-btn{min-width:56px;display:flex;align-items:center;justify-content:center}
`;

/** the album's front-page entry (one tap from opening the album) */
export function collButtonHtml(distinct: number, total: number, dupes: number): string {
  return (
    `<button class="ba-coll" data-a="coll"><span class="gl">${"<i></i>".repeat(6)}</span><span><b>Collection</b>` +
    `<small>${distinct ? `All ${distinct.toLocaleString("en")} of your cards in one view${dupes ? ` · ${dupes} with duplicates` : ""}` : `Your cards in one view · ${total.toLocaleString("en")} to find`}</small></span><span class="ar">›</span></button>`
  );
}

export function createCollection(k: CollKit, h: CollHost): Collection {
  if (!document.getElementById("coll-css")) {
    const st = document.createElement("style");
    st.id = "coll-css";
    st.textContent = CSS;
    document.head.append(st);
  }
  // view state (kept for the session: the filters stay as you left them)
  let sort = 0;
  let rar = 0; // bit r = rarity r shown; 0 = all
  let fin = 0; // bit f = finish f (1..5); 0 = any
  let dup = false;
  let miss = false;
  let q = "";
  let scroll = 0;
  /** list position of the card last opened / focused (keyboard and the way back from the card view) */
  let cur = -1;
  let list: number[] = [];
  let listPos = new Map<number, number>();
  // the live grid (draw-local; null once the view is left)
  let live: {
    body: HTMLElement;
    grid: HTMLElement;
    cells: Map<number, HTMLElement>;
    cols: number;
    cw: number;
    rowH: number;
    fs: number;
    raf: number;
    c: CharCards;
  } | null = null;

  const newest = (cp: Copy[] | undefined) => (cp ? cp.reduce((a, x) => Math.max(a, x[0]), 0) : 0);
  /** the copy to show: the rarest finish among the ones the finish filter lets through */
  function shown(cp: Copy[] | undefined): number {
    if (!cp || !cp.length) return -1;
    let best = -1;
    for (let j = 0; j < cp.length; j++) {
      if (fin && !(fin & (1 << cp[j][1]))) continue;
      if (best < 0 || FINISHES[cp[j][1]].mul > FINISHES[cp[best][1]].mul) best = j;
    }
    return best;
  }

  function build(c: CharCards): number[] {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out: number[] = [];
    for (let i = 0; i < k.N; i++) {
      if (rar && !(rar & (1 << k.RAR[i]))) continue;
      const cp = c.c[k.ID[i]];
      const n = cp?.length ?? 0;
      if (!n) {
        // a missing card: only with "show missing", never by finish / duplicates, and only by its number (names stay secret)
        if (!miss || fin || dup) continue;
        if (words.length && !words.every((w) => /^\d+$/.test(w) && k.numOf(i) === w.padStart(4, "0"))) continue;
        out.push(i);
        continue;
      }
      if (dup && n < 2) continue;
      if (fin && shown(cp) < 0) continue;
      if (words.length) {
        const nm = k.nameOf(i).toLowerCase();
        if (!words.every((w) => nm.includes(w) || k.numOf(i) === w.padStart(4, "0"))) continue;
      }
      out.push(i);
    }
    const s = SORTS[sort][0];
    const has = (i: number) => (c.c[k.ID[i]]?.length ?? 0) > 0;
    const key = new Map<number, number>();
    if (s === "new") for (const i of out) key.set(i, newest(c.c[k.ID[i]]));
    if (s === "dup") for (const i of out) key.set(i, c.c[k.ID[i]]?.length ?? 0);
    const names = s === "name" ? new Map(out.map((i) => [i, k.nameOf(i).toLowerCase()])) : null;
    out.sort((a, b) => {
      const ha = has(a),
        hb = has(b);
      if (ha !== hb) return ha ? -1 : 1; // missing cards last, in number order
      if (!ha) return a - b;
      if (s === "new" || s === "dup") return key.get(b)! - key.get(a)! || (s === "dup" ? newest(c.c[k.ID[b]]) - newest(c.c[k.ID[a]]) : 0) || a - b;
      if (s === "rar")
        return (
          k.RAR[b] - k.RAR[a] ||
          (FINISHES[c.c[k.ID[b]][shown(c.c[k.ID[b]])]?.[1] ?? 0]?.mul ?? 1) - (FINISHES[c.c[k.ID[a]][shown(c.c[k.ID[a]])]?.[1] ?? 0]?.mul ?? 1) ||
          a - b
        );
      if (s === "name") return names!.get(a)!.localeCompare(names!.get(b)!) || a - b;
      return k.SET[a] - k.SET[b] || a - b;
    });
    list = out;
    listPos = new Map(out.map((i, p) => [i, p]));
    return out;
  }

  /** compact = a short phone screen (landscape): one scrolling chip row (sort, rarity, finish, …), search behind a chip */
  function header(c: CharCards, compact: boolean): string {
    let distinct = 0,
      copies = 0;
    const per = [0, 0, 0, 0, 0],
      tot = [0, 0, 0, 0, 0];
    for (let i = 0; i < k.N; i++) {
      tot[k.RAR[i]]++;
      const n = c.c[k.ID[i]]?.length ?? 0;
      if (!n) continue;
      distinct++;
      copies += n;
      per[k.RAR[i]]++;
    }
    const chip = (a: string, label: string, on: boolean) => `<button data-f="${a}"${on ? ' class="on"' : ""} aria-pressed="${on}">${label}</button>`;
    const rbtns = per
      .map(
        (n, r) =>
          `<button class="rc${rar & (1 << r) ? " on" : ""}" data-r="${r}" style="--rc:${RCOL[r]}" title="${k.RNAME[r]}: ${n} / ${tot[r]}" aria-pressed="${!!(rar & (1 << r))}"><i></i>${RSHORT[r]} ${n}</button>`,
      )
      .join("");
    const fchips =
      FINISHES.slice(1)
        .map((f, j) => chip(`f${j + 1}`, f.name, !!(fin & (1 << (j + 1)))))
        .join("") + `<span class="sep"></span>${chip("dup", "Dupes", dup)}${chip("miss", "Missing", miss)}`;
    const sortBtn = `<button class="bk-sort" title="Sort (click to change)">↕ ${SORTS[sort][1]}</button>`;
    const input = `<input type="text" placeholder="Name or №" maxlength="30" aria-label="Search your cards">`;
    const l1 = `<div class="l1"><span>Owned <b>${distinct.toLocaleString("en")}</b> / ${k.N.toLocaleString("en")}</span><small>${copies.toLocaleString("en")} copies</small></div>`;
    return (
      (compact
        ? `<div class="ba-sum bk-sum compact">${l1}</div>` +
          `<div class="bk-chips">${sortBtn}<span class="sep"></span>${rbtns}<span class="sep"></span>${fchips}${chip("q", "Search", !!q)}</div>` +
          `<div class="bk-row"${q ? "" : " hidden"}>${input}</div>`
        : `<div class="ba-sum bk-sum">${l1}<div class="ba-bar"><i style="width:${((distinct / k.N) * 100).toFixed(2)}%"></i></div><div class="bk-rar">${rbtns}</div></div>` +
          `<div class="bk-chips wrap">${fchips}</div>` + // the full layout wraps: nothing clipped at 300 or 440 px
          `<div class="bk-row">${input}${sortBtn}</div>`) +
      `<div class="bk-trade"></div>` +
      `<div class="bk-n"><span></span><span></span></div>` +
      `<div class="bk-grid" role="list"></div>`
    );
  }

  function draw(body: HTMLElement, c: CharCards): void {
    stop();
    body.style.position = "relative"; // the grid's offsetTop is then measured from the scrolling body
    body.innerHTML = header(c, body.clientHeight > 0 && body.clientHeight < 330);
    const grid = body.querySelector<HTMLElement>(".bk-grid")!;
    const input = body.querySelector("input")!;
    input.value = q;
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") return void input.blur();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") return;
      e.stopPropagation(); // typing must not reach the game (O closes the phone)
      if (e.key === "Enter") e.preventDefault(), input.blur();
    });
    input.addEventListener("input", () => {
      q = input.value.trim();
      refresh(true);
    });
    body.querySelectorAll<HTMLButtonElement>("button[data-r]").forEach(
      (el) =>
        (el.onclick = () => {
          rar ^= 1 << Number(el.dataset.r);
          if (rar === 31) rar = 0;
          body.querySelectorAll<HTMLButtonElement>("button[data-r]").forEach((b) => {
            const on = !!(rar & (1 << Number(b.dataset.r)));
            b.classList.toggle("on", on);
            b.setAttribute("aria-pressed", String(on));
          });
          refresh(true);
        }),
    );
    body.querySelectorAll<HTMLButtonElement>(".bk-chips button[data-f]").forEach(
      (el) =>
        (el.onclick = () => {
          const f = el.dataset.f!;
          if (f === "q") {
            // compact: the search box sits behind this chip
            const row = body.querySelector<HTMLElement>(".bk-row")!;
            row.hidden = !row.hidden;
            if (row.hidden && q) (q = ""), (input.value = ""), refresh(true);
            el.classList.toggle("on", !row.hidden);
            if (!row.hidden) input.focus();
            return;
          }
          if (f === "dup") dup = !dup;
          else if (f === "miss") miss = !miss;
          else fin ^= 1 << Number(f.slice(1));
          const on = f === "dup" ? dup : f === "miss" ? miss : !!(fin & (1 << Number(f.slice(1))));
          el.classList.toggle("on", on);
          el.setAttribute("aria-pressed", String(on));
          refresh(true);
        }),
    );
    const sb = body.querySelector<HTMLButtonElement>(".bk-sort")!;
    sb.onclick = () => {
      sort = (sort + 1) % SORTS.length;
      sb.textContent = `↕ ${SORTS[sort][1]}`;
      refresh(true);
    };
    grid.onclick = (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".bk-cell");
      if (!el) return;
      openAt(Number(el.dataset.k));
    };
    // size the cells from the grid's width (4 across in the phone; more if it is ever wider)
    const W = grid.clientWidth || 256; // layout px (unaffected by the phone's CSS zoom)
    const cols = Math.max(3, Math.floor((W + GAP) / (MIN_W + GAP))); // auto-fill: cells between MIN_W and ~2 x MIN_W wide
    const cw = (W - GAP * (cols - 1)) / cols;
    const fs = (cw - 2) / 10; // a card is 10em x 14em, the cell has 1 px padding
    const rowH = Math.ceil(fs * 14 + 2) + GAP;
    live = { body, grid, cells: new Map(), cols, cw, rowH, fs, raf: 0, c };
    body.onscroll = () => {
      if (!live || live.body !== body || !grid.isConnected) return void ((body.onscroll = null), stop());
      scroll = body.scrollTop;
      if (!live.raf) live.raf = requestAnimationFrame(() => (live && (live.raf = 0), paint()));
    };
    refresh(false);
    body.scrollTop = scroll;
    paint();
    if (cur >= 0 && cur < list.length && !TOUCH) {
      reveal(cur);
      focusCell(cur);
    }
    h.foot(TOUCH ? "Tap a card · filters scroll away" : "Arrows move · Enter open · Esc back");
  }

  /** the list changed (filter / sort / search): new height, cells rebuilt */
  function refresh(reset: boolean): void {
    if (!live) return;
    const { body, grid, cells, cols, rowH } = live;
    const c = h.data() ?? live.c;
    live.c = c;
    build(c);
    for (const el of cells.values()) el.remove();
    cells.clear();
    const rows = Math.ceil(list.length / cols);
    grid.style.height = `${Math.max(0, rows * rowH - GAP)}px`;
    const n = body.querySelector(".bk-n")!;
    const owned = list.filter((i) => c.c[k.ID[i]]?.length).length;
    n.children[0].textContent = list.length
      ? `${list.length.toLocaleString("en")} ${list.length === 1 ? "card" : "cards"}${miss && owned < list.length ? ` · ${(list.length - owned).toLocaleString("en")} missing` : ""}`
      : "";
    n.children[1].textContent = list.length ? `by ${SORTS[sort][1].toLowerCase()}` : "";
    // empty states
    let empty = body.querySelector<HTMLElement>(".bk-empty");
    const msg = !list.length
      ? !Object.keys(c.c).length && !miss
        ? "No cards yet. Open a pack from the album's front page, or turn on Missing to see what there is to find."
        : "Nothing matches these filters."
      : "";
    if (msg && !empty) {
      empty = document.createElement("div");
      empty.className = "ph-card bk-empty";
      grid.before(empty);
    }
    if (empty) msg ? (empty.textContent = msg) : empty.remove();
    // the trade-ups live on the front page; with Duplicates on they are right here too
    const tr = body.querySelector<HTMLElement>(".bk-trade")!;
    const opts = dup ? tradeOptions(c.c, k.byRarityId) : [];
    tr.style.display = opts.length ? "" : "none";
    tr.className = "bk-trade ba-trades";
    tr.innerHTML = opts
      .map(
        (o) =>
          `<button class="ba-trade" data-tr="${o.t}">Trade ${o.def.need} spare ${k.RNAME[o.def.from].toLowerCase()}s for a new ${k.RNAME[o.def.to].toLowerCase()}<small>${o.spare} spare</small></button>`,
      )
      .join("");
    tr.querySelectorAll<HTMLButtonElement>("[data-tr]").forEach((el) => (el.onclick = () => h.trade(Number(el.dataset.tr))));
    if (reset) {
      cur = -1;
      // keep the controls where they are; if the grid was scrolled into, go back to its top
      const top = grid.offsetTop;
      if (body.scrollTop > top) body.scrollTop = Math.max(0, top - 4);
      scroll = body.scrollTop;
    }
    paint();
  }

  /** build the cells of the rows in view (plus OVERSCAN), drop the rest */
  function paint(): void {
    if (!live) return;
    const { body, grid, cells, cols, cw, rowH, fs, c } = live;
    if (!grid.isConnected) return stop();
    const gTop = grid.offsetTop; // body is the offsetParent (position:relative): layout px, right under CSS zoom too
    const y0 = body.scrollTop - gTop,
      y1 = y0 + body.clientHeight;
    const rows = Math.ceil(list.length / cols);
    const r0 = Math.max(0, Math.floor(y0 / rowH) - OVERSCAN);
    const r1 = Math.min(rows - 1, Math.floor(y1 / rowH) + OVERSCAN);
    const k0 = r0 * cols,
      k1 = Math.min(list.length - 1, r1 * cols + cols - 1);
    const focused = document.activeElement as HTMLElement | null;
    for (const [p, el] of cells) {
      if (p >= k0 && p <= k1) continue;
      if (el === focused || el.contains(focused)) continue; // the keyboard's cell stays until focus moves
      el.remove();
      cells.delete(p);
    }
    let frag: DocumentFragment | null = null;
    for (let p = k0; p <= k1; p++) {
      if (cells.has(p)) continue;
      const i = list[p];
      const cp = c.c[k.ID[i]];
      const j = shown(cp);
      const own = j >= 0;
      const el = document.createElement("button");
      el.className = `ba-cell bk-cell${own ? "" : " miss"}`;
      el.dataset.k = String(p);
      el.setAttribute("role", "listitem");
      el.title = own ? k.nameOf(i) : `№ ${k.numOf(i)} · not found yet`;
      el.style.cssText = `width:${cw}px;font-size:${fs}px;transform:translate(${(p % cols) * (cw + GAP)}px,${Math.floor(p / cols) * rowH}px)`;
      el.innerHTML = k.cardHtml(i, { mini: true, own, finish: own ? cp![j][1] : 0, count: cp?.length });
      (frag ??= document.createDocumentFragment()).append(el);
      cells.set(p, el);
    }
    if (frag) grid.append(frag);
  }

  function stop(): void {
    if (live?.raf) cancelAnimationFrame(live.raf);
    live = null;
  }

  function openAt(p: number): void {
    const c = h.data();
    if (!c || p < 0 || p >= list.length) return;
    cur = p;
    if (live) scroll = live.body.scrollTop;
    const i = list[p];
    stop();
    h.open(i, shown(c.c[k.ID[i]]));
  }

  /** scroll list position p into view (rows hidden under nothing: the body scrolls as one) */
  function reveal(p: number): void {
    if (!live) return;
    const { body, grid, cols, rowH } = live;
    const gTop = grid.offsetTop;
    const y = gTop + Math.floor(p / cols) * rowH;
    if (y < body.scrollTop) body.scrollTop = Math.max(0, y - 4);
    else if (y + rowH - GAP > body.scrollTop + body.clientHeight) body.scrollTop = y + rowH - GAP - body.clientHeight + 4;
    scroll = body.scrollTop;
    paint();
  }
  function focusCell(p: number): void {
    live?.cells.get(p)?.focus({ preventScroll: true });
  }

  return {
    enter: (query) => {
      scroll = 0;
      cur = -1;
      if (query !== undefined) {
        // a search from the front page looks through all your cards: the filters step aside, the sort stays
        q = query;
        rar = fin = 0;
        dup = false;
      }
    },
    draw,
    key: (code) => {
      if (!live) return false;
      const a = document.activeElement as HTMLElement | null;
      const inGrid = !!a?.classList.contains("bk-cell") && live.grid.contains(a);
      const d =
        code === "ArrowRight"
          ? 1
          : code === "ArrowLeft"
            ? -1
            : code === "ArrowDown"
              ? live.cols
              : code === "ArrowUp"
                ? -live.cols
                : code === "PageDown"
                  ? live.cols * 3
                  : code === "PageUp"
                    ? -live.cols * 3
                    : 0;
      if (code === "Home" || code === "End") {
        if (!list.length) return true;
        const p = code === "Home" ? 0 : list.length - 1;
        reveal(p);
        focusCell(p);
        cur = p;
        return true;
      }
      if (!d) return false;
      if (!inGrid) {
        // from the controls: ↓ past the last control (or ←/→ anywhere) goes into the grid at the first card in view
        if (code === "ArrowUp") return false; // the phone moves focus up through the controls
        const ctrls = [...live.body.querySelectorAll<HTMLElement>("button:not([disabled]):not(.bk-cell),input")];
        if (code === "ArrowDown" && a && ctrls.indexOf(a) >= 0 && ctrls.indexOf(a) < ctrls.length - 1) return false;
        if (!list.length) return code === "ArrowLeft" || code === "ArrowRight";
        // the first card whose row starts in view (layout maths, no rects: the phone may be CSS-zoomed)
        const row = Math.max(0, Math.ceil((live.body.scrollTop - live.grid.offsetTop) / live.rowH));
        const p = Math.min(list.length - 1, row * live.cols);
        reveal(p);
        focusCell(p);
        cur = p;
        return true;
      }
      const from = Number(a!.dataset.k);
      let p = from + d;
      if (p < 0) {
        if (code === "ArrowUp" || code === "PageUp") {
          // above the first row: back to the controls (the sort button)
          live.body.querySelector<HTMLElement>(".bk-sort")?.focus();
          return true;
        }
        p = 0;
      }
      p = Math.min(list.length - 1, p);
      cur = p;
      reveal(p);
      focusCell(p);
      paint(); // drops the cell that just lost focus if it is out of view
      return true;
    },
    step: (i, d) => {
      const p = listPos.get(i);
      if (p === undefined) return null;
      const n = p + d;
      if (n < 0 || n >= list.length) return null;
      cur = n;
      return list[n];
    },
    pos: (i) => {
      const p = listPos.get(i);
      return p === undefined ? "" : `${(p + 1).toLocaleString("en")} / ${list.length.toLocaleString("en")}`;
    },
    copyFor: (c, i) => shown(c.c[k.ID[i]]),
  };
}
