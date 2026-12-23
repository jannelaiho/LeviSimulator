const written = new WeakMap<HTMLElement, string>();

/** For panels drawn in every frame: the page works its layout out again even when the same text is written. */
export function setHtml(el: HTMLElement, html: string): void {
  if (written.get(el) === html) return;
  written.set(el, html);
  el.innerHTML = html;
}

export function setPlain(el: HTMLElement, text: string): void {
  if (written.get(el) === text) return;
  written.set(el, text);
  el.textContent = text;
}
