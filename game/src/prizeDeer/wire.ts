import { isInt } from "../net/checks.ts";
import { cleanNick, type QuestData } from "../net/protocol";
import { REINDEER_TINTS } from "../npc/beast/tints";
import { MARKS } from "./earmark";

/**
 * Reindeer won in the slalom, on the quest relay:
 *   join []                          a visitor at the farm asks whose reindeer live there
 *   prog [tint, mark, name1..name3]  the sender's named reindeer; the name is UTF-8 in base64url, cut to the relay's text length
 *   leave []                         the sender now plays a character without one
 * Sent once a connection, on a new name, and in answer to a join. Nothing is stored.
 */
export const PRIZE_DEER_QID = "prizedeer";

const PIECE = 32;
const MAX_PIECES = 3;

export interface WireDeer {
  name: string;
  tint: number;
  mark: number;
}

export function encodePrizeDeer(d: WireDeer): QuestData {
  const text = btoa(String.fromCharCode(...new TextEncoder().encode(d.name)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const out: QuestData = [d.tint, d.mark];
  for (let i = 0; i < text.length; i += PIECE) out.push(text.slice(i, i + PIECE));
  return out;
}

function decodeName(pieces: readonly unknown[]): string | null {
  if (!pieces.length || pieces.length > MAX_PIECES || !pieces.every((p) => typeof p === "string" && p.length <= PIECE)) return null;
  const text = pieces.join("");
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const bytes = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    const name = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return name && cleanNick(name) === name ? name : null;
  } catch {
    // not base64 or not UTF-8: no name a game would send
    return null;
  }
}

export function decodePrizeDeer(data: readonly unknown[]): WireDeer | null {
  const [tint, mark, ...pieces] = data;
  if (!isInt(tint, 0, REINDEER_TINTS - 1) || !isInt(mark, 0, MARKS - 1)) return null;
  const name = decodeName(pieces);
  return name ? { name, tint, mark } : null;
}

export const validPrizeDeer = (op: string, data: readonly unknown[]): boolean =>
  op === "join" || op === "leave" ? data.length === 0 : op === "prog" && decodePrizeDeer(data) !== null;
