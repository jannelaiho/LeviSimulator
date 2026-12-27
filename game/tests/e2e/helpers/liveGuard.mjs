const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const isLocal = (address) => LOCAL.has(new URL(address).hostname);

/** What a play-test may not send to a game that others play: scores, posts, saves, feedback, counts. The room's socket is a GET. */
export const isWrite = (method, address) => !["GET", "HEAD", "OPTIONS"].includes(method) && new URL(address).pathname.startsWith("/api/");

/**
 * Every page this browser opens from here on, a step's own included, reads the game's server but writes nothing to it, with or
 * without `debug` in its address. `take` names what was held back since the last call, or gives null.
 */
export function guardWrites(browser) {
  const held = new Set();
  const open = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await open(options);
    await context.route(
      (url) => url.pathname.startsWith("/api/"),
      (route) => {
        const request = route.request();
        if (!isWrite(request.method(), request.url())) return route.continue();
        held.add(`${request.method()} ${new URL(request.url()).pathname}`);
        return route.abort();
      },
    );
    return context;
  };
  return {
    take() {
      const line = [...held].join(", ");
      held.clear();
      return line ? `NOT SENT to the live game: ${line}` : null;
    },
  };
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
