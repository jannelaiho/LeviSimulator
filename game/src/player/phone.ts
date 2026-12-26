import { sceneTaken } from "../cutscene/holdSkip";
import { clockString } from "../sim";
import { TOUCH } from "../ui/device";
import { escapeHtml as esc } from "../ui/escapeHtml.ts";
import { keyText } from "../ui/keyLayout";
import { setShown } from "../ui/shown";
import { stripEmojiLive } from "../ui/theme";
import { namedKeys } from "../ui/wheelKeys";
import { wxPhoneLine } from "../weather/runtime";
import { wx } from "../weather/state";
import type { FrostaFeed } from "./frostafeed";
import { turnPage } from "./pageTurn";
import { PhoneCamera } from "./phoneCamera";
import { PHONE_CSS } from "./phoneCss";
import { PhoneFriendsApp } from "./phoneFriendsApp";
import { ICON_CSS, ICONS, iconHtml } from "./phoneIcons";
import { PhoneTaxiApp } from "./phoneTaxiApp";
import type { PhoneHost, PhoneOptions } from "./phoneTypes";

type App = "home" | "taxi" | "friends" | "selfie" | "extra" | "feed" | "ski" | "scores" | "tours" | "achv" | "guide" | "cabins" | "quests";

const HEAD_ICON: Partial<Record<App, string>> = {
  taxi: "taxi",
  friends: "friends",
  feed: "selfie",
  extra: "profile",
  ski: "ski",
  tours: "tours",
  achv: "achv",
  scores: "scores",
  guide: "guide",
  cabins: "cabins",
  quests: "quests",
};

/** the app a notification names, by the home tile that shows its number */
const NEWS_APP: Partial<Record<string, string>> = { friends: "calls", selfie: "feed", scores: "scores", guide: "guide" };

export class Phone {
  private el: HTMLDivElement;
  private scr: HTMLDivElement;
  private clock: HTMLSpanElement;
  private app: App | null = null;
  extraApp: { name: string; sub: string; color: string; title: string; render: (body: HTMLElement) => void } | null = null;
  skiApp: { name: string; sub: string; color: string; title: string; render: (body: HTMLElement, full: boolean) => void } | null = null;
  scoresApp: ReturnType<import("../scores/app").ScoresApp["phoneApp"]> | null = null;
  achvApp: import("../scores/app").PhoneScoresApp | null = null;
  toursApp: { name: string; sub: string; color: string; title: string; render: (body: HTMLElement, full: boolean) => void } | null = null;
  guideApp: (import("../scores/app").PhoneScoresApp & { focus: (id?: string | number) => void }) | null = null;
  cabinsApp: {
    name: string;
    sub: string;
    color: string;
    title: string;
    render: (body: HTMLElement, full: boolean) => void;
    back: () => boolean;
  } | null = null;
  questsApp: {
    name: string;
    sub: string;
    color: string;
    title: string;
    render: (body: HTMLElement, full: boolean) => void;
    back: () => boolean;
  } | null = null;
  private refreshT = 0;
  private wasTaken = false;
  together?: (el: HTMLElement) => void;
  /** true when it was just opened and has something at its top the player has not seen */
  calls?: (el: HTMLElement, opened: boolean) => boolean;
  meetupTaxi?: (id: number, nick: string) => boolean;
  homeExtra?: (scr: HTMLElement) => void;
  notifKey?: () => boolean;
  onShow?: (app: string) => void;
  newsItem?: (app: string) => number | string | undefined;
  readonly camera: PhoneCamera;
  private readonly friends: PhoneFriendsApp;
  private readonly taxi: PhoneTaxiApp;

  constructor(private o: PhoneOptions) {
    if (!document.getElementById("phone-css")) {
      const st = document.createElement("style");
      st.id = "phone-css";
      st.textContent = PHONE_CSS + ICON_CSS;
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = "ph";
    this.el.innerHTML = `<div class="ph-top"><span class="clk">--:--</span><span class="brand">NOKKIA</span><span>📶 ▮▮▯ 🔋 <span class="bat">12</span>%</span></div><div class="ph-scr"></div>`;
    this.clock = this.el.querySelector(".clk")!;
    this.scr = this.el.querySelector(".ph-scr")!;
    stripEmojiLive(this.el);
    o.hudRoot.append(this.el);
    addEventListener("resize", () => this.app && this.fit());
    // clicks inside the phone must not reach the canvas (which would re-lock the pointer)
    this.el.addEventListener("mousedown", (e) => e.stopPropagation());

    const host: PhoneHost = {
      o,
      screen: this.scr,
      showing: (app) => this.app === app,
      show: (app) => this.show(app),
      frame: (title, foot) => this.frame(title, foot),
    };
    this.camera = new PhoneCamera(host);
    this.friends = new PhoneFriendsApp(host, {
      together: (el) => this.together?.(el),
      calls: (el, opened) => !!this.calls?.(el, opened),
      taxiTo: (nick) => {
        this.taxi.filter = nick;
        this.show("taxi");
      },
    });
    this.taxi = new PhoneTaxiApp(host, {
      friends: () => this.friends.online(),
      meetup: () => this.meetupTaxi,
      refreshSoon: () => {
        this.refreshT = 0.15;
      },
    });
  }

  openApp(app: "ski" | "taxi"): void {
    if (app === "ski" && !this.skiApp) return;
    this.open(app);
  }

  openAt(app: string, item?: number | string): void {
    if (app === "maps") {
      if (this.app) this.close();
      this.o.toggleMap(true);
      this.onShow?.("maps");
      return;
    }
    if (app === "guide" && this.guideApp) {
      this.guideApp.focus(item);
      return this.app ? this.show("guide") : this.open("guide");
    }
    const more: Partial<Record<string, App>> = { tours: "tours", taxi: "taxi", ski: "ski", achv: "achv", cabins: "cabins" };
    const mo = more[app];
    if (
      mo &&
      (mo === "taxi" ||
        (mo === "tours" && this.toursApp) ||
        (mo === "ski" && this.skiApp) ||
        (mo === "achv" && this.achvApp) ||
        (mo === "cabins" && this.cabinsApp))
    )
      return this.app ? this.show(mo) : this.open(mo);
    if (app === "feed" && typeof item === "number") this.feed.focus(item);
    if (app === "scores") this.scoresApp?.focus(item);
    const to: App =
      app === "feed" ? (this.o.net.client.isOnline ? "feed" : "home") : app === "scores" && this.scoresApp ? "scores" : app === "calls" ? "friends" : "home";
    if (this.app) this.show(to);
    else this.open(to);
  }

  get feed(): FrostaFeed {
    return this.camera.feed;
  }

  get isOpen(): boolean {
    return this.app !== null;
  }

  get selfie(): boolean {
    return this.app === "selfie";
  }

  get backCamera(): boolean {
    return this.selfie && this.camera.back;
  }

  get deadReason(): string {
    const s = this.o.getState();
    if (s.blackout) return "Your phone shows 3% battery and a photo you don't remember taking. Later.";
    if (wx.battery <= 0 && !s.interior && s.player.mode !== "inside") return "The phone is frozen solid. Warm it up indoors.";
    return "";
  }

  open(app: App = "home"): void {
    const dead = this.deadReason;
    if (dead) return this.o.toast(dead, "bad");
    this.camera.dropSheet();
    this.o.controls.enabled = false;
    this.o.controls.unlock();
    this.show(app);
  }

  close(): void {
    if (!this.app) return;
    if (this.app === "selfie") this.camera.leave();
    if (this.app === "feed") this.feed.teardown();
    this.feed.closeSheet(false);
    this.app = null;
    setShown(this.el, false);
    this.camera.showFrame(false);
    this.o.controls.enabled = true;
    this.o.controls.lock();
  }

  private show(app: App): void {
    if (this.app === "selfie" && app !== "selfie") this.camera.leave();
    if (this.app === "selfie" && app !== "selfie") this.feed.closeSheet(false);
    if (this.app === "feed") this.feed.teardown();
    if (app === "selfie" && !this.camera.enter()) app = "home";
    const from = this.app;
    this.app = app;
    setShown(this.el, app !== "selfie");
    this.camera.showFrame(app === "selfie");
    this.refreshT = 0;
    if (app !== "home") this.onShow?.(app === "selfie" ? "feed" : app === "friends" ? "calls" : app);
    this.fit();
    if (from && from !== "selfie" && from !== app && app !== "selfie") turnPage(this.scr, app === "home" ? -1 : 1, () => this.render(true));
    else this.render(true);
  }

  private fit(): void {
    const st = this.el.style;
    if (document.documentElement.classList.contains("phone")) {
      st.zoom = st.width = st.height = st.maxHeight = "";
      this.el.classList.remove("wide", "short");
      return;
    }
    const vh = innerHeight,
      vw = innerWidth;
    let z = Math.min(1.8, Math.max(1.3, (vh * 0.88) / 560));
    if ((vh * 0.9) / z < 420) z = Math.max(1, (vh * 0.9) / 420);
    const h = Math.min(560, (vh * (z > 1 ? 0.9 : 0.92)) / z);
    const short = h < 540;
    const wide = this.app === "scores";
    let w = wide ? 440 : short ? 380 : 300;
    w = Math.max(300, Math.min(w, (vw * 0.55) / z));
    st.zoom = String(Math.round(z * 1000) / 1000);
    st.width = `${Math.round(w)}px`;
    st.height = `${Math.round(h)}px`;
    st.maxHeight = "none";
    this.el.classList.toggle("wide", wide);
    this.el.classList.toggle("short", short);
  }

  onPress(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    if (!this.app && this.camera.sheetOverGame && this.feed.sheetOpen && code === "Escape" && !blocked && !sceneTaken())
      return (this.feed.sheetKey(code), true);
    if (!this.app) {
      if ((code !== "KeyP" && code !== "KeyO") || blocked || this.o.wheels().isOpen) return false;
      if (this.notifKey?.()) return true;
      this.open();
      return true;
    }
    if (this.app === "selfie" && this.feed.sheetOpen) return (this.feed.sheetKey(code), true);
    // in the selfie camera P takes the picture (PhoneCamera.act), so only O closes the phone there
    if (code === "KeyO" || (code === "KeyP" && this.app !== "selfie")) return (this.close(), true);
    if (code === "Escape") {
      if (this.app === "selfie" && this.o.net.client.isOnline) return (this.show("feed"), true);
      if (this.app === "scores" && this.scoresApp?.back()) return true;
      if (this.app === "achv" && this.achvApp?.back()) return true;
      if (this.app === "guide" && this.guideApp?.back()) return true;
      if (this.app === "cabins" && this.cabinsApp?.back()) return true;
      if (this.app === "quests" && this.questsApp?.back()) return true;
      if (this.app === "home") this.close();
      else this.show("home");
      return true;
    }
    if (this.app === "selfie") return this.camera.key(code);
    if (this.app === "feed" && code === "KeyC") return (this.show("selfie"), true);
    if (this.app === "home") {
      const ch = /^(?:Digit|Numpad)([0-9])$/.exec(code)?.[1] ?? /^Key([A-Z])$/.exec(code)?.[1];
      const n = ch ? this.homeKeys.indexOf(ch) + 1 : 0;
      if (n > 0) {
        this.launch(n);
        return true;
      }
    }
    if (this.app === "scores" && this.scoresApp?.key(code)) return (e.preventDefault(), true);
    if (this.app === "achv" && this.achvApp?.key(code)) return (e.preventDefault(), true);
    if (code === "ArrowDown" || code === "ArrowUp") {
      this.moveFocus(code === "ArrowDown" ? 1 : -1);
      e.preventDefault();
    }
    return true;
  }

  private moveFocus(d: number): void {
    const items = [...this.scr.querySelectorAll<HTMLElement>("button:not([disabled]),input")];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + d + items.length) % items.length].focus();
  }

  private launch(n: number): void {
    const app = NEWS_APP[this.homeIds[n - 1]];
    const item = app ? this.newsItem?.(app) : undefined;
    if (app && item !== undefined && (app !== "feed" || this.o.net.client.isOnline)) return this.openAt(app, item);
    if (n === 1) this.show("taxi");
    else if (n === 2) this.show("friends");
    else if (n === 3) this.show(this.o.net.client.isOnline ? "feed" : "selfie");
    else if (n >= 5) {
      // the home grid's own order: an app added later needs no number arithmetic here
      const id = this.homeIds[n - 1];
      if (id === "profile") this.show("extra");
      else if (id === "ski" || id === "tours" || id === "achv" || id === "scores" || id === "guide" || id === "cabins" || id === "quests") this.show(id);
    } else if (n === 4) {
      this.close();
      this.o.toggleMap(true);
    }
  }

  update(dt: number): void {
    const taken = sceneTaken();
    // the dream takes the mouse back, and a photo still waiting then needs it free again
    if (this.wasTaken && !taken && this.feed.sheetOpen && !TOUCH) this.o.controls.unlock();
    this.wasTaken = taken;
    if (!this.app) return;
    const s = this.o.getState();
    if (s.blackout) return this.close();
    if (this.app === "selfie") {
      if (!this.camera.stillFilming(dt)) return this.show("home");
    }
    this.refreshT -= dt;
    if (this.refreshT <= 0) {
      this.refreshT = 0.5;
      this.clock.textContent = clockString(s);
      const bat = this.el.querySelector(".bat");
      if (bat) bat.textContent = String(Math.round(wx.battery));
      if (wx.battery <= 0 && !s.interior && s.player.mode !== "inside") {
        this.o.toast("The cold ate your phone's battery. Warm it up indoors (in a bar, ideally).", "bad");
        return this.close();
      }
      this.render(false);
    }
  }

  private render(full: boolean): void {
    switch (this.app) {
      case "home":
        if (full) this.renderHome();
        break;
      case "taxi":
        this.taxi.render(full);
        break;
      case "ski":
        if (this.skiApp) {
          if (full) this.skiApp.render(this.frame(this.skiApp.title), true);
          else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) this.skiApp.render(b, false);
          }
        }
        break;
      case "tours":
        if (this.toursApp) {
          if (full) this.toursApp.render(this.frame(this.toursApp.title), true);
          else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) this.toursApp.render(b, false);
          }
        }
        break;
      case "achv":
        if (full && this.achvApp) {
          const app = this.achvApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "guide":
        if (full && this.guideApp) {
          const app = this.guideApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "cabins":
        if (this.cabinsApp) {
          const app = this.cabinsApp;
          if (full) {
            app.render(this.frame(app.title), true);
            this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
          } else {
            // the app redraws only when what it shows changed, so a key held on a button keeps its focus
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) app.render(b, false);
          }
        }
        break;
      case "quests":
        if (this.questsApp) {
          const app = this.questsApp;
          if (full) {
            app.render(this.frame(app.title), true);
            this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
          } else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) app.render(b, false);
          }
        }
        break;
      case "scores":
        if (full && this.scoresApp) {
          const app = this.scoresApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "extra":
        if (full && this.extraApp) this.extraApp.render(this.frame(this.extraApp.title));
        break;
      case "friends":
        this.friends.render(full);
        break;
      case "feed":
        if (full) this.feed.render(this.frame("Frostagram"), this.scr.querySelector(".ph-head")!, () => this.show("selfie"));
        break;
    }
  }

  private frame(title: string, foot = ""): HTMLDivElement {
    const ic = this.app ? HEAD_ICON[this.app] : undefined;
    this.scr.innerHTML = `<div class="ph-head"><button data-back title="Back (Esc)">‹</button>${ic ? iconHtml(ic) : ""}<span>${title}</span></div><div class="ph-body"></div>${foot ? `<div class="ph-foot">${foot}</div>` : ""}`;
    this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => this.show("home");
    return this.scr.querySelector(".ph-body")!;
  }

  private homeKeys: string[] = [];
  private homeIds: string[] = [];

  private renderHome(): void {
    const apps: [string, string, string, string][] = [
      ["taxi", "Ruber", "taxi · tow", "#d9a400"],
      ["friends", "WhatsSnow", "friends · chat", "#2e8b57"],
      ["selfie", "Frostagram", "feed · camera", "#d6336c"],
      ["maps", "Moogle Maps", "map · events", "#3b72c4"],
    ];
    if (this.extraApp) apps.push(["profile", this.extraApp.name, this.extraApp.sub, this.extraApp.color]);
    if (this.skiApp) apps.push(["ski", this.skiApp.name, this.skiApp.sub, this.skiApp.color]);
    if (this.toursApp) apps.push(["tours", this.toursApp.name, this.toursApp.sub, this.toursApp.color]);
    if (this.achvApp) apps.push(["achv", this.achvApp.name, this.achvApp.sub, this.achvApp.color]);
    if (this.scoresApp) apps.push(["scores", this.scoresApp.name, this.scoresApp.sub, this.scoresApp.color]);
    if (this.guideApp) apps.push(["guide", this.guideApp.name, this.guideApp.sub, this.guideApp.color]);
    if (this.questsApp) apps.push(["quests", this.questsApp.name, this.questsApp.sub, this.questsApp.color]);
    if (this.cabinsApp) apps.push(["cabins", this.cabinsApp.name, this.cabinsApp.sub, this.cabinsApp.color]);
    this.homeIds = apps.map((a) => a[0]);
    const keys = (this.homeKeys = namedKeys(
      apps.map((a) => a[1]),
      "OPEWSAD",
    ));
    this.scr.innerHTML =
      `<div class="ph-home${apps.length > 6 ? " many" : ""}">${apps.map(([i, n, sub, bg], k) => `<button class="ph-app" data-n="${k + 1}">${iconHtml(i, "", ICONS[i] ? undefined : bg)}<b>${keys[k] ? `<span class="ph-k">${keyText(keys[k])}</span>` : ""}${n}</b><small>${sub}</small></button>`).join("")}</div>` +
      `<div class="ph-foot" style="margin-top:auto">${esc(wxPhoneLine())}<br>${keyText("Esc / P")} close${wx.battery < 15 ? "<br>LOW BATTERY. It's the cold. Go inside." : ""}</div>`;
    this.scr.querySelectorAll<HTMLButtonElement>(".ph-app").forEach((b) => (b.onclick = () => this.launch(Number(b.dataset.n))));
    this.homeExtra?.(this.scr);
  }
}
