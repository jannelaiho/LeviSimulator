import * as THREE from "three";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { doorOnWall } from "../interiors";
import { PRIORITY, registerAction } from "../player/actions";
import { DOOR_REACH } from "../player/reach";
import type { MenuEntry } from "../sim/items";
import { findsMask } from "../fishnet/finds";
import { cleanFishnet, findsOf } from "../fishnet/rules";
import type { SocialPlace } from "../social";
import type { SimState } from "../sim/types";
import { addCounterExtra } from "../ui/counterExtras";
import {
  BUY_PRICE,
  buyCabin,
  buyDecor,
  CABINS,
  cabinDef,
  cabinOf,
  checkOut,
  cleanCabins,
  DECOR,
  hasKey,
  owns,
  minutesToCheckOut,
  RENT_NIGHTS,
  RENT_PRICE,
  rentCabin,
  rentLeftText,
  rents,
  roomToken,
  shownDecor,
  toggleDecor,
  type CabinDef,
} from "./catalogue";
import { drawnDoor } from "./door";
import { CABIN_ACT, CABIN_QID, cabinOfRoom, decorMask, Guests, Hosting, inOwnRoom, ownRooms, parseRoom, roomId, type Pass } from "./guests";
import { CATALOGUE_AT, cabinLayout } from "./layout";

declare module "../features/context" {
  interface Handles {
    cabins: { doors: readonly { id: string; door: [number, number]; yaw: number }[]; refreshRooms: () => void };
  }
}

interface Placed {
  def: CabinDef;
  door: [number, number];
  yaw: number;
  sign: CabinSign;
  /** what a host inside invites others to; made once, since the social line asks every frame */
  invite: SocialPlace;
  /** what a guest inside can invite others to: the door, as they cannot let anyone in */
  meet: SocialPlace;
}

const PREFIX = "cabin:";
/** seconds between sign repaints; a key changes hands only at a door or at check-out */
const SIGN_CHECK_S = 1;
/** a host answers guests' requests for its decorations at most this often, milliseconds */
const DECOR_SEND_MS = 1000;
/** sim minutes before noon when a host inside hears that the rent runs out: a real minute */
const WARN_MIN = 30;
const KEPT_KEY = "levi.cabinInvites";

class CabinSign {
  readonly group = new THREE.Group();
  private readonly canvas = document.createElement("canvas");
  private readonly tex: THREE.CanvasTexture;
  private shown = "";

  constructor(
    private readonly name: string,
    post: THREE.BufferGeometry,
    postMat: THREE.Material,
    board: THREE.BufferGeometry,
  ) {
    this.canvas.width = 512;
    this.canvas.height = 224;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Mesh(post, postMat);
    p.position.y = 0.7;
    const b = new THREE.Mesh(board, new THREE.MeshLambertMaterial({ map: this.tex, side: THREE.DoubleSide }));
    // in front of the post, which would otherwise cut through the lettering
    b.position.set(0, 1.25, 0.07);
    this.group.add(p, b);
    this.group.name = "cabin-sign";
  }

  show(mine: boolean): void {
    const key = mine ? "mine" : "rent";
    if (key === this.shown) return;
    this.shown = key;
    const g = this.canvas.getContext("2d");
    if (!g) return;
    g.fillStyle = "#3a2a1c";
    g.fillRect(0, 0, 512, 224);
    g.strokeStyle = "#c9a878";
    g.lineWidth = 8;
    g.strokeRect(12, 12, 488, 200);
    g.fillStyle = "#f2e6cc";
    g.textAlign = "center";
    g.font = "600 58px system-ui, sans-serif";
    g.fillText(mine ? this.name : "VUOKRATAAN", 256, 100);
    g.font = "40px system-ui, sans-serif";
    g.fillText(mine ? "yours" : "for rent or sale", 256, 166);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.tex.dispose();
    for (const c of this.group.children) if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshLambertMaterial && c.material.map) c.material.dispose();
  }
}

const idAfter = (e: MenuEntry, verb: string): string | null => (e.id.startsWith(`${PREFIX}${verb}:`) ? e.id.slice(PREFIX.length + verb.length + 1) : null);

function keepInvites(guests: Guests): void {
  try {
    guests.restore(sessionStorage.getItem(KEPT_KEY));
  } catch {
    // storage blocked: invitations last until a reload
  }
  guests.onKeep = (kept) => {
    try {
      sessionStorage.setItem(KEPT_KEY, kept);
    } catch {
      // as above
    }
  };
}

type Rooms = ReturnType<typeof roomAccess>;
type Decor = ReturnType<typeof decorSync>;
type Menu = ReturnType<typeof doorMenu>;

function placeCabins(ctx: AppContext) {
  const interiors = ctx.get("interiors");
  const f = ctx.world.features;
  const sp = f.spawns.find((s) => s.id === "village") ?? f.spawns[0];
  const post = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6);
  const postMat = new THREE.MeshLambertMaterial({ color: "#3a2a1c" });
  const board = new THREE.PlaneGeometry(1.1, 0.48);
  const placed: Placed[] = [];
  for (const def of CABINS) {
    const b = f.buildings.find((q) => q.id === def.building);
    if (!b || !sp) continue;
    const { door, yaw } =
      drawnDoor(b.points, ctx.world.doors, (p, r) => ctx.world.collide(p, r)) ?? doorOnWall(b.points, [sp.x, sp.z], (p, r) => ctx.world.collide(p, r));
    const sign = new CabinSign(def.name, post, postMat, board);
    // beside the door, facing out, so it reads from the path without blocking the way in
    const sx = door[0] + Math.cos(yaw) * 1.6 - Math.sin(yaw) * 0.6,
      sz = door[1] - Math.sin(yaw) * 1.6 - Math.cos(yaw) * 0.6;
    sign.group.position.set(sx, ctx.world.heightAt(sx, sz), sz);
    sign.group.rotation.y = yaw + Math.PI;
    ctx.scene.add(sign.group);
    const at = { x: door[0], z: door[1], need: 0 };
    placed.push({
      def,
      door,
      yaw,
      sign,
      invite: { act: CABIN_ACT, ...at, interior: "", label: `Sauna at ${def.name}` },
      meet: { act: "meet", ...at, interior: "", label: `Meet at ${def.name}` },
    });
    // the plain id is every key holder's shared room, and only a save made inside one still uses it
    interiors.addRoom({ id: def.id, door, yaw, layout: () => cabinLayout(def.id, def.name, shownDecor(ctx.state()), findsOf(ctx.state())) });
  }
  const dispose = () => {
    for (const p of placed) p.sign.dispose();
    post.dispose();
    postMat.dispose();
    board.dispose();
  };
  return { placed, dispose };
}

function roomAccess(ctx: AppContext, guests: Guests, placed: Placed[]) {
  const interiors = ctx.get("interiors");
  const myRoom = (s: SimState, cabin: string) => roomId(cabin, roomToken(s));

  interiors.roomResolver = (id) => {
    const cabin = cabinOfRoom(id);
    if (!cabin) return null;
    // only rooms this player can be in: other players' rooms seen on the wire stay unbuilt
    const s = ctx.state();
    const tok = cabinOf(s).room;
    const mine = tok !== undefined && id.length === cabin.length + 1 + tok.length && id.endsWith(tok);
    if (!mine && s.interior?.id !== id && !guests.hasPass(id)) return null;
    const r = parseRoom(id);
    const p = r && placed.find((q) => q.def.id === r.cabin);
    if (!r || !p) return null;
    return {
      id,
      door: p.door,
      yaw: p.yaw,
      layout: () => {
        const s = ctx.state();
        const own = cabinOf(s).room === r.token;
        return cabinLayout(p.def.id, p.def.name, own ? shownDecor(s) : guests.decorOf(id), own ? findsOf(s) : guests.findsOf(id), !own);
      },
    };
  };

  const refreshRooms = () => {
    const tok = cabinOf(ctx.state()).room;
    for (const p of placed) {
      interiors.refreshRoom(p.def.id);
      if (tok) interiors.refreshRoom(roomId(p.def.id, tok));
    }
  };
  return { myRoom, refreshRooms };
}

function decorSync(ctx: AppContext, guests: Guests) {
  const interiors = ctx.get("interiors");
  const net = ctx.get("net");
  const owed = new Set<string>();
  let decorSentAt = -1e9;
  const sendDecor = () => {
    if (!owed.size || performance.now() - decorSentAt < DECOR_SEND_MS) return;
    const mask = decorMask(shownDecor(ctx.state()));
    const finds = findsMask(findsOf(ctx.state()));
    // a reply the client's shared quest budget refused stays owed for the next try
    for (const room of owed) if (net.sendQuest("prog", CABIN_QID, [room, mask, finds])) owed.delete(room);
    decorSentAt = performance.now();
  };
  const oweDecor = (room: string) => {
    owed.add(room);
    sendDecor();
  };

  const hosting = new Hosting();
  const tellEnded = () => hosting.tellEnded(ownRooms(ctx.state()), (room) => net.sendQuest("leave", CABIN_QID, [room]));
  // a guest who reloaded has no pass, and takes decorations only from a host they see in the room
  const greetGuests = () => {
    const s = ctx.state();
    const room = net.client.isOnline && s.interior && inOwnRoom(s, s.interior.id) && parseRoom(s.interior.id) ? s.interior.id : "";
    const inside = room ? [...net.remotes.map.values()].filter((r) => r.cur?.interior === room).map((r) => r.id) : [];
    if (hosting.greet(room, inside)) owed.add(room);
  };

  const inRoom = (id: number, room: unknown) => net.remotes.map.get(id)?.cur?.interior === room;
  const social = ctx.get("social");
  guests.onDrop = (room) => interiors.removeRoom(room);
  const prevInvite = net.onInvite;
  net.onInvite = (id, nick, inv) => {
    prevInvite?.(id, nick, inv);
    if (inv.act !== CABIN_ACT || social.isMuted(id)) return;
    if (inv.interior === over.room) over.room = "";
    if (guests.invited(id, nick, inv.interior)) net.sendQuest("join", CABIN_QID, [inv.interior]);
  };
  const prevWithdrawn = net.onInviteWithdrawn;
  net.onInviteWithdrawn = (id, act) => {
    prevWithdrawn?.(id, act);
    if (act === CABIN_ACT) guests.withdrawn(id, net.remotes.map.get(id)?.nick);
  };
  /** the friend's room whose key went back; whoever is in it, or still on the way in, is shown out */
  const over = { room: "", nick: "" };
  net.listenQuest(CABIN_QID, (id, nick, op, data) => {
    if (id === net.selfId || !Array.isArray(data)) return;
    const room = data[0];
    if (op === "join") {
      if (typeof room === "string" && inOwnRoom(ctx.state(), room) && room !== cabinOfRoom(room)) oweDecor(room);
      else if (typeof room === "string") hosting.askedFor(room, cabinOf(ctx.state()).room);
    } else if (op === "leave") {
      const known = typeof room === "string" && guests.hasPass(room);
      const invited = guests.ended(id, room, nick);
      if (invited) social.clearInvites(CABIN_ACT, id);
      if (typeof room === "string" && (invited || (!known && inRoom(id, room))) && !guests.hasPass(room)) Object.assign(over, { room, nick });
    } else if (op === "prog") {
      if (guests.answered(id, nick, room) && over.room === room) over.room = "";
      if (guests.decorFrom(id, room, data[1], inRoom(id, room), data[2])) interiors.refreshRoom(room as string);
    }
  });
  const askAgain = () =>
    guests.askAgain(
      performance.now() / 1000,
      (nick) => [...net.remotes.map.values()].some((r) => r.nick === nick),
      (room) => net.sendQuest("join", CABIN_QID, [room]),
    );
  return { sendDecor, oweDecor, tellEnded, greetGuests, askAgain, over };
}

/** Nobody stays in a cabin whose key has gone back, host or guest. */
function checkOutInside(ctx: AppContext, over: Decor["over"]) {
  const interiors = ctx.get("interiors");
  let warned = 0;
  let told = "";
  return (s: SimState) => {
    const id = s.interior?.id;
    const cabin = id ? cabinOfRoom(id) : null;
    if (!id || !cabin) {
      told = "";
      return;
    }
    const left = minutesToCheckOut(s, cabin);
    if (inOwnRoom(s, id)) {
      const until = cabinOf(s).rent?.until ?? 0;
      if (left === null || left > WARN_MIN || warned === until) return;
      warned = until;
      ctx.toast(`Check-out is at noon, in a minute. ${RENT_NIGHTS} more nights are €${RENT_PRICE}: open Cabins on your phone.`, "info");
      return;
    }
    const mine = id === cabin || parseRoom(id)?.token === cabinOf(s).room;
    if (!mine && over.room !== id) return;
    if (!mine && told !== id) ctx.toast(`Check-out: ${over.nick}'s key goes back, so everybody out.`, "info");
    told = id;
    interiors.exit();
  };
}

function doorMenu(ctx: AppContext, guests: Guests, placed: Placed[], rooms: Rooms, decor: Decor, asked: { room: string }) {
  const { myRoom, refreshRooms } = rooms;
  const { oweDecor } = decor;
  const interiors = ctx.get("interiors");
  const net = ctx.get("net");
  const profiles = ctx.get("profiles");
  const online = (id: number) => net.remotes.map.has(id);
  /** the cabin door the player stands at, or null; no allocation, it runs for the prompt every frame */
  const doorAt = (s: SimState): Placed | null => {
    if (s.player.mode !== "walk" && s.player.mode !== "ski") return null;
    let best: Placed | null = null;
    let bd = DOOR_REACH;
    for (const p of placed) {
      const d = Math.hypot(p.door[0] - s.player.x, p.door[1] - s.player.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  };

  const goIn = (s: SimState, room: string) => {
    if (s.player.mode === "ski") ctx.push({ type: "toggleSkis" });
    interiors.requestEnter(room);
  };
  const visit = (s: SimState, pass: Pass) => {
    if (net.sendQuest("join", CABIN_QID, [pass.room])) asked.room = pass.room;
    goIn(s, pass.room);
  };
  const passAt = (cabin: string): Pass | null => guests.passFor(cabin, online);

  const doorRows = (id: string): MenuEntry[] => {
    const s = ctx.state();
    const out: MenuEntry[] = [];
    const r = cabinOf(s).rent;
    // a new rent hands the running one back, so the row says so rather than dropping paid nights quietly
    const other = r && r.id !== id && s.time < r.until ? cabinDef(r.id)?.name : undefined;
    const pass = passAt(id);
    if (pass) out.push({ kind: "action", id: `${PREFIX}visit:${id}`, label: `Go into ${pass.nick}'s cabin`, short: "Visit", group: "cabin" });
    if (hasKey(s, id)) out.push({ kind: "action", id: `${PREFIX}enter:${id}`, label: "Go in", short: "Go in", group: "cabin" });
    else
      out.push({
        kind: "action",
        id: `${PREFIX}rent:${id}`,
        label: other ? `Rent it instead of ${other} (that key goes back)` : `Rent it for ${RENT_NIGHTS} nights (check-out at noon)`,
        short: other ? "Rent instead" : `Rent ${RENT_NIGHTS} nights`,
        price: RENT_PRICE,
        group: "cabin",
      });
    if (!owns(s, id))
      out.push({
        kind: "action",
        id: `${PREFIX}buy:${id}`,
        label: "Buy it: yours for the whole holiday and after",
        short: "Buy",
        price: BUY_PRICE,
        group: "cabin",
      });
    return out;
  };

  // one row per decoration and nothing else, so the wheel stays one flat ring (ten slots); buying is at the door
  const decorRows = (): MenuEntry[] => {
    const s = ctx.state();
    const c = cabinOf(s);
    const out: MenuEntry[] = [];
    for (const d of DECOR) {
      if (!c.decor.includes(d.id)) out.push({ kind: "action", id: `${PREFIX}decor:${d.id}`, label: d.name, price: d.price, group: "cabin" });
      else {
        const away = c.away.includes(d.id);
        out.push({
          kind: "action",
          id: `${PREFIX}${away ? "out" : "away"}:${d.id}`,
          label: `${away ? "Put out" : "Put away"} the ${d.name.toLowerCase()}`,
          short: d.name,
          note: away ? "stored · put it out" : "in the room · put it away",
          group: "cabin",
        });
      }
    }
    return out;
  };

  const broke = (s: SimState, price: number) =>
    ctx.toast(
      `That's €${price}. You have €${Math.floor(s.stats.money)}. Lapland is not cheap. The delivery boards at Pitsa Factory, Ä-market and Ski Rental pay per run.`,
      "bad",
    );

  const pick = (e: MenuEntry): boolean => {
    if (e.kind !== "action" || !e.id.startsWith(PREFIX)) return false;
    const s = ctx.state();
    const enter = idAfter(e, "enter");
    if (enter && hasKey(s, enter)) {
      ctx.ui.choice.close();
      goIn(s, myRoom(s, enter));
      return true;
    }
    const guest = idAfter(e, "visit");
    const pass = guest ? passAt(guest) : null;
    if (pass) {
      ctx.ui.choice.close();
      visit(s, pass);
      return true;
    }
    const rent = idAfter(e, "rent");
    const buy = idAfter(e, "buy");
    if (rent || buy) {
      const id = (rent ?? buy)!;
      const r = rent ? rentCabin(s, rent) : buyCabin(s, id);
      if (!r.ok) {
        if (r.why === "money") broke(s, rent ? RENT_PRICE : BUY_PRICE);
        return true;
      }
      audio.play("cash", null, { gain: 0.6 });
      profiles.save(s);
      const name = cabinDef(id)?.name ?? "The cabin";
      ctx.toast(
        rent
          ? `${name} is yours ${rentLeftText(s) ?? "for now"}. The key was under the mat, like the owner said.`
          : `${name} is yours. The owner shakes your hand, leaves the sauna wood and points at the empty snowmobile place outside.`,
        "good",
      );
      return true;
    }
    const buyD = idAfter(e, "decor");
    if (buyD) {
      const r = buyDecor(s, buyD);
      if (!r.ok) {
        if (r.why === "money") broke(s, e.price ?? 0);
        return true;
      }
      audio.play("cash", null, { gain: 0.6 });
      profiles.save(s);
      refreshRooms();
      if (s.interior && inOwnRoom(s, s.interior.id)) oweDecor(s.interior.id);
      ctx.toast(`${DECOR.find((d) => d.id === buyD)?.name ?? "It"} delivered. It looks like it was always there.`, "good");
      return true;
    }
    const moved = idAfter(e, "away") ?? idAfter(e, "out");
    if (moved && toggleDecor(s, moved)) {
      profiles.save(s);
      refreshRooms();
      if (s.interior && inOwnRoom(s, s.interior.id)) oweDecor(s.interior.id);
    }
    return true;
  };
  return { doorAt, passAt, goIn, visit, doorRows, decorRows, pick };
}

function registerCabinActions(ctx: AppContext, rooms: Rooms, menu: Menu) {
  const { myRoom } = rooms;
  const { doorAt, passAt, visit, goIn, doorRows, decorRows, pick } = menu;
  ctx.onDispose(addCounterExtra({ rows: () => [], pick }));

  ctx.onDispose(
    registerAction({
      id: "cabin:door",
      priority: PRIORITY.door + 10,
      focus: "static",
      label: (s) => {
        const p = doorAt(s);
        if (!p) return null;
        const key = hasKey(s, p.def.id);
        const pass = passAt(p.def.id);
        if (pass) return key ? `${p.def.name}: yours or ${pass.nick}'s` : `Go into ${pass.nick}'s ${p.def.name}`;
        return key ? `Go into ${p.def.name}` : `${p.def.name}: rent or buy`;
      },
      at: (s) => {
        const p = doorAt(s);
        return p ? { x: p.door[0], z: p.door[1] } : null;
      },
      run: (s) => {
        const p = doorAt(s);
        if (!p) return false;
        const key = hasKey(s, p.def.id);
        const pass = passAt(p.def.id);
        if (key && !pass) return goIn(s, myRoom(s, p.def.id));
        if (pass && !key) return visit(s, pass);
        const at = { x: s.player.x, z: s.player.z };
        ctx.ui.openCounter(
          p.def.name,
          "for rent or sale",
          'A note on the door: "Key under the mat. Pay by the night or for keeps. Sauna wood included."',
          () => doorRows(p.def.id),
          () => Math.hypot(ctx.state().player.x - at.x, ctx.state().player.z - at.z) < DOOR_REACH + 2,
        );
      },
    }),
  );

  ctx.onDispose(
    registerAction({
      id: "cabin:catalogue",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => {
        const it = s.interior;
        // a guest browses but buys nothing for the host: the catalogue is the key holder's
        if (!it || !inOwnRoom(s, it.id) || Math.hypot(it.x - CATALOGUE_AT.x, it.z - CATALOGUE_AT.z) > CATALOGUE_AT.r) return null;
        return "Browse the decoration catalogue";
      },
      run: (s) => {
        const it = s.interior;
        if (!it || !inOwnRoom(s, it.id)) return false;
        const id = cabinOfRoom(it.id)!;
        const left = rents(s, id) && !owns(s, id) ? rentLeftText(s) : null;
        ctx.ui.openCounter(
          cabinDef(id)?.name ?? "Cabin",
          left ? `decorations · rented ${left}` : "decorations",
          'A glossy catalogue: "Next-day delivery". Out here, next-minute: the shop is a snowmobile away.',
          decorRows,
        );
      },
    }),
  );
}

export default defineFeature("cabins", {
  after: ["profiles", "recap", "interiors", "net", "quests", "social"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const interiors = ctx.get("interiors");
    const net = ctx.get("net");
    const guests = new Guests();
    keepInvites(guests);
    const online = (id: number) => net.remotes.map.has(id);
    const { placed, dispose } = placeCabins(ctx);
    const rooms = roomAccess(ctx, guests, placed);
    const decor = decorSync(ctx, guests);
    const { myRoom, refreshRooms } = rooms;
    const { sendDecor, tellEnded, greetGuests, askAgain } = decor;
    const showOut = checkOutInside(ctx, decor.over);
    const asked = { room: "" };
    const menu = doorMenu(ctx, guests, placed, rooms, decor, asked);
    const { doorRows, decorRows, pick } = menu;
    registerCabinActions(ctx, rooms, menu);

    ctx.get("recap").sleptAt = (s) => {
      const it = s.interior;
      const cabin = it ? cabinOfRoom(it.id) : null;
      if (!it || !cabin) return null;
      const seat = interiors.layout(it.id)?.seats[it.seat];
      return seat?.type === "bed" ? (cabinDef(cabin)?.name ?? null) : null;
    };

    const refreshForAll = () => {
      refreshRooms();
      for (const r of net.remotes.map.values()) {
        const room = r.cur?.interior;
        if (room && parseRoom(room) && inOwnRoom(ctx.state(), room)) decor.oweDecor(room);
      }
    };

    let lastState: SimState | null = null;
    let signT = 0;
    let shelf = 0;
    ctx.onFrame("late", (fr) => {
      const s = fr.state;
      if (s !== lastState) {
        // another character or a restored save: its cabin state comes from outside, and its decorations differ
        lastState = s;
        cleanCabins(s);
        cleanFishnet(s);
        shelf = findsMask(findsOf(s));
        refreshRooms();
        signT = 0;
      }
      signT -= fr.dt;
      if (signT > 0) return;
      if (fr.playing && !fr.paused) showOut(s);
      signT = SIGN_CHECK_S;
      const finds = findsMask(findsOf(s));
      if (finds !== shelf) {
        shelf = finds;
        refreshForAll();
      }
      for (const p of placed) p.sign.show(hasKey(s, p.def.id));
      if (guests) {
        guests.prune(online);
        tellEnded();
        sendDecor();
        greetGuests();
        askAgain();
        if (!net.client.isOnline) asked.room = "";
        // a guest who reloaded inside someone's room has no decorations for it until they ask
        const it = s.interior;
        if (it && it.id !== asked.room && !inOwnRoom(s, it.id) && parseRoom(it.id) && net.sendQuest("join", CABIN_QID, [it.id])) asked.room = it.id;
      }
    });
    ctx.onTick("afterStep", (t) => {
      if (checkOut(t.state)) profiles.save(t.state);
    });

    if (guests)
      ctx.get("social").addPlace((s, any) => {
        const it = s.interior;
        const cabin = it ? cabinOfRoom(it.id) : null;
        let p: Placed | null = null;
        for (const q of placed) if (q.def.id === cabin) p = q;
        if (!it || !cabin || !p) return null;
        // a host's own room only: a plain cabin id is the shared room from before guests, which a guest could not find
        if (it.id !== cabin && inOwnRoom(s, it.id)) {
          p.invite.interior = it.id;
          return p.invite;
        }
        return any ? p.meet : null;
      });

    ctx.debug("cabins", {
      room: (id: string) => myRoom(ctx.state(), id),
      passes: () => guests?.passes ?? [],
      doors: () => placed.map((p) => ({ id: p.def.id, name: p.def.name, door: p.door, yaw: p.yaw })),
      doorRows,
      decorRows,
      pick,
      catalogueAt: CATALOGUE_AT,
    });
    ctx.onDispose(dispose);
    return { doors: placed.map((p) => ({ id: p.def.id, door: p.door, yaw: p.yaw })), refreshRooms: refreshForAll };
  },
});
