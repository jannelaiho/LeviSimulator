type Written = HTMLElement & { _h?: string };

const TAGS = /(<[^>]*>)/;

/**
 * HUD text that changes many times a second. New nodes make the browser match the page's :has() rules again,
 * so while the tags stay the same only the words that changed are written.
 */
export function setHTML(el: HTMLElement, html: string): void {
  const e = el as Written;
  if (e._h === html) return;
  if (e._h === undefined || !rewords(e, e._h, html)) e.innerHTML = html;
  e._h = html;
}

export function setText(el: Element, text: string): void {
  if (el.textContent === text) return;
  const only = el.firstChild;
  if (text && only && only === el.lastChild && only.nodeType === Node.TEXT_NODE) (only as Text).data = text;
  else el.textContent = text;
}

/** Odd parts are tags, even ones the words between them. */
function rewords(el: HTMLElement, was: string, now: string): boolean {
  const a = was.split(TAGS);
  const b = now.split(TAGS);
  if (a.length !== b.length) return false;
  let words = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % 2 === 0 && a[i] && b[i]) words++;
    if (a[i] === b[i]) continue;
    if (i % 2 || !a[i] || !b[i] || b[i].includes("&")) return false;
  }
  const texts: Text[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  if (texts.length !== words) return false;
  let t = 0;
  for (let i = 0; i < a.length; i += 2) {
    if (!a[i]) continue;
    if (a[i] !== b[i]) texts[t].data = b[i];
    t++;
  }
  return true;
}
