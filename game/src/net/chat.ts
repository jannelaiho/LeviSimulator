/** Chat log (bottom left, above the mode panel), chat input, and the online/ping status pill. All text via textContent. */
import { CHAT_MAX } from "./protocol";

const CSS = `
.net-chat{position:absolute;left:14px;bottom:132px;width:min(440px,46vw);display:flex;flex-direction:column;gap:3px;pointer-events:none;font-size:13.5px;line-height:1.3}
.net-chat .ln{padding:3px 9px;border-radius:8px;background:rgba(10,14,26,.55);color:#f3ece2;text-shadow:0 1px 2px #000;transition:opacity .8s;word-wrap:break-word;align-self:flex-start;max-width:100%}
.net-chat .ln.fade{opacity:0}
.net-chat.open .ln{opacity:1!important}
.net-chat .ln b{font-weight:700}
.net-chat .ln.sys{color:#a9e3ff;font-style:italic}
.net-chat .ln.err{color:#ff9a8a}
.net-chat-in{position:absolute;left:14px;bottom:96px;width:min(440px,46vw);display:none;pointer-events:auto}
.net-chat-in.show{display:flex}
.net-chat-in input{flex:1;font:inherit;font-size:14px;padding:7px 11px;border-radius:10px;border:1px solid rgba(255,179,71,.6);background:rgba(10,14,26,.88);color:#fff;outline:none}
.net-status{position:absolute;right:14px;bottom:46px;padding:5px 11px;font-size:12px;color:#d8dfec;display:none}
.net-title{margin:-10px auto 22px;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:center;max-width:620px;font-size:14px;color:#d8dfec;pointer-events:auto}
.net-title input[type=text]{font:inherit;font-size:15px;width:170px;padding:7px 10px;border-radius:10px;border:1px solid rgba(255,179,71,.5);background:rgba(10,14,26,.8);color:#fff;outline:none}
.net-title input[type=text].bad{border-color:#ff6b6b}
.net-title .mini{padding:6px 10px;font-size:13px}
.net-title .sw{display:inline-flex;gap:3px;vertical-align:middle}
.net-title .sw i{width:14px;height:14px;border-radius:50%;display:inline-block;border:1px solid rgba(255,255,255,.5)}
.net-title label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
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

  /** kind: chat (nick + text), sys (italic info), err */
  line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string): void {
    const ln = document.createElement("div");
    ln.className = `ln ${kind}`;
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
