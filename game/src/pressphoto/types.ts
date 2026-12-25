export interface Shot {
  /** what is in it: a key of SUBJECTS, or `event:<kind of happening>` */
  key: string;
  title: string;
  pay: number;
  /** the day it was taken, when the paper wanted it that day and `pay` has the triple price in it */
  wished?: number;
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
