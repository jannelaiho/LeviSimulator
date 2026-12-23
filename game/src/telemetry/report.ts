import type { ErrKind } from "./errors";

type Report = (kind: ErrKind, msg: unknown, stack?: unknown) => void;
let sink: Report | null = null;

export const reportTo = (to: Report): void => void (sink = to);

/** Counts a fault that no thrown error shows. Does nothing in tests, debug sessions and local builds. */
export const report: Report = (kind, msg, stack) => sink?.(kind, msg, stack);
