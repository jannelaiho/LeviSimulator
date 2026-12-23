/** What pressing the key amounts to. Rules ask this and never read the label. "bail" is leaving at speed. */
export type ActionKind = "theft" | "taxi" | "leave" | "bail" | "danger";

/** On touch these need a held button, so a thumb cannot set them off by mistake. */
export const needsConfirm = (kind: ActionKind | null | undefined): boolean => kind === "theft" || kind === "bail" || kind === "danger";
