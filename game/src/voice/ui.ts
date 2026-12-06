/**
 * (voice) The voice chat UI: a block in the Sound & settings panel (voice on / off, mode, microphone, nearby voices
 * with mute) and the one HUD element: a small mic chip next to the speaker button, shown while the microphone is
 * open, that glows "LIVE" while it is transmitting. (voice2) No opt-in dialog: everyone listens by default and the
 * browser's own permission prompt appears the first time the player tries to speak.
 */
import type { VoiceMode, VoiceSystem } from "./index";
import { TOUCH } from "../ui/device"; // (voice2) touch talks with the TALK pill (src/ui/touchModes.ts)

export interface VoiceUi {
  refresh(): void;
  /** the HUD chip: shown while voice is on in a trip, `on` = transmitting right now */
  live(show: boolean, on: boolean): void;
  /** (voice2) a short one-time line next to the chip (e.g. the microphone was refused) */
  hint(text: string): void;
}

const CSS = `
.vc-set{border-top:1px solid var(--rule,rgba(255,255,255,.15));margin-top:8px;padding-top:6px}
.vc-set .vc-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
.vc-set select{max-width:140px}
.vc-set .vc-st{color:var(--muted);font-size:12px;margin:4px 0}
.vc-set .vc-list{max-height:120px;overflow:auto}
.vc-chip{position:fixed;left:54px;bottom:164px;z-index:60;height:34px;padding:0 9px;display:none;align-items:center;gap:6px;background:var(--plate);
  color:var(--paper);font:600 13px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;opacity:.35;pointer-events:none;transition:opacity .15s}
.vc-chip.show{display:flex}
.vc-hint{position:fixed;left:54px;bottom:204px;z-index:60;max-width:300px;padding:7px 10px;background:var(--plate);color:var(--paper);
  font:400 13px/1.3 var(--f-body);opacity:0;transition:opacity .25s;pointer-events:none}
.vc-hint.show{opacity:1}
.vc-chip i{width:8px;height:8px;border-radius:50%;background:var(--muted,#888)}
.vc-chip.live{opacity:1}
.vc-chip.live i{background:#e5383b;box-shadow:0 0 6px #e5383b}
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
  style.textContent = CSS;
  document.head.append(style);

  const chip = document.createElement("div");
  chip.className = "vc-chip";
  chip.innerHTML = `<i></i><span>Mic</span>`;
  document.body.append(chip);
  const chipText = chip.querySelector("span")!;

  const box = document.createElement("div");
  box.className = "vc-set";
  const mount = () => {
    const extra = document.querySelector(".snd-panel .extra");
    if (extra && box.parentElement !== extra) extra.append(box);
  };
  mount();
  // re-sync when the panel opens (device names, nearby list)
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
        // (meetroom) only while inside the meeting room
        html += `<label class="vc-row">Open mic in this room<input type="checkbox" data-vc="meet" ${s.meetOpen ? "checked" : ""}></label>`;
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

  box.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset.vc;
    if (k === "on") {
      if ((el as HTMLInputElement).checked) void v.enable().then(() => render(true));
      else v.disable();
    } else if (k === "mode") void v.setMode(el.value as VoiceMode).then(() => render(true));
    else if (k === "dev") void v.setDevice(el.value);
    else if (k === "meet")
      v.setMeetOpen((el as HTMLInputElement).checked); // (meetroom)
    else if (el.dataset.vcMute) v.setMuted(Number(el.dataset.vcMute), (el as HTMLInputElement).checked);
  });

  render();
  const hintEl = document.createElement("div");
  hintEl.className = "vc-hint";
  document.body.append(hintEl);
  let hinted = false;
  let shown = false,
    liveNow = false;
  return {
    hint(text) {
      if (hinted) return; // one line per session is enough
      hinted = true;
      hintEl.textContent = text;
      hintEl.classList.add("show");
      setTimeout(() => hintEl.classList.remove("show"), 6000);
    },
    refresh: () => {
      // not while the player is using a control in it (a re-render would close an open dropdown) or it is hidden
      if (box.offsetParent === null || box.contains(document.activeElement)) return;
      render();
    },
    live(show, on) {
      show = show && v.settings.on;
      if (show !== shown) chip.classList.toggle("show", (shown = show));
      if (on !== liveNow) {
        liveNow = on;
        chip.classList.toggle("live", on);
      }
      const k = TOUCH ? "Talk" : "T";
      const txt = !v.canTalk
        ? "Listening"
        : v.meetOpenHere && v.isTalker
          ? on
            ? `Room mic live · ${k} mutes`
            : `Room mic muted · ${k}` /* (meetroom) */
          : on
            ? "Mic live"
            : v.settings.mode === "ptt" && !TOUCH
              ? "Mic · hold T"
              : "Mic";
      if (chipText.textContent !== txt) chipText.textContent = txt;
    },
  };
}
