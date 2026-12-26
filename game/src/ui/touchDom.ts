export function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  parent.append(d);
  return d;
}
export function show(el: HTMLElement, on: boolean): void {
  if (el.classList.contains("hide") === on) el.classList.toggle("hide", !on);
}
