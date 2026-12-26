export function guardInput(input: HTMLInputElement, onEnter: () => void): void {
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      input.blur();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") return;
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
    }
  });
}
