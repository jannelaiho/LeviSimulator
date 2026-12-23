import { calmMotion } from "../comfort/motion";

const TURN = { duration: 190, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" };

/** Draws the phone's next page and slides it in, pushing the old one out: an app comes from the right, home from the left. */
export function turnPage(screen: HTMLElement, way: 1 | -1, draw: () => void): void {
  if (calmMotion()) return draw();
  screen.querySelector(".ph-was")?.remove();
  const scrolled = screen.querySelector(".ph-body")?.scrollTop ?? 0;
  const was = document.createElement("div");
  was.className = "ph-was";
  was.inert = true;
  was.append(...screen.childNodes);
  draw();
  for (const part of screen.children) part.animate([{ translate: `${way * 100}% 0` }, { translate: "0 0" }], TURN);
  screen.append(was);
  const body = was.querySelector(".ph-body");
  if (body) body.scrollTop = scrolled;
  was.animate([{ translate: "0 0" }, { translate: `${-way * 100}% 0` }], { ...TURN, fill: "forwards" }).onfinish = () => was.remove();
}
