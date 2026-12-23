import { untilSeeded } from "./seededTrip.mjs";

// Runs in the page. The room lives inside it, on the held clock, so that every run hears the same message in the same frame.
function openCrowdRoom({ welcome, batches, everyMs }) {
  window.__crowd = { left: batches.length };
  window.WebSocket = class {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = 0;
    constructor() {
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.onopen?.();
      });
    }
    hear(message) {
      if (this.readyState === 1) this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
    }
    send(data) {
      if (data === "ping") setTimeout(() => this.hear("pong"));
      else if (data.startsWith('["h"')) setTimeout(() => this.enter(JSON.parse(data)[2]));
    }
    enter(nick) {
      this.hear(["w", { ...welcome, nick, t: Date.now() }]);
      let next = 0;
      this.timer = setInterval(() => {
        const list = batches[next++];
        window.__crowd.left = batches.length - next;
        if (list) this.hear(["S", Date.now(), list]);
      }, everyMs);
    }
    close() {
      this.readyState = 3;
      clearInterval(this.timer);
    }
  };
  window.__leviNet.client.start("crowd");
}

/** Puts the people of a `crowdScript` around the player of a seeded page, without a server. */
export async function joinCrowd(page, script) {
  await page.evaluate(openCrowdRoom, script);
  const all = script.welcome.players.length;
  const here = ({ all }) => window.__leviNet.client.status === "online" && window.__leviNet.remotes.map.size === all;
  if (!(await untilSeeded(page, here, { all }, 5000))) throw new Error("the crowd never came into the room");
}

/** Fails when the crowd has been standing still: its script was too short for the frames that ran. */
export async function crowdStillMoving(page) {
  if ((await page.evaluate(() => window.__crowd.left)) < 0) throw new Error("the crowd stopped walking before the end: its script was too short");
}
