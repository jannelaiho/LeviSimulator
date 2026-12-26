import { keyText } from "../ui/keyLayout";
import { towFee, towTarget } from "../sim/carCrash";
import { driveOf, taxiFee } from "../sim/vehicle";
import { escapeHtml as esc } from "../ui/escapeHtml.ts";
import { onTouch } from "../ui/touchTexts";
import type { OnlineFriend } from "./phoneFriendsApp";
import { guardInput } from "./phoneInput";
import { phoneTaxiVenues } from "./phoneTaxi";
import type { PhoneHost, PhoneOptions } from "./phoneTypes";

const TAXI_CANCEL = `<button class="ph-btn alt ph-taxi-x" style="margin-top:5px">Cancel the taxi</button>`;
const KIND_ICON: Record<string, string> = { bar: "🍺", club: "🪩", restaurant: "🍽️", cafe: "☕", hotel: "🏨", shop: "🛒", rental: "🎿", sauna: "🧖" };

export interface TaxiHooks {
  friends(): OnlineFriend[];
  meetup(): ((id: number, nick: string) => boolean) | undefined;
  refreshSoon(): void;
}

export class PhoneTaxiApp {
  filter = "";
  private listOf = "";
  private o: PhoneOptions;

  constructor(
    private host: PhoneHost,
    private hooks: TaxiHooks,
  ) {
    this.o = host.o;
  }

  render(full: boolean): void {
    const s = this.o.getState();
    const p = s.player;
    const t = driveOf(s).taxi;
    const status =
      !t || t.phase === "leaving"
        ? `<div class="ph-card">Picks you up where you stand. You have <b>€${Math.floor(s.stats.money)}</b>.</div>`
        : t.phase === "coming"
          ? `<div class="ph-card hi">🚕 Driver on the way · <b>${Math.round(Math.hypot(t.x - p.x, t.z - p.z))} m</b><br>${esc(t.dest.name)} · €${t.fee}</div>${TAXI_CANCEL}`
          : t.phase === "waiting"
            ? `<div class="ph-card hi">🚕 <b>Your taxi is here!</b> ${keyText(onTouch("Walk up and press <b>E</b>."))}<br>${esc(t.dest.name)} · €${t.fee}<br>Leaves in ${Math.max(0, Math.ceil(45 - t.t))} s</div>${TAXI_CANCEL}`
            : `<div class="ph-card hi">🚕 Riding to <b>${esc(t.dest.name)}</b>. Rate your driver: ★★★★★ (mandatory)</div>`;
    if (!full) {
      const st = this.host.screen.querySelector(".ph-status");
      if (st && st.innerHTML !== status) st.innerHTML = status;
      const list = this.host.screen.querySelector<HTMLElement>(".ph-list");
      if (list && this.listOf !== this.state()) this.fillList(list);
      return;
    }
    const body = this.host.frame("🚕 Ruber", "Night surcharge after 22:00.");
    const tv = towTarget(s);
    const towing = driveOf(s).tow;
    const tow = towing
      ? `<div class="ph-card">🛻 Hinaus-Pertti is on his way (${Math.max(0, Math.ceil(towing.t))} s).</div>`
      : tv
        ? `<button class="ph-row ph-tow"><span>🛻</span><span class="n">Tow &amp; fix the ${esc(tv.name)}${tv.flip ? " (on its roof)" : ""}</span><span class="m">€${towFee(tv)}</span></button>`
        : "";
    const statusClick = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.(".ph-taxi-x")) return;
      this.o.commands.push({ type: "drive", cmd: { a: "cancelTaxi" } });
      window.setTimeout(() => this.host.showing("taxi") && this.render(true), 200);
    };
    body.innerHTML = `${tow}<div class="ph-status">${status}</div><div class="ph-in"><input type="text" placeholder="Where to?" maxlength="30"></div><div class="ph-list" style="display:flex;flex-direction:column;gap:5px"></div>`;
    body.querySelector(".ph-status")!.addEventListener("click", statusClick);
    const input = body.querySelector<HTMLInputElement>(".ph-in input")!;
    input.value = this.filter;
    guardInput(input, () => {
      const first = body.querySelector<HTMLButtonElement>(".ph-list button:not([disabled])");
      first?.click();
    });
    input.addEventListener("input", () => {
      this.filter = input.value;
      this.fillList(body.querySelector(".ph-list")!);
    });
    this.fillList(body.querySelector(".ph-list")!);
    const tb = body.querySelector<HTMLButtonElement>(".ph-tow");
    if (tb)
      tb.onclick = () => {
        this.o.commands.push({ type: "drive", cmd: { a: "tow" } });
        window.setTimeout(() => this.host.showing("taxi") && this.render(true), 200);
      };
  }

  private state(): string {
    const s = this.o.getState();
    return `${s.player.mode}|${!!s.interior}|${driveOf(s).taxi?.phase ?? ""}`;
  }

  private fillList(list: HTMLElement): void {
    this.listOf = this.state();
    const s = this.o.getState();
    const p = s.player;
    const f = this.o.world.features;
    const q = this.filter.trim().toLowerCase();
    const canRide = (p.mode === "walk" || p.mode === "ski") && !s.interior;
    const taxi = driveOf(s).taxi;
    const booked = !!taxi;
    type D = { icon: string; name: string; x: number; z: number; sec: string; destinationId: string; friendId?: number };
    const dests: D[] = [];
    for (const f2 of this.hooks.friends())
      dests.push({ icon: "👤", name: f2.nick, x: f2.x, z: f2.z, sec: "Friends", destinationId: `friend:${f2.id}`, friendId: f2.id });
    for (const sp of f.spawns) dests.push({ icon: "📍", name: sp.name, x: sp.x, z: sp.z, sec: "Places", destinationId: `spawn:${sp.id}` });
    for (const v of phoneTaxiVenues(f.venues))
      dests.push({
        icon: KIND_ICON[v.kind] ?? "🏠",
        name: v.name,
        x: v.door[0],
        z: v.door[1],
        sec: "Venues",
        destinationId: `venue:${v.id}`,
      });
    const shown = dests.filter((d) => Math.hypot(d.x - p.x, d.z - p.z) > 120 && (!q || d.name.toLowerCase().includes(q))).slice(0, 40);
    let sec = "";
    let html = "";
    const why = !canRide ? (s.interior ? "go outside first" : "get off first") : taxi?.phase === "leaving" ? "wait a moment" : booked ? "one at a time" : "";
    shown.forEach((d, i) => {
      if (d.sec !== sec) {
        sec = d.sec;
        html += `<div class="ph-sec">${sec}</div>`;
      }
      const km = Math.hypot(d.x - p.x, d.z - p.z) / 1000;
      html += `<button class="ph-row" data-i="${i}" data-destination-id="${esc(d.destinationId)}" ${why ? "disabled" : ""}><span>${d.icon}</span><span class="n">${esc(d.name)}</span><span class="m">${why || `${km.toFixed(1)} km · €${taxiFee(s, p.x, p.z, d.x, d.z)}`}</span></button>`;
    });
    if (!shown.length) html += `<div class="ph-card">Nothing called "${esc(this.filter.trim())}" more than 120 m away. Try walking?</div>`;
    list.innerHTML = html;
    list.querySelectorAll<HTMLButtonElement>("button[data-i]").forEach((b) => {
      b.onclick = () => {
        const d = shown[Number(b.dataset.i)];
        const meetup = this.hooks.meetup();
        if (d.friendId !== undefined && meetup) {
          if (!meetup(d.friendId, d.name)) return;
        } else this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name: d.name, x: d.x, z: d.z } });
        this.hooks.refreshSoon();
        window.setTimeout(() => this.host.showing("taxi") && this.render(true), 200);
      };
    });
  }
}
