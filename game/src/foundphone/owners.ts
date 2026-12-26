import type { Look } from "../npc/rig";

export interface Owner {
  name: string;
  /** what they say when the phone is answered; the place they wait at follows */
  call: string;
  here: string;
  thanks: string;
  /** the thanks when their messages were read */
  cold: string;
  fee: number;
  worth: number;
  messages: readonly string[];
  jacket: string;
  hat: string;
  hatType: Look["hatType"];
}

export const OWNERS: readonly Owner[] = [
  {
    name: "Raimo",
    call: "That is my phone. Do not open the photos.",
    here: "Is that my phone?",
    thanks: "Good. You did not open the photos?",
    cold: "You read them. She told me.",
    fee: 40,
    worth: 90,
    messages: [
      "Wife: Did you buy the potatoes?",
      "Wife: RAIMO",
      "Wife: I sent €20 for the potatoes.",
      "Wife: It says you read these.",
      "Wife: Raimo is here. Without potatoes. Who are you?",
    ],
    jacket: "#5b6b3a",
    hat: "#7a2f22",
    hatType: 0,
  },
  {
    name: "Saskia",
    call: "You found it! It fell out when I fell over.",
    here: "Hello! Are you my phone?",
    thanks: "My phone! It has all my reindeer on it.",
    cold: "Thank you. My mum says hello. To you, apparently.",
    fee: 45,
    worth: 120,
    messages: [
      "Mum: Send a picture of a reindeer.",
      "Mum: That is a dog.",
      "Mum: Here is €20. Eat something warm.",
      "Mum: You read this and said nothing. So you are fine.",
      "Mum: Saskia rang from a hotel. She says you walk funny.",
    ],
    jacket: "#c9662b",
    hat: "#e8e2d0",
    hatType: 0,
  },
  {
    name: "Onni",
    call: "Dude. My whole season is on that.",
    here: "Dude! Is that it?",
    thanks: "Legend. The cracks were there before.",
    cold: "So that was you, leaving us on read.",
    fee: 35,
    worth: 80,
    messages: [
      "Snowboard group: Who has the car keys?",
      "Snowboard group: Onni has the car keys.",
      "Snowboard group: €20 for petrol, Onni. Bring the keys.",
      "Snowboard group: We are standing at the car.",
      "Snowboard group: Onni is standing here too.",
    ],
    jacket: "#2a6f8f",
    hat: "#1c1c22",
    hatType: 0,
  },
  {
    name: "Tuula",
    call: "Finally. Three people have answered and hung up.",
    here: "You with the phone. Over here.",
    thanks: "Right. Now I can find out where my bus is.",
    cold: "You could have told them I was late.",
    fee: 50,
    worth: 70,
    messages: [
      "Work: Where is the bus?",
      "Work: People are waving at an empty road.",
      "Work: €20 for overtime, if you come now.",
      "Work: A reindeer is waiting at your stop. It has a ticket.",
      "Work: Tuula just walked in. So who is this?",
    ],
    jacket: "#27406e",
    hat: "#c7a53a",
    hatType: 0,
  },
];
