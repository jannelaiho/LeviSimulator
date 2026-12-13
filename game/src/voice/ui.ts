/**
 * The voice chat UI: a block in the Sound & settings panel (voice on / off, mode, microphone, nearby voices
 * with mute) and the one HUD element: a small mic chip next to the speaker button, shown while the microphone is
 * open, that glows "LIVE" while it is transmitting. With open mic a click or tap on the chip (or T) mutes it.
 * No opt-in dialog: everyone listens by default and the browser's own permission prompt appears the
 * first time the player tries to speak.
 */
import type { VoiceMode, VoiceSystem } from "./index";
import { SCREEN_SHARE_ENABLED } from "../flags";
import { TOUCH } from "../ui/device";
import { mountZoom, ZOOM_CSS } from "./zoom";
import { micChip, micChipText, micChipToggles, type MicChip } from "./proto";

export interface VoiceUi {
  refresh(): void;
  live(show: boolean, on: boolean): void;
  /** an overlay covers the game: hide the in-room buttons, even while voice is off and live() is not called */
  cover(on: boolean): void;
  hint(text: string, again?: boolean): void;
}

const CSS = `
.vc-set{border-top:1px solid var(--rule,rgba(255,255,255,.15));margin-top:8px;padding-top:6px}
.vc-set .vc-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
.vc-set select{max-width:140px}
.vc-set .vc-st{color:var(--muted);font-size:12px;margin:4px 0}
.vc-set .vc-list{max-height:120px;overflow:auto}
.vc-chip{position:fixed;left:54px;bottom:164px;z-index:60;height:34px;padding:0 9px;display:none;align-items:center;gap:6px;background:var(--plate);
  color:var(--paper);font:600 13px/1 var(--f-display);opacity:.35;pointer-events:none;transition:opacity .15s}
.vc-chip.show{display:flex}
.vc-hint{position:fixed;left:54px;bottom:204px;z-index:60;max-width:300px;padding:7px 10px;background:var(--plate);color:var(--paper);
  font:400 13px/1.3 var(--f-body);opacity:0;transition:opacity .25s;pointer-events:none}
.vc-hint.show{opacity:1}
.vc-share{position:fixed;left:54px;bottom:124px;z-index:60;height:34px;padding:0 10px;display:none;align-items:center;gap:6px;background:var(--sign);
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
  unavailable: "Voice chat isn't available on this server right now.",
  resting: "Voice is resting for today (free allowance used up). Back later.",
  nomic: "No microphone (blocked or missing). Try Listen only.",
  offline: "Voice works when you are online with other players.",
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function mountVoiceUi(v: VoiceSystem): VoiceUi {
  const style = document.createElement("style");
  style.textContent = CSS + ZOOM_CSS;
  document.head.append(style);

  const chip = document.createElement("div");
  chip.className = "vc-chip";
  chip.innerHTML = `<i></i><span>Mic</span>`;
  document.body.append(chip);
  // a click or tap mutes the open mic; it must not take the keyboard focus or reach the game underneath
  chip.addEventListener("pointerdown", (e) => (e.preventDefault(), e.stopPropagation()));
  chip.addEventListener("mousedown", (e) => (e.preventDefault(), e.stopPropagation()));
  chip.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  chip.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (chip.classList.contains("tog") && !chip.classList.contains("cov")) v.toggleOpenMute();
  });
  const chipText = chip.querySelector("span")!;

  // the sharer's standing indicator: shown the whole time their screen goes out; a click stops it
  const badge = document.createElement("div");
  badge.className = "vc-share";
  badge.textContent = "Sharing your screen · stop";
  badge.addEventListener("pointerdown", (e) => (e.preventDefault(), e.stopPropagation()));
  badge.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  badge.addEventListener("click", (e) => {
    e.stopPropagation();
    const sh = v.share;
    if (sh.sharing) return sh.stop();
    if (!sh.canStart)
      return void api.hint(
        v.settings.on
          ? "Voice chat isn't connected right now, so there is nobody to share with. Try again in a moment."
          : "Turn on voice chat in Sound & settings to share your screen.",
        true,
      );
    const done = () => badge.classList.toggle("show", shareBadge() !== "");
    sh.start().then(done, () => (done(), api.hint("Could not share your screen.", true)));
  });
  /** the in-room button: stop while sharing, start when the meeting room is open for a share (nobody else presenting) */
  const shareBadge = (): "" | "stop" | "start" => {
    const sh = v.share;
    if (sh.sharing) return "stop";
    return v.inMeet && !sh.viewing && SCREEN_SHARE_ENABLED && sh.supported ? "start" : "";
  };
  document.body.append(badge);
  const zoom = mountZoom(v.share);

  const box = document.createElement("div");
  box.className = "vc-set";
  const mount = () => {
    const extra = document.querySelector(".snd-panel .extra");
    if (extra && box.parentElement !== extra) extra.append(box);
  };
  mount();
  document.querySelector(".snd-btn")?.addEventListener("click", () => (mount(), render(true)));
  for (const t of ["click", "keydown"]) box.addEventListener(t, (e) => e.stopPropagation());

  let devs: MediaDeviceInfo[] = [];
  const render = (fetchDevs = false) => {
    const s = v.settings;
    const on = s.on && v.status !== "off";
    const st = STATUS[v.status] ?? "";
    let html = `<label class="vc-row">Voice chat<input type="checkbox" data-vc="on" ${on ? "checked" : ""}></label>`;
    html += `<div class="vc-st">Players near you can talk to you. ${TOUCH ? "Hold Talk" : "Hold T"} to speak (your browser asks for the microphone the first time). Voices go through a relay: nobody sees your IP address and nothing is recorded. You may be talking with strangers: never share personal details, and mute anyone who bothers you.</div>`;
    if (on) {
      html += `<label class="vc-row">Mode<select data-vc="mode">
        <option value="ptt" ${s.mode === "ptt" ? "selected" : ""}>Push to talk (hold ${TOUCH ? "Talk" : "T"})</option>
        <option value="open" ${s.mode === "open" ? "selected" : ""}>Open mic</option>
        <option value="listen" ${s.mode === "listen" ? "selected" : ""}>Listen only</option></select></label>`;
      if (s.mode !== "listen" && devs.length > 1)
        html += `<label class="vc-row">Microphone<select data-vc="dev"><option value="">Default</option>${devs
          .map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === s.deviceId ? "selected" : ""}>${esc(d.label || `Microphone ${i + 1}`)}</option>`)
          .join("")}</select></label>`;
      if (v.inMeet && s.mode !== "listen")
        html += `<label class="vc-row">Open mic in this room<input type="checkbox" data-vc="meet" ${s.meetOpen ? "checked" : ""}></label>`;
      const sh = v.share;
      if (v.inMeet && (sh.viewing || (SCREEN_SHARE_ENABLED && sh.supported))) {
        const n = sh.viewers;
        if (sh.sharing)
          html += `<div class="vc-row"><span>${n ? `You are sharing your screen with ${n} ${n === 1 ? "person" : "people"} here` : "You are sharing your screen. Nobody here can see it yet."}</span><button data-vc-share="stop">Stop sharing</button></div>`;
        else if (sh.viewing) html += `<div class="vc-st">${esc(sh.presenting())} on the wall screen.</div>`;
        else
          html += `<div class="vc-row"><span>Show a screen on the wall</span><button data-vc-share="start">Share screen</button></div><div class="vc-st">Only people in this room see it, live. Nothing is recorded or stored. Your browser asks what to share first. Keep this game tab in front while you share.</div>`;
      }
      const list = v.roster();
      if (list.length)
        html += `<div class="vc-list">${list
          .map(
            (r) =>
              `<label class="vc-row"><span>${esc(r.nick)}${r.connected ? " ·))" : ""}</span><span>Mute <input type="checkbox" data-vc-mute="${r.id}" ${r.muted ? "checked" : ""}></span></label>`,
          )
          .join("")}</div>`;
    }
    if (st) html += `<div class="vc-st">${esc(st)}</div>`;
    box.innerHTML = html;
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
    else if (k === "dev") void v.setDevice(el.value);
    else if (k === "meet") v.setMeetOpen((el as HTMLInputElement).checked);
    else if (el.dataset.vcMute) v.setMuted(Number(el.dataset.vcMute), (el as HTMLInputElement).checked);
  });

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
      const m = shareBadge();
      badge.classList.toggle("show", m !== "");
      zoom.sync();
      if (m) badge.textContent = m === "stop" ? "Sharing your screen · stop" : "Share screen on the wall";
      if (box.offsetParent === null || box.contains(document.activeElement)) return;
      render();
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
      const kind = micChip(v.canTalk, v.meetOpenHere && v.isTalker, v.settings.mode, v.openMuted, on);
      if (kind === kindNow) return;
      kindNow = kind;
      chipText.textContent = micChipText(kind, TOUCH);
      const tog = micChipToggles(kind);
      chip.classList.toggle("tog", tog);
      chip.classList.toggle("muted", kind === "open-muted");
      if (tog) {
        chip.setAttribute("role", "button");
        chip.setAttribute("aria-pressed", kind === "open-muted" ? "true" : "false");
      } else {
        chip.removeAttribute("role");
        chip.removeAttribute("aria-pressed");
      }
    },
  };
  return api;
}
