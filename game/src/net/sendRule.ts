import { FX_AUDIENCE } from "./protocol";

export const SEND_MS = 100;
const ALONE_MS = 3_000;
const KEEPALIVE_MS = 20_000;

/** an older server does not tell its players about webcam watchers, so nobody counts as alone there */
export const isAlone = (serverFx: number, players: number, watchers: number): boolean => !!(serverFx & FX_AUDIENCE) && players === 0 && watchers === 0;

export const watchersIn = (welcome: { wt?: unknown }): number => (typeof welcome.wt === "number" ? welcome.wt : 0);

export const stateDue = (changed: boolean, sinceMs: number, alone: boolean): boolean => sinceMs > KEEPALIVE_MS || (changed && (!alone || sinceMs >= ALONE_MS));
