// Slope webcams: a page that does not play watches the village and the slopes from the title. A player is online at
// the front slope; the watcher opens the webcams with C, sees that player on the Eturinne camera (and the count in
// its list), and the player never hears of the watcher. Every camera stands above the ground, the NPCs move while
// watching, number keys and the arrows switch cameras, Esc goes back to the title as it was, and the same page then
// plays normally and is seen by the other player; quit to the title, it can watch again without being moved. While
// watching, the room counts the viewers per camera and the viewer chats with the player; the address and Share link
// name the camera, and a /cam/<id> link opens straight on it with a preview for chat apps.
import { chromium } from "playwright";
import {
  BASE,
  GPU_ARGS,
  boot,
  check,
  checkNoErrors,
  exception,
  finish,
  neutralQuery,
  shot,
  skipFlagOff,
  startNew,
  skipIntro,
  until,
  waitTitle,
  watchErrors,
} from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const ctxW = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const W = watchErrors(await ctxW.newPage());
  await W.goto(`${BASE}/?debug${neutralQuery()}`);
  await waitTitle(W);
  if (!(await W.evaluate(() => !!window.__levi?.webcams))) await skipFlagOff(browser, "webcams");

  const A = watchErrors(await ctxA.newPage());
  await boot(A, { online: true });
  const front = await W.evaluate(() => window.__levi.webcams.d.cams.find((c) => c.id === "front").at);
  await A.evaluate(([x, , z]) => window.__levi.commands.push({ type: "teleport", x, z }), front);

  // a fresh page has no character: the link sits under "Create character"
  check(await W.isVisible(".pf-x"), "the title offers Watch the slope webcams");
  await shot(W, "0_title");
  const before = await W.evaluate(() => {
    const p = window.__levi.state.player;
    return { x: p.x, z: p.z, status: window.__leviNet.client.status };
  });
  await W.keyboard.press("KeyC");
  check(
    !!(await until(W, () => document.querySelector(".webcam.show") && !document.querySelector(".title.show"), null, 10000)),
    "C opens the webcams and the title steps aside",
  );
  check(!!(await until(W, () => window.__leviNet.watching && window.__leviNet.client.isOnline, null, 20000)), "the watcher is connected to the room");
  // a clean TV view: no marker beams, and after a few quiet seconds the controls step aside until the next input
  check(await W.evaluate(() => document.documentElement.classList.contains("wc-idle") === false), "controls show at first");
  check(!!(await until(W, () => document.documentElement.classList.contains("wc-idle"), null, 9000)), "the controls hide after a quiet while");
  check((await W.evaluate(() => getComputedStyle(document.querySelector(".wc-bar")).opacity)) === "0", "the camera bar is invisible while idle");
  await shot(W, "0_idle");
  await W.mouse.move(300, 300);
  check(await W.evaluate(() => !document.documentElement.classList.contains("wc-idle")), "moving the mouse brings the controls back");
  check(await W.evaluate(() => window.__levi && true), "debug handle present");

  const cams = await W.evaluate(() =>
    window.__levi.webcams.d.cams.map((c) => ({ id: c.id, inside: !!c.inside, eye: c.eye, ground: window.__levi.world.heightAt(c.eye[0], c.eye[2]) })),
  );
  check(cams.length >= 8 && new Set(cams.map((c) => c.id)).size === cams.length, `${cams.length} cameras with distinct ids`);
  const low = cams.filter((c) => !c.inside && !(c.eye[1] > c.ground + 4));
  check(!low.length, `every camera stands on its pole above the ground (${low.map((c) => c.id).join(", ") || "all"})`);

  // the watcher sees the player at the front slope; the player sees nobody new
  check(!!(await until(W, () => [...window.__leviNet.remotes.map.values()].some((r) => r.cur), null, 20000)), "the watcher sees the player online");
  await W.keyboard.press(`Digit${cams.findIndex((c) => c.id === "front") + 1}`);
  check(
    !!(await until(W, () => /1 player here/.test(document.querySelector(".wc-name small")?.textContent ?? ""), null, 15000)),
    "Eturinne says one player is there now",
  );
  check(await W.evaluate(() => !window.__levi.webcams.auto), "picking a camera turns Auto off");
  await shot(W, "1_front");
  const aSees = await A.evaluate(() => ({ n: window.__leviNet.remotes.map.size, count: window.__leviNet.playerCount }));
  check(aSees.n === 0 && aSees.count === 1, `the player is not told about the watcher (remotes ${aSees.n}, online ${aSees.count})`);

  // the camera is on its pole, the avatar is hidden, and the NPCs live on
  const view = await W.evaluate(() => {
    const L = window.__levi,
      c = L.webcams.d.cams[L.webcams.index];
    return {
      d: Math.hypot(L.camera.position.x - c.eye[0], L.camera.position.y - c.eye[1], L.camera.position.z - c.eye[2]),
      avatar: L.avatar.root.visible,
      t: L.npcs.time,
    };
  });
  check(view.d < 0.01 && !view.avatar, `the picture comes from the camera (${view.d.toFixed(3)} m off) and the avatar is hidden`);
  check(!!(await until(W, (t) => window.__levi.npcs.time > t + 1, view.t, 15000)), "the NPCs keep moving while watching");

  // the room counts who watches which camera, and a watcher can chat with the players
  // the room's own count, not the caption's fallback for the camera you are on
  check(!!(await until(W, () => window.__leviNet.viewers.front === 1, null, 15000)), "the room counts one viewer on Eturinne");
  const eyes = await W.evaluate(() => ({
    caption: document.querySelector(".wc-name small")?.textContent ?? "",
    listed: [...document.querySelectorAll(".wc-list button")].map((b) => b.querySelector(".wc-eyes").textContent),
    front: window.__levi.webcams.d.cams.findIndex((c) => c.id === "front"),
  }));
  check(/, 1 watching$/.test(eyes.caption), `Eturinne says one viewer watches it (${eyes.caption})`);
  check(
    eyes.listed[eyes.front] === "1 watching" && eyes.listed.filter(Boolean).length === 1,
    `the list shows the viewer on Eturinne only (${eyes.listed.join("|")})`,
  );
  await W.keyboard.press("Enter");
  check(await W.isVisible(".net-chat-in.show"), "Enter opens the chat while watching");
  // the input takes focus a task later (chat.ts), so typing at once can land before it
  check(!!(await until(W, () => !!document.activeElement?.closest(".net-chat-in"), null, 5000)), "the chat input has the keyboard");
  await W.keyboard.type("Hei from the webcam");
  await W.keyboard.press("Enter");
  const heard = await until(
    A,
    () => [...document.querySelectorAll(".net-chat .ln")].map((l) => l.textContent).find((t) => /Hei from the webcam/.test(t)) ?? null,
    null,
    15000,
  );
  check(/📷/.test(heard ?? ""), `the player reads the viewer's line, marked as a webcam viewer (${heard})`);
  await A.evaluate(() => window.__leviNet.client.send(["c", "Wave to the camera"]));
  check(
    !!(await until(W, () => [...document.querySelectorAll(".net-chat .ln")].some((l) => /Wave to the camera/.test(l.textContent)), null, 15000)),
    "the viewer reads the player's line",
  );
  check(await W.evaluate(() => window.__levi.webcams.active && !document.querySelector(".net-chat-in.show")), "sending closes the input and the webcams stay");

  // the address names the camera, and Share link copies it
  await ctxW.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await W.keyboard.press("KeyL");
  const link = await until(W, () => window.__levi.webcams.shared || null, null, 5000);
  const path = await W.evaluate(() => location.pathname);
  check(link === `${new URL(W.url()).origin}/cam/front` && path === "/cam/front", `Share link copies this camera's address (${link}, ${path})`);

  await W.keyboard.press("KeyC");
  check(await W.isVisible(".wc-list"), "C shows the camera list");
  const listed = await W.evaluate(() => [...document.querySelectorAll(".wc-list button")].map((b) => b.querySelector("em").textContent));
  check(listed.filter(Boolean).length >= 1, `the list shows where the players are (${listed.join("|")})`);
  await shot(W, "2_list");
  await W.keyboard.press("Escape");
  check(!(await W.isVisible(".wc-list")) && (await W.isVisible(".webcam")), "Esc closes the list first");

  for (let i = 0; i < cams.length; i++) {
    const key = i < 10 ? `Digit${(i + 1) % 10}` : `Key${"BDFGH"[i - 10]}`;
    await W.keyboard.press(key);
    const on = await W.evaluate(() => window.__levi.webcams.index);
    check(on === i, `key ${key} shows ${cams[i].id}`);
    // a picture costs seconds on software WebGL: only the two cameras this change is about
    if (cams[i].inside) {
      await until(W, () => window.__levi.state.interior?.id, null, 5000);
      const inRoom = await W.evaluate(() => ({ id: window.__levi.state.interior?.id, y: window.__levi.camera?.position?.y }));
      check(!!inRoom.id, `${cams[i].id}: the hidden player is in the room (${inRoom.id}) the camera shows`);
      // the room lives while watched: its people and lights move between two pictures
      await shot(W, `${cams[i].id}_a`);
      // the picture only: the overlay's clock ticks and would always differ
      const clip = { x: 0, y: 90, width: 1280, height: 500 };
      const a = await W.screenshot({ clip });
      await W.waitForTimeout(1500);
      await shot(W, `${cams[i].id}_b`);
      const b = await W.screenshot({ clip });
      check(!!a && !!b && !a.equals(b), `${cams[i].id}: the room is not a still picture`);
    } else {
      check(await W.evaluate(() => !window.__levi.state.interior), `${cams[i].id}: outdoors again, nobody left in a room`);
    }
    if (["front", "liftBase", "tuikku", "tuikkuIn", "porsasIn"].includes(cams[i].id)) {
      await W.waitForTimeout(400);
      await shot(W, `cam_${i + 1}_${cams[i].id}`);
    }
  }
  await W.keyboard.press("ArrowRight");
  check((await W.evaluate(() => window.__levi.webcams.index)) === 0, "→ wraps around to the first camera");
  await W.click("[data-w=auto]");
  check(await W.evaluate(() => window.__levi.webcams.auto), "the Auto button turns cycling back on");

  await W.keyboard.press("Escape");
  check(
    !!(await until(W, () => !!document.querySelector(".title.show") && !document.querySelector(".webcam.show"), null, 10000)),
    "Esc goes back to the title",
  );
  check((await W.evaluate(() => location.pathname)) === "/", "the address is the game's again");
  const after = await W.evaluate(() => {
    const p = window.__levi.state.player;
    return { x: p.x, z: p.z, watching: window.__leviNet.watching, status: window.__leviNet.client.status, avatar: window.__levi.avatar.root.visible };
  });
  check(after.x === before.x && after.z === before.z && after.avatar, "the title's view is back as it was");
  check(!after.watching && after.status !== "online", `the watcher left the room (${after.status})`);

  // the same page now plays: it joins as a player and the other player sees it
  await startNew(W);
  check(await skipIntro(W), "the watcher can start a trip afterwards");
  check(!!(await until(A, () => window.__leviNet.remotes.map.size === 1, null, 30000)), "the player sees the former watcher arrive");
  // let the arrival settle first: the drawn copy still glides from where it was first heard of
  await until(
    A,
    () => {
      // two samples half a second apart within a few centimetres
      const c = [...window.__leviNet.remotes.map.values()][0]?.cur;
      const w = window.__e2eStill;
      const t = performance.now();
      if (!c) return false;
      if (w && t - w.t < 500) return false;
      window.__e2eStill = { x: c.x, z: c.z, t };
      return !!w && Math.hypot(c.x - w.x, c.z - w.z) < 0.05;
    },
    null,
    15000,
  );

  // a player who quits to the title stays in the room; watching from there must not carry them from pole to pole
  await W.evaluate(() => window.__leviProfiles.onQuit());
  check(!!(await until(W, () => !!document.querySelector(".title.show"), null, 10000)), "quit to the title");
  const stood = await until(A, () => [...window.__leviNet.remotes.map.values()][0]?.cur, null, 10000);
  await W.keyboard.press("KeyC");
  check(
    !!(await until(W, () => window.__leviNet.watching && !!document.querySelector(".webcam.show"), null, 10000)),
    "a player back on the title can watch too",
  );
  await W.keyboard.press("Digit8");
  await W.waitForTimeout(3000);
  const now = await A.evaluate(() => [...window.__leviNet.remotes.map.values()][0]?.cur);
  const moved = stood && now ? Math.hypot(now.x - stood.x, now.z - stood.z) : -1;
  check(moved >= 0 && moved < 1, `the others see them stand where the trip ended, not under the camera (${moved.toFixed(1)} m)`);
  await W.keyboard.press("Escape");

  // a camera's link opens the game on that camera, and carries a preview for chat apps
  // the player's page is done: closing it leaves the CPU to the linked page's world build (minutes on software WebGL)
  checkNoErrors("player", A);
  await A.close();
  await W.goto(`${BASE}/cam/worldcup?debug${neutralQuery()}`);
  // no waitTitle: the link opens the webcam at once, so the title never shows
  check(
    !!(await until(W, () => window.__levi?.webcams?.active && window.__levi.webcams.d.cams[window.__levi.webcams.index].id === "worldcup", null, 30000)),
    "/cam/worldcup opens the World Cup slope camera",
  );
  const head = await W.evaluate(() => ({
    title: document.title,
    image: document.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? "",
    auto: window.__levi.webcams.auto,
  }));
  check(
    head.title === "Levi webcam: World Cup slope" && /\/webcams\/worldcup\.jpg$/.test(head.image),
    `the link's preview names it (${head.title}, ${head.image})`,
  );
  check(!head.auto, "a linked camera stays put");
  const img = await fetch(head.image);
  check(img.ok && /image\/jpeg/.test(img.headers.get("content-type") ?? ""), `its preview picture is there (${img.status})`);
  checkNoErrors("watcher", W);
} catch (e) {
  await exception(e);
}
await finish(browser);
