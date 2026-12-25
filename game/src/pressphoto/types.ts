export interface Shot {
  /** what is in it: a key of SUBJECTS, or `event:<kind of happening>` */
  key: string;
  title: string;
  pay: number;
  /** it was taken on the day the paper wanted it, so `pay` has the triple price in it */
  wished?: boolean;
}

export interface PressState {
  /** the pictures not sold yet, one of each subject */
  roll: Shot[];
  /** the game minute each subject was last sold */
  sold: Record<string, number>;
  sales: number;
  /** the last day whose wanted picture was sold */
  wishDay?: number;
}
