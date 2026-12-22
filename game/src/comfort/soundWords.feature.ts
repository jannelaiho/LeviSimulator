import { audio } from "../audio";
import { type NpcCar, npcCars } from "../drive/npcBridge";
import { defineFeature } from "../features/context";
import { prefs } from "../ui/prefs";
import { type Sub, subtitles } from "../ui/subtitles";
import { comesUnseen, HEARD_WITHIN, sideOf, SOUND_WORDS, soundLine } from "./soundWords";

const LOOK_EVERY_S = 0.5;
const VEHICLE_GAP_S = 8;
const SIREN_GAP_S = 8;
const LIFE_S = 2.5;

type Place = { x: number; z: number };

export default defineFeature("soundWords", {
  mount(ctx) {
    const live: Sub[] = [];
    const before = new WeakMap<object, Place>();
    const cars: NpcCar[] = [];
    const eye = ctx.camera.matrixWorld.elements;
    let look = 0;
    let vehicleWait = 0;
    let sirenWait = 0;

    const say = (what: string, x: number, z: number): void => {
      const flat = Math.hypot(eye[8], eye[10]) || 1;
      const side = sideOf(x - eye[12], z - eye[14], -eye[8] / flat, -eye[10] / flat);
      const sub = subtitles.offer(soundLine(what, side), undefined, 1, LIFE_S);
      if (sub) live.push(sub);
    };

    audio.heard = (name, pos) => {
      if (prefs.subtitles !== "sounds" || !pos) return;
      const what = SOUND_WORDS[name];
      if (what && Math.hypot(pos.x - eye[12], pos.z - eye[14]) <= HEARD_WITHIN) say(what, pos.x, pos.z);
    };

    const watchRoad = (): void => {
      npcCars(ctx.npcs, cars);
      const flat = Math.hypot(eye[8], eye[10]) || 1;
      for (const v of cars) {
        const was = before.get(v);
        if (!was) {
          before.set(v, { x: v.x, z: v.z });
          continue;
        }
        const vx = (v.x - was.x) / LOOK_EVERY_S;
        const vz = (v.z - was.z) / LOOK_EVERY_S;
        was.x = v.x;
        was.z = v.z;
        if (vehicleWait > 0 || !comesUnseen(v.x - eye[12], v.z - eye[14], vx, vz, -eye[8] / flat, -eye[10] / flat)) continue;
        vehicleWait = VEHICLE_GAP_S;
        say("A vehicle is coming", v.x, v.z);
      }
    };

    ctx.onFrame("afterNpcs", (f) => {
      if (!live.length && prefs.subtitles !== "sounds") return;
      for (let i = live.length - 1; i >= 0; i--) {
        live[i].ttl -= f.dt;
        if (live[i].ttl > 0) continue;
        subtitles.drop(live[i]);
        live.splice(i, 1);
      }
      if (f.paused || prefs.subtitles !== "sounds") return;
      vehicleWait -= f.dt;
      sirenWait -= f.dt;
      look -= f.dt;
      if (look > 0) return;
      look = LOOK_EVERY_S;
      const s = f.state;
      if (s.player.mode === "walk" && !s.interior) watchRoad();
      const police = s.drive?.police;
      if (police?.phase === "chase" && sirenWait <= 0 && Math.hypot(police.x - eye[12], police.z - eye[14]) <= HEARD_WITHIN) {
        sirenWait = SIREN_GAP_S;
        say("Police siren", police.x, police.z);
      }
    });
    ctx.onDispose(() => (audio.heard = null));
  },
});
