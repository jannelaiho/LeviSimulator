/** What pressing the key amounts to. Rules ask this and never read the label. "bail" is leaving at speed, "unearth" is digging out or righting somebody else's car. */
export type ActionKind = "theft" | "taxi" | "leave" | "bail" | "danger" | "skisOn" | "skisOff" | "getUp" | "put" | "drag" | "unearth";

/** On touch these need a held button, so a thumb cannot set them off by mistake. */
export const needsConfirm = (kind: ActionKind | null | undefined): boolean => kind === "theft" || kind === "bail" || kind === "danger";
