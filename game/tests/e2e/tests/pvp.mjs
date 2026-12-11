// PvP brawl: A stands behind B and throws haymakers: B gets hit (toast, dignity, knocked down), A sees B go
// down. The swing is retried (max 8) until one lands. (fight2) Then a low kick (move code on the wire, lands on
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  return boot(page, { online: true });
}
const [A, B] = await Promise.all([player(), player()]);
const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
check(seen[0] && seen[1], "A and B see each other in the room");
const sp = await A.evaluate(() => {
  const s = window.__levi.state.player;
  return { x: s.x, z: s.z };
});
await A.evaluate(({ x, z }) => {
  window.__levi.commands.push({ type: "teleport", x, z });
}, sp);
await B.evaluate(({ x, z }) => {
  window.__levi.commands.push({ type: "teleport", x, z: z - 1.2 });
  const p = window.__levi.state.player;
  p.yaw = Math.PI;
  p.vx = p.vz = 0;
}, sp);
const placed = await until(
  A,
  ({ x, z }) => {
    const r = [...window.__leviNet.remotes.map.values()][0],
      p = window.__levi.state.player;
    return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 1.2)) < 0.35 && Math.hypot(p.x - x, p.z - z) < 0.35;
  },
  sp,
  15000,
);
const mutual = await until(
  B,
  ({ x, z }) => {
    const r = [...window.__leviNet.remotes.map.values()][0];
    return !!r?.cur && r.visible && Math.hypot(r.cur.x - x, r.cur.z - z) < 0.35;
  },
  sp,
  15000,
);
check(!!placed && !!mutual, "A and B see each other 1.2 m apart");
const chatMessage = "Kippis from the front of the queue!";
const sent = await A.evaluate((text) => window.__leviNet.client.send(["c", text]), chatMessage);
const delivered = await until(
  B,
  (text) => [...document.querySelectorAll(".net-chat .ln.chat")].some((line) => line.textContent?.endsWith(text)),
  chatMessage,
  8000,
);
check(sent && !!delivered, "B receives A's chat message");
const bubbleResults = await Promise.all(
  [A, B].map((P) =>
    until(
      P,
      (text) => {
        const bubbles = [...document.querySelectorAll(".chat-bubble")];
        const bubble = bubbles.find((b) => b.textContent?.endsWith(text));
        if (!bubble) return null;
        const box = bubble.getBoundingClientRect();
        const display = getComputedStyle(bubble).display;
        const inside = box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
        if (display === "none" || !inside) return null;
        return {
          text: bubble.textContent,
          display,
          inside,
        };
      },
      chatMessage,
      8000,
    ),
  ),
);
check(
  bubbleResults[0]?.text?.endsWith(chatMessage) && bubbleResults[0]?.display !== "none" && bubbleResults[0]?.inside,
  "A sees their own chat in an on-screen world speech bubble",
);
check(
  bubbleResults[1]?.text?.endsWith(chatMessage) && bubbleResults[1]?.display !== "none" && bubbleResults[1]?.inside,
  "B sees A's chat in an on-screen world speech bubble",
);
await Promise.all([shot(A, "chat-A"), shot(B, "chat-B")]);

await Promise.all([
  A.evaluate(({ x, z }) => {
    window.__levi.commands.push({ type: "teleport", x, z });
  }, sp),
  B.evaluate(({ x, z }) => {
    const L = window.__levi,
      p = L.state.player;
    L.commands.push({ type: "teleport", x, z: z - 0.75 });
    p.mode = "walk";
    p.vx = p.vz = 0;
  }, sp),
]);
const contactPlaced = await until(
  A,
  ({ x, z }) => {
    const r = [...window.__leviNet.remotes.map.values()][0],
      p = window.__levi.state.player;
    return !!r?.cur && Math.hypot(p.x - x, p.z - z) < 0.2 && Math.hypot(r.cur.x - x, r.cur.z - (z - 0.75)) < 0.2;
  },
  sp,
  8000,
);
check(!!contactPlaced, "A and B are placed for the body contact check");
const contactStart = await B.evaluate(() => ({ z: window.__levi.state.player.z }));
await A.evaluate(() => {
  const p = window.__levi.state.player;
  p.mode = "walk";
  p.vx = 0;
  p.vz = -2.4;
});
const contact = await until(
  B,
  (startZ) => {
    const p = window.__levi.state.player;
    return (Math.hypot(p.vx, p.vz) > 0.5 || p.z < startZ - 0.15) && { vz: p.vz, dz: p.z - startZ };
  },
  contactStart.z,
  5000,
);
check(!!contact, `walking into B moves them through the multiplayer contact path (${JSON.stringify(contact)})`);
await Promise.all([
  A.evaluate(({ x, z }) => {
    const p = window.__levi.state.player;
    window.__levi.commands.push({ type: "teleport", x, z });
    p.vx = p.vz = 0;
  }, sp),
  B.evaluate(({ x, z }) => {
    const L = window.__levi,
      p = L.state.player;
    if (L.state.brawl) {
      L.state.brawl.downT = 0;
      L.state.brawl.downTotal = 0;
      L.state.brawl.dignity = 100;
      L.state.brawl.grace = 0;
      L.state.brawl.react = null;
    }
    L.commands.push({ type: "teleport", x, z: z - 1.2 });
    p.vx = p.vz = p.stumbleX = p.stumbleZ = 0;
  }, sp),
]);
await until(
  B,
  () => window.__levi.state.brawl?.dignity === 100 && Math.hypot(window.__levi.state.player.stumbleX, window.__levi.state.player.stumbleZ) < 0.01,
  null,
  3000,
);

const face = () =>
  A.evaluate(() => {
    const p = window.__levi.state.player;
    p.yaw = 0;
    p.vx = p.vz = 0;
  });
const bInfo = () =>
  B.evaluate(() => {
    const s = window.__levi.state;
    return {
      energy: +s.stats.energy.toFixed(1),
      dignity: s.brawl?.dignity,
      down: +(s.brawl?.downT ?? 0).toFixed(2),
      toasts: [...document.querySelectorAll(".toasts *")].map((e) => e.textContent).slice(-3),
    };
  });
console.log("B before", await bInfo());
// fight2: a haymaker floors with p ~0.5 unless the victim is groggy; make the knock-down deterministic
if (!(await B.evaluate(() => !!window.__levi.state.brawl))) {
  await B.evaluate(() => window.__levi.commands.push({ type: "brawl", cmd: { a: "guard", on: false } }));
  await until(B, () => !!window.__levi.state.brawl, null, 3000);
}
await B.evaluate(() => {
  const b = window.__levi.state.brawl;
  if (b) b.groggy = 0.7;
});
const isHit = () => {
  const b = window.__levi.state.brawl;
  return !!b && (b.dignity < 100 || b.downT > 0);
};
// swing flag on the wire: sample B's view of A while the swing runs (2-bit code in bits 13-14: 2 = haymaker)
const swings = [];
let hit = false,
  n = 0;
for (; n < 8 && !hit; n++) {
  await face();
  await B.evaluate(() => {
    const b = window.__levi.state.brawl;
    if (b) {
      b.groggy = 0.8;
      b.grace = 0;
    }
  });
  const flagP = until(
    B,
    () => {
      const r = [...window.__leviNet.remotes.map.values()][0];
      const f = ((r?.cur?.flags ?? 0) & 24576) >> 13;
      return f || 0;
    },
    null,
    1500,
  );
  await A.evaluate(() => {
    const p = window.__levi.state.player;
    p.yaw = 0;
    p.vx = p.vz = 0;
    window.__levi.commands.push({ type: "brawl", cmd: { a: "swing", kind: "haymaker" } });
  });
  await until(A, () => !!window.__levi.state.brawl?.swing, null, 1500);
  await until(A, () => !window.__levi.state.brawl?.swing, null, 5000);
  swings.push((await flagP) ?? 0);
  hit = !!(await until(B, isHit, null, 1500));
}
console.log("B saw A's swing code during swings", swings);
check(
  swings.some((f) => f === 2),
  `B saw A's haymaker on the wire (swing codes ${JSON.stringify(swings)})`,
);
const bAfter = await bInfo();
console.log("B after", bAfter);
check(hit, `haymaker landed on B after ${n} swing(s): dignity ${bAfter.dignity}, down ${bAfter.down}`);
const toast =
  bAfter.toasts.some((t) => /haymaker/i.test(t)) ||
  !!(await until(B, () => [...document.querySelectorAll(".toasts *")].some((e) => /haymaker/i.test(e.textContent)), null, 5000));
check(toast, "B got the 'haymakered you' toast");
const downSeen = await until(
  A,
  () => {
    const r = [...window.__leviNet.remotes.map.values()][0];
    return ((r?.cur?.flags ?? 0) & 32768) !== 0;
  },
  null,
  3000,
);
const aSees = await A.evaluate(() => {
  const r = [...window.__leviNet.remotes.map.values()][0];
  return { flags: r?.cur?.flags, downBit: !!((r?.cur?.flags ?? 0) & 32768) };
});
const heat = await A.evaluate(() => window.__levi.state.brawl?.heat);
console.log("A sees B", aSees, "A heat", heat);
check(!!downSeen, "A sees B knocked down");
check(heat > 0, `A's heat went up (${(heat ?? 0).toFixed(1)})`);
await Promise.all([shot(B, "B"), shot(A, "A")]);

// code on the wire (bits 9-11 = 4) and takes it on the legs. Then B holds a guard: A's cross is blocked on B's side,
// and B's answer inside the window is a counter on both screens.
const placeB = async (d) => {
  await B.evaluate(
    ({ x, z, d }) => {
      const L = window.__levi,
        s = L.state;
      if (s.brawl) {
        s.brawl.downT = 0;
        s.brawl.dignity = 100;
        s.brawl.swing = null;
        s.brawl.grace = 0;
      }
      L.commands.push({ type: "teleport", x, z: z - d });
    },
    { ...sp, d },
  );
  await A.evaluate(({ x, z }) => {
    const L = window.__levi;
    L.commands.push({ type: "teleport", x, z });
    if (L.state.brawl) L.state.brawl.swing = null;
  }, sp);
  const seen = await until(
    A,
    ({ x, z, d }) => {
      const r = [...window.__leviNet.remotes.map.values()][0];
      return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - d)) < 0.3 && !(r.cur.flags & 32768);
    },
    { ...sp, d },
    15000,
  );
  const seenByB = await until(
    B,
    ({ x, z }) => {
      const r = [...window.__leviNet.remotes.map.values()][0];
      return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - z) < 0.3;
    },
    sp,
    15000,
  );
  return seen && seenByB;
};
const hasFight2 = await A.evaluate(() => !!window.__leviBrawl);
if (!hasFight2) console.log("(no fight2 build: kick / guard checks skipped)");
else {
  await until(B, () => !(window.__levi.state.brawl?.downT > 0), null, 15000);
  check(!!(await placeB(1.0)), "B is back up, 1.0 m in front of A");
  let kicked = false,
    code = 0;
  for (let n = 0; n < 4 && !kicked; n++) {
    const codeP = until(
      B,
      () => {
        const r = [...window.__leviNet.remotes.map.values()][0];
        return ((r?.cur?.flags ?? 0) >> 9) & 7 || 0;
      },
      null,
      2000,
    );
    await A.evaluate(() => {
      const L = window.__levi,
        p = L.state.player;
      p.yaw = 0;
      p.vx = p.vz = 0;
      L.commands.push({ type: "brawl", cmd: { a: "swing", kind: "punch", move: "lowkick" } });
    });
    code = (await codeP) ?? code;
    kicked = !!(await until(
      B,
      () => {
        const b = window.__levi.state.brawl;
        return !!b && (b.dignity < 100 || b.downT > 0);
      },
      null,
      2500,
    ));
    await until(A, () => !window.__levi.state.brawl?.swing, null, 3000);
  }
  check(code === 4, `B saw A's low kick on the wire (move code ${code})`);
  const leg = await B.evaluate(() => window.__levi.state.brawl?.react?.zone ?? (window.__levi.state.brawl?.downT > 0 ? "leg?" : null));
  const missed = await B.evaluate(() => window.__leviBrawl?.stats.pvpFar ?? null);
  check(kicked, `A's low kick landed on B (zone ${leg}; blows out of reach on B's screen ${missed})`);
  await until(B, () => !(window.__levi.state.brawl?.downT > 0), null, 15000);
  check(!!(await placeB(0.9)), "B up again, 0.9 m in front, facing A");
  await B.evaluate(() => {
    const L = window.__levi;
    L.state.player.yaw = Math.PI;
    L.state.brawl.grace = 0;
    L.commands.push({ type: "brawl", cmd: { a: "guard", on: true } });
  });
  const guardSeen = await until(
    A,
    () => {
      const r = [...window.__leviNet.remotes.map.values()][0];
      return (((r?.cur?.flags ?? 0) >> 9) & 7) === 1;
    },
    null,
    3000,
  );
  check(!!guardSeen, "A sees B's guard up (stance code 1 on the wire)");
  let blocked = 0;
  for (let n = 0; n < 4 && !blocked; n++) {
    await B.evaluate(() => {
      const L = window.__levi;
      L.state.player.yaw = Math.PI;
    });
    await A.evaluate(() => {
      const L = window.__levi,
        p = L.state.player;
      p.yaw = 0;
      p.vx = p.vz = 0;
      L.commands.push({ type: "brawl", cmd: { a: "swing", kind: "punch", move: "cross" } });
    });
    await until(A, () => !window.__levi.state.brawl?.swing, null, 3000);
    blocked = (await until(B, () => window.__levi.state.brawl?.blocks ?? 0, null, 2000)) ?? 0;
  }
  const bState = await B.evaluate(() => ({ down: window.__levi.state.brawl.downT, blocks: window.__levi.state.brawl.blocks ?? 0 }));
  check(blocked > 0 && !(bState.down > 0), `B's guard blocked A's cross (blocks ${bState.blocks}, down ${bState.down})`);
  await Promise.all([shot(B, "B_guard"), shot(A, "A_guard")]);
  // counter: B, still guarding, blocks another cross and hits straight back inside the window. B's swing is a
  // quicker counter, and A (who saw B's guard when its own blow landed) takes it as a counter
  let countered = false;
  for (let n = 0; n < 4 && !countered; n++) {
    const before = await A.evaluate(() => window.__leviBrawl.stats.pvpCountered);
    const answer = B.evaluate(
      () =>
        new Promise((done) => {
          const L = window.__levi;
          const b0 = L.state.brawl.blocks ?? 0;
          const iv = setInterval(() => {
            const b = L.state.brawl;
            if ((b.blocks ?? 0) <= b0) return;
            clearInterval(iv);
            L.state.player.yaw = Math.PI;
            L.commands.push({ type: "brawl", cmd: { a: "swing", kind: "punch" } });
            setTimeout(() => done({ counter: !!L.state.brawl.swing?.counter, move: L.state.brawl.swing?.move ?? null }), 50);
          }, 10);
          setTimeout(() => {
            clearInterval(iv);
            done(null);
          }, 3000);
        }),
    );
    await A.evaluate(() => {
      const L = window.__levi,
        p = L.state.player;
      p.yaw = 0;
      p.vx = p.vz = 0;
      L.commands.push({ type: "brawl", cmd: { a: "swing", kind: "punch", move: "cross" } });
    });
    const b = await answer;
    if (!b) continue;
    check(b.counter && b.move === "cross", `B's answer to the block is a counter cross (${JSON.stringify(b)})`);
    countered = !!(await until(A, (k) => window.__leviBrawl.stats.pvpCountered > k, before, 3000));
    await until(B, () => !window.__levi.state.brawl?.swing, null, 3000);
  }
  check(countered, "A takes B's answer as a counter");
  await B.evaluate(() => window.__levi.commands.push({ type: "brawl", cmd: { a: "guard", on: false } }));
}
checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
