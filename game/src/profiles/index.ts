import { keyText, withKeyLayout } from "../ui/keyLayout";
import { phoneRoute } from "../ui/hints";
import { usingKeys } from "../ui/panelKeys";
import { day, deserialize, type SimState } from "../sim";
import { toast } from "../sim/state";
import { levelOf, MAX_LEVEL, progOf, REWARDS, SKILLS, xpFor } from "../sim/progress";
import { peeRecord } from "../sim/pee";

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
import { grants } from "../net/nickAsks";
import { nameTrouble } from "../net/protocol";
import type { Net } from "../net";
import type { Avatar } from "../player/avatar";
import { effectiveLook, toRigLook, toWire, type CharLook } from "./look";
import { pageMemory } from "./keptJson";
import { CharStore, MAX_CHARS, type CharMeta } from "./store";
import { LookPreview } from "./preview";
import { CodeDialog, Creator, guard, toggleWear } from "./ui";
import { showGiftScreen } from "../gift/screen";
import { renderFeedback } from "../feedback/form";
import { codeValid, GIFT_IDS, giftEligible } from "../gift/gift";
import { showCloudKey } from "../cloudsave/proto";
import { CloudSync } from "../cloudsave/sync";
import { refreshTodayLines } from "../menu/todayLines";
import { escapeHtml } from "../ui/escapeHtml.ts";

export interface Carry {
  read(id: string): unknown;
  write(id: string, v: unknown): void;
}

const LEAVE_WAIT_MS = 2500;

export type StartHow = "play" | "fresh" | "hotel" | "fly";

export interface ProfilesOptions {
  titleSlot: HTMLElement;
  hudRoot: HTMLElement;
  avatar: Avatar;
  net: Net;
  start: (fresh: boolean) => void;
  unsaved?: () => void;
  /** Another tab is about to play this character: the last chance to save. */
  lastSave?: () => boolean;
  /** Another tab plays this character now; nothing of this page is saved any more. */
  taken?: (id: string, name: string, saved: boolean) => void;
  needsNewPage?: (how: StartHow) => boolean;
  /** Leaves for a page that starts this trip by itself; false when it cannot. */
  openNewPage?: (how: StartHow, id: string) => boolean;
  controls?: { enabled: boolean; unlock(): void };
  watchIntro?: () => void;
  hotel?: { name: string; block: (save: string) => string | null; start: () => void };
}

export class Profiles {
  readonly store = new CharStore();
  private preview = new LookPreview();
  private creator: Creator;
  private codes: CodeDialog;
  private box: HTMLDivElement;
  private titleEl: HTMLElement;
  private portraits = new Map<string, { key: string; url: string }>();
  private renaming = "";
  private menuOpen = false;
  private confirm: "" | "del" | "fresh" = "";
  private online: HTMLElement | null = null;
  private focusNext: "" | "card" | "menu" | "more" | "play" = "";
  private swallow = false;
  playing: CharMeta | null = null;
  onQuit: (() => void) | null = null;
  readonly sections: ((s: SimState) => string)[] = [];
  private links: { code: string; key: string; label: string; run: () => void }[] = [];
  private carries = new Map<string, Carry>();
  private pendingCarry = new Map<string, Map<string, unknown>>();
  readonly cloud: CloudSync | null = null;
  private toldCodes: string[] = [];
  private starting = false;
  /** the character and name the room was last asked for */
  private named = "";
  private warned = false;
  /** The next start asked to fly in to the airport. */
  flyIn = false;
  private cameBack = false;

  constructor(private o: ProfilesOptions) {
    this.titleEl = o.titleSlot.closest(".title") ?? o.titleSlot.parentElement!;
    this.titleEl.classList.add("pf-on");
    this.box = document.createElement("div");
    this.box.className = "pf-chars";
    const hint = o.titleSlot.previousElementSibling;
    (hint?.tagName === "P" ? hint : o.titleSlot).before(this.box);
    guard(this.box);
    this.creator = new Creator(document.body, this.preview);
    this.codes = new CodeDialog(document.body);
    this.cloud = new CloudSync({ store: this.store, extra: (id) => this.extra(id), adopt: (id, x) => this.adopt(id, x), noted: () => this.noted() });
    this.shareWithTabs();
    this.online = o.titleSlot.querySelector<HTMLElement>(".net-title");
    this.wireTitleKeys();
    withKeyLayout(() => this.noted());
    o.net.onOwnNick = (name) => this.ownNick(name);
    if (location.search.includes("debug")) Object.assign(window, { __leviProfiles: this });
  }

  private shareWithTabs(): void {
    const { o, store } = this;
    pageMemory.old = () => store.outdated;
    store.onAsked = () => {
      const saved = o.lastSave?.() ?? true;
      pageMemory.write();
      return saved;
    };
    store.onTaken = (id, saved) => o.taken?.(id, store.list.find((c) => c.id === id)?.name ?? "This character", saved);
  }

  carry(name: string, c: Carry): void {
    this.carries.set(name, c);
    const waiting = this.pendingCarry.get(name);
    if (!waiting) return;
    this.pendingCarry.delete(name);
    for (const [id, v] of waiting) if (this.store.list.some((x) => x.id === id)) c.write(id, v);
  }

  private extra(id: string): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [name, c] of this.carries) {
      const v = c.read(id);
      if (v !== undefined) out[name] = v;
    }
    for (const [name, m] of this.pendingCarry) if (m.has(id)) out[name] = m.get(id);
    return out;
  }

  private adopt(id: string, extra: Record<string, unknown>): void {
    for (const [name, v] of Object.entries(extra)) {
      const c = this.carries.get(name);
      if (c) c.write(id, v);
      else {
        let m = this.pendingCarry.get(name);
        if (!m) this.pendingCarry.set(name, (m = new Map()));
        m.set(id, v);
      }
    }
  }

  activeSave(): string | null {
    const c = this.store.active;
    return c ? this.store.readSave(c.id) : null;
  }
  get hasActive(): boolean {
    return !!this.store.active;
  }
  choose(id: string): boolean {
    if (this.store.active?.id !== id) this.select(id);
    return this.store.active?.id === id;
  }
  ensure(): boolean {
    if (this.store.active) return true;
    void this.newCharacter();
    return false;
  }

  begin(state: SimState, fresh: boolean): void {
    const c = this.store.active;
    if (!c) return;
    this.playing = c;
    this.warned = false;
    this.store.playing = c.id;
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
      const p = progOf(state);
      p.xp.ski = Math.floor(state.record.distanceSkied / 50);
      p.xp.party = state.record.drinks * 15;
      p.xp.rep = ((state as SimState & { quests?: { total?: number } }).quests?.total ?? 0) * 70;
    }
    progOf(state);
    if (giftEligible(c.name, progOf(state).unlocked))
      showGiftScreen(document.body, { claim: () => this.claimGift(state), equip: () => this.equipGift(state) }, this.o.controls);
    this.dress(state);
    this.store.update(c.id, { played: Date.now() });
    this.save(state);
  }

  private claimGift(s: SimState): void {
    const p = progOf(s);
    for (const id of GIFT_IDS) if (!p.unlocked.includes(id)) p.unlocked.push(id);
    this.save(s);
  }

  private equipGift(s: SimState): void {
    this.wear(s, GIFT_IDS);
  }

  wear(s: SimState, ids: readonly string[]): void {
    const c = this.playing;
    if (!c) return;
    const look: CharLook = { ...c.look, wear: [...c.look.wear] };
    for (const id of ids) if (!look.wear.includes(id)) toggleWear(look, id);
    this.store.update(c.id, { look });
    this.dress(s);
    this.save(s);
  }

  private ownNick(name: string): void {
    if (!this.playing) return;
    this.store.update(this.playing.id, { name });
    this.named = `${this.playing.id}:${name}`;
  }

  dress(state: SimState | null): void {
    const c = this.playing ?? this.store.active;
    if (!c) return;
    const eff = effectiveLook(c.look, state ? progOf(state).unlocked : undefined);
    this.o.avatar.look = toRigLook(eff);
    const net = this.o.net;
    const named = `${c.id}:${c.name}`;
    // the room may have added a number: dressing again is no reason to ask for the name again
    const asked = this.named === named;
    if (asked ? !grants(c.name, net.id.nick) : net.id.nick !== c.name || net.nickRefused) net.sendNick(c.name);
    this.named = named;
    const wire = toWire(eff);
    const changed = JSON.stringify(wire) !== JSON.stringify(net.id.look);
    net.id.look = wire;
    saveIdentity(net.id);
    if (changed) net.sendLook();
  }

  save(state: SimState, json?: string): boolean {
    const c = this.playing;
    if (!c) return false;
    const kept = this.store.writeSave(c.id, json ?? JSON.stringify({ ...state, events: [] }));
    if (!kept && !this.warned && !this.store.taken) this.o.unsaved?.();
    this.warned = !kept;
    if (!kept) return false;
    const p = progOf(state);
    const levels: Record<string, number> = {};
    for (const k of SKILLS) levels[k.id] = levelOf(p.xp[k.id]);
    this.store.update(c.id, { sum: { day: day(state), money: Math.floor(state.stats.money), levels } });
    this.cloud?.saved(c, document.hidden);
    return true;
  }

  private startWith(how: StartHow, run: () => void): void {
    if (this.starting) return;
    const chosen = this.store.active;
    this.store.refresh();
    if (chosen && this.store.active !== chosen) return this.refuseStart();
    this.busyStarting(true);
    const btn = this.box.querySelector<HTMLButtonElement>(".pf-play");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Checking backup…";
    }
    void this.beforeStart(how)
      .catch((e) => (console.warn("[profiles] checks before play failed", e), false))
      .then((left) => {
        if (left) return;
        this.busyStarting(false);
        if (this.store.active === chosen) run();
        else this.refuseStart();
      });
  }

  private refuseStart(): void {
    this.flyIn = false;
    this.render();
  }

  private busyStarting(on: boolean): void {
    this.starting = on;
    this.box.inert = on;
  }

  private async beforeStart(how: StartHow): Promise<boolean> {
    const c = this.store.active;
    if (!c) return false;
    this.cloud?.told(this.toldCodes);
    this.toldCodes = [];
    await this.store.askOtherTabs(c.id);
    if (await this.toNewPage(how, c)) return true;
    if (!this.cloud) return false;
    await this.cloud.beforePlay(c).catch((e) => console.warn("[cloudsave] check before play failed", e));
    this.refreshSummary(c);
    // the check may have brought a newer trip from another device
    return this.toNewPage(how, c);
  }

  private async toNewPage(how: StartHow, c: CharMeta): Promise<boolean> {
    const o = this.o;
    // a character that storage would not take lives in this page only
    // one reload is enough even beside a tab of an older version, which goes on saving
    const old = !this.cameBack && this.store.playedElsewhere(c.id);
    if ((!old && !o.needsNewPage?.(how)) || !this.store.isStored(c.id)) return false;
    await this.cloud?.settled(LEAVE_WAIT_MS);
    return !!o.openNewPage?.(how, c.id);
  }

  private refreshSummary(c: CharMeta): void {
    const s = this.store.readSave(c.id);
    const st = s ? deserialize(s) : null;
    if (!st) return;
    const p = progOf(st);
    const levels: Record<string, number> = {};
    for (const k of SKILLS) levels[k.id] = levelOf(p.xp[k.id]);
    this.store.update(c.id, { sum: { day: day(st), money: Math.floor(st.stats.money), levels } });
  }

  private noted(): void {
    if (!this.playing && !this.starting && !this.renaming && !this.menuOpen) this.render();
  }

  toTitle(): void {
    if (this.playing) pageMemory.write();
    this.playing = null;
    this.cameBack = false;
    this.named = "";
    this.flyIn = false;
    this.store.playing = null;
    this.preview.restore();
    this.menuOpen = false;
    this.confirm = "";
    // Keep them across title transitions to avoid rerendering every 3D portrait on mobile GPUs.
    this.render();
  }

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

  render(): void {
    const list = this.store.list;
    if (!this.store.active && list.length) this.store.setActive(list[0].id);
    const act = this.store.active;
    if (!act) {
      this.menuOpen = false;
      this.confirm = "";
    }
    const hasSave = !!(act && this.store.readSave(act.id));
    this.renderMarkup(list, act, hasSave);
    this.bindHandlers(act);
    this.bindRename();
    this.flipMenu();
    this.applyFocus();
    refreshTodayLines();
  }

  private renderMarkup(list: readonly CharMeta[], act: CharMeta | null, hasSave: boolean): void {
    const cards = list
      .map((c) => {
        const on = act?.id === c.id;
        const nm =
          this.renaming === c.id
            ? `<input class="pf-rename" data-rename="${c.id}" maxlength="16" value="${escapeHtml(c.name)}" spellcheck="false">`
            : `<div class="nm">${escapeHtml(c.name)}</div>`;
        const card = `<button class="pf-card ${on ? "on" : ""}" data-c="${c.id}" aria-pressed="${on}"><img alt="" src="${this.portrait(c)}">${nm}<div class="sub">${escapeHtml(this.summary(c))}</div></button>`;
        const more = on
          ? `<button class="pf-more ${this.menuOpen ? "open" : ""}" data-k="menu" aria-label="Manage ${escapeHtml(c.name)}" aria-haspopup="menu" aria-expanded="${this.menuOpen}" title="Manage character">⋯</button>`
          : "";
        return `<div class="pf-slot ${on ? "on" : ""}">${card}${more}${on && this.menuOpen ? this.menuHtml(c, hasSave) : ""}</div>`;
      })
      .join("");
    const add =
      list.length && list.length < MAX_CHARS
        ? `<div class="pf-slot pf-add"><button class="pf-card add" data-k="new"><span class="plus">+</span>New character<small>${list.length}/${MAX_CHARS} slots</small></button><button class="pf-link" data-k="import">or import a code</button></div>`
        : "";
    const acts = act
      ? `<button class="btn primary pf-play" data-k="play"><span class="tri"></span>${hasSave ? `Continue as ${escapeHtml(act.name)}` : `Play as ${escapeHtml(act.name)}`}</button>`
      : `<button class="btn primary pf-play" data-k="new"><span class="plus">+</span>Create character</button><button class="pf-link" data-k="import">or import a code</button>`;
    const first = !list.length ? `<div class="pf-first">Pick a name and a jacket. Everything else you earn on the slopes and in the bars.</div>` : "";
    const split = this.store.migrated ? [] : (this.cloud?.untold() ?? []);
    this.toldCodes = split.map((c) => c.id);
    const migrated = this.store.migrated
      ? `<div class="pf-note">Your earlier trip is now the character “${escapeHtml(list[0]?.name ?? "")}”. Nothing was lost.</div>`
      : split.map((c) => this.splitNote(c)).join("");
    this.box.classList.toggle("pf-empty", !list.length);
    const intro = this.o.watchIntro ? `<button class="pf-link pf-intro" data-k="intro">Watch the intro <kbd>${keyText("I")}</kbd></button>` : "";
    const extra = this.links.map((l, i) => `<button class="pf-link pf-x" data-x="${i}">${escapeHtml(l.label)} <kbd>${keyText(l.key)}</kbd></button>`).join("");
    const side = `${this.hotelHtml()}${intro}${extra}`;
    const row = list.length ? `<div class="pf-row">${cards}${add}${side ? `<div class="pf-side">${side}</div>` : ""}</div>` : first;
    this.box.innerHTML = `${row}<div class="pf-acts">${acts}<span class="pf-online"></span>${list.length ? "" : intro + extra}</div>${migrated}`;
    if (this.online) this.box.querySelector(".pf-online")!.append(this.online);
  }

  private splitNote(c: CharMeta): string {
    const trips = this.cloud?.otherTrips(c) ?? [];
    const own = `${escapeHtml(c.name)} was also played on another device, and both trips are kept. This one now has its own recovery code (Save code in the ⋯ menu)`;
    if (!trips.length) return `<div class="pf-note">${own}.</div>`;
    const codes = trips.map((key) => `<span class="pf-oldkey">${showCloudKey(key)}</span>`).join(" and ");
    const bring = this.store.full ? "" : ` <button class="pf-link" data-bring="${trips.at(-1)}">Bring it in as another character</button>`;
    return `<div class="pf-note">${own}; the other is under ${codes}.${bring}</div>`;
  }

  private async bringTrip(b: HTMLButtonElement): Promise<void> {
    if (this.starting) return;
    b.textContent = "Bringing it in…";
    // nothing else on the title may change the characters, or draw this button anew, before the answer
    this.busyStarting(true);
    const why = await this.importFromCode(b.dataset.bring!);
    this.busyStarting(false);
    if (!why) return;
    b.textContent = why;
    b.focus();
  }

  private bindHandlers(act: CharMeta | null): void {
    this.box.querySelectorAll<HTMLButtonElement>("[data-bring]").forEach((b) => (b.onclick = () => void this.bringTrip(b)));
    this.box.querySelectorAll<HTMLButtonElement>("[data-c]").forEach((b) => {
      b.onclick = () => {
        if (this.renaming) return;
        if (this.store.active?.id === b.dataset.c) return this.play();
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
    this.box.querySelectorAll<HTMLButtonElement>("[data-x]").forEach((b) => (b.onclick = () => this.runLink(Number(b.dataset.x))));
    on("hotel", () => void this.startAtHotel());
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
      menuAct(() => this.playFresh())();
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
    on("import", () => this.codes.ask(!!this.cloud, (code) => this.importFromCode(code)));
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
  }

  private bindRename(): void {
    const ren = this.box.querySelector<HTMLInputElement>("input[data-rename]");
    if (ren) {
      ren.focus();
      ren.select();
      const typed = () => ren.value.normalize("NFC").trim();
      const under = ren.parentElement!.querySelector(".sub")!;
      const about = under.textContent;
      const judge = () => {
        const why = nameTrouble(typed());
        ren.classList.toggle("bad", !!why);
        under.textContent = why || about;
        return !why;
      };
      ren.addEventListener("input", judge);
      const commit = (ok: boolean) => {
        if (!this.renaming) return;
        if (ok) this.store.update(this.renaming, { name: typed() });
        this.renaming = "";
        this.render();
      };
      ren.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && judge()) commit(true);
        if (e.key === "Escape") commit(false);
      });
      ren.addEventListener("blur", () => commit(true));
      ren.addEventListener("click", (e) => e.stopPropagation());
    }
  }

  private flipMenu(): void {
    const menu = this.box.querySelector<HTMLElement>(".pf-menu");
    // the menu column bounds it, so flip against its edge as well as the window's
    const frame = this.box.closest(".title-menu")?.getBoundingClientRect();
    if (menu && menu.getBoundingClientRect().right > Math.min(innerWidth, frame?.right ?? innerWidth) - 6) {
      menu.classList.add("flip");
      // a lone card in a narrow menu has no room either side, so the menu drops below it
      if (menu.getBoundingClientRect().left < Math.max(0, frame?.left ?? 0) + 6) menu.classList.replace("flip", "below");
    }
  }

  private applyFocus(): void {
    const f = this.focusNext;
    this.focusNext = "";
    if (f === "play") this.box.querySelector<HTMLElement>(".pf-play")?.focus();
    else if (f === "card") this.box.querySelector<HTMLElement>(".pf-card.on")?.focus();
    else if (f === "more") this.box.querySelector<HTMLElement>(".pf-more")?.focus();
    else if (f === "menu") this.box.querySelector<HTMLElement>(".pf-menu button")?.focus();
  }

  private async importFromCode(code: string): Promise<string | null> {
    try {
      let c: CharMeta;
      if (this.cloud && !/^\s*LEVI1\./i.test(code)) c = await this.cloud.restore(code);
      else {
        const r = await this.store.importCode(code);
        this.adopt(r.c.id, r.extra);
        c = r.c;
      }
      this.store.setActive(c.id);
      this.refreshSummary(c);
      this.render();
      this.o.hudRoot.dispatchEvent(new CustomEvent("profiles:imported", { detail: c.id }));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  private menuHtml(c: CharMeta, hasSave: boolean): string {
    const nm = escapeHtml(c.name);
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

  private releasePreview(): void {
    this.preview.stop();
    this.preview.dispose();
  }

  private play(): void {
    const act = this.store.active;
    if (!act) return void this.newCharacter();
    this.menuOpen = false;
    this.confirm = "";
    this.releasePreview();
    this.startWith(this.flyIn ? "fly" : "play", () => this.o.start(!this.store.readSave(act.id)));
  }

  private playFresh(): void {
    this.releasePreview();
    this.startWith("fresh", () => this.o.start(true));
  }

  private hotelHtml(): string {
    const h = this.o.hotel;
    const save = this.activeSave();
    if (!h || !save) return "";
    const why = h.block(save);
    return why
      ? `<button class="pf-link pf-hotel" data-k="hotel" disabled>Start at ${escapeHtml(h.name)} <small>${escapeHtml(why)}</small></button>`
      : `<button class="pf-link pf-hotel" data-k="hotel">Start at ${escapeHtml(h.name)} <kbd>${keyText("K")}</kbd></button>`;
  }

  private startAtHotel(): boolean {
    const h = this.o.hotel;
    const save = this.activeSave();
    if (!h || !save || h.block(save)) return false;
    this.menuOpen = false;
    this.confirm = "";
    this.releasePreview();
    this.startWith("hotel", () => {
      const again = this.activeSave();
      if (again && !h.block(again)) h.start();
      else this.o.start(!again);
    });
    return true;
  }

  addTitleLink(code: string, key: string, label: string, run: () => void): void {
    this.links.push({ code, key, label, run });
    this.render();
  }

  removeTitleLink(code: string): boolean {
    const i = this.links.findIndex((l) => l.code === code);
    if (i < 0) return false;
    this.links.splice(i, 1);
    this.render();
    return true;
  }

  /** The player has not seen this title screen, so nothing on it counts as told. */
  playBehindCover(how?: StartHow): void {
    this.toldCodes = [];
    this.cameBack = true;
    this.playActive(how);
  }

  playActive(how: StartHow = "play"): void {
    if (this.starting) return;
    this.flyIn = how === "fly";
    if (how === "fresh") this.playFresh();
    else if (how !== "hotel" || !this.startAtHotel()) this.play();
  }

  private runLink(i: number): void {
    const l = this.links[i];
    if (!l) return;
    this.menuOpen = false;
    this.confirm = "";
    this.render();
    this.releasePreview();
    l.run();
  }

  private watchIntro(): void {
    if (!this.o.watchIntro) return;
    this.menuOpen = false;
    this.confirm = "";
    this.render();
    this.o.watchIntro();
  }

  private select(id: string, focus = false): void {
    if (this.starting) return;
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

  private wireTitleKeys(): void {
    const titleUp = () =>
      this.titleEl.classList.contains("show") &&
      !this.playing &&
      !this.starting &&
      !this.creator.isOpen &&
      !document.querySelector(".pf-code.show, .overlay.help.show, .air-invite, .snd-panel.show, .loading.show");
    addEventListener(
      "keydown",
      (e) => {
        if (!titleUp()) return;
        if (e.repeat && e.key === "Enter") {
          e.preventDefault();
          return;
        }
        const t = e.target as HTMLElement | null;
        if (t && ((t.tagName === "INPUT" && (t as HTMLInputElement).type === "text") || t.tagName === "TEXTAREA")) return;
        const onButton = t?.tagName === "BUTTON" || t?.tagName === "A";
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
        if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !this.renaming && !(t instanceof HTMLInputElement)) {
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
        const link = this.links.findIndex((l) => l.code === e.code);
        if (link >= 0 && !e.repeat && !this.menuOpen && !this.renaming) {
          e.preventDefault();
          e.stopPropagation();
          this.runLink(link);
          return;
        }
        if (e.code === "KeyI" && !e.repeat && !this.menuOpen && !this.renaming && this.o.watchIntro) {
          e.preventDefault();
          e.stopPropagation();
          this.watchIntro();
          return;
        }
        if (e.key === "Enter" && !onButton && !this.menuOpen && !this.renaming) {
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
    if (usingKeys()) this.focusNext = "play";
    if (!r) return this.render();
    this.store.create(r.name, r.look);
    this.render();
  }

  private async editLook(): Promise<void> {
    const c = this.store.active;
    if (!c) return;
    const r = await this.creator.open({ name: c.name, look: c.look, unlocked: this.unlockedOf(c.id) });
    if (usingKeys()) this.focusNext = "play";
    if (!r) return this.render();
    this.store.update(c.id, { name: r.name, look: r.look });
    this.render();
  }

  private async exportCode(): Promise<void> {
    const c = this.store.active;
    if (!c) return;
    try {
      const long = await this.store.exportCode(c.id, this.extra(c.id));
      const cloud = this.cloud;
      if (!cloud?.works) return this.codes.show(c.name, long);
      const link = cloud.ensureLink(c);
      this.codes.show(c.name, long, { key: link.key, backedUp: link.rev > 0 ? link.at : 0, old: cloud.otherTrips(c) });
      // an autosave's backup may still be out: wait for it rather than report it as a failure
      for (let i = 0; i < 160 && cloud.isBusy(c); i++) await new Promise((r) => setTimeout(r, 100));
      const ok = await cloud.push(c);
      const now = c.cloud;
      if (!now || !this.codes.open) return;
      if (now.key !== link.key) this.codes.show(c.name, long, { key: now.key, backedUp: now.rev > 0 ? now.at : 0, old: cloud.otherTrips(c) });
      this.codes.status(cloud.tooLarge(c) ? -2 : ok || now.rev ? now.at || Date.now() : -1);
    } catch (e) {
      console.warn("[profiles] export failed", e);
    }
  }

  phoneApp(getState: () => SimState): { name: string; sub: string; color: string; readonly title: string; render: (body: HTMLElement) => void } {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return {
      name: "Profile",
      sub: "skills · wardrobe",
      color: "#5e4e6a",
      get title() {
        return self.playing?.name ?? "Profile";
      },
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
      return `<div class="sk"><b>${k.name}</b><span class="lv">${lv}${lv >= MAX_LEVEL ? " max" : ""}</span><span class="bar"><i style="width:${pct.toFixed(0)}%"></i></span><small>${lv ? k.bonus(lv / MAX_LEVEL) : k.how}</small></div>`;
    }).join("");
    const wear = c?.look.wear ?? [];
    const rewards = REWARDS.map((r) => {
      const got = p.unlocked.includes(r.id);
      return got
        ? `<div class="rw"><span class="n">${escapeHtml(r.name)}</span><button data-wear="${r.id}" class="${wear.includes(r.id) ? "" : "off"}">${wear.includes(r.id) ? "Wearing" : "Wear"}</button></div>`
        : `<div class="rw locked"><span class="n">${escapeHtml(r.name)}</span><span>${escapeHtml(r.need)}</span></div>`;
    }).join("");
    const q = (s as SimState & { quests?: { total?: number } }).quests?.total ?? 0;
    const st = styleOf(s);
    const extra = this.sections.map((f) => f(s)).join("");
    body.innerHTML = `<div class="pf-sheet">${skills}${extra}
      <div class="ph-sec" style="margin-top:8px">Wardrobe</div>${rewards}
      ${c && giftEligible(c.name, p.unlocked) ? `<div class="rw"><span class="n">A Founding Tester gift is waiting for you.</span><button data-claim>Claim gift</button></div>` : ""}
      <div class="rw"><input data-gift type="text" maxlength="24" placeholder="Gift code" autocomplete="off" autocapitalize="characters" spellcheck="false"><button data-redeem>Redeem</button></div>
      <div class="ph-sec" style="margin-top:8px">Feedback</div><div data-fb></div>
      <div class="ph-sec" style="margin-top:8px">Character</div>
      <div class="rw"><span class="n">${c && !this.store.isKept(c.id) ? "Not saved: no room in this browser." : "Saved. Play someone else?"}</span><button data-quit>Switch character</button></div>
      <div class="ph-sec" style="margin-top:8px">Record</div>
      <div class="st">Day ${day(s)} · quests ${q} · drinks ${s.record.drinks}<br>${(s.record.distanceSkied / 1000).toFixed(1)} km skied · top ${Math.round(s.record.topSpeed * 3.6)} km/h · best combo ${st.best}${peeLine(s)}</div></div>`;
    const fbRoot = body.querySelector<HTMLElement>("[data-fb]");
    if (fbRoot) renderFeedback(fbRoot);
    const grant = (): void => {
      this.claimGift(s);
      this.equipGift(s);
      toast(s, `Founding Tester set equipped. Change it in ${phoneRoute("Profile → Wardrobe")}.`, "good");
      this.renderSheet(body, s);
    };
    const claim = body.querySelector<HTMLButtonElement>("[data-claim]");
    if (claim) claim.onclick = grant;
    const redeem = body.querySelector<HTMLButtonElement>("[data-redeem]");
    const giftIn = body.querySelector<HTMLInputElement>("[data-gift]");
    if (redeem && giftIn)
      redeem.onclick = async () => {
        if (!c) return void toast(s, "Pick a character first.", "bad");
        if (!(await codeValid(giftIn.value))) return void toast(s, "That code does not work.", "bad");
        grant();
      };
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
