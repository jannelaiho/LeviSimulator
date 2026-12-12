/**
 * Local Legend arcs as data: each quest giver's three steps, the quests that count for each step, what the giver
 * says while that step is open, and the favour the finale earns. Arcs are keyed by giver id and steps by their
 * position, both of which are saved, so append new arcs and never reorder steps. No logic lives here.
 */
import type { GiverId } from "../quests/defs";

/** Every giver, in the order the Locals list shows them. Saves key arcs by these ids. */
export const LOCALS: readonly GiverId[] = ["bartender", "instructor", "teemu", "reception", "tourist", "sculptor", "herder", "guide"];

/** Steps in every arc; the last one is the finale. */
export const ARC_STEPS = 3;

export type Favour =
  /** cheaper drinks in the bar nearest the giver */
  | { kind: "staffPrices"; label: string }
  /** a wardrobe item (an id in REWARDS and REWARD_LOOKS) */
  | { kind: "wardrobe"; id: string; label: string };

export interface ArcStep {
  /** finishing any of these quests while this step is open completes it */
  quests: readonly string[];
  /** what the giver says about the story while this step is open */
  line: string;
}

export interface Arc {
  giver: GiverId;
  /** the giver's running problem, shown in the Locals list */
  problem: string;
  steps: readonly [ArcStep, ArcStep, ArcStep];
  favour: Favour;
  /** what the giver says once the arc is done */
  after: string;
}

export const ARCS: readonly Arc[] = [
  {
    giver: "bartender",
    problem: "Wants her bar to win the Golden Lonkero over the flashy club next door.",
    steps: [
      {
        quests: ["happy_hour"],
        line: '"The Golden Lonkero judges are in town. First I need to know you can hold a happy hour like a regular."',
      },
      {
        quests: ["contest", "shared_round"],
        line: '"The club next door says its customers drink harder. Win me a contest, or bring friends and share a round."',
      },
      {
        quests: ["award_night"],
        line: '"Award night. Three judges, one tasting, zero people falling over. I need someone I trust. That\'s you."',
      },
    ],
    favour: { kind: "staffPrices", label: "Staff prices at Jonna's bar" },
    after: '"The Golden Lonkero is behind the till where the club can see it. You drink at staff prices here. Forever. Ish."',
  },
  {
    giver: "instructor",
    problem: "Her ski school is losing pupils to a rival school with a DJ booth.",
    steps: [
      {
        quests: ["butt_slide"],
        line: '"The new school down the hill has a DJ booth. I have fundamentals. Start with the most fundamental one."',
      },
      {
        quests: ["black_run", "relay"],
        line: '"Their pupils can\'t ski a black. Show me you can, or run the baton relay with friends."',
      },
      {
        quests: ["demo_day"],
        line: '"Demo day. A crowd of tourists at the top, deciding which school to join. You ski my line. You do not crash."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_ski_school", label: "Ski school jacket" },
    after: '"Twelve new pupils this week. The DJ school is doing yoga now. Wear the jacket. You earned it, mostly."',
  },
  {
    giver: "teemu",
    problem: "Has promised his friends a sauna night and the sauna has not been warm once.",
    steps: [
      {
        quests: ["lonkero"],
        line: '"The sauna is almost warm. For a sauna night I need the basics first. A lonkero, cold, to go."',
      },
      {
        quests: ["avanto", "carpool"],
        line: '"A real sauna night has an avanto in it. Dip in the ice hole, or bring friends and arrive in one car."',
      },
      {
        quests: ["sauna_night"],
        line: '"Sauna night is tonight. Eleven guests and one sauna. I need someone who stays calm. You are the calmest person I know."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_mokki_hat", label: "Mökki host sauna hat" },
    after: '"The sauna was warm for four whole minutes. A record. Take the hat, it is the host\'s. It smells of smoke. Good smoke."',
  },
  {
    giver: "reception",
    problem: "A hotel inspector is coming and the village is the hotel's only selling point.",
    steps: [
      {
        quests: ["ski_pole"],
        line: '"A guest review website is sending an inspector. Everything has to work, starting with the lost property shelf."',
      },
      {
        quests: ["selfie", "lost_boot"],
        line: '"Show me you can handle guests. Fetch a celebrity selfie for the wall, or return the one-booted man his boot."',
      },
      {
        quests: ["hotel_inspection"],
        line: '"The inspector is here and wants to see the village, not the hotel. Show them the good parts. Skip the one with the goat."',
      },
    ],
    favour: { kind: "wardrobe", id: "legend_concierge_scarf", label: "Concierge scarf" },
    after: '"Five stars. They wrote that the village has a guide who tips the hat. Wear the scarf. You are the front desk now."',
  },
];

export const ARC_BY_GIVER: ReadonlyMap<GiverId, Arc> = new Map(ARCS.map((a) => [a.giver, a]));
