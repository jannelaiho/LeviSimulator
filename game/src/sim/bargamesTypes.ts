export interface BarGameCommand {
  type: "bargame";
  game: "darts" | "arm";
  outcome: "win" | "lose" | "quit" | "practice";
  bet: number;
  n?: number;
  badly?: boolean;
  vs?: string;
}
