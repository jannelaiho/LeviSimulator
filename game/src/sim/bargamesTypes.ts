export interface BarGameCommand {
  type: "bargame";
  game: "darts" | "arm";
  outcome: "win" | "lose" | "quit" | "practice";
  bet: number;
  n?: number;
  badly?: boolean;
  vs?: string;
  /** another player, who has the same bet on the table */
  friend?: boolean;
}
