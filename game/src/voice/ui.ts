/**
 * (voice) The voice chat UI: a block in the Sound & settings panel (opt-in toggle, mode, microphone, nearby voices
 * with mute), the opt-in consent dialog and the one HUD element: a small mic chip next to the speaker button that
 * glows "LIVE" while the microphone is transmitting.
 */
import type { VoiceMode, VoiceSystem } from "./index";
import { TOUCH } from "../ui/device"; // no talk button on touch yet: open mic or listen only there

export interface VoiceUi {
  refresh(): void;
  /** the HUD chip: shown while voice is on in a trip, `on` = transmitting right now */
  live(show: boolean, on: boolean): void;
  /** open the opt-in dialog (first T press with voice off) */
  ask(): void;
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
.vc-chip i{width:8px;height:8px;border-radius:50%;background:var(--muted,#888)}
.vc-chip.live{opacity:1}
.vc-chip.live i{background:#e5383b;box-shadow:0 0 6px #e5383b}
.vc-dlg{position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)}
.vc-dlg .card{max-width:380px;padding:16px 18px;background:var(--plate-solid);border-top:4px solid var(--sign);color:var(--paper);font:400 14px/1.4 var(--f-body)}
.vc-dlg h4{margin:0 0 8px;font:700 18px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.vc-dlg p{margin:6px 0}
.vc-dlg .btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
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
    if (on) {
      html += `<label class="vc-row">Mode<select data-vc="mode">
        ${TOUCH ? "" : `<option value="ptt" ${s.mode === "ptt" ? "selected" : ""}>Push to talk (hold T)</option>`}
        <option value="open" ${s.mode === "open" ? "selected" : ""}>Open mic</option>
        <option value="listen" ${s.mode === "listen" ? "selected" : ""}>Listen only</option></select></label>`;
      if (s.mode !== "listen" && devs.length > 1)
        html += `<label class="vc-row">Microphone<select data-vc="dev"><option value="">Default</option>${devs
          .map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === s.deviceId ? "selected" : ""}>${esc(d.label || `Microphone ${i + 1}`)}</option>`)
          .join("")}</select></label>`;
      const list = v.roster();
      if (list.length)
        html += `<div class="vc-list">${list
          .map((r) => `<label class="vc-row"><span>${esc(r.nick)}${r.connected ? " ·))" : ""}</span><span>Mute <input type="checkbox" data-vc-mute="${r.id}" ${r.muted ? "checked" : ""}></span></label>`)
          .join("")}</div>`;
    }
    if (st) html += `<div class="vc-st">${esc(st)}</div>`;
    box.innerHTML = html;
    if (fetchDevs && on && s.mode !== "listen") void v.devices().then((d) => { if (d.length !== devs.length) (devs = d), render(); });
  };

  box.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset.vc;
    if (k === "on") {
      if ((el as HTMLInputElement).checked) {
        (el as HTMLInputElement).checked = false;
        consent(v, () => render(true));
      } else v.disable();
    } else if (k === "mode") void v.setMode(el.value as VoiceMode).then(() => render(true));
    else if (k === "dev") void v.setDevice(el.value);
    else if (el.dataset.vcMute) v.setMuted(Number(el.dataset.vcMute), (el as HTMLInputElement).checked);
  });

  render();
  let shown = false, liveNow = false;
  return {
    ask: () => consent(v, () => render()),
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
      const txt = !v.canTalk ? "Listening" : on ? "Mic live" : v.settings.mode === "ptt" && !TOUCH ? "Mic · hold T" : "Mic";
      if (chipText.textContent !== txt) chipText.textContent = txt;
    },
  };
}

/** The opt-in dialog. Its buttons are the user gesture that unlocks audio output and asks for the microphone. */
function consent(v: VoiceSystem, done: () => void): void {
  const d = document.createElement("div");
  d.className = "vc-dlg";
  d.innerHTML = `<div class="card"><h4>Voice chat</h4>
    <p>Players near you will hear you, and you will hear them. Your voice goes through a relay: other players never see your IP address, and nothing is recorded.</p>
    <p>You may be talking with strangers. Never share personal details, and mute anyone who bothers you.</p>
    ${TOUCH ? `<p>Open mic: players near you hear you whenever you speak. Or choose Listen only.</p>` : `<p>Push to talk: hold <kbd>T</kbd>. Open mic and Listen only are in Sound &amp; settings.</p>`}
    <div class="btns">${TOUCH ? `<button class="btn primary" data-a="open">Open mic</button>` : `<button class="btn primary" data-a="ptt">Talk &amp; listen</button>`}<button class="btn" data-a="listen">Listen only</button><button class="btn" data-a="no">Not now</button></div></div>`;
  const close = () => {
    d.remove();
    done();
  };
  d.addEventListener("click", (e) => {
    e.stopPropagation();
    const a = (e.target as HTMLElement).dataset.a;
    if (a === "ptt" || a === "open" || a === "listen") void v.enable(a as VoiceMode).then(close);
    else if (a === "no" || e.target === d) close();
  });
  d.addEventListener("keydown", (e) => e.stopPropagation());
  document.body.append(d);
}
