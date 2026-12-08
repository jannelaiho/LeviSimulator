export interface ActionHintRow {
  key: string;
  label: string;
}

/** Turn the bottom prompt's trusted E/Q markup into rows for the side control guide. */
export function actionHintRows(html: string, key: "E" | "Q"): ActionHintRow[] {
  const parts = html.split(new RegExp(` · (?=<b>(?:Hold )?${key}</b>)`));
  const out: ActionHintRow[] = [];
  for (const part of parts) {
    const raw = new RegExp(`^<b>${key}</b>/<b>WASD</b>:\\s*(.+)$`).exec(part);
    if (raw) {
      out.push({ key: `${key} / WASD`, label: raw[1] });
      continue;
    }
    const normal = new RegExp(`^<b>((?:Hold )?${key})</b>:\\s*(.+)$`).exec(part);
    if (normal) out.push({ key: normal[1], label: normal[2] });
  }
  return out;
}
