import { CHAT_MAX } from "./protocol";
import { TOUCH } from "../ui/device";

const CSS = `
.net-chat{position:absolute;left:60px;bottom:132px;width:min(440px,46vw);display:flex;flex-direction:column;gap:2px;pointer-events:none;font:400 13.5px/1.3 var(--f-body)}
html:not(.touch) .net-chat{left:16px;bottom:206px}
.net-chat .ln{padding:4px 9px;border-radius:var(--r-sm);background:var(--plate);color:var(--paper);transition:opacity .6s;word-wrap:break-word;align-self:flex-start;max-width:100%;flex:none}
.net-chat .ln.fade{opacity:0}
.net-chat .ln.gone{display:none} /* faded lines leave the layout; the open log shows them again */
.net-chat.open{max-height:min(46vh,420px);overflow-y:auto;pointer-events:auto;scrollbar-width:thin} /* history, wheel/touch scroll */
html:not(.touch) .net-chat.open{max-height:max(120px,min(46vh,420px,calc(100vh - 400px)))}
.net-chat.open .ln{opacity:1!important;display:block!important}
@media (prefers-reduced-motion: reduce){.net-chat .ln{transition:none}}
.net-chat .ln b{font-weight:700;color:var(--sign)}
.net-chat .ln.sys{color:var(--muted);font-style:italic}
.net-chat .ln.err{color:var(--bad)}
.net-chat .ln .ts{color:var(--muted);font-variant-numeric:tabular-nums;margin-right:2px;font-size:12px;font-style:normal}
.net-chat-in{position:absolute;left:16px;bottom:96px;width:min(440px,46vw);display:none;pointer-events:auto}
.net-chat-in.show{display:flex}
.net-chat-in input::placeholder{color:var(--muted);opacity:1}
.net-chat-in input{flex:1;font:inherit;font-size:14px;padding:8px 11px;border-radius:var(--r);border:2px solid var(--sign);background:var(--plate-solid);color:var(--paper);outline:none}
/* phones: the input sits at the top, clear of the on-screen keyboard and the thumb controls; 16px stops iOS zooming the page on focus */
html.phone .net-chat-in{left:18vw;bottom:auto;top:56px;width:64vw;z-index:5}
html.phone .net-chat-in input{font-size:16px;padding:9px 11px}
html.phone .net-chat.open{top:calc(106px / .66);bottom:auto;left:calc(18vw / .66);width:calc(64vw / .66);max-height:calc(36vh / .66);z-index:5}
.net-status{position:absolute;right:16px;bottom:44px;padding:5px 8px;border-radius:var(--r-sm);font:600 var(--t-small)/1 var(--f-display);color:var(--paper);display:none}
.net-title{margin:28px 0 0;padding:10px 12px;display:inline-flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:flex-start;max-width:640px;font:600 13px/1 var(--f-display);color:var(--muted);pointer-events:auto}
.net-title input[type=text]{font:500 16px var(--f-body);letter-spacing:0;text-transform:none;width:170px;padding:7px 10px;border-radius:var(--r-sm) var(--r-sm) 0 0;border:0;border-bottom:2px solid var(--paper);background:rgba(255,255,255,.08);color:var(--paper);outline:none}
.net-title input[type=text]:focus{border-bottom-color:var(--sign)}
.net-title input[type=text].bad{border-bottom-color:var(--bad)}
.net-title .mini{padding:7px 10px 5px;font-size:15px;border-width:1px}
.net-title .sw{display:inline-flex;gap:2px;vertical-align:middle}
.net-title .sw i{width:14px;height:14px;display:inline-block;box-shadow:0 0 0 1px var(--rule)}
.net-title label{display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--paper)}
.net-title input[type=checkbox]{accent-color:var(--sign);width:15px;height:15px;margin:0}
`;

const CHAT_SHOW_MS = 20_000;
const SYS_SHOW_MS = 8_000;
const FADE_MS = 600;
const SHOW_MAX = 6;
const KEEP_MAX = 30;
const SAY = TOUCH ? "Say something…" : "Say something…  (Enter send · Esc cancel · /help)";
const reducedMotion = (): boolean => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export class ChatUi {
  readonly log: HTMLDivElement;
  readonly status: HTMLDivElement;
  private inWrap: HTMLDivElement;
  readonly input: HTMLInputElement;
  isOpen = false;
  onSubmit: (text: string) => void = () => {};
  onClose: () => void = () => {};
  private fadeTimer = 0;
  private answer: ((text: string) => void) | null = null;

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
    this.input.placeholder = SAY;
    this.input.autocomplete = "off";
    this.input.enterKeyHint = "send";
    this.input.spellcheck = false;
    this.inWrap.append(this.input);
    this.status = document.createElement("div");
    this.status.className = "panel net-status";
    parent.append(this.log, this.inWrap, this.status);
    this.log.addEventListener("mousedown", (e) => {
      if (this.isOpen) e.preventDefault();
    });

    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const t = this.input.value;
        const submit = this.answer ?? this.onSubmit;
        this.close(true);
        if (t.trim()) submit(t);
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.close(false);
      }
    });
    this.input.addEventListener("blur", () => {
      if (this.isOpen) this.close(false);
    });
  }

  /** Asks for one short text in the chat's own field: it goes to `answer` instead of the room. */
  ask(question: string, prefill: string, max: number, answer: (text: string) => void): void {
    this.answer = answer;
    this.input.placeholder = question;
    this.input.maxLength = max;
    this.input.enterKeyHint = "done";
    this.show(prefill);
    setTimeout(() => this.input.select(), 0);
  }

  open(prefill = ""): void {
    this.log.classList.add("open");
    for (const ln of this.log.children) ln.classList.remove("gone"), delete (ln as HTMLElement).dataset.goneAt;
    this.log.scrollTop = this.log.scrollHeight;
    this.show(prefill);
  }

  private show(prefill: string): void {
    this.isOpen = true;
    this.inWrap.classList.add("show");
    this.input.value = prefill;
    setTimeout(() => this.input.focus(), 0);
  }

  close(_sent: boolean): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.inWrap.classList.remove("show");
    this.log.classList.remove("open");
    this.refresh();
    this.input.value = "";
    this.input.blur();
    this.answer = null;
    this.input.placeholder = SAY;
    this.input.maxLength = CHAT_MAX;
    this.input.enterKeyHint = "send";
    this.onClose();
  }

  line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string, at?: number | null): void {
    const ln = document.createElement("div");
    ln.className = `ln ${kind}`;
    const t = at === undefined ? Date.now() : at;
    if (typeof t === "number" && Number.isFinite(t) && t > 0) {
      const ts = document.createElement("span");
      ts.className = "ts";
      const d = new Date(t);
      ts.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      ln.append(ts, " ");
    }
    if (nick) {
      ln.dataset.nick = nick.toLowerCase();
      const b = document.createElement("b");
      b.textContent = `${nick}: `;
      if (color) b.style.color = color;
      ln.append(b);
    }
    ln.append(document.createTextNode(text));
    ln.dataset.until = String(Date.now() + (kind === "chat" ? CHAT_SHOW_MS : SYS_SHOW_MS));
    this.log.append(ln);
    while (this.log.children.length > KEEP_MAX) this.log.firstElementChild!.remove();
    if (this.isOpen) this.log.scrollTop = this.log.scrollHeight;
    this.refresh();
  }

  private refresh(): void {
    clearTimeout(this.fadeTimer);
    if (this.isOpen) return;
    const now = Date.now();
    const fade = reducedMotion() ? 0 : FADE_MS;
    let shown = 0;
    let next = Infinity;
    const lns = this.log.children;
    for (let i = lns.length - 1; i >= 0; i--) {
      const ln = lns[i] as HTMLElement;
      const until = Number(ln.dataset.until) || 0;
      if (until > now && shown < SHOW_MAX) {
        shown++;
        next = Math.min(next, until);
        continue;
      }
      ln.dataset.until = "0";
      if (ln.classList.contains("gone")) continue;
      if (!fade) ln.classList.add("fade", "gone");
      else if (!ln.dataset.goneAt) {
        ln.classList.add("fade");
        ln.dataset.goneAt = String(now + fade);
        next = Math.min(next, now + fade);
      } else if (now >= Number(ln.dataset.goneAt)) ln.classList.add("gone");
      else next = Math.min(next, Number(ln.dataset.goneAt));
    }
    if (next < Infinity) this.fadeTimer = window.setTimeout(() => this.refresh(), Math.max(16, next - Date.now() + 5));
  }

  dropLinesOf(nick: string): void {
    const low = nick.toLowerCase();
    for (const ln of [...this.log.children] as HTMLElement[]) if (ln.dataset.nick === low) ln.remove();
  }

  setStatus(text: string, show: boolean): void {
    if (this.status.textContent !== text) this.status.textContent = text;
    this.status.style.display = show ? "block" : "none";
  }
}
