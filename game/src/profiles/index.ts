/**
 * (profiles) Persistent characters: up to 4 per browser, each with its own look and save, skills that grow
 * from playing (src/sim/progress.ts), outfit rewards and a recovery code to move a character elsewhere.
 *
 * main.ts wiring (all marked "(profiles)"):
 *   const profiles = new Profiles({ titleSlot: title.slot, hudRoot, avatar, net, start: startTrip });
 *   startTrip(fresh): saved = profiles.activeSave() · after the state is made: profiles.begin(state, fresh)
 *   save():            profiles.save(state)
 * The phone gets a "Profile" app (character sheet + wardrobe): phone.extraApp = profiles.phoneApp(getState).
 */
import { day, deserialize, type SimState } from "../sim";
import { levelOf, MAX_LEVEL, progOf, REWARDS, SKILLS, xpFor } from "../sim/progress";
import { peeRecord } from "../sim/pee"; // (pee) hidden snow-art record

/** (pee) hidden record line: only once there is something to show */
function peeLine(s: SimState): string {
  const r = peeRecord(s);
  if (!r || !((r.art ?? 0) >= 1 || (r.lamps ?? 0) > 0 || (r.wins ?? 0) > 0)) return "";
  const bits = [`snow art ${(r.art ?? 0).toFixed(1)} m`, `longest ${(r.best ?? 0).toFixed(2)} m`];
  if (r.lamps) bits.push(`${r.lamps} lamp-post icicle${r.lamps > 1 ? "s" : ""}`);
  if (r.wins) bits.push(`${r.wins} distance contest${r.wins > 1 ? "s" : ""} won`);
  return `<br>${bits.join(" · ")}`;
}
import { styleOf } from "../sim/tricks";
import { saveIdentity } from "../net/identity";
import type { Net } from "../net";
import type { Avatar } from "../player/avatar";
import type { Look } from "../npc/rig";
import { effectiveLook, toRigLook, toWire, type CharLook } from "./look";
import { CharStore, MAX_CHARS, type CharMeta } from "./store";
import { LookPreview } from "./preview";
import { CodeDialog, Creator, guard, toggleWear } from "./ui";

export interface ProfilesOptions {
  /** the title screen's extra-controls slot (src/ui/screens.ts TitleScreen.slot) */
  titleSlot: HTMLElement;
  hudRoot: HTMLElement;
  avatar: Avatar;
  net: Net;
  /** start the trip for the active character (main.ts) */
  start: (fresh: boolean) => void;
  /** play the intro film again and come back to the title (main.ts); without it the title has no intro entry */
  watchIntro?: () => void;
  /** start the saved trip at the hotel's door (main.ts); `block` says why that save can't right now, or null */
  hotel?: { name: string; block: (save: string) => string | null; start: () => void };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export class Profiles {
  readonly store = new CharStore();
  private preview = new LookPreview();
  private creator: Creator;
  private codes: CodeDialog;
  private box: HTMLDivElement;
  private titleEl: HTMLElement;
  private portraits = new Map<string, { key: string; url: string }>();
  private renaming = "";
  // (titleui) the selected card's "⋯" manage menu: open/closed, and which in-menu confirmation it shows
  private menuOpen = false;
  private confirm: "" | "del" | "fresh" = "";
  /** (titleui) the net panel's "Play online" toggle, moved next to the Play button on every render */
  private online: HTMLElement | null = null;
  /** (titleui) after a render: what to focus ("card" = the selected card, "menu" = first menu item, "more" = the ⋯ button) */
  private focusNext: "" | "card" | "menu" | "more" = "";
  /** (titleui) a pointerdown outside the menu closed it: eat the click so the title's "click = play" doesn't fire */
  private swallow = false;
  /** the character being played (null on the title screen) */
  playing: CharMeta | null = null;
  /** main.ts: save and go back to the title ("Switch character") */
  onQuit: (() => void) | null = null;

  constructor(private o: ProfilesOptions) {
    this.titleEl = o.titleSlot.closest(".title") ?? o.titleSlot.parentElement!;
    this.titleEl.classList.add("pf-on");
    this.box = document.createElement("div");
    this.box.className = "pf-chars";
    const hint = o.titleSlot.previousElementSibling; // the "H controls · M map · O phone" line goes under the cards
    (hint?.tagName === "P" ? hint : o.titleSlot).before(this.box);
    guard(this.box);
    this.creator = new Creator(document.body, this.preview);
    this.codes = new CodeDialog(document.body);
    this.online = o.titleSlot.querySelector<HTMLElement>(".net-title"); // (titleui) mounted by Net before us
    this.wireTitleKeys(); // (titleui)
    this.render();
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviProfiles = this;
  }

  /** Save JSON for the active character (null = never played / no character). */
  activeSave(): string | null {
    const c = this.store.active;
    return c ? this.store.readSave(c.id) : null;
  }
  get hasActive(): boolean {
    return !!this.store.active;
  }
  /** Background click on the title / start without a character: open the creator instead. */
  ensure(): boolean {
    if (this.store.active) return true;
    void this.newCharacter();
    return false;
  }

  /** The trip starts: carry skills into a new trip, dress the avatar, tell the net who we are. */
  begin(state: SimState, fresh: boolean): void {
    const c = this.store.active;
    if (!c) return;
    this.playing = c;
    if (fresh) {
      const old = this.store.readSave(c.id);
      const prev = old ? deserialize(old) : null;
      const pp = prev ? (prev as SimState & { prog?: unknown }).prog : null;
      if (pp) {
        (state as SimState & { prog?: unknown }).prog = pp;
        const p = progOf(state);
        p.seen = { dist: state.record.distanceSkied, drinks: state.record.drinks, quests: 0, happen: 0 };
      }
    }
    if (!(state as SimState & { prog?: unknown }).prog) {
      // a save from before characters existed: what you already did counts (no level-up toasts)
      const p = progOf(state);
      p.xp.ski = Math.floor(state.record.distanceSkied / 50);
      p.xp.party = state.record.drinks * 15;
      p.xp.rep = ((state as SimState & { quests?: { total?: number } }).quests?.total ?? 0) * 70;
    }
    progOf(state);
    this.dress(state);
    this.store.update(c.id, { played: Date.now() });
    this.save(state);
  }

  /** Apply the active character's look (with worn rewards) to the avatar and the net identity. */
  dress(state: SimState | null): void {
    const c = this.playing ?? this.store.active;
    if (!c) return;
    const eff = effectiveLook(c.look, state ? progOf(state).unlocked : undefined);
    (this.o.avatar as unknown as { look: Look }).look = toRigLook(eff);
    const net = this.o.net;
    if (net.id.nick !== c.name) net.sendNick(c.name); // switched character while online: rename in the room
    const wire = toWire(eff);
    const changed = JSON.stringify(wire) !== JSON.stringify(net.id.look);
    net.id.look = wire;
    saveIdentity(net.id);
    if (changed) net.sendLook(); // live outfit change for the others in the room
  }

  save(state: SimState, json?: string): void {
    const c = this.playing;
    if (!c) return;
    this.store.writeSave(c.id, json ?? JSON.stringify({ ...state, events: [] }));
    const p = progOf(state);
    const levels: Record<string, number> = {};
    for (const k of SKILLS) levels[k.id] = levelOf(p.xp[k.id]);
    this.store.update(c.id, { sum: { day: day(state), money: Math.round(state.stats.money), levels } });
  }

  /** Back on the title screen (switch character): nobody is being played, refresh the cards. */
  toTitle(): void {
    this.playing = null;
    this.menuOpen = false; // (titleui)
    this.confirm = "";
    this.portraits.clear();
    this.render();
  }

  // ------------------------------------------------------------------ title screen

  private portrait(c: CharMeta): string {
    const key = JSON.stringify(c.look);
    const have = this.portraits.get(c.id);
    if (have && have.key === key) return have.url;
    let url = "";
    try {
      url = this.preview.portrait(toRigLook(effectiveLook(c.look)));
    } catch (e) {
      console.warn("[profiles] portrait failed", e);
    }
    this.portraits.set(c.id, { key, url });
    return url;
  }

  private summary(c: CharMeta): string {
    if (!c.sum) return this.store.readSave(c.id) ? "Trip in progress" : "New arrival";
    const best = Object.entries(c.sum.levels).sort((a, b) => b[1] - a[1])[0];
    const sk = best && best[1] > 0 ? ` · ${SKILLS.find((k) => k.id === best[0])?.name ?? ""} ${best[1]}` : "";
    return `Day ${c.sum.day} · €${c.sum.money}${sk}`;
  }

  // (titleui) Title redesign: one obvious action. Cards pick the character, the yellow PLAY button (or Enter,
  // or clicking the selected card) plays; everything else (look, rename, code, new trip, delete) sits in a
  // small "⋯" menu on the selected card. "Import a code" lives under the New character tile.
  render(): void {
    const list = this.store.list;
    if (!this.store.active && list.length) this.store.setActive(list[0].id);
    const act = this.store.active;
    if (!act) {
      this.menuOpen = false;
      this.confirm = "";
    }
    const hasSave = !!(act && this.store.readSave(act.id));
    const cards = list
      .map((c) => {
        const on = act?.id === c.id;
        const nm =
          this.renaming === c.id
            ? `<input class="pf-rename" data-rename="${c.id}" maxlength="16" value="${esc(c.name)}" spellcheck="false">`
            : `<div class="nm">${esc(c.name)}</div>`;
        const card = `<button class="pf-card ${on ? "on" : ""}" data-c="${c.id}" aria-pressed="${on}"><img alt="" src="${this.portrait(c)}">${nm}<div class="sub">${esc(this.summary(c))}</div></button>`;
        const more = on
          ? `<button class="pf-more ${this.menuOpen ? "open" : ""}" data-k="menu" aria-label="Manage ${esc(c.name)}" aria-haspopup="menu" aria-expanded="${this.menuOpen}" title="Manage character">⋯</button>`
          : "";
        return `<div class="pf-slot ${on ? "on" : ""}">${card}${more}${on && this.menuOpen ? this.menuHtml(c, hasSave) : ""}</div>`;
      })
      .join("");
    const add =
      list.length && list.length < MAX_CHARS
        ? `<div class="pf-slot pf-add"><button class="pf-card add" data-k="new"><span class="plus">+</span>New character<small>${list.length}/${MAX_CHARS} slots</small></button><button class="pf-link" data-k="import">or import a code</button></div>`
        : "";
    const acts = act
      ? `<button class="btn primary pf-play" data-k="play"><span class="tri"></span>${hasSave ? `Continue as ${esc(act.name)}` : `Play as ${esc(act.name)}`}</button>`
      : `<button class="btn primary pf-play" data-k="new"><span class="plus">+</span>Create character</button><button class="pf-link" data-k="import">or import a code</button>`;
    const first = !list.length ? `<div class="pf-first">Pick a name and a jacket. Everything else you earn on the slopes and in the bars.</div>` : "";
    const migrated = this.store.migrated
      ? `<div class="pf-note">Your earlier trip is now the character “${esc(list[0]?.name ?? "")}”. Nothing was lost.</div>`
      : "";
    this.box.classList.toggle("pf-empty", !list.length);
    const intro = this.o.watchIntro ? `<button class="pf-link pf-intro" data-k="intro">Watch the intro <kbd>I</kbd></button>` : "";
    // beside the cards, where a phone in landscape still has room (the row under Play is cut off there)
    const side = `${this.hotelHtml()}${intro}`;
    const row = list.length ? `<div class="pf-row">${cards}${add}${side ? `<div class="pf-side">${side}</div>` : ""}</div>` : first;
    this.box.innerHTML = `${row}<div class="pf-acts">${acts}<span class="pf-online"></span>${list.length ? "" : intro}</div>${migrated}`;
    if (this.online) this.box.querySelector(".pf-online")!.append(this.online); // (titleui) keep Net's checkbox + listeners

    this.box.querySelectorAll<HTMLButtonElement>("[data-c]").forEach((b) => {
      b.onclick = () => {
        if (this.renaming) return;
        if (this.store.active?.id === b.dataset.c) return this.play(); // clicking the selected card plays
        this.select(b.dataset.c!);
      };
    });
    const on = (k: string, f: () => void) => this.box.querySelectorAll<HTMLButtonElement>(`[data-k=${k}]`).forEach((b) => (b.onclick = f));
    const menuAct = (f: () => void) => () => {
      this.menuOpen = false;
      this.confirm = "";
      f();
    };
    on("new", () => void this.newCharacter());
    on("play", () => this.play());
    on("intro", () => this.watchIntro());
    on("hotel", () => this.startAtHotel());
    on("menu", () => this.toggleMenu());
    on("no", () => {
      this.confirm = "";
      this.focusNext = "menu";
      this.render();
    });
    on("fresh", () => {
      if (this.confirm !== "fresh") {
        this.confirm = "fresh";
        this.focusNext = "menu";
        return this.render();
      }
      menuAct(() => this.o.start(true))();
    });
    on(
      "edit",
      menuAct(() => void this.editLook()),
    );
    on(
      "ren",
      menuAct(() => {
        this.renaming = act!.id;
        this.render();
      }),
    );
    on(
      "code",
      menuAct(() => {
        this.render();
        void this.exportCode();
      }),
    );
    on("import", () =>
      this.codes.ask(async (code) => {
        try {
          const c = await this.store.importCode(code);
          this.render();
          this.o.hudRoot.dispatchEvent(new CustomEvent("profiles:imported", { detail: c.id }));
          return null;
        } catch (e) {
          return e instanceof Error ? e.message : String(e);
        }
      }),
    );
    on("del", () => {
      if (this.confirm !== "del") {
        this.confirm = "del";
        this.focusNext = "menu";
        return this.render();
      }
      menuAct(() => {
        this.store.remove(act!.id);
        this.render();
      })();
    });
    const ren = this.box.querySelector<HTMLInputElement>("input[data-rename]");
    if (ren) {
      ren.focus();
      ren.select();
      const commit = (ok: boolean) => {
        if (!this.renaming) return;
        if (ok) this.store.update(this.renaming, { name: ren.value });
        this.renaming = "";
        this.render();
      };
      ren.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commit(true);
        if (e.key === "Escape") commit(false);
      });
      ren.addEventListener("blur", () => commit(true));
      ren.addEventListener("click", (e) => e.stopPropagation());
    }
    // (titleui) the menu opens to the right of the card; flip it left if that would leave the screen
    const menu = this.box.querySelector<HTMLElement>(".pf-menu");
    if (menu && menu.getBoundingClientRect().right > innerWidth - 6) menu.classList.add("flip");
    const f = this.focusNext;
    this.focusNext = "";
    if (f === "card") this.box.querySelector<HTMLElement>(".pf-card.on")?.focus();
    else if (f === "more") this.box.querySelector<HTMLElement>(".pf-more")?.focus();
    else if (f === "menu") this.box.querySelector<HTMLElement>(".pf-menu button")?.focus();
  }

  /** (titleui) the selected card's manage menu (or its delete / new-trip confirmation) */
  private menuHtml(c: CharMeta, hasSave: boolean): string {
    const nm = esc(c.name);
    let body: string;
    if (this.confirm === "del")
      body = `<div class="pf-confirm"><b>Delete ${nm}?</b><span>Their trip, skills and outfits are gone for good. Save a code first if unsure.</span>
        <div class="row"><button class="pf-mi" data-k="no">Cancel</button><button class="pf-mi warn" data-k="del">Delete</button></div></div>`;
    else if (this.confirm === "fresh")
      body = `<div class="pf-confirm"><b>Start a new trip?</b><span>Back to the airport: money, items and quests reset. Skills and outfits stay.</span>
        <div class="row"><button class="pf-mi" data-k="no">Cancel</button><button class="pf-mi go" data-k="fresh">New trip</button></div></div>`;
    else
      body =
        `<button class="pf-mi" data-k="edit" role="menuitem">Change look</button>` +
        `<button class="pf-mi" data-k="ren" role="menuitem">Rename</button>` +
        `<button class="pf-mi" data-k="code" role="menuitem">Save code<small>move to another device</small></button>` +
        (hasSave ? `<button class="pf-mi" data-k="fresh" role="menuitem">New trip<small>start over, keep skills</small></button>` : "") +
        `<button class="pf-mi warn" data-k="del" role="menuitem">Delete…</button>`;
    return `<div class="pf-menu" role="menu">${body}</div>`;
  }

  /** (titleui) play the selected character (continue its trip, or start one) */
  private play(): void {
    const act = this.store.active;
    if (!act) return void this.newCharacter();
    this.menuOpen = false;
    this.confirm = "";
    this.o.start(!this.store.readSave(act.id));
  }

  /** A new trip starts at the hotel anyway, so the entry is only there for a saved one. */
  private hotelHtml(): string {
    const h = this.o.hotel;
    const save = this.activeSave();
    if (!h || !save) return "";
    const why = h.block(save);
    return why
      ? `<button class="pf-link pf-hotel" data-k="hotel" disabled>Start at ${esc(h.name)} <small>${esc(why)}</small></button>`
      : `<button class="pf-link pf-hotel" data-k="hotel">Start at ${esc(h.name)} <kbd>K</kbd></button>`;
  }

  private startAtHotel(): void {
    const h = this.o.hotel;
    const save = this.activeSave();
    if (!h || !save || h.block(save)) return;
    this.menuOpen = false;
    this.confirm = "";
    h.start();
  }

  private watchIntro(): void {
    if (!this.o.watchIntro) return;
    this.menuOpen = false;
    this.confirm = "";
    this.render();
    this.o.watchIntro();
  }

  private select(id: string, focus = false): void {
    this.menuOpen = false;
    this.confirm = "";
    this.store.setActive(id);
    if (focus) this.focusNext = "card";
    this.render();
  }

  private toggleMenu(open = !this.menuOpen): void {
    this.menuOpen = open;
    this.confirm = "";
    this.focusNext = open ? "menu" : "more";
    this.render();
  }

  /** (titleui) keyboard on the title: ←/→ pick a character, Enter plays, Esc closes the menu, ↑/↓ walk the menu.
   *  Capture phase on window: the box itself swallows keys (guard) so they never reach the game. */
  private wireTitleKeys(): void {
    const titleUp = () =>
      this.titleEl.classList.contains("show") && !this.playing && !this.creator.isOpen && !document.querySelector(".pf-code.show, .overlay.help.show");
    addEventListener(
      "keydown",
      (e) => {
        if (!titleUp() || (e.repeat && e.key === "Enter")) return;
        const t = e.target as HTMLElement | null;
        if (t && ((t.tagName === "INPUT" && (t as HTMLInputElement).type === "text") || t.tagName === "TEXTAREA")) return;
        const inBox = !!t && this.box.contains(t) && t.tagName === "BUTTON";
        if (e.key === "Escape" && this.menuOpen) {
          e.preventDefault();
          if (this.confirm) {
            this.confirm = "";
            this.focusNext = "menu";
            this.render();
          } else this.toggleMenu(false);
          return;
        }
        if (this.menuOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          const items = [...this.box.querySelectorAll<HTMLElement>(".pf-menu button")];
          const i = items.indexOf(document.activeElement as HTMLElement);
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          return;
        }
        if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !this.renaming) {
          const list = this.store.list;
          if (!list.length) return;
          e.preventDefault();
          const i = list.findIndex((c) => c.id === this.store.active?.id);
          const n = (i + (e.key === "ArrowRight" ? 1 : -1) + list.length) % list.length;
          this.select(list[n].id, true);
          return;
        }
        if (e.code === "KeyK" && !e.repeat && !this.menuOpen && !this.renaming && this.o.hotel) {
          e.preventDefault();
          e.stopPropagation();
          this.startAtHotel();
          return;
        }
        if (e.code === "KeyI" && !e.repeat && !this.menuOpen && !this.renaming && this.o.watchIntro) {
          e.preventDefault();
          e.stopPropagation();
          this.watchIntro();
          return;
        }
        if (e.key === "Enter" && !inBox && !this.menuOpen && !this.renaming) {
          e.preventDefault();
          e.stopPropagation();
          this.play();
        }
      },
      true,
    );
    // a press outside the open menu closes it; on the backdrop it must not also start the game
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.menuOpen) return;
        const t = e.target as Node;
        const m = this.box.querySelector(".pf-menu"),
          more = this.box.querySelector(".pf-more");
        if (m?.contains(t) || more?.contains(t)) return;
        if (!this.box.contains(t)) this.swallow = true;
        this.menuOpen = false;
        this.confirm = "";
        // just drop the menu (no re-render): a click on another card / Play must still land on a live element
        m?.remove();
        more?.classList.remove("open");
      },
      true,
    );
    this.titleEl.addEventListener(
      "click",
      (e) => {
        if (!this.swallow) return;
        this.swallow = false;
        e.stopPropagation();
      },
      true,
    );
  }

  private unlockedOf(id: string): string[] {
    const s = this.store.readSave(id);
    const st = s ? deserialize(s) : null;
    return st ? progOf(st).unlocked : [];
  }

  async newCharacter(): Promise<void> {
    if (this.store.full) return;
    const r = await this.creator.open();
    if (!r) return;
    this.store.create(r.name, r.look);
    this.render();
  }

  private async editLook(): Promise<void> {
    const c = this.store.active;
    if (!c) return;
    const r = await this.creator.open({ name: c.name, look: c.look, unlocked: this.unlockedOf(c.id) });
    if (!r) return;
    this.store.update(c.id, { name: r.name, look: r.look });
    this.render();
  }

  private async exportCode(): Promise<void> {
    const c = this.store.active;
    if (!c) return;
    try {
      this.codes.show(c.name, await this.store.exportCode(c.id));
    } catch (e) {
      console.warn("[profiles] export failed", e);
    }
  }

  // ------------------------------------------------------------------ in game: character sheet (phone app)

  /** Phone app (src/player/phone.ts extraApp): character sheet + wardrobe. */
  phoneApp(getState: () => SimState): { name: string; sub: string; color: string; readonly title: string; foot: string; render: (body: HTMLElement) => void } {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return {
      name: "Profile",
      sub: "skills · wardrobe",
      color: "#5e4e6a",
      get title() {
        return self.playing?.name ?? "Profile";
      },
      foot: "Skills grow slowly as you play.",
      render: (body) => this.renderSheet(body, getState()),
    };
  }

  renderSheet(body: HTMLElement, s: SimState): void {
    const c = this.playing;
    const p = progOf(s);
    const skills = SKILLS.map((k) => {
      const xp = p.xp[k.id];
      const lv = levelOf(xp);
      const lo = xpFor(lv),
        hi = xpFor(Math.min(MAX_LEVEL, lv + 1));
      const pct = lv >= MAX_LEVEL ? 100 : Math.max(0, Math.min(100, ((xp - lo) / (hi - lo)) * 100));
      return `<div class="sk"><b>${k.name}</b><span class="lv">${lv}${lv >= MAX_LEVEL ? " max" : ""}</span><span class="bar"><i style="width:${pct.toFixed(0)}%"></i></span><small>${lv ? k.bonus(lv / MAX_LEVEL) : `Grows with ${k.how}.`}</small></div>`;
    }).join("");
    const wear = c?.look.wear ?? [];
    const rewards = REWARDS.map((r) => {
      const got = p.unlocked.includes(r.id);
      return got
        ? `<div class="rw"><span class="n">${esc(r.name)}</span><button data-wear="${r.id}" class="${wear.includes(r.id) ? "" : "off"}">${wear.includes(r.id) ? "Wearing" : "Wear"}</button></div>`
        : `<div class="rw locked"><span class="n">${esc(r.name)}</span><span>${esc(r.need)}</span></div>`;
    }).join("");
    const q = (s as SimState & { quests?: { total?: number } }).quests?.total ?? 0;
    const st = styleOf(s);
    body.innerHTML = `<div class="pf-sheet">${skills}
      <div class="ph-sec" style="margin-top:8px">Wardrobe</div>${rewards}
      <div class="ph-sec" style="margin-top:8px">Record</div>
      <div class="ph-sec" style="margin-top:8px">Character</div>
      <div class="rw"><span class="n">Saved. Play someone else?</span><button data-quit>Switch character</button></div>
      <div class="st">Day ${day(s)} · quests ${q} · drinks ${s.record.drinks}<br>${(s.record.distanceSkied / 1000).toFixed(1)} km skied · top ${Math.round(s.record.topSpeed * 3.6)} km/h · best combo ${st.best}${peeLine(s)}</div></div>`;
    const quit = body.querySelector<HTMLButtonElement>("[data-quit]");
    if (quit) quit.onclick = () => this.onQuit?.();
    body.querySelectorAll<HTMLButtonElement>("[data-wear]").forEach((b) => {
      b.onclick = () => {
        if (!c) return;
        const look: CharLook = { ...c.look, wear: [...c.look.wear] };
        toggleWear(look, b.dataset.wear!);
        this.store.update(c.id, { look });
        this.dress(s);
        this.renderSheet(body, s);
      };
    });
  }
}
