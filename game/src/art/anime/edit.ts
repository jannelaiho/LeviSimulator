export function edit(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`anime: the game's shader changed near "${from}"`);
  return text.replace(from, () => to);
}

export function newMain(text: string, main: string): string {
  const at = text.indexOf("void main() {");
  if (at < 0) throw new Error("anime: a shader has no main");
  return text.slice(0, at) + main;
}
