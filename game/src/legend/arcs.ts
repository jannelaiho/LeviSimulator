import type { GiverId } from "../quests/defs";

// saves key arcs by these ids
export const LOCALS: readonly GiverId[] = ["bartender", "instructor", "teemu", "reception", "tourist", "sculptor", "herder", "guide"];

export const ARC_STEPS = 3;

export type Favour = { kind: "staffPrices"; label: string } | { kind: "wardrobe"; id: string; label: string };

export interface ArcStep {
  quests: readonly string[];
  line: string;
}

export interface Arc {
  giver: GiverId;
  problem: string;
  steps: readonly [ArcStep, ArcStep, ArcStep];
  favour: Favour;
  after: string;
}

export const ARCS: readonly Arc[] = [
  {
    giver: "bartender",
    problem: "Wants her bar to win the Golden Lonkero over the flashy club next door.",
    steps: [
      {
        quests: ["happy_hour"],
        line: '"The Golden Lonkero judges are in town. First I need to know you can hold a happy hour."',
      },
      {
        quests: ["contest", "shared_round"],
        line: '"Win me a drinking contest, or bring friends and share a round."',
      },
      {
        quests: ["award_night"],
        line: '"Award night. Three judges, one tasting, zero people falling over."',
      },
    ],
    favour: { kind: "staffPrices", label: "Staff prices at Jonna's bar" },
    after: '"You drink at staff prices here. Forever. Ish."',
  },
  {
    giver: "instructor",
    problem: "Her ski school is losing pupils to a rival school with a DJ booth.",
    steps: [
      {
        quests: ["butt_slide"],
        line: '"The new school down the hill has a DJ booth. I have fundamentals."',
      },
      {
        quests: ["black_run", "relay"],
        line: '"Their pupils can\'t ski a black. Show me you can, or run the baton relay with friends."',
      },
      {
        quests: ["demo_day"],
        line: '"Demo day. You ski my line. You do not crash."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_ski_school", label: "Ski school jacket" },
    after: '"Twelve new pupils this week. Wear the jacket. You earned it, mostly."',
  },
  {
    giver: "teemu",
    problem: "Has promised his friends a sauna night and the sauna has not been warm once.",
    steps: [
      {
        quests: ["lonkero"],
        line: '"For a sauna night I need the basics first. A lonkero, cold, to go."',
      },
      {
        quests: ["avanto", "carpool"],
        line: '"Dip in the ice hole, or bring friends and arrive in one car."',
      },
      {
        quests: ["sauna_night"],
        line: '"Sauna night is tonight. Eleven guests and one sauna."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_mokki_hat", label: "Mökki host sauna hat" },
    after: '"The sauna was warm for four whole minutes. A record. Take the hat, it is the host\'s."',
  },
  {
    giver: "reception",
    problem: "A hotel inspector is coming and the village is the hotel's only selling point.",
    steps: [
      {
        quests: ["ski_pole"],
        line: '"An inspector is coming. Everything has to work, starting with the lost property shelf."',
      },
      {
        quests: ["selfie", "lost_boot"],
        line: '"Fetch a celebrity selfie for the wall, or return the one-booted man his boot."',
      },
      {
        quests: ["hotel_inspection"],
        line: '"The inspector is here. Show them the good parts of the village. Skip the one with the goat."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_concierge_scarf", label: "Concierge scarf" },
    after: '"Five stars. Wear the scarf. You are the front desk now."',
  },
  {
    giver: "tourist",
    problem: "Has one night left in Lapland and a lot to tell Bielefeld.",
    steps: [
      {
        quests: ["lost_tourist"],
        line: '"I cannot go home before I find the gondola."',
      },
      {
        quests: ["group_photo", "aurora_photo", "summit_postcard"],
        line: '"Bielefeld wants proof. A summit postcard, a group photo with friends, or the northern lights."',
      },
      {
        quests: ["farewell_night"],
        line: '"Tonight is my farewell night, at the Areena. Please be my guide."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_souvenir_hat", label: "Souvenir bobble hat" },
    after: '"Bielefeld has seen the photo. Take the hat, it says LAPLAND on it. In three languages."',
  },
  {
    giver: "sculptor",
    problem: "Is opening a gallery of snow, with no visitors and one nose.",
    steps: [
      {
        quests: ["carrot"],
        line: '"A gallery needs one exhibit with a nose. Fetch a carrot."',
      },
      {
        quests: ["conga", "still_life"],
        line: '"Living art. Start a conga with friends, or be a still life yourself."',
      },
      {
        quests: ["gallery_opening"],
        line: '"The gallery opens tonight. I need you for the unveiling."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_sculptor_smock", label: "Sculptor's smock" },
    after: '"The critics wrote: very snow. Take the smock. It has been in contact with art."',
  },
  {
    giver: "herder",
    problem: "Has a fence that is always a little broken and a reindeer that is always a little loose.",
    steps: [
      {
        quests: ["reindeer"],
        line: '"If you can bring Rudolf-Pekka back, you may be a person I can talk to."',
      },
      {
        quests: ["fence_check"],
        line: '"The fence is long. I am one man. Walk it for me."',
      },
      {
        quests: ["poro_parade"],
        line: '"The village has a parade and Rudolf-Pekka is invited. He will only walk with you."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_herder_coat", label: "Herder's wool coat" },
    after: '"Mm. Rudolf-Pekka asks about you. He does not ask about me. Wear the coat."',
  },
  {
    giver: "guide",
    problem: "Runs the last safari of the season with a sleigh he keeps losing guests from.",
    steps: [
      {
        quests: ["safari"],
        line: '"Three guests fell off the sleigh. Again. Find them before the agency notices."',
      },
      {
        quests: ["test_ride"],
        line: '"Before I trust you with guests, a test ride."',
      },
      {
        quests: ["campfire_safari"],
        line: '"Last safari of the season. Come and sit with the guests."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_safari_suit", label: "Safari guide suit" },
    after: '"The agency sends its thanks. The agency does not know about the sleigh."',
  },
];

export const ARC_BY_GIVER: ReadonlyMap<GiverId, Arc> = new Map(ARCS.map((a) => [a.giver, a]));
