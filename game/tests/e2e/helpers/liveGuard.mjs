const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const isLocal = (address) => LOCAL.has(new URL(address).hostname);

/** What a play-test may not send to a game that others play: scores, posts, saves, feedback, counts. */
export const isWrite = (method, address) => !["GET", "HEAD", "OPTIONS"].includes(method) && new URL(address).pathname.startsWith("/api/");

/** The feed and the boards note the room of whoever looks, to send it news in place of a real room. */
export function withoutRoom(address) {
  const url = new URL(address);
  if (/^\/api\/(feed|scores)(\/|$)/.test(url.pathname)) url.searchParams.delete("room");
  return url.href;
}

/** Runs in the page before the game: what is sent while a page closes (a save, a count) gets past a Playwright route. */
export function refuseWrites() {
  const refused = (method, address) => {
    const { pathname } = new URL(address, location.href);
    if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) || !pathname.startsWith("/api/")) return false;
    window.__heldBack?.(`${method.toUpperCase()} ${pathname}`);
    return true;
  };
  const send = window.fetch.bind(window);
  window.fetch = async (what, options) => {
    const request = what instanceof Request ? what : null;
    if (refused(options?.method ?? request?.method ?? "GET", request?.url ?? String(what))) throw new TypeError("held back by the play-test");
    return send(what, options);
  };
  const beacon = navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = (address, data) => (refused("POST", String(address)) ? false : beacon(address, data));
}

const guards = new WeakMap();

/**
 * Every page this browser opens from here on, a step's own included, sends no write to the game's server over HTTP, with or
 * without `debug` in its address. The room's socket stays as it is. `take` names what was held back since the last call, or
 * gives null. A browser guarded before (by the suite's preload) keeps its guard.
 */
export function guardWrites(browser) {
  const before = guards.get(browser);
  if (before) return before;
  const held = new Set();
  const open = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await open(options);
    await context.exposeBinding("__heldBack", (_source, what) => void held.add(what));
    await context.addInitScript(refuseWrites);
    await context.route(
      (url) => url.pathname.startsWith("/api/"),
      (route) => {
        const request = route.request();
        const address = request.url();
        if (!isWrite(request.method(), address)) return route.continue({ url: withoutRoom(address) });
        held.add(`${request.method()} ${new URL(address).pathname}`);
        return route.abort();
      },
    );
    return context;
  };
  const guard = {
    take() {
      const line = [...held].join(", ");
      held.clear();
      return line ? `NOT SENT to the live game: ${line}` : null;
    },
  };
  guards.set(browser, guard);
  return guard;
}

/** The settings of helpers/players.mjs for one or more players in a room of their own in the live game, in the day's season and weather. */
export function liveSettings({ url, dir, as, engine, query = "" }, room) {
  const { origin } = new URL(url);
  if (isLocal(origin)) throw new Error("live.mjs is for the live game or a preview: for a local build use tools/run-e2e.sh --players");
  const own = query.replace(/^[?&]/, "");
  const asked = new URLSearchParams(own);
  const extra = [
    ["room", room],
    ["nostats", "1"],
    ["season", "on"],
    ["wx", "on"],
  ].filter(([key]) => !asked.has(key) && !(key === "season" && asked.has("date")));
  return {
    E2E_BASE: origin,
    E2E_STEPS: dir,
    E2E_PLAYERS: String(as.split(",").length),
    E2E_AS: as,
    E2E_ENGINE: engine,
    E2E_QUERY: [...extra.map(([key, value]) => `${key}=${value}`), own].filter(Boolean).join("&"),
  };
}
