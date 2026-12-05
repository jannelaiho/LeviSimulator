/** Chat log (bottom left, above the mode panel), chat input, and the online/ping status pill. All text via textContent. */
import { CHAT_MAX } from "./protocol";

const CSS = `
.net-chat{position:absolute;left:16px;bottom:132px;width:min(440px,46vw);display:flex;flex-direction:column;gap:2px;pointer-events:none;font:400 13.5px/1.3 var(--f-body)}
.net-chat .ln{padding:4px 9px;background:var(--plate);color:var(--paper);transition:opacity .8s;word-wrap:break-word;align-self:flex-start;max-width:100%}
.net-chat .ln.fade{opacity:0}
.net-chat.open .ln{opacity:1!important}
.net-chat .ln b{font-weight:700;color:var(--sign)}
.net-chat .ln.sys{color:var(--muted);font-style:italic}
.net-chat .ln.err{color:var(--bad)}
.net-chat .ln .ts{color:var(--muted);font-variant-numeric:tabular-nums;margin-right:6px;font-size:12px;font-style:normal} /* (chatts) */
.net-chat-in{position:absolute;left:16px;bottom:96px;width:min(440px,46vw);display:none;pointer-events:auto}
.net-chat-in.show{display:flex}
.net-chat-in input{flex:1;font:inherit;font-size:14px;padding:8px 11px;border-radius:0;border:2px solid var(--sign);background:var(--plate-solid);color:var(--paper);outline:none}
.net-status{position:absolute;right:16px;bottom:44px;padding:5px 8px 3px;font:600 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--paper);display:none}
.net-title{margin:28px 0 0;padding:10px 12px;display:inline-flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:flex-start;max-width:640px;font:600 13px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);pointer-events:auto}
.net-title input[type=text]{font:500 16px var(--f-body);letter-spacing:0;text-transform:none;width:170px;padding:7px 10px;border-radius:0;border:0;border-bottom:2px solid var(--paper);background:rgba(244,241,232,.08);color:var(--paper);outline:none}
.net-title input[type=text]:focus{border-bottom-color:var(--sign)}
.net-title input[type=text].bad{border-bottom-color:var(--bad)}
.net-title .mini{padding:7px 10px 5px;font-size:15px;border-width:1px}
.net-title .sw{display:inline-flex;gap:2px;vertical-align:middle}
.net-title .sw i{width:14px;height:14px;display:inline-block;box-shadow:0 0 0 1px var(--rule)}
.net-title label{display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--paper)}
.net-title input[type=checkbox]{accent-color:var(--sign);width:15px;height:15px;margin:0}
`;

export class ChatUi {
  readonly log: HTMLDivElement;
  readonly status: HTMLDivElement;
  private inWrap: HTMLDivElement;
  readonly input: HTMLInputElement;
  isOpen = false;
  onSubmit: (text: string) => void = () => {};
  onClose: () => void = () => {};

  constructor(parent: HTMLElement) {
    if (!document.getElementById("net-css")) {
      const st = document.createElement("style");
      st.id = "net-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.log = document.createElement("div");
    this.log.className = "net-chat";
    this.inWrap = document.createElement("div");
    this.inWrap.className = "net-chat-in";
    this.input = document.createElement("input");
    this.input.type = "text";
    this.input.maxLength = CHAT_MAX;
    this.input.placeholder = "Say something…  (Enter send · Esc cancel · /help)";
    this.input.autocomplete = "off";
    this.input.spellcheck = false;
    this.inWrap.append(this.input);
    this.status = document.createElement("div");
    this.status.className = "panel net-status";
    parent.append(this.log, this.inWrap, this.status);

    // Keep keys away from the game while typing (keyup still bubbles so held keys get released).
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const t = this.input.value;
        this.close(true);
        if (t.trim()) this.onSubmit(t);
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.close(false);
      }
    });
    this.input.addEventListener("blur", () => {
      if (this.isOpen) this.close(false);
    });
  }

  open(prefill = ""): void {
    this.isOpen = true;
    this.inWrap.classList.add("show");
    this.log.classList.add("open");
    this.input.value = prefill;
    // focus after the current keydown finished so the opening key isn't typed
    setTimeout(() => this.input.focus(), 0);
  }

  close(_sent: boolean): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.inWrap.classList.remove("show");
    this.log.classList.remove("open");
    this.input.value = "";
    this.input.blur();
    this.onClose();
  }

  /** kind: chat (nick + text), sys (italic info), err.
   *  (chatts) at: server epoch ms the message was sent (shown in the viewer's local time); omitted = now (local
   *  sys/err lines); null or not a sane number (old history / old server) = no timestamp rather than a wrong one. */
  line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string, at?: number | null): void {
    const ln = document.createElement("div");
    ln.className = `ln ${kind}`;
    const t = at === undefined ? Date.now() : at; // (chatts)
    if (typeof t === "number" && Number.isFinite(t) && t > 0) {
      const ts = document.createElement("span"); // (chatts) local wall-clock time the message was sent
      ts.className = "ts";
      const d = new Date(t);
      ts.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      ln.append(ts);
    }
    if (nick) {
      const b = document.createElement("b");
      b.textContent = `${nick}: `;
      if (color) b.style.color = color;
      ln.append(b);
    }
    ln.append(document.createTextNode(text));
    this.log.append(ln);
    while (this.log.children.length > 8) this.log.firstElementChild!.remove();
    setTimeout(() => ln.classList.add("fade"), 9000);
  }

  setStatus(text: string, show: boolean): void {
    if (this.status.textContent !== text) this.status.textContent = text;
    this.status.style.display = show ? "block" : "none";
  }
}
