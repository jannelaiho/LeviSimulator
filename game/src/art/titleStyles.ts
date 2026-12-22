import { activeStyle, styleOptions, switchStyle } from "./styles";
import { leaveBehindLoading, styleMessage } from "../ui/screens";
import "./titleStyles.css";

export function mountTitleStyles(slot: HTMLElement): void {
  const options = styleOptions(activeStyle());
  if (options.length < 2) return;
  const row = document.createElement("div");
  row.className = "title-styles";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Art style");
  const name = document.createElement("span");
  name.textContent = "Art style:";
  const buttons = options.map(([id, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("aria-pressed", String(id === activeStyle()));
    b.addEventListener("click", () => {
      if (id === activeStyle()) return;
      for (const other of buttons) {
        other.setAttribute("aria-pressed", String(other === b));
        other.disabled = true;
      }
      leaveBehindLoading(styleMessage(label), () => switchStyle(id, false));
    });
    return b;
  });
  row.append(name, ...buttons);
  for (const type of ["click", "keydown"]) row.addEventListener(type, (e) => e.stopPropagation());
  slot.append(row);
}
