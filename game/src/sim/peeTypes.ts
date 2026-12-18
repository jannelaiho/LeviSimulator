export interface PeeCommand {
  type: "pee";
  seen?: number;
  police?: boolean;
  indoors?: boolean;
  busy?: boolean;
  stop?: boolean;
  lamp?: boolean;
  vs?: { nick: string; me: number; them: number };
}

export interface PeeAct {
  t: number;
  dur: number;
  auto: boolean;
  from: number;
  ax?: number;
  az?: number;
  reach?: number;
  drawn?: number;
  lamp?: boolean;
}

export interface PeeState {
  drinks: number;
  hinted: boolean;
  queue?: number;
  ahead?: number;
  n?: number;
  art?: number;
  best?: number;
  lamps?: number;
  wins?: number;
  badges?: string[];
}
