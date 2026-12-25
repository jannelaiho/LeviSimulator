import type { VoiceSystem } from "./index";
import type { VoiceMode } from "./indexTypes";
import { TOUCH } from "../ui/device";
import { settingGroup } from "../ui/settingToggle";
import { mountZoom, ZOOM_CSS } from "./zoom";
import { keyText, withKeyLayout } from "../ui/keyLayout";
import { micChip, micChipMuted, micChipText, micChipToggles, type MicChip } from "./proto";
import { escapeHtml as esc } from "../ui/escapeHtml";

export interface VoiceUi {
  refresh(): void;
  live(show: boolean, on: boolean): void;
  cover(on: boolean): void;
  hint(text: string, again?: boolean): void;
  closeZoom(): void;
}

const CSS = `
.vc-set{border-top:1px solid var(--rule,rgba(255,255,255,.15));margin-top:4px;padding-top:4px}
.vc-set .vc-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
.vc-set .vc-st{color:var(--muted);font-size:12px;margin:4px 0}
.vc-set .vc-list{max-height:120px;overflow:auto}
.vc-chip{position:fixed;left:54px;bottom:164px;z-index:60;height:34px;padding:0 9px;border-radius:var(--r);display:none;align-items:center;gap:6px;background:var(--plate);
  color:var(--paper);font:600 13px/1 var(--f-display);opacity:.35;pointer-events:none;transition:opacity .15s}
.vc-chip.show{display:flex}
.vc-chip.dot span{display:none}
.vc-hint{position:fixed;left:54px;bottom:204px;z-index:60;max-width:300px;padding:7px 10px;border-radius:var(--r);background:var(--plate);color:var(--paper);
  font:400 13px/1.3 var(--f-body);opacity:0;transition:opacity .25s;pointer-events:none}
.vc-hint.show{opacity:1}
.vc-share{position:fixed;left:54px;bottom:124px;z-index:60;height:34px;padding:0 10px;border-radius:var(--r);display:none;align-items:center;gap:6px;background:var(--sign);
  color:var(--ink);font:600 13px/1 var(--f-display);cursor:pointer}
.vc-share.show{display:flex}
html.touch .vc-share{left:50%;bottom:92px;transform:translateX(-50%);height:42px;padding:0 14px;font-size:14px;white-space:nowrap}
html.tc-cov .vc-share,html.tc-menu-open .vc-share,html.vc-cov .vc-share,html.vc-cov .vc-zoomb{display:none}
.vc-chip i{width:8px;height:8px;border-radius:50%;background:var(--muted,#888)}
.vc-chip.tog{pointer-events:auto;cursor:pointer;opacity:.75}
.vc-chip.live{opacity:1}
.vc-chip.live i{background:#e5383b;box-shadow:0 0 6px #e5383b}
.vc-chip.muted{opacity:1;background:var(--sign);color:var(--ink)}
.vc-chip.muted i{background:transparent;border:2px solid var(--ink);width:6px;height:6px}
html.tc-cov .vc-chip.tog,html.tc-menu-open .vc-chip.tog,.vc-chip.tog.cov{pointer-events:none}
`;

const STATUS: Record<string, string> = {
  off: "",
  starting: "Connecting…",
  on: "",
  unavailable: "Voice chat isn't available on this server.",
  resting: "Voice is resting for today (free allowance used up). Back later.",
  nomic: "No microphone (blocked or missing). Try Listen only.",
  offline: "Voice works when you are online with other players.",
};

const stopEvent = (e: Event) => (e.preventDefault(), e.stopPropagation());

function mountChip(v: VoiceSystem): { chip: HTMLDivElement; chipText: HTMLElement } {
  const chip = document.createElement("div");
  chip.className = "vc-chip";
  chip.innerHTML = `<i></i><span>Mic</span>`;
  document.body.append(chip);
  // a click or tap mutes the open mic; it must not take the keyboard focus or reach the game underneath
  chip.addEventListener("pointerdown", stopEvent);
  chip.addEventListener("mousedown", stopEvent);
  chip.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  chip.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (chip.classList.contains("tog") && !chip.classList.contains("cov")) v.toggleMic();
  });
  return { chip, chipText: chip.querySelector("span")! };
}

const shareBadgeState = (v: VoiceSystem): "" | "stop" | "start" => {
  const sh = v.share;
  if (sh.sharing) return "stop";
  return v.inMeet && !sh.viewing && sh.supported ? "start" : "";
};

function mountShareBadge(v: VoiceSystem, hint: VoiceUi["hint"]): HTMLDivElement {
  const badge = document.createElement("div");
  badge.className = "vc-share";
  badge.textContent = "Sharing your screen · stop";
  badge.addEventListener("pointerdown", stopEvent);
  badge.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  badge.addEventListener("click", (e) => {
    e.stopPropagation();
    const sh = v.share;
    if (sh.sharing) return sh.stop();
    if (!sh.canStart)
      return void hint(
        v.settings.on ? "Voice chat isn't connected. Try again in a moment." : "Turn on voice chat in Settings, under Online, to share your screen.",
        true,
      );
    const done = () => badge.classList.toggle("show", shareBadgeState(v) !== "");
    sh.start().then(done, () => (done(), hint("Could not share your screen.", true)));
  });
  document.body.append(badge);
  return badge;
}

function settingsHtml(v: VoiceSystem, devs: MediaDeviceInfo[], on: boolean): string {
  const s = v.settings;
  const st = STATUS[v.status] ?? "";
  let html = `<label class="vc-row">Voice chat<input type="checkbox" data-vc="on" ${on ? "checked" : ""}></label>`;
  html += `<div class="vc-st">Players near you can talk to you. ${TOUCH ? "Hold Talk" : keyText("Hold T")} to speak (your browser asks for the microphone the first time). Voices go through a relay: nobody sees your IP address and nothing is recorded. You may be talking with strangers: never share personal details, and mute anyone who bothers you.</div>`;
  if (on) {
    html += `<label class="vc-row">Mode<select data-vc="mode">
        <option value="ptt" ${s.mode === "ptt" ? "selected" : ""}>Push to talk (hold ${TOUCH ? "Talk" : keyText("T")})</option>
        <option value="open" ${s.mode === "open" ? "selected" : ""}>Open mic</option>
        <option value="listen" ${s.mode === "listen" ? "selected" : ""}>Listen only</option></select></label>`;
    if (s.mode !== "listen" && devs.length > 1)
      html += `<label class="vc-row">Microphone<select data-vc="dev"><option value="">Default</option>${devs
        .map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === s.deviceId ? "selected" : ""}>${esc(d.label || `Microphone ${i + 1}`)}</option>`)
        .join("")}</select></label>`;
    if (v.inMeet && s.mode !== "listen")
      html += `<label class="vc-row">Open mic in this room<input type="checkbox" data-vc="meet" ${s.meetOpen ? "checked" : ""}></label>`;
    html += shareHtml(v);
    const list = v.roster().filter((r) => !r.muted);
    if (list.length)
      html += `<div class="vc-list">${list
        .map(
          (r) =>
            `<label class="vc-row"><span>${esc(r.nick)}${r.connected ? " ·))" : ""}</span><span>Mute <input type="checkbox" data-vc-mute="${esc(r.nick)}" ${r.muted ? "checked" : ""}></span></label>`,
        )
        .join("")}</div>`;
  }
  const muted = v.net.mutes.names;
  if (muted.length)
    html += `<div class="vc-st">Muted players: no chat, calls, invites or photos from them.</div><div class="vc-list">${muted
      .map((n) => `<label class="vc-row"><span>${esc(n)}</span><span>Mute <input type="checkbox" data-vc-mute="${esc(n)}" checked></span></label>`)
      .join("")}</div>`;
  if (st) html += `<div class="vc-st">${esc(st)}</div>`;
  return html;
}

function shareHtml(v: VoiceSystem): string {
  const sh = v.share;
  if (!(v.inMeet && (sh.viewing || sh.supported))) return "";
  const n = sh.viewers;
  if (sh.sharing)
    return `<div class="vc-row"><span>${n ? `You are sharing your screen with ${n} ${n === 1 ? "person" : "people"} here` : "You are sharing your screen. Nobody here can see it yet."}</span><button data-vc-share="stop">Stop sharing</button></div>`;
  if (sh.viewing) return `<div class="vc-st">${esc(sh.presenting())} on the wall screen.</div>`;
  return `<div class="vc-row"><span>Show a screen on the wall</span><button data-vc-share="start">Share screen</button></div><div class="vc-st">Only people in this room see it, live. Nothing is recorded or stored. Your browser asks what to share first. Keep this game tab in front while you share.</div>`;
}

function mountSettingsBox(v: VoiceSystem): { box: HTMLDivElement; render: (fetchDevs?: boolean) => void } {
  const box = document.createElement("div");
  box.className = "vc-set";
  const mount = () => {
    const extra = settingGroup("online");
    if (extra && box.parentElement !== extra) extra.append(box);
  };
  mount();
  document.querySelector(".snd-btn")?.addEventListener("click", () => (mount(), render(true)));
  for (const t of ["click", "keydown"]) box.addEventListener(t, (e) => e.stopPropagation());

  let devs: MediaDeviceInfo[] = [];
  const render = (fetchDevs = false) => {
    const s = v.settings;
    const on = s.on && v.status !== "off";
    box.innerHTML = settingsHtml(v, devs, on);
    if (fetchDevs && on && s.mode !== "listen")
      void v.devices().then((d) => {
        if (d.length !== devs.length) (devs = d), render();
      });
  };

  box.addEventListener("click", (e) => {
    const k = (e.target as HTMLElement).dataset?.vcShare;
    if (!k) return;
    (e.target as HTMLElement).blur();
    if (k === "start")
      void v.share.start().then(
        () => render(),
        () => render(),
      );
    else v.share.stop();
    render();
  });
  box.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset.vc;
    if (k === "on") {
      if ((el as HTMLInputElement).checked) void v.enable().then(() => render(true));
      else v.disable();
    } else if (k === "mode") void v.setMode(el.value as VoiceMode).then(() => render(true));
    else if (k === "dev") v.setDevice(el.value);
    else if (k === "meet") v.setMeetOpen((el as HTMLInputElement).checked);
    else if (el.dataset.vcMute) v.net.setMutedName(el.dataset.vcMute, (el as HTMLInputElement).checked);
  });
  return { box, render };
}

function applyChipKind(chip: HTMLElement, chipText: HTMLElement, kind: MicChip): void {
  chipText.textContent = keyText(micChipText(kind, TOUCH));
  const tog = micChipToggles(kind);
  chip.classList.toggle("tog", tog);
  chip.classList.toggle("muted", micChipMuted(kind));
  if (tog) {
    chip.setAttribute("role", "button");
    chip.setAttribute("aria-pressed", micChipMuted(kind) ? "true" : "false");
  } else {
    chip.removeAttribute("role");
    chip.removeAttribute("aria-pressed");
  }
}

export function mountVoiceUi(v: VoiceSystem): VoiceUi {
  const style = document.createElement("style");
  style.textContent = CSS + ZOOM_CSS;
  document.head.append(style);

  const { chip, chipText } = mountChip(v);
  const badge = mountShareBadge(v, (text, again) => api.hint(text, again));
  const zoom = mountZoom(v.share);
  const { box, render } = mountSettingsBox(v);

  render();
  const hintEl = document.createElement("div");
  hintEl.className = "vc-hint";
  document.body.append(hintEl);
  let hinted = false;
  let hintT = 0;
  let shown = false,
    liveNow = false,
    covNow = false,
    kindNow: MicChip | "" = "";
  let coverNow = false;
  const api: VoiceUi = {
    hint(text, again = false) {
      if (hinted && !again) return;
      hinted = true;
      clearTimeout(hintT);
      hintEl.textContent = text;
      hintEl.classList.add("show");
      hintT = window.setTimeout(() => hintEl.classList.remove("show"), 6000);
    },
    refresh: () => {
      const m = shareBadgeState(v);
      badge.classList.toggle("show", m !== "");
      zoom.sync();
      if (m) badge.textContent = m === "stop" ? "Sharing your screen · stop" : "Share screen on the wall";
      if (box.offsetParent === null || box.contains(document.activeElement)) return;
      render();
    },
    closeZoom() {
      zoom.close();
      zoom.sync();
    },
    cover(on) {
      if (on !== coverNow) document.documentElement.classList.toggle("vc-cov", (coverNow = on));
    },
    live(show, on) {
      show = show && v.settings.on;
      if (show !== shown) chip.classList.toggle("show", (shown = show));
      if (on !== liveNow) {
        liveNow = on;
        chip.classList.toggle("live", on);
      }
      const cov = v.covered;
      if (cov !== covNow) chip.classList.toggle("cov", (covNow = cov));
      const kind = micChip(v.canTalk, v.meetOpenHere && v.isTalker, v.settings.mode, v.micMuted, on);
      if (kind === kindNow) return;
      kindNow = kind;
      applyChipKind(chip, chipText, kind);
    },
  };
  withKeyLayout(() => {
    if (kindNow) applyChipKind(chip, chipText, kindNow);
  });
  return api;
}
