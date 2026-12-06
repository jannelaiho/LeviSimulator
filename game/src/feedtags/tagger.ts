/**
 * Frostagram tags and post banners, the glue: the tag row in the post sheet (room-mates as chips, nearest first,
 * by click, tap or a number key) and the phone banner a new post raises (src/ui/notif.ts). It adds no panel of its
 * own and no setting: the banner follows "Phone notifications" and Do-not-disturb, and skips muted players.
 */
import type { Net } from "../net";
import { cleanNick, FEED_TAG_MAX, readPostPush } from "../net/feedProto";
import type { FeedTagging } from "../player/frostafeed";
import { notify } from "../ui/notif";
import { readVoiceMutes, voiceMutesKey } from "../voice/mutes";
import { chipRefuge, chipStep, postNotice, tagCandidates, toggleTag } from "./rules";

const CSS = `
.fg-sheet .fg-tagrow{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.fg-sheet .fg-tagrow>span{font:700 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-right:2px}
.fg-sheet .fg-tagrow button{display:inline-flex;align-items:center;gap:5px;padding:5px 8px 4px;font:600 13px/1 var(--f-body);letter-spacing:0;text-transform:none;max-width:190px}
.fg-sheet .fg-tagrow button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-sheet .fg-tagrow button.on{background:var(--sign);color:var(--ink)}
.fg-sheet .fg-tagrow kbd{font:700 11px/1 var(--f-body);padding:1px 4px;border:1.5px solid currentColor;border-radius:3px}
.fg-sheet:has(input:focus) .fg-tagrow kbd.n,.fg-sheet:not(:has(input:focus)) .fg-tagrow kbd.tab{display:none}
html.touch .fg-sheet .fg-tagrow kbd{display:none}
html.touch .fg-sheet .fg-tagrow button{padding:8px 10px 7px}
`;

export interface FeedTagsOptions {
  net: Net;
  /** the local player's position (m) */
  pos: () => { x: number; z: number };
  /** the character being played (its voice mutes) */
  profileId: () => string;
  /** my own post ids · the newest post id seen in the feed */
  mine: (id: number) => boolean;
  seen: () => number;
}

export class FeedTags implements FeedTagging {
  /** the picker's nicks, in key order (1 = first) */
  offered: string[] = [];
  /** picked for the post being made */
  picked: string[] = [];
  private row: HTMLElement | null = null;
  /** tests: what each push decided ("tag" / "post" / "none") */
  readonly log: string[] = [];

  constructor(private o: FeedTagsOptions) {
    if (!document.getElementById("feedtags-css")) {
      const st = document.createElement("style");
      st.id = "feedtags-css";
      st.textContent = CSS;
      document.head.append(st);
    }
  }

  // ------------------------------------------------------------------ the picker

  offer(row: HTMLElement): void {
    this.row = row;
    this.picked = [];
    const players: { nick: string; x: number; z: number }[] = [];
    for (const r of this.o.net.remotes.map.values()) players.push({ nick: r.nick, x: r.cur?.x ?? 1e9, z: r.cur?.z ?? 1e9 });
    const me = this.o.pos();
    this.offered = tagCandidates(players, me.x, me.z, this.o.net.id.nick);
    row.textContent = "";
    if (!this.offered.length) return;
    // while the caption has the keys the number keys type into it: the chips' keys show once Tab has left it
    const label = document.createElement("span");
    label.textContent = `Tag up to ${FEED_TAG_MAX}`;
    const tab = document.createElement("kbd");
    tab.className = "tab";
    tab.textContent = "Tab";
    row.append(label, tab);
    this.offered.forEach((nick, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.tag = nick;
      b.innerHTML = `<kbd class="n">${i + 1}</kbd><span></span>`;
      b.querySelector("span")!.textContent = nick;
      b.title = `Tag ${nick}`;
      b.onclick = () => this.toggle(nick);
      // Space on a focused chip tags it. Enter posts, as everywhere on the sheet: the button must not also click.
      // Tab / Shift+Tab go chip to chip and back to the caption (the game cancels Tab on the window).
      b.onkeydown = (e) => {
        if (e.code === "Enter" || e.code === "NumpadEnter") return void e.preventDefault();
        if (e.code === "Tab") {
          e.preventDefault();
          e.stopPropagation();
          this.focusChip(chipStep(this.enabled(), i, e.shiftKey ? -1 : 1));
          return;
        }
        if (e.code !== "Space") return;
        e.preventDefault();
        e.stopPropagation();
        this.toggle(nick);
      };
      row.append(b);
    });
    this.paint();
  }

  /** Number keys 1–6 toggle the chip with that key (the sheet hands over keys while the caption is not focused: Tab leaves it). */
  key(code: string): boolean {
    const d = /^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1];
    if (!d) return false;
    const nick = this.offered[Number(d) - 1];
    if (nick) this.toggle(nick);
    return !!nick;
  }

  body(): { tags: string[]; ft: string } | null {
    return this.picked.length ? { tags: [...this.picked], ft: this.o.net.feedToken } : null;
  }

  toggle(nick: string): void {
    toggleTag(this.picked, nick);
    this.paint();
  }

  private paint(): void {
    if (!this.row) return;
    const full = this.picked.length >= FEED_TAG_MAX;
    const chips = this.row.querySelectorAll<HTMLButtonElement>("button[data-tag]");
    let lost = -1;
    chips.forEach((b, i) => {
      const on = this.picked.includes(b.dataset.tag ?? "");
      b.classList.toggle("on", on);
      const off = full && !on;
      if (off && !b.disabled && document.activeElement === b) lost = i;
      b.disabled = off;
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    // a focused chip that was just disabled would drop focus to the page, where the game cancels Tab
    if (lost >= 0) this.focusChip(chipRefuge(this.enabled(), lost));
  }

  /** Which chips can take focus, in key order. */
  private enabled(): boolean[] {
    return this.row ? Array.from(this.row.querySelectorAll<HTMLButtonElement>("button[data-tag]"), (b) => !b.disabled) : [];
  }

  /** Focus chip `i`, or the caption for -1. */
  private focusChip(i: number): void {
    const target = i >= 0 ? this.row?.querySelectorAll<HTMLButtonElement>("button[data-tag]")[i] : this.row?.closest(".fg-sheet")?.querySelector("input");
    target?.focus();
  }

  // ------------------------------------------------------------------ the banner

  /** the storage key of the voice mutes the banners follow (tests write it) */
  mutesKey(): string {
    return voiceMutesKey(this.o.profileId());
  }

  post(m: unknown[], viewOpen: boolean): boolean {
    const p = readPostPush(m);
    if (!p) return false;
    const nick = cleanNick(p.nick) || "Someone";
    const mutes = readVoiceMutes(this.o.profileId());
    const kind = postNotice(p, {
      nick: this.o.net.id.nick,
      mine: this.o.mine,
      muted: (n) => mutes.has(n.toLowerCase()),
      seen: this.o.seen(),
      viewOpen,
    });
    this.log.push(kind ?? "none");
    if (kind === "tag")
      notify({
        app: "feed",
        key: "feed.tag",
        text: `${nick} tagged you in a photo`,
        many: (n) => `You were tagged in ${n} photos`,
        item: p.id,
        prio: 1,
        drops: "feed.post",
      });
    else if (kind === "post")
      notify({ app: "feed", key: "feed.post", text: `${nick} posted a photo`, many: (n) => `${n} new photos on Frostagram`, item: p.id });
    return true;
  }
}
