import type { SkiStashCommand } from "./skiStashTypes";

export type SkiHireCommand = { type: "skiHire"; a: "reissue" } | { type: "skiHire"; a: "deliver"; kind: SkiKind; pass: boolean; fee: number } | SkiStashCommand;

export type SkiKind = "downhill" | "classic" | "skate" | "board";
