// One game day in an art style, as a sheet with the default look beside it. A hand tool, not part of test:pr.
//   node tests/e2e/style-day.mjs <base url> <out dir> <style> [group ...]
// Every stop is seeded, so the same stop in two styles shows the same moment. A group that has all its pictures in
// <out dir> is not shot again, so give each build its own directory.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const DEFAULT_STYLE = "painted";
const KEPT = [DEFAULT_STYLE, "kunta"];
const GO = `void (window.__go=(x,z,yaw=0,dist=6,pitch=0.25)=>{L.commands.push({type:"teleport",x,z,yaw});L.rig.yaw=yaw;L.rig.dist=dist;L.rig.pitch=pitch;L.rig.autoFollow=false;setTimeout(()=>L.rig.snap(),0);})`;
// steps back from a thing at (x,z), looking at it along yaw
// and a step to the left, so that the player does not stand in front of it
const SEE = `void (window.__see=(x,z,yaw=0,back=5,dist=5,pitch=0.25,left=Math.min(2.2,back*0.45))=>__go(x+Math.sin(yaw)*back-Math.cos(yaw)*left,z+Math.cos(yaw)*back+Math.sin(yaw)*left,yaw,dist,pitch))`;
// L.setup answers with a reason instead of throwing, which would leave a picture of the wrong thing
const OK = `void (window.__ok=(r)=>{if(r!==true)throw new Error("setup: "+r)})`;
const HAP = `void (window.__hap=(kind,into=0.4)=>{for(let d=0;d<30;d++)for(const h of L.events.rules.plan(d))if(h.kind===kind){L.state.time=h.start+(h.end-h.start)*into;return window.__h=h;}throw new Error("no "+kind)})`;
// both shows are over the front slope, seen from the foot of it
const SHOW = `void (window.__show=(x,z,over)=>{const t=L.events.places.torch.path,[tx,tz]=over?[(over[0][0]+over[1][0])/2,(over[0][1]+over[1][1])/2]:t.at(t.total/2);__go(x,z,Math.atan2(x-tx,z-tz),7,-0.3)})`;
// a happening can move: a stop must fail rather than picture the empty place it left
const VIEW = `void (window.__inView=(x,y,z,far=1000)=>{const d=L.camera.position.distanceTo({x,y,z});const v=L.camera.position.clone().set(x,y,z).project(L.camera);if(v.z>1||Math.abs(v.x)>0.9||Math.abs(v.y)>0.9||d>far)throw new Error("out of view: "+[v.x,v.y,v.z,d].map((n)=>n.toFixed(2)))})`;
const foamInView = `__inView(__h.x,L.world.heightAt(__h.x,__h.z)+1,__h.z)`;
const key = (code, type = "keydown") => `void window.dispatchEvent(new KeyboardEvent(${JSON.stringify(type)},{code:${JSON.stringify(code)},bubbles:true}))`;
const phone = ["--phone", "--low"];
const desk = ["--low", "--size", "1280x720"];
const G = {
  morning: {
    args: phone,
    stops: [
      ["square", ["--time", "11:30"], [`__go(-1339,-1660,0,6)`, "frames:40"]],
      [
        "lift",
        [],
        [
          `__ok(L.setup.ski())`,
          "wait:1500",
          `(()=>{const l=L.world.features.lifts.map(l=>[l,Math.hypot(l.points[0][0]+1339,l.points[0][1]+1620)]).sort((a,b)=>a[1]-b[1])[0][0];const [a,b]=l.points;__go(a[0]+4,a[1]+4,Math.atan2(-(b[0]-a[0]),-(b[1]-a[1])),7)})()`,
          "frames:90",
        ],
      ],
      ["run", [], [`__go(-1136,-1299,2.6,6,0.2)`, "frames:20", key("KeyW"), "frames:70"]],
      ["runend", [], [key("KeyW", "keyup"), "frames:20"]],
    ],
  },
  newest: {
    args: phone,
    stops: [
      ["heap", ["--time", "09:00"], [`(()=>{const c=L.snowcannon.heap(1,3,8);__see(c.x,c.z,0.6,10,6)})()`, "frames:60"]],
      ["net", ["--time", "11:30"], [`(()=>{const n=L.fishnet.net().place;__see((n.near.x+n.far.x)/2,(n.near.z+n.far.z)/2,n.yaw+0.9,6,5)})()`, "frames:60"]],
      [
        "ownsled",
        [],
        [
          `(()=>{L.state.stats.money=99999;L.state.cabins={...(L.state.cabins??{}),owned:["cabin1"]};const p=L.ownsled.places[0].spot;__go(p.x,p.z,0,5)})()`,
          "frames:20",
          `L.ownsled.pick(L.ownsled.rows()[2])`,
          "frames:20",
          `(()=>{const p=L.ownsled.places[0].spot;__see(p.x,p.z,p.yaw+1.2,3.5,5)})()`,
          "frames:60",
        ],
      ],
      [
        "deer",
        [],
        [
          `L.state.prizeDeer={v:1,name:"Petteri",tint:1,mark:777}`,
          `(()=>{const p=L.tours.sites.reindeer.paddock;__see(p.x,p.z,0.3,16,5,0.3);return p})()`,
          "frames:120",
        ],
      ],
      ["injured", [], [`L.rescue.force(-1300,-1605)`, "frames:20", `__see(-1300,-1605,0.5,3,4)`, "frames:60"]],
      ["cake", [], [`L.weddingCake.force(-1336,-1655)`, "frames:20", `__see(-1336,-1655,0.6,3.5,4)`, "frames:90"]],
    ],
  },
  shelf: {
    args: phone,
    stops: [
      [
        "shelf",
        ["--time", "18:00"],
        [
          `(()=>{L.state.cabins={...(L.state.cabins??{}),owned:["cabin1"]};L.state.fishnet={v:1,set:null,left:null,last:null,pulls:9,lifted:9,dry:0,finds:["boot","phone","ring","skate","denture"]};const d=L.cabins.doors()[0].door;__go(d[0],d[1],0)})()`,
          "frames:40",
          `L.interiors.requestEnter(L.cabins.room("cabin1"))`,
          "wait:4000",
          "frames:30",
          `L.rig.yaw+=2.7`,
          "frames:50",
        ],
      ],
    ],
  },
  trouble: {
    args: phone,
    stops: [
      [
        "nightcar",
        ["--time", "22:00"],
        [
          `__go(-1533,-1884,1.2,7)`,
          "frames:20",
          `__ok(L.setup.vehicle("car"))`,
          "frames:30",
          `__ok(L.state.player.mode==="drive"||"not in the car")`,
          key("KeyW"),
          "frames:40",
        ],
      ],
      [
        "chase",
        [],
        [
          `(()=>{L.state.brawl.heat=95;const w=L.state.wanted;if(w){w.phase="chase";w.level=3;w.lx=L.state.player.x;w.lz=L.state.player.z}__ok(!!w)})()`,
          "frames:90",
        ],
      ],
    ],
  },
  storm: { args: phone, stops: [["storm", ["--time", "13:00", "--weather", "storm"], [`L.rescue.force(-1330,-1700)`, `__go(-1339,-1660,0,6)`, "frames:90"]]] },
  evening: {
    args: desk,
    stops: [
      ["foam", ["--time", "16:30"], [`__hap("foam")`, `__see(__h.x,__h.z,0.4,7,6,0.3)`, "frames:120", foamInView]],
      ["foamin", [], [`__see(__h.x,__h.z,2.6,2,5,0.3)`, "frames:60", foamInView]],
    ],
  },
  sky: {
    args: desk,
    stops: [
      ["aurora", ["--time", "21:30"], [`__hap("aurora",0.5)`, `__go(-1339,-1585,0,7,-0.4)`, "frames:120", `__ok(L.events.aurora.mesh.visible||"no aurora")`]],
      [
        "fireworks",
        [],
        [
          `__hap("fireworks",0.5)`,
          `__show(-1290,-1560,__leviSeasonFx.sites.main)`,
          "frames:530",
          `(()=>{const F=__leviSeasonFx;__ok(F.fw.active>0||"no fireworks in the air");for(const [x,z] of F.sites.main)__inView(x,L.world.heightAt(x,z)+40,z)})()`,
        ],
      ],
      ["drones", [], [`L.droneShow.force()`, `__show(-1325,-1625)`, "frames:300", `(()=>{const [x,y,z]=L.droneShow.sky;__inView(x,y,z)})()`]],
      [
        "torch",
        [],
        [
          `__hap("torch",0.3)`,
          `void (window.__torch=(off=0)=>{const t=L.events.places.torch.path,u=Math.min(1,(L.state.time-__h.start)/((__h.end-__h.start)*0.75));return t.at(Math.max(0,Math.min(t.total,t.total*u+off)))})`,
          `(()=>{const [x,z]=__torch(25),[tx,tz]=__torch(-30);__go(x,z,Math.atan2(x-tx,z-tz),7,0.1)})()`,
          "frames:120",
          `(()=>{const [x,z]=L.events.rules.at(__h,L.state.time);__inView(x,L.world.heightAt(x,z)+1,z,60)})()`,
        ],
      ],
    ],
  },
  dream: { args: desk, stops: [["dream", ["--time", "03:00"], [`__go(-1600,-1900,0.5,6)`, "frames:20", `void L.dream.start()`, "wait:6000", "frames:60"]]] },
  club: {
    args: desk,
    stops: [
      ["club", ["--time", "23:30"], [`L.setup.interior("v34","bar").then(__ok)`, "frames:90"]],
      ["wheel", [], [key("Tab"), "wait:700", "frames:30"]],
    ],
  },
  phone: {
    args: phone,
    stops: [
      [
        "call",
        ["--time", "13:00"],
        [
          `window.__rid=L.setup.remote(4,1,"Testi")`,
          "frames:30",
          `(()=>{const c=__leviVoice.calls;c.tick=()=>c.render();c.members.add(__rid);c.set("live",__rid,"Testi","");c.t0=performance.now();c.startVideo();return c.st})()`,
          "wait:2500",
          "frames:60",
        ],
      ],
      ["callphone", [], [`__leviVoice.calls.phone()?.open?.()`, "wait:1500", "frames:30"]],
      ["backpack", [], [`L.setup.closeApp()`, key("Tab"), "frames:30"]],
    ],
  },
  sunrise: {
    args: phone,
    stops: [
      [
        "sunrise",
        ["--date", "2027-01-01T12:00", "--time", "12:10"],
        [`(()=>{const f=L.firstSunrise.fireAt;f&&__see(f.x??f[0],f.z??f[1],3.1,5,6,0.1);return JSON.stringify(f)})()`, "frames:120"],
      ],
    ],
  },
  goats: {
    args: phone,
    stops: [
      [
        "goats",
        ["--date", "2027-01-13", "--time", "17:20"],
        [
          `__go(-1300,-1800,3.1,6)`,
          "frames:60",
          `(()=>{const g=L.nuutti.spots[1];__see(g.x-Math.sin(g.yaw)*3,g.z-Math.cos(g.yaw)*3,g.yaw+3.6,6,4,0.2);return [g.x,g.z]})()`,
          "frames:40",
        ],
      ],
      [
        "coat",
        [],
        [
          `(()=>{const n=L.nuutti;L.state.nuutti={day:n.day,met:1,took:"",coat:true,asked:0};n.evening=L.state.nuutti;return n.inCoat})()`,
          `__go(-1339,-1645,0,4,0.15)`,
          "frames:20",
          `L.rig.yaw+=2.7`,
          "frames:50",
        ],
      ],
    ],
  },
};

const [base, out, style, ...want] = process.argv.slice(2);
const unknown = want.filter((g) => !G[g]);
if (!base || !out || !KEPT.includes(style) || unknown.length) {
  console.error(`usage: node tests/e2e/style-day.mjs <base url> <out dir> <${KEPT.join("|")}> [${Object.keys(G).join("|")} ...]`);
  if (unknown.length) console.error(`unknown group: ${unknown.join(", ")}`);
  process.exit(2);
}
const groups = want.length ? want : Object.keys(G);
const styles = [...new Set([DEFAULT_STYLE, style])];
const failed = [];

for (const g of groups) {
  for (const s of styles) {
    const dir = join(out, s);
    const { args, stops } = G[g];
    const files = stops.map(([name]) => join(dir, `${name}.png`));
    if (files.every((f) => existsSync(f))) {
      console.log(`== ${g} ${s}: pictures exist, skipped`);
      continue;
    }
    mkdirSync(dir, { recursive: true });
    for (const f of files) rmSync(f, { force: true });
    const a = [
      "tests/e2e/look.mjs",
      base,
      dir,
      ...args,
      "--seed",
      "1",
      "--style",
      s,
      "--at",
      "square",
      "--settle",
      "30",
      "--do",
      GO,
      "--do",
      SEE,
      "--do",
      SHOW,
      "--do",
      HAP,
      "--do",
      OK,
      "--do",
      VIEW,
    ];
    for (const [name, set, steps] of stops) a.push(...set, ...steps.flatMap((x) => ["--do", x]), "--shot", name);
    const t = Date.now();
    const r = spawnSync("sh", ["tests/e2e/gate.sh", "node", ...a], { encoding: "utf8", maxBuffer: 1e8 });
    console.log(`== ${g} ${s} ${Math.round((Date.now() - t) / 1000)} s exit ${r.status}\n${r.stdout.slice(0, 6000)}${r.status ? r.stderr.slice(-1500) : ""}`);
    // a picture taken before a failed step would count as done on the next run
    if (r.status) {
      failed.push(`${g} ${s}`);
      for (const f of files) rmSync(f, { force: true });
    }
  }
}

const esc = (x) => x.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const rows = Object.values(G)
  .flatMap(({ stops }) => stops.map(([name]) => name))
  .filter((name) => styles.some((s) => existsSync(join(out, s, `${name}.png`))))
  .map((name) => {
    const cells = styles.map((s) => (existsSync(join(out, s, `${name}.png`)) ? `<img src="${s}/${name}.png">` : "<p>no picture</p>"));
    return `<tr><th>${esc(name)}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  });
const html = join(out, "sheet.html");
writeFileSync(
  html,
  `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222;color:#eee;font:14px sans-serif}img{width:640px;display:block}th{text-align:left;vertical-align:top;padding:4px}</style><table><tr><th></th>${styles.map((s) => `<th>${s}</th>`).join("")}</tr>${rows.join("")}</table>`,
);
if (rows.length) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(pathToFileURL(resolve(html)).href, { waitUntil: "load" });
  await page.screenshot({ path: join(out, "sheet.jpg"), type: "jpeg", quality: 85, fullPage: true });
  await browser.close();
  console.log(`sheet: ${join(out, "sheet.jpg")} (${rows.length} stops, ${styles.join(" | ")})`);
}
if (failed.length) console.log(`failed: ${failed.join(", ")}`);
process.exit(failed.length || !rows.length ? 1 : 0);
