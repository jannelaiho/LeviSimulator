import { escapeHtml as esc } from "../ui/escapeHtml.ts";
import { guardInput } from "./phoneInput";
import type { PhoneHost, PhoneOptions } from "./phoneTypes";

const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const atEnd = (el: Element | null): boolean => !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 40;

export interface OnlineFriend {
  id: number;
  nick: string;
  x: number;
  z: number;
  where: string;
}

export interface FriendsHooks {
  together(el: HTMLElement): void;
  calls(el: HTMLElement, opened: boolean): boolean;
  taxiTo(nick: string): void;
}

export class PhoneFriendsApp {
  private chatLog: { sys: boolean; text: string; nick?: string }[] = [];
  private o: PhoneOptions;

  constructor(
    private host: PhoneHost,
    private hooks: FriendsHooks,
  ) {
    this.o = host.o;
    new MutationObserver((recs) => {
      for (const r of recs)
        for (const n of r.addedNodes) {
          if (!(n instanceof HTMLElement)) continue;
          this.chatLog.push({ sys: !n.classList.contains("chat"), text: n.textContent ?? "", nick: n.dataset.nick });
        }
      if (this.chatLog.length > 60) this.chatLog.splice(0, this.chatLog.length - 60);
      if (this.host.showing("friends")) this.renderLog();
    }).observe(this.o.net.chat.log, { childList: true });
  }

  online(): OnlineFriend[] {
    const out: OnlineFriend[] = [];
    const net = this.o.net;
    if (!net.client.isOnline) return out;
    for (const r of net.remotes.map.values()) {
      const c = r.cur;
      if (!c) continue;
      let x = c.x,
        z = c.z,
        where = c.mode === "drive" ? "driving" : c.mode === "lift" ? "on a lift" : c.mode === "ski" ? "skiing" : "";
      if (c.interior) {
        const door = this.o.interiors.interiorWorld(c.interior)?.door;
        if (door) {
          x = door.x;
          z = door.z;
        }
        const v = this.o.world.features.venues.find((q) => q.id === c.interior.split(":")[0]);
        where = `inside ${v?.name ?? "somewhere warm"}`;
      } else if (c.mode === "inside") where = "inside";
      out.push({ id: r.id, nick: r.nick, x, z, where });
    }
    return out;
  }

  render(full: boolean): void {
    const s = this.o.getState();
    const p = s.player;
    const online = this.o.net.client.isOnline;
    const fr = this.online();
    const face = s.interior ? s.interior.yaw : p.yaw;
    let rows = fr.length
      ? fr
          .map((f, i) => {
            const dx = f.x - p.x,
              dz = f.z - p.z;
            const d = Math.hypot(dx, dz);
            const brg = Math.atan2(dx, -dz);
            const oct = (a: number) => ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
            const rel = ARROWS[oct(brg + face)];
            const dist = d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`;
            return `<button class="ph-row" data-f="${i}" title="Call a taxi to ${esc(f.nick)}"><span class="ar">${rel}</span><span class="n"><b>${esc(f.nick)}</b>${f.where ? ` <span class="m">· ${esc(f.where)}</span>` : ""}</span><span class="m">${dist} ${COMPASS[oct(brg)]} 🚕</span></button>`;
          })
          .join("")
      : `<div class="ph-card">${online ? "Nobody else online. Forever alone, but with reindeer." : this.o.net.client.trying ? "No connection to the others. Trying again." : this.o.net.client.outdated ? "The game was updated. Reload the page." : "Offline. Turn on “Play online” on the title screen."}</div>`;
    rows = `<div class="ph-sec">Online · ${online ? fr.length + 1 : 0}</div>` + rows;
    if (!full) {
      const list = this.host.screen.querySelector(".ph-body");
      const follow = atEnd(list);
      const height = list?.scrollHeight ?? 0;
      const tg = this.host.screen.querySelector<HTMLElement>(".ph-together");
      if (tg) this.hooks.together(tg);
      const cl = this.host.screen.querySelector<HTMLElement>(".ph-calls");
      if (cl) this.hooks.calls(cl, false);
      const el = this.host.screen.querySelector(".ph-friends");
      if (el && el.innerHTML !== rows) {
        el.innerHTML = rows;
        this.wireRows(fr);
      }
      if (list && follow && list.scrollHeight > height) list.scrollTop = list.scrollHeight;
      return;
    }
    const body = this.host.frame("💬 WhatsSnow");
    body.innerHTML =
      `<div class="ph-calls" style="display:flex;flex-direction:column;gap:5px"></div>` +
      `<div class="ph-together" style="display:flex;flex-direction:column;gap:5px"></div>` +
      `<div class="ph-friends" style="display:flex;flex-direction:column;gap:5px">${rows}</div>` +
      `<button class="ph-btn" data-ping>📍 Ping my location</button>` +
      `<div class="ph-sec">Chat</div><div class="ph-log"></div>` +
      `<div class="ph-in"><input type="text" placeholder="${online ? "Message everyone…" : "Offline (reindeer only)"}" maxlength="140"><button class="ph-btn" data-send>Send</button></div>`;
    this.wireRows(fr);
    const tg = body.querySelector<HTMLElement>(".ph-together");
    if (tg) this.hooks.together(tg);
    const cl = body.querySelector<HTMLElement>(".ph-calls");
    const callNews = !!cl && !!this.hooks.calls(cl, true);
    body.querySelector<HTMLButtonElement>("[data-ping]")!.onclick = () => this.o.events.dropPing(this.o.getState());
    // the calls list above has its own inputs (Do not disturb)
    const input = body.querySelector<HTMLInputElement>(".ph-in input")!;
    const send = () => {
      const t = input.value.trim();
      input.value = "";
      if (!t) return;
      if (this.o.net.client.isOnline) this.o.net.client.send(["c", t]);
      else this.o.net.chat.line("err", "You're offline: only the reindeer can hear you.");
    };
    guardInput(input, send);
    body.querySelector<HTMLButtonElement>("[data-send]")!.onclick = send;
    this.renderLog();
    body.scrollTop = callNews ? 0 : body.scrollHeight;
  }

  private wireRows(fr: OnlineFriend[]): void {
    this.host.screen.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => {
      b.onclick = () => {
        const f = fr[Number(b.dataset.f)];
        if (!f) return;
        this.hooks.taxiTo(f.nick);
      };
    });
  }

  renderLog(): void {
    const log = this.host.screen.querySelector(".ph-log");
    if (!log) return;
    const body = log.closest(".ph-body");
    const follow = atEnd(body);
    log.innerHTML =
      this.chatLog
        .filter((l) => !l.nick || !this.o.net.mutes.hasName(l.nick))
        .slice(-14)
        .map((l) => `<div class="${l.sys ? "sys" : ""}">${esc(l.text)}</div>`)
        .join("") || `<div class="sys">No messages yet. Say "moi".</div>`;
    if (body && follow) body.scrollTop = body.scrollHeight;
  }
}
