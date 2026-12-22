const isLocal = (host: string): boolean => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

/** The server this page plays on, or "" for the page's own. `?server=` is a development switch: the page or that server must be local. */
export function otherServer(page: { search: string; hostname: string }, built: string | undefined): string {
  const asked = new URLSearchParams(page.search).get("server");
  if (asked && /^wss?:\/\//.test(asked) && URL.canParse(asked) && (isLocal(page.hostname) || isLocal(new URL(asked).hostname))) return asked;
  if (asked) console.warn("?server= is ignored: it needs ws:// or wss://, and this page or that server must be on this computer");
  return built ?? "";
}

const here = (): string => otherServer(location, (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_NET_URL);

export const socketAddress = (): string => here() || `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws`;

export function apiAddress(path: string): string {
  const ws = here();
  if (!/^wss?:\/\//.test(ws)) return path;
  const u = new URL(ws);
  return `${u.protocol === "wss:" ? "https:" : "http:"}//${u.host}${path}`;
}
