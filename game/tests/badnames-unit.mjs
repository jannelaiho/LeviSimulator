import { badName } from "../src/net/badNames.ts";
import { cleanNick } from "../src/net/protocol.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const refused = [
  "Hitler",
  "h1tler88",
  "Adolf.Hitler",
  "H_i_t_l_e_r",
  "Hiiitler",
  "NiGGer",
  "n1gg3r",
  "Neekeri",
  "Nazi",
  "nazi88",
  "NaziFin",
  "Fin_Nazi",
  "Rapist",
  "Pedo",
  "Huora",
  "Nazis",
  "SnowHitler",
  "snowhitler",
  "W Hitler",
  "W.Hitler",
  "NewHitler",
  "RAPISTS",
  "n_a_z_i",
];
const allowed = [
  ...["Aino", "Väinö", "Nazim", "Nazira", "Grape", "GrapeFan", "Scunthorpe", "Kikerö", "Raccoon", "Nigeria", "Niger", "Fagerholm", "Pedro", "Pedersen"],
  ...[
    "Tycoon",
    "MaineCoon",
    "Whitler",
    "whitler99",
    "JoeWhitler",
    "WHITLER",
    "Rapeseed",
    "RapeSeed",
    "J.R.",
    "Drape",
    "Therapist",
    "Perkele",
    "Saatana",
    "Skier",
    "TipsyLemming42",
    "FrostyPtarmigan1",
    "Guest412",
    "4x4",
    "007",
    "Анна",
    "雪",
  ],
];
const passed = refused.filter((n) => !badName(n));
ok(!passed.length, `the worst words are refused, also in disguise (${passed.join() || "all"})`);
const caught = allowed.filter((n) => badName(n));
ok(!caught.length, `ordinary names pass (${caught.join() || "all"})`);
ok(cleanNick("Hitler") === "" && cleanNick("Aino") === "Aino", "the name cleaner that the game and the server share uses it");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
