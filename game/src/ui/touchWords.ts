import { KEYCAP, namesKey, touchText } from "./touchTexts";

const KEYTOK = String.raw`(?:[A-Z]|[A-Z]\/[A-Z]|Space|SPACE|Shift|SHIFT|Esc|ESC|Enter|ENTER|Tab|TAB|LMB|RMB|Click|CLICK|\d+(?:[–-]\d+)?|[←→↑↓]|↑\/↓|←\/→)`;
const KEYHINT = new RegExp(String.raw`^(?:Hold |HOLD )?${KEYTOK}(?:\s*(?:\/|or)\s*${KEYTOK})*:?\s+\S`);
const WHERE = ".toast, .hud-prompt, .ph-foot, .so-line";
const HOLDERS = ".toasts, .hud-prompt, .ph-scr, .so-line";

export function textNodes(el: Node): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
  return out;
}

function unwrapCaps(el: HTMLElement): void {
  for (const b of el.querySelectorAll("b:not(.k b), kbd")) if (KEYCAP.test(b.textContent ?? "")) b.replaceWith(b.textContent ?? "");
  for (const sep of el.querySelectorAll(".kc-sep")) sep.replaceWith(":");
  el.normalize();
}

function reword(jump: string): void {
  for (const el of document.querySelectorAll<HTMLElement>(WHERE)) {
    const txt = el.textContent ?? "";
    if (el.classList.contains("toast")) {
      const segs = txt.split(" · ");
      if (segs.length > 1 && segs.every((x) => KEYHINT.test(x.trim()))) {
        el.style.display = "none";
        continue;
      }
    }
    if (el.classList.contains("hud-prompt") && document.documentElement.classList.contains("tc-dup")) continue;
    if (!namesKey(txt) && !txt.includes("·")) continue;
    if (!el.classList.contains("ph-foot")) unwrapCaps(el);
    for (const n of textNodes(el)) {
      let v = n.nodeValue ?? "";
      if (el.classList.contains("ph-foot") && v.includes(" · ")) {
        const keep = v.split(" · ").filter((x) => !KEYHINT.test(x.trim()));
        v = keep.join(" · ");
      } else if (el.classList.contains("ph-foot") && KEYHINT.test(v.trim()) && v.length < 24) v = "";
      v = touchText(v, jump);
      if (v !== n.nodeValue) n.nodeValue = v;
    }
  }
}

/** Keeps keyboard keys out of the messages on a touch screen: rewords a message before the frame it first shows in. */
export class TouchWords {
  private readonly held = new WeakSet<Element>();
  // observers run before the next paint, a timer up to a quarter of a second after it
  private readonly watch = new MutationObserver(() => this.now());

  constructor(private readonly jump: () => string) {}

  now(): void {
    for (const el of document.querySelectorAll(HOLDERS)) {
      if (this.held.has(el)) continue;
      this.held.add(el);
      this.watch.observe(el, { childList: true, characterData: true, subtree: true });
    }
    reword(this.jump());
    this.watch.takeRecords();
  }
}
